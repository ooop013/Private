// 순서 저장(quoteOrder.js)과 꾹 눌러 이동 계산(useLongPressSort.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/quoteOrder.test.mjs)
import assert from "node:assert/strict";

function makeLocalStorage() {
  const store = new Map();
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

globalThis.localStorage = makeLocalStorage();

const { QUOTE_ORDER_KEY, ORDER_CATEGORIES, applyOrder, moveInOrder, moveToIndex, moveVisibleToIndex, resetOrder } = await import(
  "../src/pages/quote/quoteOrder.js"
);
const { isAfterPointer, resolveTargetIndex } = await import("../src/pages/quote/useLongPressSort.js");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
}

const rows = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase() }));
const ids = (list) => list.map((x) => x.id);

test("저장 순서가 없으면 원래 순서 그대로", () => {
  resetOrder("parts");
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["a", "b", "c", "d"]);
});

test("moveInOrder: 한 칸 위/아래로 옮기고 저장한다", () => {
  resetOrder("parts");
  moveInOrder(rows, "parts", "c", -1);
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["a", "c", "b", "d"]);
  const saved = JSON.parse(globalThis.localStorage.getItem(QUOTE_ORDER_KEY));
  assert.deepEqual(saved.parts, ["a", "c", "b", "d"]);
});

test("moveToIndex: 끌어다 놓은 목표 인덱스 자리로 들어간다", () => {
  resetOrder("parts");
  // a를 d 자리(3)로 끌면 b,c,d가 한 칸씩 앞으로
  moveToIndex(rows, "parts", "a", 3);
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["b", "c", "d", "a"]);
  // 다시 d를 맨 앞(0)으로
  moveToIndex(rows, "parts", "d", 0);
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["d", "b", "c", "a"]);
});

test("moveToIndex: 범위를 벗어난 인덱스는 양끝으로 붙는다", () => {
  globalThis.localStorage.removeItem(QUOTE_ORDER_KEY);
  moveToIndex(rows, "parts", "a", 99);
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["b", "c", "d", "a"]);
  moveToIndex(rows, "parts", "a", -5);
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["a", "b", "c", "d"]);
});

test("moveToIndex: 같은 자리면 저장하지 않는다", () => {
  resetOrder("parts");
  const out = moveToIndex(rows, "parts", "b", 1);
  assert.deepEqual(ids(out), ["a", "b", "c", "d"]);
  const saved = JSON.parse(globalThis.localStorage.getItem(QUOTE_ORDER_KEY) ?? "{}");
  assert.equal(saved.parts, undefined);
});

test("새로 생긴 항목은 저장된 순서 뒤에 원래 순서대로 붙는다", () => {
  globalThis.localStorage.setItem(QUOTE_ORDER_KEY, JSON.stringify({ parts: ["c", "a"] }));
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["c", "a", "b", "d"]);
});

test("대분류 순서도 같은 저장소(partMajors)에 남는다", () => {
  assert.ok(ORDER_CATEGORIES.includes("partMajors"));
  resetOrder("partMajors");
  const majors = ["스톤", "스티커", "메탈·참"].map((m) => ({ id: m }));
  moveToIndex(majors, "partMajors", "메탈·참", 0);
  assert.deepEqual(applyOrder(majors, "partMajors").map((x) => x.id), ["메탈·참", "스톤", "스티커"]);
  resetOrder("partMajors");
});

test("resolveTargetIndex: 아래로 끌면 자기 자리를 뺀 인덱스로 들어간다", () => {
  // a(0)를 c(2)의 뒤로 → b,c 다음 자리(2)
  assert.equal(resolveTargetIndex(0, 2, true), 2);
  // a(0)를 c(2)의 앞으로 → a를 뺀 뒤라 b 다음 자리(1)
  assert.equal(resolveTargetIndex(0, 2, false), 1);
  // a(0)를 b(1)의 앞으로 → 제자리
  assert.equal(resolveTargetIndex(0, 1, false), 0);
  // d(3)를 a(0)의 앞으로
  assert.equal(resolveTargetIndex(3, 0, false), 0);
  // d(3)를 a(0)의 뒤로 → b 자리
  assert.equal(resolveTargetIndex(3, 0, true), 1);
});

