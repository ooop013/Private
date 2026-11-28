// 관리 화면에서 바꾼 표시 순서를 저장한다.
// sort_order 컬럼이 없는 DB를 건드리지 않도록 localStorage에 카테고리별 ID 배열로 둔다.
// 견적 작성 화면도 같은 함수로 정렬해, 관리 화면 순서가 그대로 반영된다.

import { markPrefsChanged } from "./quotePrefs.js";

export const QUOTE_ORDER_KEY = "room9_quote_order_v1";

export const ORDER_CATEGORIES = ["base", "addon", "care", "parts", "discounts", "partMajors"];

function readStore() {
  try {
    const raw = localStorage.getItem(QUOTE_ORDER_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  try {
    localStorage.setItem(QUOTE_ORDER_KEY, JSON.stringify(store));
    // 순서도 계정에 올려 폰·웹이 같은 순서로 보이게 한다.
    markPrefsChanged("quoteOrder");
    return true;
  } catch {
    return false;
  }
}

// 저장된 순서를 먼저, 목록에 새로 생긴 항목은 원래 순서대로 뒤에 붙인다.
export function applyOrder(items, category) {
  const list = items ?? [];
  const order = readStore()[category];
  if (!Array.isArray(order) || order.length === 0) return list;
  const byId = new Map(list.map((item) => [String(item.id), item]));
  const out = [];
  for (const id of order) {
    const item = byId.get(String(id));
    if (item) {
      out.push(item);
      byId.delete(String(id));
    }
  }
  for (const item of list) {
    if (byId.has(String(item.id))) {
      out.push(item);
      byId.delete(String(item.id));
    }
  }
  return out;
}

// 이미 정렬된 목록에서 한 칸 위/아래로 옮기고 저장한다.
export function moveInOrder(items, category, id, delta) {
  const ids = (items ?? []).map((item) => String(item.id));
  const from = ids.indexOf(String(id));
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return items;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  const store = readStore();
  store[category] = ids;
  writeStore(store);
  return applyOrder(items, category);
}

export function resetOrder(category) {
  const store = readStore();
  delete store[category];
  writeStore(store);
}

// 꾹 눌러 끌어서 옮길 때: 항목을 목표 인덱스 자리로 옮기고 저장한다.
// (from → to 자리로 끼워 넣기, 나머지는 한 칸씩 밀린다)
// 화면에 보이는 순서(저장된 순서 반영본)를 기준으로 계산해, 넘겨준 목록이
// 조금 늦은 값이어도 저장된 순서와 어긋나지 않는다.
export function moveToIndex(items, category, id, toIndex) {
  const list = items ?? [];
  const ids = applyOrder(list, category).map((item) => String(item.id));
  const from = ids.indexOf(String(id));
  const target = Math.round(Number(toIndex));
  if (from < 0 || !Number.isFinite(target)) return list;
  const to = Math.max(0, Math.min(ids.length - 1, target));
  if (to === from) return list;
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  const store = readStore();
  store[category] = ids;
  writeStore(store);
  return applyOrder(list, category);
}

// 대분류로 걸러 보는 중에 끌어서 옮길 때: 보이는 목록 안의 목표 자리를
// 전체 순서의 자리로 바꿔 끼워 넣는다. 안 보이는 항목은 제자리를 지키고,
// 옮긴 항목은 보이는 목록에서 바로 앞에 오는 항목 뒤(맨 앞이면 첫 항목 앞)에 들어간다.
// toIndex는 옮긴 항목을 뺀 뒤의 보이는 목록 인덱스(resolveTargetIndex의 결과).
export function moveVisibleToIndex(items, category, id, toIndex, isVisible) {
  const list = items ?? [];
  const ordered = applyOrder(list, category);
  const ids = ordered.map((item) => String(item.id));
  const movedId = String(id);
  const visible = (item) => (typeof isVisible === "function" ? isVisible(item) : true);
  const shown = ordered.filter(visible).map((item) => String(item.id));
  const fromShown = shown.indexOf(movedId);
  const target = Math.round(Number(toIndex));
  if (fromShown < 0 || !Number.isFinite(target)) return list;

  const rest = shown.filter((x) => x !== movedId);
  const to = Math.max(0, Math.min(rest.length, target));
  if (to === fromShown) return list; // 제자리면 건드리지 않는다
  const from = ids.indexOf(movedId);
  if (from < 0) return list;
  ids.splice(from, 1);

  let at;
  if (rest.length === 0) {
    at = ids.length;
  } else if (to === 0) {
    // 보이는 목록의 맨 앞: 첫 보이는 항목 바로 앞
    const anchor = rest[0];
    at = ids.indexOf(anchor);
  } else {
    // 그 자리 바로 앞에 오는 보이는 항목 뒤
    const anchor = rest[to - 1];
    const gi = ids.indexOf(anchor);
    at = gi < 0 ? -1 : gi + 1;
  }
  if (at < 0) return list;
  ids.splice(at, 0, movedId);

  if (ids.join("\u0000") === ordered.map((item) => String(item.id)).join("\u0000")) return list;
  const store = readStore();
  store[category] = ids;
  writeStore(store);
  return applyOrder(list, category);
}
