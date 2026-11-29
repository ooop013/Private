// 등급형 가격규칙(ruleGrades.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/ruleGrades.test.mjs)
//
// 등급 저장·수정·순서·삭제, 견적 합산, 영수증/복사용 이름 포맷,
// 그리고 등급 메모가 영수증·복사 문구로 새지 않는지를 확인한다.
// 브라우저가 아닌 node에서 돌리기 위해 localStorage를 가짜로 채워 둔다.
import assert from "node:assert/strict";

const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  clear: () => memory.clear(),
};

const {
  RULE_GRADES_PREF,
  DEFAULT_GRADE_LABELS,
  normalizeGrades,
  readRuleGrades,
  getRuleGrades,
  hasRuleGrades,
  selectableGrades,
  setRuleGrades,
  addRuleGrade,
  updateRuleGrade,
  removeRuleGrade,
  moveRuleGrade,
  fillDefaultGrades,
  forgetRuleGrades,
  gradeLineName,
  gradeQtyTotal,
  gradeAmountTotal,
  partLines,
} = await import("../src/pages/quote/ruleGrades.js");
const { PREF_KEYS, readPref, subscribePrefs, setPrefsPushHandler } = await import(
  "../src/pages/quote/quotePrefs.js"
);
const { buildReceiptModel } = await import("../src/pages/quote/receipt.js");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
}

const RULE = "rule-embo";
const EMBOSS = [
  { id: "g1", label: "베이직", price: 5000, memo: "단순하게 표현" },
  { id: "g2", label: "스탠다드", price: 8000, memo: "정석대로" },
  { id: "g3", label: "프리미엄", price: 12000, memo: "디테일 표현을 진하게" },
];

test("기본값: 저장된 등급이 없으면 빈 값이고, 등급 없는 규칙은 예전 그대로", () => {
  memory.clear();
  assert.deepEqual(readRuleGrades(), {});
  assert.deepEqual(getRuleGrades(RULE), []);
  assert.equal(hasRuleGrades(RULE), false);
  assert.deepEqual(selectableGrades(RULE), []);
});

test("저장소: 견적 기기 설정(pref)으로 저장되고, 저장 키는 room9_rule_grades_v1", () => {
  memory.clear();
  assert.equal(RULE_GRADES_PREF, "ruleGrades");
  assert.equal(PREF_KEYS.ruleGrades, "room9_rule_grades_v1");

  setRuleGrades(RULE, EMBOSS);
  const saved = readPref("ruleGrades");
  assert.deepEqual(Object.keys(saved), [RULE]);
  assert.deepEqual(saved[RULE].map((g) => g.label), ["베이직", "스탠다드", "프리미엄"]);
  assert.equal(saved[RULE][2].price, 12000);
  assert.equal(saved[RULE][2].memo, "디테일 표현을 진하게");
});

test("변경 알림: 등급을 바꾸면 화면 다시 그리기·계정 업로드가 함께 불린다", () => {
  memory.clear();
  const seen = [];
  const pushed = [];
  const offSub = subscribePrefs((keys) => seen.push(keys));
  const offPush = setPrefsPushHandler((keys) => pushed.push(keys));

  addRuleGrade(RULE, { label: "베이직", price: 5000, memo: "단순하게 표현" });
  assert.deepEqual(seen, [["ruleGrades"]]);
  assert.deepEqual(pushed, [["ruleGrades"]]);

  offSub();
  offPush();
});

test("추가·수정·삭제: 이름·금액·메모를 따로 고칠 수 있고, 삭제하면 목록에서 빠진다", () => {
  memory.clear();
  setRuleGrades(RULE, EMBOSS);

  updateRuleGrade(RULE, "g2", { price: "9000" });
  assert.equal(getRuleGrades(RULE)[1].price, 9000, "금액은 숫자로 저장된다");
  updateRuleGrade(RULE, "g2", { label: "스탠다드+" });
  assert.equal(getRuleGrades(RULE)[1].label, "스탠다드+");
  updateRuleGrade(RULE, "g2", { memo: "정석 + 살짝 더" });
  assert.equal(getRuleGrades(RULE)[1].memo, "정석 + 살짝 더");
  assert.equal(getRuleGrades(RULE)[0].label, "베이직", "다른 등급은 그대로");

  removeRuleGrade(RULE, "g1");
  assert.deepEqual(getRuleGrades(RULE).map((g) => g.id), ["g2", "g3"]);

  // 규칙마다 따로 담긴다
  addRuleGrade("rule-other", { label: "롱", price: 3000 });
  assert.equal(readRuleGrades()["rule-other"].length, 1);
  assert.equal(getRuleGrades(RULE).length, 2);
});

