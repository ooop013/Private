// 견적·가격표의 기기 설정(세부 옵션·파츠 분류·순서·쿠폰 등)을 계정(Supabase user metadata)에
// 올리고 내려받는다. 폰에서 열어도 PC에서 고친 값이 그대로 뜨게 하는 것이 목적이다.
//
// 값마다 ‘바뀐 시각’을 함께 저장하므로(quotePrefs.js), 나중에 바뀐 쪽이 이긴다.
//   · 앱/화면을 열 때       → syncQuotePrefs()  : 계정 값이 더 새로우면 이 브라우저에 반영
//   · 이 브라우저에서 수정  → markPrefsChanged() : 잠깐 모았다가 push (아래 handler)
//
// DB 스키마는 건드리지 않는다. localStorage는 계속 1차 저장소(오프라인·즉시 읽기)다.

import { supabase } from "../../lib/supabase";
import {
  QUOTE_PREFS_META_KEY,
  LEGACY_BASE_MENU_OPTIONS_META_KEY,
  diffPrefs,
  emitPrefsChanged,
  getStamp,
  hasPref,
  readPref,
  readRemoteKeys,
  setPrefsPushHandler,
  setStamp,
  snapshotLocal,
  writePref,
} from "./quotePrefs.js";

// 로그인 세션의 user_metadata는 로그인할 때 받은 값이 그대로 남아 있을 수 있다.
// (폰에서 새로고침해도 PC가 올린 값이 안 보이던 원인)
// 그래서 서버에서 최신 사용자 정보를 먼저 받아 온다.
async function freshUser() {
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data?.user) return data.user;
  } catch {
    // 네트워크가 없으면 아래 저장된 세션으로 넘어간다.
  }
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.user ?? null;
  } catch {
    return null;
  }
}

function payloadOf(keys) {
  return { v: 1, at: Date.now(), keys };
}

// 계정에 올린 값을 하나의 metadata 객체로 만든다(올리지 않는 값은 그대로 둔다).
function buildKeys(remoteKeys, pushes) {
  const keys = {};
  for (const [key, entry] of Object.entries(remoteKeys)) {
    keys[key] = { at: entry.at, data: entry.data };
  }
  for (const item of pushes) keys[item.key] = { at: item.at, data: item.data };
  return keys;
}

// ── 내려받기 + 필요한 것은 올리기 ────────────────────────────
let syncInflight = null;

export function syncQuotePrefs() {
  if (syncInflight) return syncInflight;
  syncInflight = runSync()
    .then((result) => {
      // 앞선 변경이 아직 올라가지 않았으면 이번 기회에 올린다.
      if (result?.synced && pendingKeys.size > 0) schedulePush([]);
      return result;
    })
    .finally(() => {
      syncInflight = null;
    });
  return syncInflight;
}

async function runSync() {
  const user = await freshUser();
  if (!user) return { synced: false, changed: false, pushed: false };

  const remoteKeys = readRemoteKeys(user.user_metadata);
  const local = snapshotLocal();
  const now = Date.now();
  const plan = diffPrefs(local, remoteKeys, now);

  const changedKeys = [];
  for (const item of plan.apply) {
    // 계정 값을 그대로 쓰고(이 기기 변경으로 찍히지 않게), 시각만 계정 값을 따른다.
    if (writePref(item.key, item.data, { mark: false })) changedKeys.push(item.key);
    setStamp(item.key, item.at);
  }
  for (const item of plan.push) setStamp(item.key, item.at);
  if (changedKeys.length) emitPrefsChanged(changedKeys);

  let pushed = false;
  if (plan.push.length) {
    // 이 기기에서 바뀐 값은 계정 값보다 항상 최신이 되도록 시각을 밀어 올린다.
    const pushes = plan.push.map((item) => ({
      ...item,
      at: Math.max(item.at, Math.round(Number(remoteKeys[item.key]?.at) || 0) + 1),
    }));
    for (const item of pushes) setStamp(item.key, item.at);
    const keys = buildKeys(remoteKeys, pushes);
    const data = { [QUOTE_PREFS_META_KEY]: payloadOf(keys) };
    try {
      const { error } = await supabase.auth.updateUser({ data });
      pushed = !error;
    } catch {
      pushed = false;
    }
    if (pushed) cleanupLegacyMetadata();
  }

  return {
    synced: true,
    changed: changedKeys.length > 0,
    changedKeys,
    pushed,
  };
}

