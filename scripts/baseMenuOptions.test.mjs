// 기본메뉴 세부 옵션 저장소(baseMenuOptions.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/baseMenuOptions.test.mjs)
import assert from "node:assert/strict";

// 브라우저 localStorage 대신 쓰는 간단한 저장소 (모듈은 호출할 때 읽는다)
const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  clear: () => memory.clear(),
};

const {
  BASE_MENU_OPTIONS_KEY,
  getBaseMenuOptions,
  saveBaseMenuOptions,
  renameBaseMenuOptions,
  readOptionsStore,
  replaceOptionsStore,
  mergeOptionStores,
  presetOptionsFor,
} = await import("../src/pages/quote/baseMenuOptions.js");

const labels = (list) => list.map((o) => o.label);

// 1) 프리셋: 이름에 ‘그라데이션’ / ‘자석’이 들어가면 기본 옵션이 있다
assert.deepEqual(labels(presetOptionsFor("그라데이션 전체")), ["연하게", "보통", "진하게", "상담"]);
assert.deepEqual(labels(presetOptionsFor("페디 자석젤")), ["손톱 가려주세요"]);
assert.deepEqual(presetOptionsFor("원컬러"), []);
assert.deepEqual(labels(getBaseMenuOptions("그라데이션 전체")), ["연하게", "보통", "진하게", "상담"]);

// 2) 저장·읽기는 메뉴 이름 기준이고, 이름 앞뒤 공백이 있어도 같은 메뉴로 본다
memory.clear();
assert.equal(saveBaseMenuOptions("  원컬러  ", [
  { id: "o1", label: "글로시", price: 0 },
  { id: "o2", label: "매트", price: 3000 },
]), true);
assert.deepEqual(labels(getBaseMenuOptions("원컬러")), ["글로시", "매트"]);
assert.deepEqual(labels(getBaseMenuOptions(" 원컬러 ")), ["글로시", "매트"], "이름 공백이 달라도 같은 옵션");
assert.equal(getBaseMenuOptions("원컬러")[1].price, 3000);
assert.ok(memory.get(BASE_MENU_OPTIONS_KEY).includes("원컬러"));

// 3) 옵션을 모두 지우면 빈 목록으로 기억한다(프리셋이 되살아나지 않는다)
assert.equal(saveBaseMenuOptions("자석젤", []), true);
assert.deepEqual(getBaseMenuOptions("자석젤"), []);
assert.deepEqual(labels(getBaseMenuOptions("자석젤 ")), []);

// 4) 이름을 바꾸면 저장된 옵션도 따라간다
assert.equal(saveBaseMenuOptions("치크 전체", [{ id: "c1", label: "연하게", price: 0 }]), true);
assert.equal(renameBaseMenuOptions("치크 전체", "치크 아트"), true);
assert.deepEqual(labels(getBaseMenuOptions("치크 아트")), ["연하게"]);
assert.deepEqual(getBaseMenuOptions("치크 전체"), [], "옛 이름에는 남지 않는다");

// 5) 계정(remote)과 합치기: 같은 메뉴는 계정 쪽을 따르고, 이 기기에만 있던 메뉴는 남긴다
{
  const local = { "원컬러": [{ id: "a", label: "글로시", price: 0 }], "이 기기만": [{ id: "b", label: "손톱 가리기", price: 0 }] };
  const remote = { "원컬러": [{ id: "c", label: "매트", price: 2000 }], "폰에서 만든": [{ id: "d", label: "진하게", price: 0 }] };
  const merged = mergeOptionStores(local, remote);
  assert.deepEqual(Object.keys(merged).sort(), ["이 기기만", "원컬러", "폰에서 만든"].sort());
  assert.deepEqual(labels(merged["원컬러"]), ["매트"], "같은 메뉴는 계정 값이 이긴다");
  assert.deepEqual(labels(merged["이 기기만"]), ["손톱 가리기"]);
}

// 6) 계정에서 받은 목록을 저장소에 통째로 넣을 때: 이름 trim·빈 이름 제거·이상한 값은 버린다
{
  memory.clear();
  replaceOptionsStore({
    "  자석젤  ": [{ id: "m1", label: "손톱 가려주세요", price: 0 }, { id: "m2", label: "   ", price: 0 }],
    "깨진 값": "배열 아님",
  });
  const stored = readOptionsStore();
  assert.deepEqual(Object.keys(stored), ["자석젤"]);
  assert.deepEqual(labels(stored["자석젤"]), ["손톱 가려주세요"]);
  assert.deepEqual(labels(getBaseMenuOptions("자석젤")), ["손톱 가려주세요"]);
}

console.log("baseMenuOptions.test.mjs 통과");