test("순서: ▲▼로 한 칸씩 옮기고, 끝에서는 그대로 둔다", () => {
  memory.clear();
  setRuleGrades(RULE, EMBOSS);

  moveRuleGrade(RULE, "g3", -1);
  assert.deepEqual(getRuleGrades(RULE).map((g) => g.label), ["베이직", "프리미엄", "스탠다드"]);
  moveRuleGrade(RULE, "g1", 1);
  assert.deepEqual(getRuleGrades(RULE).map((g) => g.label), ["프리미엄", "베이직", "스탠다드"]);
  moveRuleGrade(RULE, "g1", -1);
  moveRuleGrade(RULE, "g1", -1); // 이미 맨 위 → 변화 없음
  assert.deepEqual(getRuleGrades(RULE).map((g) => g.label), ["베이직", "프리미엄", "스탠다드"]);
});

test("빠른 채우기: 없는 이름만 빈 틀로 채우고, 이미 있는 등급의 금액·메모는 건드리지 않는다", () => {
  memory.clear();
  setRuleGrades(RULE, [{ id: "g1", label: "베이직", price: 7000, memo: "이미 적어 둠" }]);

  const map = fillDefaultGrades(RULE);
  const grades = map[RULE];
  assert.deepEqual(grades.map((g) => g.label), ["베이직", "스탠다드", "프리미엄"]);
  assert.equal(grades[0].price, 7000, "이미 있는 등급 금액은 그대로");
  assert.equal(grades[0].memo, "이미 적어 둠");
  assert.equal(grades[1].price, 0, "새로 채운 등급은 금액 0");
  assert.equal(grades[1].memo, "", "손님 안내 문구는 비워 둔다");

  // 이름 없는 빈 줄이 있으면 그 줄부터 채운다
  memory.clear();
  setRuleGrades(RULE, [{ id: "blank", label: "", price: 0, memo: "" }]);
  const filled = fillDefaultGrades(RULE)[RULE];
  assert.deepEqual(filled.map((g) => g.label), DEFAULT_GRADE_LABELS);
  assert.equal(filled[0].id, "blank", "빈 줄을 그대로 쓴다");
});

test("이름 없는 등급은 견적에 나오지 않는다(관리 화면에서 적는 중일 수 있으니 저장은 남긴다)", () => {
  memory.clear();
  setRuleGrades(RULE, [{ id: "g1", label: "", price: 5000 }, { id: "g2", label: "프리미엄", price: 9000 }]);
  assert.equal(getRuleGrades(RULE).length, 2, "저장은 그대로");
  assert.deepEqual(selectableGrades(RULE).map((g) => g.label), ["프리미엄"]);
  assert.equal(hasRuleGrades(RULE), true);
});

test("규칙 삭제: 그 규칙의 등급만 함께 지운다", () => {
  memory.clear();
  setRuleGrades(RULE, EMBOSS);
  setRuleGrades("rule-other", [{ label: "롱", price: 3000 }]);
  forgetRuleGrades(RULE);
  assert.deepEqual(Object.keys(readRuleGrades()), ["rule-other"]);
  const before = readRuleGrades();
  assert.deepEqual(forgetRuleGrades("없는규칙"), before, "없는 규칙은 그대로");
});

test("합산: 등급별 수량을 모두 더하고, 금액은 등급 단가 × 수량", () => {
  memory.clear();
  const qty = { g1: 1, g2: 0, g3: 2 };
  assert.equal(gradeQtyTotal(qty), 3);
  assert.equal(gradeQtyTotal({}), 0);
  assert.equal(gradeQtyTotal(undefined), 0);
  assert.equal(gradeAmountTotal(EMBOSS, qty), 5000 + 12000 * 2);
  assert.equal(gradeAmountTotal(EMBOSS, { g2: "3" }), 24000, "문자열 수량도 숫자로 본다");
});

