// 파츠 대분류·중분류(partCategories.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/partCategories.test.mjs)
//
// 브라우저가 아닌 node에서 돌리기 위해 localStorage를 가짜로 채워 둔다.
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

const {
  PART_CATEGORY_KEY,
  PART_MAJOR_LIST_KEY,
  PART_MAJOR_ORDER_CATEGORY,
  DEFAULT_MAJOR_ORDER,
  FALLBACK_MAJOR,
  addPartMajor,
  defaultPartCategory,
  getPartCategory,
  knownMajors,
  readMajors,
  removePartMajor,
  setPartCategory,
  clearPartCategory,
  collectCategories,
  groupParts,
  orderMajors,
  renamePartMajor,
} = await import("../src/pages/quote/partCategories.js");
const { moveToIndex } = await import("../src/pages/quote/quoteOrder.js");
const { ROOM9_PRESET } = await import("../src/pages/quote/room9Preset.js");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
}

// Room9 프리셋 파츠 50개의 기본 분류 (이름 기반)
const EXPECTED = {
  "스티커 S": ["스티커", "스티커"],
  "스티커 M": ["스티커", "스티커"],
  "스톤·진주 S": ["스톤", "스톤·진주"],
  "스톤·진주 M": ["스톤", "스톤·진주"],
  "스톤·진주 L": ["스톤", "스톤·진주"],
  "스톤 풀": ["스톤", "스톤·진주"],
  "스와 S": ["스톤", "스와"],
  "스와 M": ["스톤", "스와"],
  "스와 L": ["스톤", "스와"],
  "스와 풀": ["스톤", "스와"],
  "메탈참 S": ["메탈·참", "메탈참"],
  "메탈참 M": ["메탈·참", "메탈참"],
  "메탈참 L": ["메탈·참", "메탈참"],
  "리본 파츠 S": ["메탈·참", "리본"],
  "리본 파츠 M": ["메탈·참", "리본"],
  "리본 파츠 L": ["메탈·참", "리본"],
  "캐릭터 파츠 S": ["메탈·참", "캐릭터"],
  "캐릭터 파츠 M": ["메탈·참", "캐릭터"],
  "스탬핑": ["스탬핑·크롬", "스탬핑"],
  "크롬": ["스탬핑·크롬", "크롬"],
  "씬프렌치 1손": ["개당 아트", "컬러·프렌치"],
  "그라/치크 1손": ["개당 아트", "컬러·프렌치"],
  "파우더 1손": ["개당 아트", "컬러·프렌치"],
  "베이직프렌치/필름 1손": ["개당 아트", "컬러·프렌치"],
  "우루우루 1손": ["개당 아트", "컬러·프렌치"],
  "마블/체크 B": ["개당 아트", "텍스처"],
  "마블/체크 S": ["개당 아트", "텍스처"],
  "마블/체크 P": ["개당 아트", "텍스처"],
  "호피 S": ["개당 아트", "텍스처"],
  "호피 P": ["개당 아트", "텍스처"],
  "트위드 S": ["개당 아트", "텍스처"],
  "트위드 P": ["개당 아트", "텍스처"],
  "잉크 S": ["개당 아트", "텍스처"],
  "잉크 P": ["개당 아트", "텍스처"],
  "엠보 B": ["개당 아트", "텍스처"],
  "엠보 S": ["개당 아트", "텍스처"],
  "엠보 P": ["개당 아트", "텍스처"],
  "캐릭터 엠보": ["개당 아트", "텍스처"],
  "도트": ["개당 아트", "드로잉"],
  "플라워/하트 S": ["개당 아트", "드로잉"],
  "플라워/하트 P": ["개당 아트", "드로잉"],
  "리본 드로잉 S": ["개당 아트", "드로잉"],
  "리본 드로잉 P": ["개당 아트", "드로잉"],
  "별 S": ["개당 아트", "드로잉"],
  "별 P": ["개당 아트", "드로잉"],
  "라인": ["개당 아트", "드로잉"],
  "캐릭터/레터링 B": ["개당 아트", "드로잉"],
  "캐릭터/레터링 S": ["개당 아트", "드로잉"],
  "캐릭터/레터링 P": ["개당 아트", "드로잉"],
  "<3 sst": ["개당 아트", "드로잉"],
};

