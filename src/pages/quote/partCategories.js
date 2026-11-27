// 파츠(parts)의 대분류 · 중분류를 정한다.
// DB 스키마(parts 테이블)를 건드리지 않고, 이 브라우저의 localStorage
// `room9_part_category_v1`에 { [partId]: { major, minor } } 로 남긴다.
//
// 저장값이 없는 예전 파츠는 이름으로 스마트하게 기본 분류한다.
//   대분류 스톤        → 스톤·진주 / 스와 / 볼참
//   대분류 스티커      → 스티커
//   대분류 메탈·참     → 메탈참 / 리본 / 캐릭터
//   대분류 스탬핑·크롬 → 스탬핑 / 크롬
//   대분류 개당 아트   → 컬러·프렌치 / 텍스처 / 드로잉
//
// 대분류 순서는 관리 화면에서 꾹 눌러 끌어 바꾸고, 기존 순서 저장소
// (`room9_quote_order_v1`)의 `partMajors` 칸에 그대로 남긴다.

import { QUOTE_ORDER_KEY, applyOrder } from "./quoteOrder.js";

export const PART_CATEGORY_KEY = "room9_part_category_v1";
export const PART_MAJOR_ORDER_CATEGORY = "partMajors";

export const DEFAULT_MAJOR_ORDER = ["스톤", "스티커", "메탈·참", "스탬핑·크롬", "개당 아트"];
export const FALLBACK_MAJOR = "기타";
export const FALLBACK_MINOR = "기타";

// 위에서부터 먼저 맞는 규칙을 쓴다. (예: '리본 드로잉'은 리본이 아니라 드로잉,
// '캐릭터 엠보'는 캐릭터가 아니라 엠보, '캐릭터/레터링'은 개당 아트 드로잉)
const NAME_RULES = [
  { re: /볼참/, major: "스톤", minor: "볼참" },
  { re: /스와/, major: "스톤", minor: "스와" },
  { re: /스톤|진주/, major: "스톤", minor: "스톤·진주" },
  { re: /스티커/, major: "스티커", minor: "스티커" },
  { re: /스탬핑/, major: "스탬핑·크롬", minor: "스탬핑" },
  { re: /크롬/, major: "스탬핑·크롬", minor: "크롬" },
  { re: /메탈참|메탈/, major: "메탈·참", minor: "메탈참" },
  { re: /리본\s*드로잉/, major: "개당 아트", minor: "드로잉" },
  { re: /리본/, major: "메탈·참", minor: "리본" },
  { re: /엠보/, major: "개당 아트", minor: "텍스처" },
  { re: /마블|체크|호피|트위드|잉크/, major: "개당 아트", minor: "텍스처" },
  { re: /씬프렌치|베이직\s*프렌치|프렌치|그라|치크|파우더|필름|우루우루/, major: "개당 아트", minor: "컬러·프렌치" },
  { re: /캐릭터\s*파츠/, major: "메탈·참", minor: "캐릭터" },
  { re: /도트|라인|플라워|하트|별|캐릭터|레터링|<3|sst/i, major: "개당 아트", minor: "드로잉" },
];

// 저장된 분류가 없을 때 이름으로 정하는 기본 분류
export function defaultPartCategory(name) {
  const n = String(name ?? "");
  for (const rule of NAME_RULES) {
    if (rule.re.test(n)) return { major: rule.major, minor: rule.minor };
  }
  return { major: FALLBACK_MAJOR, minor: FALLBACK_MINOR };
}

function readStore() {
  try {
    const raw = localStorage.getItem(PART_CATEGORY_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object") continue;
      const major = String(value.major ?? "").trim();
      const minor = String(value.minor ?? "").trim();
      if (!major) continue;
      out[id] = { major, minor: minor || major };
    }
    return out;
  } catch {
    return {};
  }
}

