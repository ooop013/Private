// 견적 기기 설정 저장소(quotePrefs.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/quotePrefs.test.mjs)
//
// supabase 없이 도는 순수 계층만 검사한다.
// 실제 계정 업로드(quotePrefsRemote.js)는 이 계산 결과를 그대로 쓸 뿐이다.
import assert from "node:assert/strict";

const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  clear: () => memory.clear(),
};

const {
  QUOTE_PREFS_META_KEY,
  PREF_KEYS,
  PREF_KEY_LIST,
  readPref,
  writePref,
  hasPref,
  getStamp,
  setStamp,
  markPrefsChanged,
  subscribePrefs,
  setPrefsPushHandler,
  snapshotLocal,
  readRemoteKeys,
  mergePrefData,
  diffPrefs,
  buildForcePushPlan,
  buildForcePullPlan,
  jsonEqual,
  stableStringify,
} = await import("../src/pages/quote/quotePrefs.js");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
}

const isBlank = () => memory.size === 0;

test("키 목록: 화면 설정 10종이 모두 계정 동기화 대상", () => {
  assert.deepEqual(PREF_KEY_LIST, [
    "baseMenuOptions",
    "partCategories",
    "partMajors",
    "partVisibility",
    "quoteOrder",
    "addonGroups",
    "addonGroupNames",
    "addonQtyPrefs",
    "coupons",
    "ruleGrades",
  ]);
  assert.equal(PREF_KEYS.baseMenuOptions, "room9_base_menu_options_v1");
  assert.equal(PREF_KEYS.partVisibility, "room9_part_visibility_v1");
  assert.equal(PREF_KEYS.coupons, "room9_quote_coupons_v1");
  assert.equal(PREF_KEYS.ruleGrades, "room9_rule_grades_v1");
});

test("저장·읽기: 모양이 맞는 값만 저장하고, 깨진 값은 없는 것으로 본다", () => {
  memory.clear();
  assert.equal(writePref("partMajors", ["스톤", "스티커"]), true);
  assert.deepEqual(readPref("partMajors"), ["스톤", "스티커"]);
  assert.equal(writePref("partMajors", { 아니: "배열" }), false, "배열 자리에 객체는 저장하지 않는다");
  memory.set(PREF_KEYS.quoteOrder, "{깨진 json");
  assert.equal(readPref("quoteOrder"), null);
});

test("바뀐 시각: writePref는 시각을 찍고, mark=false는 찍지 않는다", () => {
  memory.clear();
  writePref("baseMenuOptions", { 원컬러: [] });
  const stamped = getStamp("baseMenuOptions");
  assert.ok(stamped > 0, "이 기기에서 바꾼 값은 시각이 남는다");

  setStamp("addonGroups", 111);
  writePref("addonGroups", { a: "care" }, { mark: false });
  assert.equal(getStamp("addonGroups"), 111, "계정에서 받은 값은 시각을 덮어쓰지 않는다");
});

test("변경 알림: 화면 구독자와 업로드 예약이 함께 불린다", () => {
  memory.clear();
  const seen = [];
  const pushed = [];
  const offSub = subscribePrefs((keys) => seen.push(keys));
  const offPush = setPrefsPushHandler((keys) => pushed.push(keys));
  markPrefsChanged(["quoteOrder", "없는키"]);
  assert.deepEqual(seen, [["quoteOrder"]]);
  assert.deepEqual(pushed, [["quoteOrder"]], "업로드할 키만 넘긴다");
  assert.ok(getStamp("quoteOrder") > 0);
  offSub();
  offPush();
});

test("계정 metadata 읽기: 새 칸(quote_prefs_v1)과 예전 base_menu_options를 모두 읽는다", () => {
  const meta = {
    [QUOTE_PREFS_META_KEY]: {
      v: 1,
      keys: {
        partMajors: { at: 500, data: ["스톤", "큐빅"] },
        coupons: { at: 400, data: [{ id: "c1", label: "뒷자리 할인", amount: 230 }] },
        깨진키: { at: 1, data: {} },
      },
    },
  };
  const keys = readRemoteKeys(meta);
  assert.deepEqual(Object.keys(keys).sort(), ["coupons", "partMajors"]);
  assert.equal(keys.partMajors.at, 500);

  const legacy = readRemoteKeys({ base_menu_options: { 케어연장: [{ id: "o1", label: "1회", price: 0 }] } });
  assert.deepEqual(Object.keys(legacy), ["baseMenuOptions"]);
  assert.equal(legacy.baseMenuOptions.at, 0, "예전 값은 시각이 없다");
});