test("Room9 프리셋 파츠 50개 이름이 모두 기본 분류표에 있다", () => {
  const names = ROOM9_PRESET.parts.map((p) => p.name);
  assert.equal(names.length, 50);
  for (const name of names) {
    assert.ok(EXPECTED[name], `분류표에 없는 파츠: ${name}`);
  }
});

test("프리셋 파츠가 이름 기반 기본 분류와 정확히 맞는다", () => {
  for (const part of ROOM9_PRESET.parts) {
    const got = defaultPartCategory(part.name);
    assert.deepEqual([got.major, got.minor], EXPECTED[part.name], part.name);
  }
});

test("어떤 프리셋 파츠도 기타로 떨어지지 않는다", () => {
  for (const part of ROOM9_PRESET.parts) {
    assert.notEqual(defaultPartCategory(part.name).major, FALLBACK_MAJOR, part.name);
  }
});

test("볼참은 스톤의 중분류로 간다", () => {
  assert.deepEqual(defaultPartCategory("볼참 S"), { major: "스톤", minor: "볼참" });
  assert.deepEqual(defaultPartCategory("진주 참"), { major: "스톤", minor: "스톤·진주" });
});

test("저장한 분류가 이름 기반 기본값보다 먼저 쓰인다", () => {
  const part = { id: "p1", name: "스와 M" };
  assert.deepEqual(getPartCategory(part), { major: "스톤", minor: "스와" });
  assert.equal(setPartCategory("p1", "스티커", "스티커"), true);
  assert.deepEqual(getPartCategory(part), { major: "스티커", minor: "스티커" });
});

test("localStorage 키·형식이 약속대로다", () => {
  setPartCategory("p2", "개당 아트", "드로잉");
  const saved = JSON.parse(globalThis.localStorage.getItem(PART_CATEGORY_KEY));
  assert.equal(PART_CATEGORY_KEY, "room9_part_category_v1");
  assert.deepEqual(saved.p2, { major: "개당 아트", minor: "드로잉" });
});

test("새 대분류를 직접 넣을 수 있고, 중분류가 비면 대분류 이름을 쓴다", () => {
  setPartCategory("p3", "큐빅", "  ");
  assert.deepEqual(getPartCategory({ id: "p3", name: "아무거나" }), { major: "큐빅", minor: "큐빅" });
});

test("분류를 비우면 이름 기반 기본값으로 돌아간다", () => {
  setPartCategory("p4", "기타", "기타");
  assert.deepEqual(getPartCategory({ id: "p4", name: "크롬" }), { major: "기타", minor: "기타" });
  assert.equal(clearPartCategory("p4"), true);
  assert.deepEqual(getPartCategory({ id: "p4", name: "크롬" }), { major: "스탬핑·크롬", minor: "크롬" });
});

test("대분류 기본 순서는 스톤 → 스티커 → 메탈·참 → 스탬핑·크롬 → 개당 아트", () => {
  assert.deepEqual(DEFAULT_MAJOR_ORDER, ["스톤", "스티커", "메탈·참", "스탬핑·크롬", "개당 아트"]);
  assert.deepEqual(
    orderMajors(["개당 아트", "스티커", "스톤", "모르는분류"]),
    ["스톤", "스티커", "개당 아트", "모르는분류"]
  );
});

test("대분류 순서를 저장하면 그 순서를 먼저 쓴다", () => {
  const store = { [PART_MAJOR_ORDER_CATEGORY]: ["개당 아트", "스톤", "스티커", "메탈·참", "스탬핑·크롬"] };
  globalThis.localStorage.setItem("room9_quote_order_v1", JSON.stringify(store));
  assert.deepEqual(
    orderMajors(["스톤", "스티커", "메탈·참", "스탬핑·크롬", "개당 아트"]),
    ["개당 아트", "스톤", "스티커", "메탈·참", "스탬핑·크롬"]
  );
  globalThis.localStorage.removeItem("room9_quote_order_v1");
});

