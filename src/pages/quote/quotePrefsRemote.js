// 견적·가격표의 기기 설정(세부 옵션·파츠 분류·순서·쿠폰 등)을 계정(Supabase user metadata)에
// 올리고 내려받는다. 폰에서 열어도 PC에서 고친 값이 그대로 뜨게 하는 것이 목적이다.
//
// 값마다 ‘바뀐 시각’을 함께 저장하므로(quotePrefs.js), 나중에 바뀐 쪽이 이긴다.
//   · 앱/화면을 열 때       → syncQuotePrefs()  : 계정 값이 더 새로우면 이 브라우저에 반영
//   · 이 브라우저에서 수정  → markPrefsChanged() : 잠깐 모았다가 push (아래 handler)
//   · 저장·순서 변경 직후   → flushQuotePrefs()  : 기다리지 않고 바로 올린다
//   · 사용자가 직접 고를 때 → forcePushAllQuotePrefs() / forcePullAllQuotePrefs()
//
// 올리기·내려받기가 실패하면 조용히 넘기지 않고 상태(동기화 실패: …)로 남긴다.
// 화면 위 상태 줄(SyncBar.jsx)이 subscribeSyncStatus로 그 상태를 보여 준다.
//
// DB 스키마는 건드리지 않는다. localStorage는 계속 1차 저장소(오프라인·즉시 읽기)다.

