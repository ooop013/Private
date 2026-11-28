// 기본메뉴 세부 옵션 저장소.
//
// DB(base_menus)에는 세부 옵션 컬럼이 없고, 스키마를 바꾸지 않는 것이 원칙이라
// 이 브라우저의 localStorage에 메뉴 이름을 키로 저장한다.
// 프리셋 기본값(그라데이션·자석젤) 위에 저장된 값을 덮어쓰는 방식으로 병합한다.
// 저장된 항목이 있으면 그 목록을 그대로 쓰기 때문에, 지운 옵션이 다시 살아나지 않는다.

import { markPrefsChanged } from "./quotePrefs.js";

export const BASE_MENU_OPTIONS_KEY = "room9_base_menu_options_v1";
// 계정(Supabase user metadata)에 같은 목록을 올려 두는 칸 이름.
// 폰·웹 어느 브라우저에서 열어도 같은 세부 옵션이 뜨도록 쓴다.
export const BASE_MENU_OPTIONS_META_KEY = "base_menu_options";

const PRESET_OPTIONS = [
  {
    match: (name) => name.includes("그라데이션"),
    options: [
      { id: "grad-light", label: "연하게", price: 0 },
      { id: "grad-normal", label: "보통", price: 0 },
      { id: "grad-dark", label: "진하게", price: 0 },
      { id: "grad-consult", label: "상담", price: 0 },
    ],
  },
  {
    match: (name) => name.includes("자석"),
    options: [{ id: "mag-cover", label: "손톱 가려주세요", price: 0 }],
  },
];

function readStore() {
  try {
    const raw = localStorage.getItem(BASE_MENU_OPTIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  try {
    localStorage.setItem(BASE_MENU_OPTIONS_KEY, JSON.stringify(store));
    // 바뀐 시각을 찍어 계정으로도 올라가게 한다(폰·웹 공통).
    markPrefsChanged("baseMenuOptions");
    return true;
  } catch {
    return false;
  }
}

// 금액 입력값을 숫자로 바꾼다. 마이너스(-, −) 금액도 그대로 받는다.
// 쉼표·공백이 섞여도 읽고, 읽을 수 없는 값은 0원으로 둔다.
export function parsePrice(value) {
  const raw = String(value ?? "")
    .trim()
    .replace(/[,\s]/g, "")
    .replace(/[−–—]/g, "-");
  if (!raw || raw === "-") return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function normalizeOption(option) {
  return {
    id: String(option.id ?? crypto.randomUUID()),
    label: String(option.label ?? "").trim(),
    price: parsePrice(option.price),
  };
}

export function presetOptionsFor(menuName) {
  const name = String(menuName ?? "");
  const preset = PRESET_OPTIONS.find((p) => p.match(name));
  return preset ? preset.options.map((o) => ({ ...o })) : [];
}

// 메뉴 이름 기준으로 저장된 옵션 → 없으면 프리셋 기본값
// 저장할 때는 이름을 trim해 쓰므로 읽을 때도 같게 맞춘다.
export function getBaseMenuOptions(menuName) {
  const name = String(menuName ?? "").trim();
  const store = readStore();
  if (Array.isArray(store[name])) {
    return store[name].map(normalizeOption).filter((o) => o.label);
  }
  return presetOptionsFor(name);
}

// 읽기/쓰기 통로: 계정 동기화(baseMenuOptionsRemote.js)에서도 같은 저장소를 쓴다.
export function readOptionsStore() {
  return readStore();
}

export function replaceOptionsStore(store) {
  const safe = store && typeof store === "object" && !Array.isArray(store) ? store : {};
  const cleaned = {};
  for (const [name, rows] of Object.entries(safe)) {
    if (Array.isArray(rows)) cleaned[String(name).trim()] = rows.map(normalizeOption).filter((o) => o.label);
  }
  return writeStore(cleaned);
}

// 두 저장소를 합친다. 같은 메뉴 이름이면 remote(계정) 쪽을 따른다.
export function mergeOptionStores(local, remote) {
  const a = local && typeof local === "object" && !Array.isArray(local) ? local : {};
  const b = remote && typeof remote === "object" && !Array.isArray(remote) ? remote : {};
  const merged = {};
  for (const [name, rows] of Object.entries(a)) {
    if (Array.isArray(rows)) merged[String(name).trim()] = rows;
  }
  for (const [name, rows] of Object.entries(b)) {
    if (Array.isArray(rows)) merged[String(name).trim()] = rows;
  }
  return merged;
}

// 빈 목록도 그대로 저장한다(옵션을 모두 지운 상태를 기억하기 위해).
export function saveBaseMenuOptions(menuName, options) {
  const name = String(menuName ?? "").trim();
  if (!name) return false;
  const store = readStore();
  store[name] = (options ?? []).map(normalizeOption).filter((o) => o.label);
  return writeStore(store);
}

// 기본메뉴 이름을 바꿀 때 저장된 옵션도 새 이름으로 옮긴다.
export function renameBaseMenuOptions(oldName, newName) {
  const from = String(oldName ?? "").trim();
  const to = String(newName ?? "").trim();
  if (!from || !to || from === to) return false;
  const store = readStore();
  if (!Array.isArray(store[from])) return false;
  if (!Array.isArray(store[to])) store[to] = store[from];
  delete store[from];
  return writeStore(store);
}

export function newBaseMenuOption() {
  return normalizeOption({ id: crypto.randomUUID(), label: "", price: 0 });
}