test("groupParts가 대분류 → 중분류 → 파츠로 묶고 파츠 순서를 지킨다", () => {
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
  const parts = ROOM9_PRESET.parts.map((p, i) => ({ id: `id${i}`, name: p.name }));
  const groups = groupParts(parts);
  assert.deepEqual(groups.map((g) => g.major), DEFAULT_MAJOR_ORDER);
  const stone = groups.find((g) => g.major === "스톤");
  assert.deepEqual(stone.minors.map((m) => m.minor), ["스톤·진주", "스와"]);
  assert.deepEqual(stone.minors[0].parts.map((p) => p.name), ["스톤·진주 S", "스톤·진주 M", "스톤·진주 L", "스톤 풀"]);
  assert.equal(stone.count, 8);
  const art = groups.find((g) => g.major === "개당 아트");
  assert.deepEqual(art.minors.map((m) => m.minor), ["컬러·프렌치", "텍스처", "드로잉"]);
});

test("collectCategories가 대분류와 그 중분류 목록을 낸다", () => {
  globalThis.localStorage.setItem(
    PART_CATEGORY_KEY,
    JSON.stringify({ x1: { major: "스톤", minor: "볼참" } })
  );
  const cats = collectCategories([{ id: "x1", name: "볼참" }, { id: "x2", name: "크롬" }]);
  const stone = cats.find((c) => c.major === "스톤");
  assert.deepEqual(stone.minors, ["볼참"]);
  assert.ok(cats.some((c) => c.major === "스탬핑·크롬"));
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
});

test("renamePartMajor: 그 대분류 파츠 전부와 순서 배열이 같은 자리에서 바뀐다", () => {
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
  globalThis.localStorage.setItem(
    "room9_quote_order_v1",
    JSON.stringify({ [PART_MAJOR_ORDER_CATEGORY]: ["개당 아트", "스톤", "스티커", "메탈·참", "스탬핑·크롬"] })
  );
  const parts = [
    { id: "r1", name: "스와 M" },
    { id: "r2", name: "볼참 S" },
    { id: "r3", name: "크롬" },
  ];
  setPartCategory("r2", "스톤", "볼참");

  assert.equal(renamePartMajor("스톤", "스톤·큐빅", parts), true);
  // 저장값이 없던 파츠도 새 이름으로 저장된다
  assert.deepEqual(getPartCategory(parts[0]), { major: "스톤·큐빅", minor: "스와" });
  // 기존 중분류는 그대로 유지된다
  assert.deepEqual(getPartCategory(parts[1]), { major: "스톤·큐빅", minor: "볼참" });
  assert.equal(getPartCategory(parts[2]).major, "스탬핑·크롬");

  const saved = JSON.parse(globalThis.localStorage.getItem(PART_CATEGORY_KEY));
  assert.equal(saved.r1.major, "스톤·큐빅");
  assert.equal(saved.r2.minor, "볼참");

  const store = JSON.parse(globalThis.localStorage.getItem("room9_quote_order_v1"));
  assert.deepEqual(store[PART_MAJOR_ORDER_CATEGORY], [
    "개당 아트",
    "스톤·큐빅",
    "스티커",
    "메탈·참",
    "스탬핑·크롬",
  ]);
  assert.deepEqual(
    collectCategories(parts).map((c) => c.major)[0],
    "스톤·큐빅"
  );
  globalThis.localStorage.removeItem("room9_quote_order_v1");
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
});

test("renamePartMajor: 빈 이름·같은 이름·없는 분류는 바꾸지 않는다", () => {
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
  globalThis.localStorage.removeItem("room9_quote_order_v1");
  const parts = [{ id: "n1", name: "스와 S" }];
  assert.equal(renamePartMajor("스톤", "  ", parts), false);
  assert.equal(renamePartMajor("스톤", "스톤", parts), false);
  assert.equal(renamePartMajor("없는분류", "새분류", parts), false);
  assert.equal(getPartCategory(parts[0]).major, "스톤");
});