function writeStore(map) {
  try {
    localStorage.setItem(PART_CATEGORY_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function readPartCategories() {
  return readStore();
}

// 파츠(행 또는 id)의 분류. 저장값 → 이름 기반 기본값 순으로 본다.
export function getPartCategory(part) {
  const id = part != null && typeof part === "object" ? part.id : part;
  const name = part != null && typeof part === "object" ? part.name : "";
  if (id != null) {
    const saved = readStore()[String(id)];
    if (saved) return saved;
  }
  return defaultPartCategory(name);
}

export function setPartCategory(id, major, minor) {
  const m = String(major ?? "").trim();
  if (id == null || !m) return false;
  const map = readStore();
  map[String(id)] = { major: m, minor: String(minor ?? "").trim() || m };
  return writeStore(map);
}

export function clearPartCategory(id) {
  if (id == null) return true;
  const map = readStore();
  if (!(String(id) in map)) return true;
  delete map[String(id)];
  return writeStore(map);
}

// 화면에 보여줄 대분류 순서. 기본 순서를 먼저 따르고, 관리 화면에서
// 꾹 눌러 바꾼 순서가 저장돼 있으면 그것을 먼저 쓴다.
export function orderMajors(majors) {
  const list = [...new Set((majors ?? []).filter(Boolean).map(String))];
  const rank = (m) => {
    const i = DEFAULT_MAJOR_ORDER.indexOf(m);
    return i < 0 ? DEFAULT_MAJOR_ORDER.length : i;
  };
  const base = list
    .map((m, i) => ({ m, i }))
    .sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i)
    .map((x) => x.m);
  if (base.length === 0) return base;
  return applyOrder(base.map((m) => ({ id: m })), PART_MAJOR_ORDER_CATEGORY).map((x) => x.id);
}

// 대분류 이름을 한 번에 바꾼다. 그 대분류에 속한 파츠들의 major만 새 이름으로 바꾸고
// 중분류(minor)는 그대로 둔다. 순서 배열(partMajors)에서도 같은 자리에 새 이름을 넣는다.
// 저장값 없이 이름으로 분류되던 파츠도 이때 새 이름으로 저장해, 이후에도 같은 분류로 남는다.
export function renamePartMajor(oldMajor, newMajor, parts = []) {
  const from = String(oldMajor ?? "").trim();
  const to = String(newMajor ?? "").trim();
  if (!from || !to || from === to) return false;

  const members = (parts ?? [])
    .filter((p) => p != null)
    .filter((p) => getPartCategory(p).major === from);

  const map = readStore();
  let changed = false;
  for (const [id, value] of Object.entries(map)) {
    if (value.major !== from) continue;
    map[id] = { ...value, major: to };
    changed = true;
  }
  for (const p of members) {
    const id = typeof p === "object" ? p.id : p;
    if (id == null) continue;
    const key = String(id);
    const minor = map[key]?.minor ?? getPartCategory(p).minor;
    map[key] = { major: to, minor };
    changed = true;
  }
  if (changed) writeStore(map);

  const orderChanged = renameMajorInOrder(from, to);
  return changed || orderChanged;
}

// 저장된 대분류 순서에서 이름만 바꿔 같은 자리를 지킨다.
function renameMajorInOrder(oldMajor, newMajor) {
  try {
    const raw = localStorage.getItem(QUOTE_ORDER_KEY);
    const store = raw ? JSON.parse(raw) : null;
    if (!store || typeof store !== "object" || Array.isArray(store)) return false;
    const order = store[PART_MAJOR_ORDER_CATEGORY];
    if (!Array.isArray(order)) return false;
    let changed = false;
    const next = order.map((m) => {
      if (String(m) !== oldMajor) return m;
      changed = true;
      return newMajor;
    });
    if (!changed) return false;
    const unique = [...new Set(next.map(String))];
    store[PART_MAJOR_ORDER_CATEGORY] = unique;
    localStorage.setItem(QUOTE_ORDER_KEY, JSON.stringify(store));
    return true;
  } catch {
    // 순서 저장소를 읽지 못해도 분류 이름 변경은 그대로 둔다.
    return false;
  }
}

// 파츠 배열을 대분류 → 중분류로 묶는다. 파츠 순서(견적 순서)는 그대로 지킨다.
// [{ major, count, minors: [{ minor, parts: [...] }] }]
export function groupParts(parts) {
  const list = parts ?? [];
  const buckets = new Map(); // major -> Map(minor -> parts[])
  for (const p of list) {
    const { major, minor } = getPartCategory(p);
    if (!buckets.has(major)) buckets.set(major, new Map());
    const minors = buckets.get(major);
    if (!minors.has(minor)) minors.set(minor, []);
    minors.get(minor).push(p);
  }
  const majors = orderMajors([...buckets.keys()]);
  return majors.map((major) => {
    const minors = buckets.get(major) ?? new Map();
    const groups = [...minors.entries()].map(([minor, ps]) => ({ minor, parts: ps }));
    return {
      major,
      count: groups.reduce((a, g) => a + g.parts.length, 0),
      minors: groups,
    };
  });
}

// 관리 화면 선택지: 지금 쓰인 대분류와 그 중분류 목록
export function collectCategories(parts) {
  const list = parts ?? [];
  const map = new Map();
  for (const p of list) {
    const { major, minor } = getPartCategory(p);
    if (!map.has(major)) map.set(major, new Set());
    map.get(major).add(minor);
  }
  return orderMajors([...map.keys()]).map((major) => ({
    major,
    minors: [...(map.get(major) ?? [])],
  }));
}

// 대분류 칩을 꾹 눌러 끌어 순서를 바꿀 때 (id = 대분류 이름)
export function currentMajorIds(parts) {
  return collectCategories(parts).map((c) => c.major);
}
