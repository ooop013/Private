// 견적 화면·관리 화면에서 쓰는 ‘기기 설정’을 한 곳에서 읽고 쓴다.
//
// 여기 담기는 값(모두 브라우저 localStorage에 있던 것):
//   세부 옵션(baseMenuOptions) · 파츠 대분류/중분류(partCategories) · 대분류 이름 목록(partMajors)
//   파츠 박스 ON/OFF(partVisibility)
//   표시 순서(quoteOrder) · 추가메뉴/추가 옵션 분류(addonGroups, addonGroupNames)
//   수량 스테퍼 설정(addonQtyPrefs) · 발급한 쿠폰(coupons)
//   등급형 가격규칙(ruleGrades: 규칙별 등급명·금액·손님 안내 메모)
//
// 폰과 PC가 서로 다른 값을 쓰던 문제를 없애려고 같은 값을 계정(user_metadata)에도 올린다.
// 어느 쪽이 최신인지 알기 위해 값마다 ‘바뀐 시각(at)’을 함께 남기고, 나중에 바뀐 쪽이 이긴다.
//
// 이 파일은 supabase를 모르는 순수 저장소·계산 계층이라 Node 단위 테스트에서도 그대로 쓴다.
// 실제 계정 업로드·다운로드는 quotePrefsRemote.js가 맡는다.

import { unpackPrefsPayload } from "./prefsCodec.js";

export const QUOTE_PREFS_META_KEY = "quote_prefs_v1";
export const LEGACY_BASE_MENU_OPTIONS_META_KEY = "base_menu_options";
export const PREF_STAMP_KEY = "room9_pref_stamps_v1";

// 계정에 올리는 값 이름 → 이 브라우저의 localStorage 키
export const PREF_KEYS = {
  baseMenuOptions: "room9_base_menu_options_v1",
  partCategories: "room9_part_category_v1",
  partMajors: "room9_part_majors_v1",
  partVisibility: "room9_part_visibility_v1",
  quoteOrder: "room9_quote_order_v1",
  addonGroups: "room9_addon_group_v1",
  addonGroupNames: "room9_addon_group_name_v1",
  addonQtyPrefs: "room9_addon_qty_enabled_v1",
  coupons: "room9_quote_coupons_v1",
  ruleGrades: "room9_rule_grades_v1",
};

export const PREF_KEY_LIST = Object.keys(PREF_KEYS);

// 값의 모양(객체/배열). 다른 모양이 들어오면 깨진 값으로 보고 버린다.
export const PREF_SHAPE = {
  baseMenuOptions: "object",
  partCategories: "object",
  partMajors: "array",
  partVisibility: "object",
  quoteOrder: "object",
  addonGroups: "object",
  addonGroupNames: "object",
  addonQtyPrefs: "object",
  coupons: "array",
  ruleGrades: "object",
};

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function shapeOk(key, data) {
  if (data == null) return false;
  const shape = PREF_SHAPE[key] ?? "object";
  return shape === "array" ? Array.isArray(data) : isPlainObject(data);
}

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// 키 순서가 달라도 같은 값으로 보도록 정렬해 문자열로 만든다.
export function stableStringify(value) {
  const seen = new WeakSet();
  const walk = (v) => {
    if (v === null || typeof v !== "object") return v;
    if (seen.has(v)) return null;
    seen.add(v);
    if (Array.isArray(v)) return v.map(walk);
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = walk(v[k]);
    return out;
  };
  try {
    return JSON.stringify(walk(value));
  } catch {
    return "";
  }
}

export function jsonEqual(a, b) {
  return stableStringify(a) === stableStringify(b);
}