test("빈 대분류를 추가하면 목록·필터 순서·선택지에 바로 들어간다", () => {
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
  globalThis.localStorage.removeItem(PART_MAJOR_LIST_KEY);
  globalThis.localStorage.removeItem("room9_quote_order_v1");
  const parts = [{ id: "a1", name: "스와 S" }, { id: "a2", name: "크롬" }];
  assert.equal(addPartMajor("큐빅"), true);
  assert.equal(addPartMajor("  큐빅  "), false, "같은 이름은 다시 안 들어감");
  assert.equal(addPartMajor("   "), false, "빈 이름은 안 들어감");
  assert.deepEqual(readMajors(), ["큐빅"]);
  assert.equal(PART_MAJOR_LIST_KEY, "room9_part_majors_v1");
  const majors = knownMajors(parts);
  assert.ok(majors.includes("큐빅"));
  assert.deepEqual(majors.filter((m) => m !== "큐빅"), ["스톤", "스탬핑·크롬"]);
  globalThis.localStorage.removeItem(PART_MAJOR_LIST_KEY);
});

test("파츠가 없는 빈 대분류도 이름을 바꿀 수 있다", () => {
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
  globalThis.localStorage.removeItem(PART_MAJOR_LIST_KEY);
  globalThis.localStorage.removeItem("room9_quote_order_v1");
  addPartMajor("큐빅");
  assert.equal(renamePartMajor("큐빅", "큐빅스톤", []), true);
  assert.deepEqual(readMajors(), ["큐빅스톤"]);
  assert.ok(knownMajors([]).includes("큐빅스톤"));
  globalThis.localStorage.removeItem(PART_MAJOR_LIST_KEY);
});

test("removePartMajor: 파츠는 고른 대분류로 옮기고 이름은 목록·순서에서 빠진다", () => {
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
  globalThis.localStorage.removeItem(PART_MAJOR_LIST_KEY);
  globalThis.localStorage.setItem(
    "room9_quote_order_v1",
    JSON.stringify({ [PART_MAJOR_ORDER_CATEGORY]: ["스톤", "스티커", "메탈·참", "스탬핑·크롬", "개당 아트"] })
  );
  addPartMajor("스톤");
  const parts = [
    { id: "d1", name: "스와 M" },
    { id: "d2", name: "볼참 S" },
    { id: "d3", name: "크롬" },
  ];
  setPartCategory("d2", "스톤", "볼참");

  assert.equal(removePartMajor("스톤", parts, "기타"), true);
  // 파츠 자체는 지우지 않고 옮기며, 중분류는 그대로 둔다
  assert.deepEqual(getPartCategory(parts[0]), { major: "기타", minor: "스와" });
  assert.deepEqual(getPartCategory(parts[1]), { major: "기타", minor: "볼참" });
  assert.equal(getPartCategory(parts[2]).major, "스탬핑·크롬");
  // 목록·순서에서 빠진다
  assert.ok(!readMajors().includes("스톤"));
  assert.ok(!knownMajors(parts).includes("스톤"));
  assert.ok(knownMajors(parts).includes("기타"));
  const store = JSON.parse(globalThis.localStorage.getItem("room9_quote_order_v1"));
  assert.deepEqual(store[PART_MAJOR_ORDER_CATEGORY], ["스티커", "메탈·참", "스탬핑·크롬", "개당 아트"]);
  assert.equal(removePartMajor("기타", parts, "기타"), false);
  globalThis.localStorage.removeItem("room9_quote_order_v1");
  globalThis.localStorage.removeItem(PART_MAJOR_LIST_KEY);
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
});

test("견적 화면(groupParts)도 저장한 대분류 순서를 그대로 따른다", () => {
  globalThis.localStorage.removeItem(PART_CATEGORY_KEY);
  globalThis.localStorage.removeItem(PART_MAJOR_LIST_KEY);
  globalThis.localStorage.removeItem("room9_quote_order_v1");
  const parts = [
    { id: "g1", name: "스와 S" },
    { id: "g2", name: "크롬" },
    { id: "g3", name: "스티커 S" },
  ];
  assert.deepEqual(groupParts(parts).map((g) => g.major), ["스톤", "스티커", "스탬핑·크롬"]);
  const items = knownMajors(parts).map((m) => ({ id: m }));
  moveToIndex(items, PART_MAJOR_ORDER_CATEGORY, "스탬핑·크롬", 0);
  assert.deepEqual(groupParts(parts).map((g) => g.major), ["스탬핑·크롬", "스톤", "스티커"]);
  globalThis.localStorage.removeItem("room9_quote_order_v1");
});

const failed = results.filter((r) => !r.ok);for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `\n      ${r.error}`}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