test("같은 시각 값 합치기: 세부 옵션은 메뉴별로 합치고 계정 쪽을 따른다", () => {
  const local = { 원컬러: [{ id: "a", label: "글로시" }], "이 기기만": [{ id: "b", label: "손톱" }] };
  const remote = { 원컬러: [{ id: "c", label: "매트" }], "폰에서 만든": [{ id: "d", label: "진하게" }] };
  const merged = mergePrefData("baseMenuOptions", local, remote);
  assert.deepEqual(merged["원컬러"], [{ id: "c", label: "매트" }], "같은 메뉴는 계정 값");
  assert.ok(merged["이 기기만"] && merged["폰에서 만든"]);
  // 세부 옵션 말고는 같은 시각이면 계정 값
  assert.deepEqual(mergePrefData("partMajors", ["a"], ["b"]), ["b"]);
});

test("맞추기: 계정에만 값이 있으면 이 기기로 가져온다(폰에서 처음 여는 경우)", () => {
  memory.clear();
  const local = snapshotLocal();
  const remote = { partMajors: { at: 300, data: ["스톤"] } };
  const plan = diffPrefs(local, remote, 1000);
  assert.deepEqual(plan.apply, [{ key: "partMajors", data: ["스톤"], at: 300 }]);
  assert.deepEqual(plan.push, []);
});

test("맞추기: 이 기기에만 값이 있으면 계정으로 올린다(웹에 먼저 있던 값)", () => {
  memory.clear();
  writePref("baseMenuOptions", { 케어연장: [{ id: "o1", label: "1회", price: 0 }] });
  const plan = diffPrefs(snapshotLocal(), {}, 1000);
  assert.deepEqual(plan.apply, []);
  assert.equal(plan.push.length, 1);
  assert.equal(plan.push[0].key, "baseMenuOptions");
  assert.equal(plan.push[0].at, 1000);
});

test("맞추기: 나중에 바뀐 쪽이 이긴다 — 이 기기가 새로우면 올리고, 계정이 새로우면 가져온다", () => {
  memory.clear();
  writePref("partCategories", { p1: { major: "스톤", minor: "스왑" } }, { mark: false });
  setStamp("partCategories", 900);

  const older = { partCategories: { at: 500, data: { p1: { major: "스톤", minor: "스와" } } } };
  const planPush = diffPrefs(snapshotLocal(), older, 1000);
  assert.equal(planPush.push.length, 1, "이 기기 값이 더 새롭다");
  assert.deepEqual(planPush.push[0].data, { p1: { major: "스톤", minor: "스왑" } });

  const newer = { partCategories: { at: 1200, data: { p1: { major: "스톤", minor: "스와" } } } };
  const planApply = diffPrefs(snapshotLocal(), newer, 1000);
  assert.equal(planApply.apply.length, 1, "계정 값이 더 새롭다");
  assert.deepEqual(planApply.apply[0].data, { p1: { major: "스톤", minor: "스와" } });
  assert.equal(planApply.apply[0].at, 1200);
});

test("맞추기: 값이 이미 같으면 시각이 달라도 올리고 받지 않는다", () => {
  memory.clear();
  writePref("quoteOrder", { parts: ["a", "b"] }, { mark: false });
  setStamp("quoteOrder", 900);
  const plan = diffPrefs(snapshotLocal(), { quoteOrder: { at: 10, data: { parts: ["a", "b"] } } }, 1000);
  assert.deepEqual(plan.apply, []);
  assert.deepEqual(plan.push, []);
});

test("맞추기: 삭제도 반영된다 — 옵션을 모두 지운 값이 계정에 있으면 빈 목록을 쓴다", () => {
  memory.clear();
  writePref("baseMenuOptions", { 자석젤: [{ id: "m1", label: "손톱" }] }, { mark: false });
  setStamp("baseMenuOptions", 100);
  const plan = diffPrefs(snapshotLocal(), { baseMenuOptions: { at: 900, data: { 자석젤: [] } } }, 1000);
  assert.equal(plan.apply.length, 1);
  assert.deepEqual(plan.apply[0].data, { 자석젤: [] });
});