// 대분류로 걸러 보는 중에 끌어서 순서를 바꾸는 경우
const mixed = [
  { id: "a", major: "스톤" },
  { id: "b", major: "스티커" },
  { id: "c", major: "스톤" },
  { id: "d", major: "메탈·참" },
  { id: "e", major: "스톤" },
];
const isStone = (x) => x.major === "스톤";

test("moveVisibleToIndex: 걸러낸 목록의 맨 앞으로 끌면 그 대분류 안에서만 맨 앞이 된다", () => {
  resetOrder("parts");
  // 보이는 순서: a, c, e → e를 맨 앞으로
  moveVisibleToIndex(mixed, "parts", "e", 0, isStone);
  assert.deepEqual(ids(applyOrder(mixed, "parts")), ["e", "a", "b", "c", "d"]);
});

test("moveVisibleToIndex: 걸러낸 목록의 맨 뒤로 끌면 그 대분류의 맨 뒤가 된다", () => {
  resetOrder("parts");
  // 보이는 순서: a, c, e → a를 맨 뒤로
  moveVisibleToIndex(mixed, "parts", "a", 2, isStone);
  assert.deepEqual(ids(applyOrder(mixed, "parts")), ["b", "c", "d", "e", "a"]);
});

test("moveVisibleToIndex: 이웃끼리 바꾸면 안 보이는 항목은 제자리를 지킨다", () => {
  resetOrder("parts");
  // a를 c 뒤로 (a: 0, c: 1 → resolveTargetIndex = 1)
  moveVisibleToIndex(mixed, "parts", "a", 1, isStone);
  assert.deepEqual(ids(applyOrder(mixed, "parts")), ["b", "c", "a", "d", "e"]);
  const shown = applyOrder(mixed, "parts").filter(isStone).map((x) => x.id);
  assert.deepEqual(shown, ["c", "a", "e"]);
});

test("moveVisibleToIndex: 저장된 순서가 전체 순서에 그대로 남는다", () => {
  resetOrder("parts");
  moveVisibleToIndex(mixed, "parts", "e", 0, isStone);
  const saved = JSON.parse(globalThis.localStorage.getItem(QUOTE_ORDER_KEY));
  assert.deepEqual(saved.parts, ["e", "a", "b", "c", "d"]);
});

test("moveVisibleToIndex: 전부 보이면 moveToIndex와 같다", () => {
  resetOrder("parts");
  moveVisibleToIndex(rows, "parts", "a", 3);
  assert.deepEqual(ids(applyOrder(rows, "parts")), ["b", "c", "d", "a"]);
});

test("moveVisibleToIndex: 같은 자리·없는 항목은 순서를 저장하지 않는다", () => {
  resetOrder("parts");
  moveVisibleToIndex(mixed, "parts", "a", 0, isStone);
  const saved = JSON.parse(globalThis.localStorage.getItem(QUOTE_ORDER_KEY) ?? "{}");
  assert.equal(saved.parts, undefined);
  moveVisibleToIndex(mixed, "parts", "없는id", 1, isStone);
  assert.equal(JSON.parse(globalThis.localStorage.getItem(QUOTE_ORDER_KEY) ?? "{}").parts, undefined);
});

const rect = { top: 0, bottom: 40, left: 0, right: 100, width: 100, height: 40 };

test("isAfterPointer: 세로 축은 가운데를 지날 때 뒤로 본다", () => {
  assert.equal(isAfterPointer(rect, 50, 10, "y"), false);
  assert.equal(isAfterPointer(rect, 50, 30, "y"), true);
});

test("isAfterPointer: 가로 축은 좌우 가운데를 지날 때 뒤로 본다", () => {
  assert.equal(isAfterPointer(rect, 10, 20, "x"), false);
  assert.equal(isAfterPointer(rect, 80, 20, "x"), true);
});

test("isAfterPointer: 그리드는 줄이 다르면 위/아래로 먼저 본다", () => {
  assert.equal(isAfterPointer(rect, 10, -5, "grid"), false);
  assert.equal(isAfterPointer(rect, 10, 60, "grid"), true);
  assert.equal(isAfterPointer(rect, 80, 20, "grid"), true);
  assert.equal(isAfterPointer(rect, 10, 20, "grid"), false);
});

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `\n      ${r.error}`}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