// ── 이 브라우저의 변경 올리기 ───────────────────────────────
let pushTimer = null;
let pushing = null;
const pendingKeys = new Set();

function schedulePush(keys) {
  for (const key of keys) pendingKeys.add(key);
  if (pendingKeys.size === 0) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    flushQuotePrefs().catch(() => {});
  }, 500);
}

// 지금까지 바뀐 값을 바로 올린다(관리 화면에서 저장을 누른 직후 등).
export function flushQuotePrefs() {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (pushing) return pushing;
  if (pendingKeys.size === 0) return Promise.resolve({ pushed: false });

  const keys = [...pendingKeys];
  pendingKeys.clear();
  // 실패하면 키를 되돌려 두고 다음 변경·화면 진입 때 다시 시도한다.
  pushing = runPush(keys)
    .then((result) => {
      // 올리는 동안 또 바뀌었으면 이어서 한 번 더 올린다(성공했을 때만).
      if (result?.pushed && pendingKeys.size > 0) schedulePush([]);
      return result;
    })
    .catch(() => ({ pushed: false }))
    .finally(() => {
      pushing = null;
    });
  return pushing;
}

async function runPush(keys) {
  const user = await freshUser();
  if (!user) {
    // 로그인 전이거나 네트워크가 없다. 다음 변경·화면 진입 때 다시 시도한다.
    for (const key of keys) pendingKeys.add(key);
    return { pushed: false };
  }
  const remoteKeys = readRemoteKeys(user.user_metadata);
  const now = Date.now();
  const pushes = [];
  for (const key of keys) {
    if (!hasPref(key)) continue;
    const data = readPref(key);
    if (data == null) continue;
    // 이 기기에서 방금 바꾼 값이다. 다른 기기 시계가 앞서 있어도 이 변경이 최신으로 남게 한다.
    const remoteAt = Math.max(0, Math.round(Number(remoteKeys[key]?.at) || 0));
    const at = Math.max(getStamp(key), remoteAt + 1, now);
    pushes.push({ key, data, at });
    setStamp(key, at);
  }
  if (!pushes.length) return { pushed: false };

  const keysPayload = buildKeys(remoteKeys, pushes);
  const data = { [QUOTE_PREFS_META_KEY]: payloadOf(keysPayload) };
  try {
    const { error } = await supabase.auth.updateUser({ data });
    if (!error) cleanupLegacyMetadata();
    return { pushed: !error, error: error?.message ?? null, keys: pushes.map((p) => p.key) };
  } catch (e) {
    return { pushed: false, error: e?.message ?? String(e) };
  }
}

// 예전 방식(metadata의 base_menu_options 하나)으로 남아 있는 값을 정리한다.
// 새 칸(quote_prefs_v1)으로 이미 옮겨졌으므로, 실패해도 그냥 둔다(다음에 다시 시도).
let legacyCleanupTried = false;

async function cleanupLegacyMetadata() {
  if (legacyCleanupTried) return;
  legacyCleanupTried = true;
  try {
    const { data } = await supabase.auth.getSession();
    const metadata = data?.session?.user?.user_metadata;
    if (metadata?.[LEGACY_BASE_MENU_OPTIONS_META_KEY] == null) return;
    await supabase.auth.updateUser({ data: { [LEGACY_BASE_MENU_OPTIONS_META_KEY]: null } });
  } catch {
    // 정리는 다음 실행으로 미룬다.
  }
}

// 이 브라우저에서 값이 바뀔 때마다 자동으로 올리도록 연결한다.
setPrefsPushHandler(schedulePush);
