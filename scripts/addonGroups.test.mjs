// 추가메뉴 / 추가 옵션 분류(addonGroups.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/addonGroups.test.mjs)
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
  ADDON_GROUP_KEY,
  ADDON_GROUP_NAME_KEY,
  isCareAddon,
  splitAddons,
  setAddonGroup,
  setAddonGroupByName,
  clearAddonGroup,
} = await import("../src/pages/quote/addonGroups.js");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
}

// 1) 이름에 케어 키워드가 하나도 없는 항목을 ‘추가 옵션 (보강·케어)’ 표에서 추가 → care
test("키워드 없는 이름을 care 표에서 추가하면 care로 분류", () => {
  const row = { id: "a1", name: "새로 만든 옵션" };
  assert.equal(isCareAddon(row), false, "저장 전에는 키워드 판별로 addon이어야 한다");
  assert.equal(setAddonGroup(row.id, "care"), true);
  assert.equal(isCareAddon(row), true);
});

// 2) 이름에 케어 키워드가 들어간 항목을 ‘추가메뉴’ 표에서 추가 → addon
test("키워드 있는 이름('케어' 포함)을 addon 표에서 추가하면 addon으로 분류", () => {
  const row = { id: "a2", name: "손끝 케어 1개" };
  assert.equal(isCareAddon(row), true, "저장 전에는 키워드 판별로 care여야 한다");
  assert.equal(setAddonGroup(row.id, "addon"), true);
  assert.equal(isCareAddon(row), false);
});

// 3) 저장된 값이 없는 예전 항목은 이름 키워드로 판별(fallback)
test("저장값이 없는 기존 항목은 이름 키워드로 판별", () => {
  assert.equal(isCareAddon({ id: "old1", name: "하드젤" }), true);
  assert.equal(isCareAddon({ id: "old2", name: "리페어 1손" }), true);
  assert.equal(isCareAddon({ id: "old3", name: "추가 오버레이" }), true);
  assert.equal(isCareAddon({ id: "old4", name: "야간시술(20시 이후)" }), false);
  assert.equal(isCareAddon({ id: "old5", name: "연장 1손" }), false);
});

// 4) 예전 호출 방식(이름 문자열)도 그대로 동작
test("이름 문자열로 불러도 예전과 같이 동작", () => {
  assert.equal(isCareAddon("하드젤"), true);
  assert.equal(isCareAddon("연장 1손"), false);
  assert.equal(isCareAddon(undefined), false);
});

// 5) 표 사이 이동
test("반대쪽 표로 옮기면 저장값을 따라간다", () => {
  const row = { id: "a3", name: "야간시술(20시 이후)" };
  assert.equal(isCareAddon(row), false);
  setAddonGroup(row.id, "care");
  assert.equal(isCareAddon(row), true);
  setAddonGroup(row.id, "addon");
  assert.equal(isCareAddon(row), false);
});

// 6) 삭제하면 저장소에서 정리되고, 키워드 판별로 돌아간다
test("삭제한 항목의 분류는 저장소에서 정리된다", () => {
  const row = { id: "a1", name: "새로 만든 옵션" };
  assert.equal(isCareAddon(row), true);
  assert.equal(clearAddonGroup(row.id), true);
  assert.equal(isCareAddon(row), false, "정리 후에는 키워드 판별(addon)로 돌아간다");
  assert.equal(JSON.parse(globalThis.localStorage.getItem(ADDON_GROUP_KEY)).a1, undefined);
});

// 7) 저장 형식: room9_addon_group_v1에 { id: "addon" | "care" }
test("localStorage 키·형식이 약속대로다", () => {
  setAddonGroup("a4", "care");
  const saved = JSON.parse(globalThis.localStorage.getItem("room9_addon_group_v1"));
  assert.equal(ADDON_GROUP_KEY, "room9_addon_group_v1");
  assert.equal(saved.a4, "care");
});

// 8) splitAddons가 두 표를 정확히 나눈다
test("splitAddons가 저장된 분류를 따라 두 목록으로 나눈다", () => {
  const list = [
    { id: "a1", name: "새로 만든 옵션" }, // 저장값 정리됨 → addon
    { id: "a2", name: "손끝 케어 1개" }, // addon으로 저장됨
    { id: "old1", name: "하드젤" }, // 저장값 없음 → 키워드로 care
    { id: "a4", name: "아무 이름" }, // care로 저장됨
  ];
  const { addon, care } = splitAddons(list);
  assert.deepEqual(addon.map((x) => x.id), ["a1", "a2"]);
  assert.deepEqual(care.map((x) => x.id), ["old1", "a4"]);
});

// 9) id를 받지 못해도 이름으로 기억해 두면 올바른 표에 남는다
//    (insert 응답이 비었거나 조회가 막힌 경우의 안전장치)
test("id 없이 이름으로 저장한 분류도 그대로 따른다", () => {
  assert.equal(setAddonGroupByName("새로 넣은 보강 옵션", "care"), true);
  assert.equal(isCareAddon({ id: "zz-new", name: "새로 넣은 보강 옵션" }), true);
  const saved = JSON.parse(globalThis.localStorage.getItem(ADDON_GROUP_NAME_KEY));
  assert.equal(saved["새로 넣은 보강 옵션"], "care");
});

// 10) id 저장값이 있으면 이름 저장값보다 먼저 본다
test("id 저장값이 이름 저장값을 이긴다", () => {
  setAddonGroupByName("이름충돌", "care");
  setAddonGroup("id-win", "addon", "이름충돌");
  assert.equal(isCareAddon({ id: "id-win", name: "이름충돌" }), false);
});

// 11) 삭제하면 id·이름 저장값이 함께 정리된다
test("clearAddonGroup이 id와 이름 저장값을 함께 지운다", () => {
  setAddonGroup("del-1", "care");
  setAddonGroupByName("지울 항목", "care");
  assert.equal(clearAddonGroup("del-1", "지울 항목"), true);
  assert.equal(JSON.parse(globalThis.localStorage.getItem(ADDON_GROUP_KEY))["del-1"], undefined);
  assert.equal(JSON.parse(globalThis.localStorage.getItem(ADDON_GROUP_NAME_KEY))["지울 항목"], undefined);
  assert.equal(isCareAddon({ id: "del-1", name: "지울 항목" }), false, "이름 키워드 판별(addon)로 돌아간다");
});

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `\n      ${r.error}`}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
