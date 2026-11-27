// 관리 화면에서 바꾼 표시 순서를 저장한다.
// sort_order 컬럼이 없는 DB를 건드리지 않도록 localStorage에 카테고리별 ID 배열로 둔다.
// 견적 작성 화면도 같은 함수로 정렬해, 관리 화면 순서가 그대로 반영된다.

export const QUOTE_ORDER_KEY = "room9_quote_order_v1";

export const ORDER_CATEGORIES = ["base", "addon", "care", "parts", "discounts"];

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