test("맞추기: 시각이 같은데 값이 다르면(예전 값) 세부 옵션은 합쳐 양쪽 다 살린다", () => {
  memory.clear();
  writePref("baseMenuOptions", { 원컬러: [{ id: "a", label: "글로시" }] }, { mark: false });
  setStamp("baseMenuOptions", 0);
  const remote = { baseMenuOptions: { at: 0, data: { 케어연장: [{ id: "b", label: "1회" }] } } };
  const plan = diffPrefs(snapshotLocal(), remote, 1000);
  const merged = plan.push[0].data;
  assert.deepEqual(Object.keys(merged).sort(), ["원컬러", "케어연장"]);
  assert.deepEqual(plan.apply[0].data, merged);
});

test("강제 올리기: 이 기기의 모든 값을 계정 값보다 확실히 새 시각으로 만든다", () => {
  memory.clear();
  writePref("partCategories", { p1: { major: "스톤", minor: "스와" } }, { mark: false });
  setStamp("partCategories", 0); // PC 웹에서 예전에 고쳐 둔 값(시각 없음)
  writePref("partMajors", ["스톤", "큐빅"], { mark: false });
  setStamp("partMajors", 300);
  setStamp("coupons", 999); // 이 기기에 값이 없으면 올리지 않는다

  const remote = {
    partCategories: { at: 5000, data: { p1: { major: "스톤", minor: "스와" } } },
  };
  const plan = buildForcePushPlan(snapshotLocal(), remote, 1000);
  assert.deepEqual(plan.map((x) => x.key).sort(), ["partCategories", "partMajors"]);
  const categories = plan.find((x) => x.key === "partCategories");
  assert.equal(categories.at, 6000, "계정 시각(5000)보다 1000 앞선다");
  assert.deepEqual(categories.data, { p1: { major: "스톤", minor: "스와" } });
  const majors = plan.find((x) => x.key === "partMajors");
  assert.equal(majors.at, 1000, "계정 시각이 없으면 지금 시각");
});

test("강제 올리기: 올린 뒤에는 자동 맞추기가 계정 값을 다시 앞세우지 않는다", () => {
  memory.clear();
  writePref("partMajors", ["스톤"], { mark: false });
  setStamp("partMajors", 0);
  const remote = { partMajors: { at: 9000, data: ["옛날", "값"] } };
  const plan = buildForcePushPlan(snapshotLocal(), remote, 1000);
  assert.equal(plan[0].at, 10000);
  // 실제 업로드처럼 이 기기 시각도 올린 뒤 계정 값을 맞춰 본다.
  setStamp("partMajors", plan[0].at);
  const after = { partMajors: { at: plan[0].at, data: plan[0].data } };
  const next = diffPrefs(snapshotLocal(), after, 2000);
  assert.deepEqual(next.apply, [], "계정 값이 이 기기 값을 덮어쓰지 않는다");
  assert.deepEqual(next.push, [], "이미 같은 값이라 다시 올리지도 않는다");
});

test("강제 내려받기: 계정에 있는 모든 값을 목록으로 만든다(없거나 깨진 값은 건너뛴다)", () => {
  const remote = {
    partCategories: { at: 700, data: { p1: { major: "스톤", minor: "스와" } } },
    partMajors: { at: 600, data: ["스톤", "큐빅"] },
    coupons: { at: 500, data: { 모양: "깨짐" } }, // 배열 자리에 객체 → 버린다
  };
  const plan = buildForcePullPlan(remote);
  assert.deepEqual(plan.map((x) => x.key).sort(), ["partCategories", "partMajors"]);
  assert.deepEqual(plan.find((x) => x.key === "partMajors"), {
    key: "partMajors",
    data: ["스톤", "큐빅"],
    at: 600,
  });
  assert.deepEqual(buildForcePullPlan(null), []);
});

test("비교 도구: 키 순서가 달라도 같은 값으로 본다", () => {
  assert.equal(jsonEqual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
  assert.equal(jsonEqual({ a: 1 }, { a: 2 }), false);
  assert.equal(stableStringify({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(hasPref("coupons"), false);
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (!r.ok) console.error(`✗ ${r.name}\n  ${r.error}`);
}
assert.equal(failed.length, 0, `${failed.length}개 실패`);
console.log(`quotePrefs.test.mjs 통과 (${results.length}개)`);