import { supabase } from "../../lib/supabase";
import { packPrefsPayload } from "./prefsCodec.js";
import {
  QUOTE_PREFS_META_KEY,
  LEGACY_BASE_MENU_OPTIONS_META_KEY,
  buildForcePullPlan,
  buildForcePushPlan,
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
  // 그대로 올리면 계정 토큰이 커져 사진 업로드가 막힌다(아래 packPrefsPayload 주석 참고).
  return packPrefsPayload({ v: 1, at: Date.now(), keys });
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

function errorText(e) {
  const msg = typeof e === "string" ? e : e?.message ?? "";
  return String(msg).trim() || "알 수 없는 오류";
}

// ── 동기화 상태 ─────────────────────────────────────────────
// status: 'idle' | 'syncing' | 'ok' | 'error'
let syncStatus = {
  status: "idle",
  lastSyncedAt: 0,
  lastPushedAt: 0,
  errorMessage: "",
};
const statusListeners = new Set();

export function getSyncStatus() {
  return syncStatus;
}

export function subscribeSyncStatus(listener) {
  if (typeof listener !== "function") return () => {};
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

function setSyncStatus(patch) {
  const next = { ...syncStatus, ...patch };
  if (
    next.status === syncStatus.status &&
    next.lastSyncedAt === syncStatus.lastSyncedAt &&
    next.lastPushedAt === syncStatus.lastPushedAt &&
    next.errorMessage === syncStatus.errorMessage
  ) {
    return syncStatus;
  }
  syncStatus = next;
  for (const fn of [...statusListeners]) {
    try {
      fn(syncStatus);
    } catch {
      // 화면 하나가 실패해도 나머지 알림은 그대로 보낸다.
    }
  }
  return syncStatus;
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
    .catch((e) => {
      setSyncStatus({ status: "error", errorMessage: errorText(e) });
      return { synced: false, changed: false, pushed: false, error: errorText(e) };
    })
    .finally(() => {
      syncInflight = null;
    });
  return syncInflight;
}

// 예전에는 설정을 압축하지 않고 그대로 올려 토큰이 17KB까지 커졌고,
// 그 토큰으로는 Storage 사진 업로드가 400으로 막혔다. 값은 그대로 두고 포장만 바꾼다.
async function compressLegacyPayload(user) {
  const raw = user?.user_metadata?.[QUOTE_PREFS_META_KEY];
  if (!raw || typeof raw !== "object" || typeof raw.z === "string") return false;
  const keys = readRemoteKeys(user.user_metadata);
  if (!Object.keys(keys).length) return false;
  try {
    const { error } = await supabase.auth.updateUser({
      data: { [QUOTE_PREFS_META_KEY]: payloadOf(buildKeys(keys, [])) },
    });
    if (!error) {
      user.user_metadata = {
        ...user.user_metadata,
        [QUOTE_PREFS_META_KEY]: payloadOf(buildKeys(keys, [])),
      };
      return true;
    }
  } catch {
    // 다음 동기화 때 다시 시도한다.
  }
  return false;
}

async function runSync() {
  const user = await freshUser();
  // 로그인 전이면 맞출 계정이 없다. 오류가 아니라 ‘대기’로 둔다.
  if (!user) return { synced: false, changed: false, pushed: false };

  setSyncStatus({ status: "syncing" });

  await compressLegacyPayload(user);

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
  let pushError = null;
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
      pushError = error?.message ?? null;
    } catch (e) {
      pushed = false;
      pushError = errorText(e);
    }
    if (pushed) cleanupLegacyMetadata();
  }

  const at = Date.now();
  if (pushError) {
    // 실패를 조용히 삼키지 않는다. 화면 상태 줄에 남겨 사용자가 알 수 있게 한다.
    setSyncStatus({ status: "error", errorMessage: `업로드 실패: ${pushError}` });
  } else {
    setSyncStatus({
      status: "ok",
      lastSyncedAt: at,
      lastPushedAt: pushed ? at : syncStatus.lastPushedAt,
      errorMessage: "",
    });
  }

  return {
    synced: true,
    changed: changedKeys.length > 0,
    changedKeys,
    pushed,
    error: pushError,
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
// 디바운스(500ms)를 기다리지 않으므로, 저장하고 바로 다른 화면으로 넘어가도 빠지지 않는다.
export function flushQuotePrefs() {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (pushing) {
    // 이미 올리는 중이면, 그것이 끝난 뒤 이번에 새로 쌓인 값까지 한 번 더 올린다.
    return pushing.then((first) => {
      if (pendingKeys.size === 0) return first;
      return flushQuotePrefs().then((second) => ({
        ...second,
        pushed: Boolean(first?.pushed || second?.pushed),
        error: second?.error ?? first?.error ?? null,
      }));
    });
  }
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
    .catch((e) => {
      for (const key of keys) pendingKeys.add(key);
      setSyncStatus({ status: "error", errorMessage: errorText(e) });
      return { pushed: false, error: errorText(e) };
    })
    .finally(() => {
      pushing = null;
    });
  return pushing;
}

async function runPush(keys) {
  setSyncStatus({ status: "syncing" });
  const user = await freshUser();
  if (!user) {
    // 로그인 전이거나 네트워크가 없다. 다음 변경·화면 진입 때 다시 시도한다.
    for (const key of keys) pendingKeys.add(key);
    setSyncStatus({ status: "idle" });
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
  if (!pushes.length) {
    setSyncStatus({ status: "ok", lastSyncedAt: Date.now(), errorMessage: "" });
    return { pushed: false };
  }

  const keysPayload = buildKeys(remoteKeys, pushes);
  const data = { [QUOTE_PREFS_META_KEY]: payloadOf(keysPayload) };
  try {
    const { error } = await supabase.auth.updateUser({ data });
    if (!error) cleanupLegacyMetadata();
    if (error) {
      for (const key of keys) pendingKeys.add(key);
      setSyncStatus({ status: "error", errorMessage: `업로드 실패: ${error.message}` });
    } else {
      const at = Date.now();
      setSyncStatus({ status: "ok", lastSyncedAt: at, lastPushedAt: at, errorMessage: "" });
    }
    return { pushed: !error, error: error?.message ?? null, keys: pushes.map((p) => p.key) };
  } catch (e) {
    for (const key of keys) pendingKeys.add(key);
    setSyncStatus({ status: "error", errorMessage: `업로드 실패: ${errorText(e)}` });
    return { pushed: false, error: errorText(e) };
  }
}

// ── 강제 올리기 / 강제 내려받기 ─────────────────────────────
// 사용자가 ‘이 기기 → 계정 올리기’나 ‘계정 → 불러오기’를 직접 눌렀을 때.
// 자동 맞추기와 달리 시각 비교로 밀리지 않고, 지금 고른 쪽을 그대로 확정한다.

// 이 기기(예: PC 웹)에 저장된 모든 설정을 계정에 확실히 덮어쓴다.
export async function forcePushAllQuotePrefs() {
  const local = snapshotLocal();
  const hasAny = Object.values(local).some((entry) => entry?.exists);
  if (!hasAny) {
    return {
      ok: false,
      pushed: false,
      count: 0,
      error: "이 기기에 올릴 견적 설정이 없습니다. 먼저 파츠 분류·세부 옵션을 저장해 주세요.",
    };
  }

  setSyncStatus({ status: "syncing" });
  // 진행 중이던 자동 업로드가 있으면 먼저 끝낸다(같은 값이 두 번 올라가지 않게).
  if (pushing) await pushing.catch(() => {});
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  pendingKeys.clear();

  const user = await freshUser();
  if (!user) {
    const error = "로그인이 필요합니다.";
    setSyncStatus({ status: "error", errorMessage: error });
    return { ok: false, pushed: false, count: 0, error };
  }

  const remoteKeys = readRemoteKeys(user.user_metadata);
  const plan = buildForcePushPlan(local, remoteKeys, Date.now());
  if (!plan.length) {
    return { ok: false, pushed: false, count: 0, error: "올릴 견적 설정이 없습니다." };
  }

  // 이 기기의 시각도 함께 올려, 다음 자동 맞추기에서 계정 값에 밀리지 않게 한다.
  for (const item of plan) setStamp(item.key, item.at);
  const keys = buildKeys(remoteKeys, plan);
  try {
    const { error } = await supabase.auth.updateUser({
      data: { [QUOTE_PREFS_META_KEY]: payloadOf(keys) },
    });
    if (error) {
      setSyncStatus({ status: "error", errorMessage: `업로드 실패: ${error.message}` });
      return { ok: false, pushed: false, count: 0, error: error.message };
    }
    cleanupLegacyMetadata();
    const at = Date.now();
    setSyncStatus({ status: "ok", lastSyncedAt: at, lastPushedAt: at, errorMessage: "" });
    return {
      ok: true,
      pushed: true,
      count: plan.length,
      keys: plan.map((item) => item.key),
      at,
    };
  } catch (e) {
    const error = errorText(e);
    setSyncStatus({ status: "error", errorMessage: `업로드 실패: ${error}` });
    return { ok: false, pushed: false, count: 0, error };
  }
}

// 계정에 저장된 모든 설정을 이 기기(예: 모바일)에 무조건 내려받아 화면을 바로 갱신한다.
export async function forcePullAllQuotePrefs() {
  setSyncStatus({ status: "syncing" });
  // 진행 중이던 자동 업로드를 먼저 끝낸다(아래에서 이 기기 값을 덮어쓰므로).
  if (pushing) await pushing.catch(() => {});
  if (syncInflight) await syncInflight.catch(() => {});
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  pendingKeys.clear();

  const user = await freshUser();
  if (!user) {
    const error = "로그인이 필요합니다.";
    setSyncStatus({ status: "error", errorMessage: error });
    return { ok: false, pulled: false, count: 0, error };
  }

  const remoteKeys = readRemoteKeys(user.user_metadata);
  const plan = buildForcePullPlan(remoteKeys);
  if (!plan.length) {
    const error = "계정에 저장된 견적 설정이 아직 없습니다. PC 웹에서 ‘이 기기 → 계정 올리기’를 먼저 눌러 주세요.";
    setSyncStatus({ status: "ok", lastSyncedAt: Date.now(), errorMessage: "" });
    return { ok: false, pulled: false, count: 0, error };
  }

  const changedKeys = [];
  for (const item of plan) {
    // 계정 값을 그대로 쓰고, 시각도 계정 값을 따른다(내려받은 값을 다시 올리지 않게).
    if (writePref(item.key, item.data, { mark: false })) changedKeys.push(item.key);
    setStamp(item.key, item.at);
  }
  // 저장된 값이 같은 키라도 화면이 다시 그려지도록 한 번 더 알린다.
  emitPrefsChanged(plan.map((item) => item.key));

  const at = Date.now();
  setSyncStatus({ status: "ok", lastSyncedAt: at, errorMessage: "" });
  return { ok: true, pulled: true, count: plan.length, changed: changedKeys.length, keys: changedKeys, at };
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