test("견적 줄: 등급마다 한 줄, 이름은 ‘파츠명 (등급명)’, 메모는 이름에 섞이지 않는다", () => {
  const parts = [
    { id: "p-embo", name: "엠보", rule_id: RULE, image_url: null },
    { id: "p-stone", name: "크롬 스톤", rule_id: null },
    { id: "p-none", name: "리본A", rule_id: RULE }, // 등급은 있는데 아직 안 담음
  ];
  const lines = partLines(parts, {
    gradesByRule: { [RULE]: EMBOSS },
    partQty: { "p-stone": 2 },
    gradeQty: { "p-embo": { g1: 1, g3: 2 } },
    priceFor: (part, qty) => (part.id === "p-stone" ? 3000 * qty : null),
  });

  assert.deepEqual(lines.map((l) => l.name), ["엠보 (베이직)", "엠보 (프리미엄)", "크롬 스톤"]);
  assert.deepEqual(lines.map((l) => l.qty), [1, 2, 2]);
  assert.deepEqual(lines.map((l) => l.price), [5000, 24000, 6000]);
  assert.deepEqual(lines.map((l) => l.id), ["p-embo", "p-embo", "p-stone"]);
  assert.equal(lines[0].baseName, "엠보");
  assert.equal(lines[0].gradeLabel, "베이직");
  assert.ok(!lines[0].name.includes("단순하게"), "메모는 줄 이름에 넣지 않는다");

  // 저장 payload 모양: parts: [{ id, name, qty, price }]
  const payload = lines.map((p) => ({ id: p.id, name: p.name, qty: p.qty, price: p.price }));
  assert.deepEqual(payload[0], { id: "p-embo", name: "엠보 (베이직)", qty: 1, price: 5000 });

  // 등급이 하나도 없는 규칙을 쓰는 파츠는 예전처럼 한 줄
  const plain = partLines([{ id: "p-c", name: "큐빅", rule_id: "rule-plain" }], {
    gradesByRule: { [RULE]: EMBOSS },
    partQty: { "p-c": 3 },
    priceFor: () => 2000,
  });
  assert.deepEqual(plain.map((l) => [l.name, l.qty, l.price, l.gradeLabel]), [["큐빅", 3, 2000, ""]]);
});

test("이름 표기: 등급이 비면 파츠명 그대로, 괄호로만 붙인다", () => {
  assert.equal(gradeLineName("엠보", "베이직"), "엠보 (베이직)");
  assert.equal(gradeLineName("엠보", ""), "엠보");
  assert.equal(gradeLineName(" 엠보 ", " 베이직 "), "엠보 (베이직)");
});

test("영수증: 파츠 줄은 ‘파츠명 (등급명)’이고, 메모는 영수증 어디에도 없다", () => {
  const model = buildReceiptModel({
    date: new Date(2026, 10, 30, 1, 10),
    parts: [
      { name: "엠보 (베이직)", qty: 1, amount: 5000 },
      { name: "엠보 (프리미엄)", qty: 2, amount: 24000 },
    ],
    subtotal: 29000,
    total: 29000,
  });
  const rows = model.sections.find((s) => s.key === "parts").rows;
  assert.deepEqual(rows.map((r) => r.name), ["엠보 (베이직)", "엠보 (프리미엄)"]);
  assert.equal(rows[0].initial, "엠보", "사진 없을 때 두 글자는 괄호 앞에서");
  assert.equal(model.total, 29000);
  const flat = JSON.stringify(model);
  for (const g of EMBOSS) assert.ok(!flat.includes(g.memo), `영수증에 메모 ‘${g.memo}’가 없어야 한다`);
});

test("깨진 저장값: 배열이 아닌 값·쓰레기는 버리고 빈 값으로 본다", () => {
  memory.clear();
  memory.set(PREF_KEYS.ruleGrades, "{깨진 json");
  assert.deepEqual(readRuleGrades(), {});
  memory.set(PREF_KEYS.ruleGrades, JSON.stringify({ [RULE]: { 아니라: "배열" } }));
  assert.deepEqual(readRuleGrades(), {});
  memory.set(PREF_KEYS.ruleGrades, JSON.stringify({ [RULE]: ["문자열", null, { label: "베이직", price: -500 }] }));
  const grades = getRuleGrades(RULE);
  assert.equal(grades.length, 1);
  assert.equal(grades[0].price, 0, "음수 금액은 0원");
  assert.equal(normalizeGrades(null).length, 0);
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (!r.ok) console.error(`✗ ${r.name}\n  ${r.error}`);
}
assert.equal(failed.length, 0, `${failed.length}개 실패`);
console.log(`ruleGrades.test.mjs 통과 (${results.length}개)`);