function parseJson(raw) {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function hasPref(key) {
  const s = storage();
  if (!s || !(key in PREF_KEYS)) return false;
  try {
    return s.getItem(PREF_KEYS[key]) != null;
  } catch {
    return false;
  }
}

// 저장된 값을 읽는다. 없거나 모양이 깨졌으면 null.
export function readPref(key) {
  const s = storage();
  if (!s || !(key in PREF_KEYS)) return null;
  try {
    const raw = s.getItem(PREF_KEYS[key]);
    if (raw == null) return null;
    const parsed = parseJson(raw);
    return shapeOk(key, parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// 값을 저장한다. 저장한 값은 ‘바뀐 시각’을 새로 찍어 계정에도 올라가게 한다(기본).
export function writePref(key, data, { mark = true } = {}) {
  const s = storage();
  if (!s || !(key in PREF_KEYS) || !shapeOk(key, data)) return false;
  try {
    s.setItem(PREF_KEYS[key], JSON.stringify(data));
    if (mark) markPrefsChanged(key);
    else emitPrefsChanged([key]);
    return true;
  } catch {
    return false;
  }
}

export function removePref(key) {
  const s = storage();
  if (!s || !(key in PREF_KEYS)) return false;
  try {
    s.removeItem(PREF_KEYS[key]);
    return true;
  } catch {
    return false;
  }
}

// ── 바뀐 시각(기기별로만 쓰는 값) ──────────────────────────────
export function readStamps() {
  const s = storage();
  if (!s) return {};
  try {
    const parsed = parseJson(s.getItem(PREF_STAMP_KEY));
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStamps(stamps) {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(PREF_STAMP_KEY, JSON.stringify(stamps));
    return true;
  } catch {
    return false;
  }
}

export function getStamp(key, stamps = readStamps()) {
  const at = Math.round(Number(stamps[key]) || 0);
  return at > 0 ? at : 0;
}

export function setStamp(key, at) {
  if (!(key in PREF_KEYS)) return false;
  const stamps = readStamps();
  const next = Math.round(Number(at) || 0);
  if (next <= 0) delete stamps[key];
  else stamps[key] = next;
  return writeStamps(stamps);
}

// ── 화면 다시 그리기 알림 ─────────────────────────────────────
const listeners = new Set();

export function subscribePrefs(listener) {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitPrefsChanged(keys) {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const fn of [...listeners]) {
    try {
      fn(list);
    } catch {
      // 화면 하나가 실패해도 나머지 알림은 그대로 보낸다.
    }
  }
}

// ── 계정 업로드 예약 ─────────────────────────────────────────
const pushHandlers = new Set();

export function setPrefsPushHandler(handler) {
  if (typeof handler !== "function") return () => {};
  pushHandlers.add(handler);
  return () => pushHandlers.delete(handler);
}

// 이 브라우저에서 값이 바뀌었다: 시각을 찍고, 화면을 다시 그리고, 계정 업로드를 예약한다.
export function markPrefsChanged(keys) {
  const list = (Array.isArray(keys) ? keys : [keys]).filter((k) => k in PREF_KEYS);
  if (!list.length) return false;
  const now = Date.now();
  const stamps = readStamps();
  for (const key of list) stamps[key] = now;
  writeStamps(stamps);
  emitPrefsChanged(list);
  for (const fn of [...pushHandlers]) {
    try {
      fn(list);
    } catch {
      // 업로드는 다음 기회에 다시 시도한다.
    }
  }
  return true;
}

// ── 이 기기의 값 / 계정의 값 ──────────────────────────────────
// { [key]: { exists, data, at } }
export function snapshotLocal() {
  const stamps = readStamps();
  const out = {};
  for (const key of PREF_KEY_LIST) {
    const exists = hasPref(key);
    out[key] = {
      exists,
      data: exists ? readPref(key) : null,
      at: getStamp(key, stamps),
    };
  }
  return out;
}

// 계정 metadata에서 값들을 꺼낸다. 예전 방식(base_menu_options 하나만 올리던 때)도 읽는다.
// → { [key]: { at, data } }
export function readRemoteKeys(metadata) {
  const out = {};
  // 예전 그대로 올라온 값과 압축해서 올린 값(v2)을 모두 읽는다.
  const payload = unpackPrefsPayload(isPlainObject(metadata) ? metadata[QUOTE_PREFS_META_KEY] : null);
  const keys = isPlainObject(payload) && isPlainObject(payload.keys) ? payload.keys : null;
  if (keys) {
    for (const [key, entry] of Object.entries(keys)) {
      if (!(key in PREF_KEYS) || !isPlainObject(entry) || !shapeOk(key, entry.data)) continue;
      out[key] = { at: Math.max(0, Math.round(Number(entry.at) || 0)), data: entry.data };
    }
  }
  const legacy = isPlainObject(metadata) ? metadata[LEGACY_BASE_MENU_OPTIONS_META_KEY] : null;
  if (!out.baseMenuOptions && isPlainObject(legacy) && Object.keys(legacy).length > 0) {
    out.baseMenuOptions = { at: 0, data: legacy };
  }
  return out;
}

// 같은 시각으로 찍힌 두 값을 합칠 때 쓴다(예전에 시각 없이 올라온 값과 이 기기 값).
// 세부 옵션은 메뉴 이름별로 합치고 계정 쪽을 따른다. 나머지는 계정 쪽을 따른다.
export function mergePrefData(key, local, remote) {
  if (!shapeOk(key, remote)) return local;
  if (!shapeOk(key, local)) return remote;
  if (key === "baseMenuOptions") {
    const merged = {};
    for (const [name, rows] of Object.entries(local)) {
      if (Array.isArray(rows)) merged[String(name).trim()] = rows;
    }
    for (const [name, rows] of Object.entries(remote)) {
      if (Array.isArray(rows)) merged[String(name).trim()] = rows;
    }
    return merged;
  }
  return remote;
}

// ── 강제 올리기 / 강제 내려받기 ─────────────────────────────
// 자동 맞추기(diffPrefs)가 시각 때문에 밀려나는 경우에도, 사용자가 직접 고른 쪽을
// 확정할 수 있게 하는 계산. 실제 저장·업로드는 quotePrefsRemote.js가 한다.

// 이 기기 → 계정: 이 기기에 있는 모든 값을 계정 값보다 확실히 새 시각으로 만든다.
// (PC 웹에서 이미 고쳐 둔 값을 계정 기준으로 확정할 때 쓴다. at = 0으로 남아 있던
//  예전 값도 이때 확실히 앞서므로 폰이 예전 값을 다시 올려도 밀리지 않는다.)
export function buildForcePushPlan(local, remote = {}, now = Date.now()) {
  const items = [];
  for (const key of PREF_KEY_LIST) {
    const l = local?.[key];
    if (!l || !l.exists) continue;
    if (!shapeOk(key, l.data)) continue;
    const remoteAt = Math.max(0, Math.round(Number(remote?.[key]?.at) || 0));
    items.push({ key, data: l.data, at: Math.max(remoteAt + 1000, Math.round(Number(now) || 0)) });
  }
  return items;
}

// 계정 → 이 기기: 계정에 있는 모든 값을 그대로 내려받을 값 목록으로 만든다.
// 계정에 없는 값은 이 기기 값을 그대로 둔다(지우지 않는다).
export function buildForcePullPlan(remote = {}) {
  const items = [];
  for (const key of PREF_KEY_LIST) {
    const r = remote?.[key];
    if (!r || !shapeOk(key, r.data)) continue;
    items.push({ key, data: r.data, at: Math.max(0, Math.round(Number(r.at) || 0)) });
  }
  return items;
}

// 이 기기 값과 계정 값을 맞추는 계산. 실제 저장은 부르는 쪽(quotePrefsRemote)이 한다.
//   apply : 계정 → 이 기기로 가져올 값  [{ key, data, at }]
//   push  : 이 기기 → 계정으로 올릴 값    [{ key, data, at }]
export function diffPrefs(local, remote, now = Date.now()) {
  const apply = [];
  const push = [];
  for (const key of PREF_KEY_LIST) {
    const l = local?.[key] ?? { exists: false, data: null, at: 0 };
    const r = remote?.[key] ?? null;

    if (!l.exists && !r) continue;
    if (r && !l.exists) {
      apply.push({ key, data: r.data, at: Math.max(0, Math.round(Number(r.at) || 0)) });
      continue;
    }
    if (l.exists && !r) {
      push.push({ key, data: l.data, at: now });
      continue;
    }

    const ls = Math.max(0, Math.round(Number(l.at) || 0));
    const rs = Math.max(0, Math.round(Number(r.at) || 0));
    // 값이 이미 같으면 시각만 다르더라도 올리고 받을 필요가 없다.
    if (jsonEqual(l.data, r.data)) continue;

    if (ls > rs) push.push({ key, data: l.data, at: now });
    else if (rs > ls) apply.push({ key, data: r.data, at: rs });
    else {
      // 시각이 같다(예전 값). 세부 옵션처럼 합칠 수 있는 값은 합쳐 양쪽을 살린다.
      const merged = mergePrefData(key, l.data, r.data);
      if (!jsonEqual(merged, r.data)) push.push({ key, data: merged, at: now });
      if (!jsonEqual(merged, l.data)) apply.push({ key, data: merged, at: now });
    }
  }
  return { apply, push };
}
