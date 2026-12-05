// 고정지출 계산 테스트: node scripts/fixedExpenses.test.mjs
import assert from "node:assert/strict";
import {
  DEFAULT_FIXED_ITEMS,
  DEFAULT_SHOP_RENT_MONTHS,
  applyMonthRange,
  calculateProfitWithDeductions,
  getItemMonthAmount,
  getMonthFixedSummary,
  listMonthOverrides,
  listMonths,
  normalizeState,
  removeMonthOverride,
} from "../src/lib/fixedExpensesCore.js";

const won = (n) => Math.round(n);
let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

// 실제 계정에 저장돼 있던 v2 데이터 모양 (2026-12-05 확인)
const legacyV2 = {
  items: [
    { id: "fixed-shop-rent", name: "가게세", amount: 770000, category: "shop", enabled: true },
    { id: "fixed-home-rent", name: "집월세", amount: 504000, category: "personal", enabled: true },
    { id: "fixed-1764800000000", name: "인터넷+씨씨티비", amount: 36100, category: "shop", enabled: true },
  ],
  utilities: {
    "2026-01": { amount: 116130, memo: "관리비 50,000 + 전기 66,130" },
    "2026-02": { amount: 45740, memo: "관리비 45,740" },
  },
  shopRentPeriods: [
    { from: "2024-01", to: "2024-10", amount: 0, label: "2024-01~2024-10 (개업 전)" },
    { from: "2024-11", to: "2024-12", amount: 990000, label: "2024-11~2024-12" },
    { from: "2025-01", to: "2026-03", amount: 990000, label: "2025-01~2026-03" },
    { from: "2026-04", to: "2026-05", amount: 902000, label: "2026-04~2026-05" },
    { from: "2026-06", to: "", amount: 770000, label: "2026-06~" },
  ],
  shopRentByMonth: {},
  rentRulesVersion: 2,
  deductions: { material: true, shopRent: true, utility: true, homeRent: false, living: false },
  updatedAt: 1764890000000,
};

const migrated = normalizeState(legacyV2);

test("가게세 기간 규칙이 달별 금액으로 그대로 옮겨진다", () => {
  assert.equal(getMonthFixedSummary(migrated, "2024-09").shopRent, 0, "개업 전은 0원");
  assert.equal(getMonthFixedSummary(migrated, "2024-11").shopRent, 990000);
  assert.equal(getMonthFixedSummary(migrated, "2025-06").shopRent, 990000);
  assert.equal(getMonthFixedSummary(migrated, "2026-03").shopRent, 990000);
  assert.equal(getMonthFixedSummary(migrated, "2026-04").shopRent, 902000);
  assert.equal(getMonthFixedSummary(migrated, "2026-05").shopRent, 902000);
  assert.equal(getMonthFixedSummary(migrated, "2026-06").shopRent, 770000, "기본 금액으로 계산");
  assert.equal(getMonthFixedSummary(migrated, "2026-12").shopRent, 770000);
});

test("집월세·공과금·항목별 금액이 유지된다", () => {
  const s = getMonthFixedSummary(migrated, "2026-12");
  assert.equal(s.homeRent, 504000);
  const internet = s.lines.find((l) => l.name === "인터넷+씨씨티비");
  assert.equal(internet.monthAmount, 36100);
  assert.equal(s.otherFixed, 36100);
  assert.equal(s.total, 770000 + 504000 + 36100);
  const jan = getMonthFixedSummary(migrated, "2026-01");
  assert.equal(jan.utility, 116130);
  assert.equal(jan.utilityMemo, "관리비 50,000 + 전기 66,130");
  assert.equal(jan.total, 990000 + 504000 + 36100 + 116130);
});

test("예전 달별 예외(shopRentByMonth)가 기간 규칙보다 우선한다", () => {
  const state = normalizeState({ ...legacyV2, shopRentByMonth: { "2025-07": 800000 } });
  assert.equal(getMonthFixedSummary(state, "2025-07").shopRent, 800000);
  assert.equal(getMonthFixedSummary(state, "2025-06").shopRent, 990000);
});

// 2026-12-05 라이브 반영분: 기본 35,000원 + 2025-01~2026-10 36,100원
const withInternet = {
  ...migrated,
  items: migrated.items.map((item) =>
    item.name === "인터넷+씨씨티비" ? { ...item, amount: 35000 } : item
  ),
};
const internetItem = withInternet.items.find((item) => item.name === "인터넷+씨씨티비");
const live = applyMonthRange(withInternet, internetItem.id, "2025-01", "2026-10", 36100);

test("인터넷+씨씨티비: 2025년은 36,100원, 2026-11부터 기본 35,000원", () => {
  assert.equal(getMonthFixedSummary(live, "2025-01").otherFixed, 36100);
  assert.equal(getMonthFixedSummary(live, "2025-12").otherFixed, 36100);
  assert.equal(getMonthFixedSummary(live, "2026-10").otherFixed, 36100);
  assert.equal(getMonthFixedSummary(live, "2026-11").otherFixed, 35000);
  assert.equal(getMonthFixedSummary(live, "2026-12").otherFixed, 35000);
});

test("연간정산 합계: 2025년 인터넷 433,200원 · 2026년 431,000원", () => {
  const annual = (year, key) =>
    listMonths(`${year}-01`, `${year}-12`).reduce(
      (acc, ym) => acc + getMonthFixedSummary(live, ym)[key],
      0
    );
  assert.equal(won(annual(2025, "otherFixed")), 433200);
  assert.equal(won(annual(2026, "otherFixed")), 431000);
  // 2025년 가게세는 990,000 × 12
  assert.equal(won(annual(2025, "shopRent")), 11880000);
  // 2026년 가게세는 1~3월 990,000 + 4~5월 902,000 + 6~12월 770,000
  assert.equal(won(annual(2026, "shopRent")), 990000 * 3 + 902000 * 2 + 770000 * 7);
});

test("기본 금액과 같은 달별 값은 저장하지 않고, 값이 다른 달만 남긴다", () => {
  const same = applyMonthRange(live, internetItem.id, "2026-11", "2026-12", 35000);
  const rows = listMonthOverrides(same).filter((r) => r.itemId === internetItem.id);
  assert.equal(rows.length, 22, "2026-11·12는 기본 금액이라 내역에 없음");
  assert.ok(!same.items.find((i) => i.id === internetItem.id).months["2026-11"]);
});

test("달별 값 삭제하면 다시 기본 금액으로 돌아간다", () => {
  const removed = removeMonthOverride(live, internetItem.id, "2025-03");
  assert.equal(getMonthFixedSummary(removed, "2025-03").otherFixed, 35000);
  assert.equal(getMonthFixedSummary(removed, "2025-04").otherFixed, 36100);
});

test("항목을 끄면 합계에서 빠지고 화면 금액은 남는다", () => {
  const off = {
    ...live,
    items: live.items.map((item) => (item.name === "인터넷+씨씨티비" ? { ...item, enabled: false } : item)),
  };
  const s = getMonthFixedSummary(off, "2025-06");
  const line = s.lines.find((l) => l.name === "인터넷+씨씨티비");
  assert.equal(line.amount, 0);
  assert.equal(line.monthAmount, 36100);
  assert.equal(s.otherFixed, 0);
  assert.equal(s.total, 990000 + 504000);
});

test("0원 구간(개업 전)도 달별 금액으로 유지된다", () => {
  const s = getMonthFixedSummary(live, "2024-05");
  assert.equal(s.shopRent, 0);
  assert.equal(s.shopRentOverridden, true);
});

test("정규화는 여러 번 해도 결과가 같다", () => {
  const once = normalizeState(live);
  const twice = normalizeState(once);
  assert.deepEqual(twice, once);
});

test("기본 상태는 가게세 770,000 + 집월세 504,000", () => {
  const s = getMonthFixedSummary(normalizeState(null), "2026-12");
  assert.equal(s.shopRent, 770000);
  assert.equal(s.homeRent, 504000);
  assert.equal(s.otherFixed, 0);
  assert.equal(s.total, 1274000);
  assert.deepEqual(Object.keys(DEFAULT_SHOP_RENT_MONTHS).sort(), listMonths("2024-01", "2024-10").concat(listMonths("2024-11", "2026-03"), listMonths("2026-04", "2026-05")).sort());
  assert.equal(DEFAULT_SHOP_RENT_MONTHS["2026-06"], undefined);
});

test("순이익 차감: 인터넷은 가게세 차감과 함께 빠진다", () => {
  const s = getMonthFixedSummary(live, "2025-06");
  const calc = calculateProfitWithDeductions({
    netRevenue: 3000000,
    material: 300000,
    fixedSummary: s,
    deductions: { material: true, shopRent: true, utility: true, homeRent: false, living: false },
  });
  assert.equal(calc.totalDeductions, 300000 + 990000 + 36100);
  assert.equal(calc.profit, 3000000 - 1326100);
  assert.equal(calc.dOtherFixed, 36100);
});

test("저장 데이터가 user_metadata 16KB 한도 안에 들어간다", () => {
  const size = Buffer.byteLength(JSON.stringify(normalizeState(live)), "utf8");
  assert.ok(size < 8000, `정규화 상태 ${size} bytes`);
});

test("저장된 v3 데이터(달별 내역 없음)는 다시 예전 가게세 규칙을 만들지 않는다", () => {
  const cleared = normalizeState({
    v: 3,
    items: [{ id: "fixed-shop-rent", name: "가게세", amount: 770000, category: "shop", enabled: true, months: {} }],
    updatedAt: live.updatedAt,
  });
  assert.deepEqual(getMonthFixedSummary(cleared, "2024-05").shopRent, 770000);
  assert.equal(listMonthOverrides(cleared).filter((row) => row.itemName === "가게세").length, 0);
});

test("잘못된 달 입력은 빈 목록", () => {
  assert.deepEqual(listMonths("2025-13", "2025-14"), []);
  assert.deepEqual(listMonths("2026-10", "2025-01"), []);
  assert.deepEqual(listMonths("2025-01", "2025-01"), ["2025-01"]);
  assert.deepEqual(listMonths("2025-12", "2026-02"), ["2025-12", "2026-01", "2026-02"]);
});

test("항목 기본 금액을 고치면 달별 값이 있는 달만 그대로다", () => {
  const raised = {
    ...live,
    items: live.items.map((item) => (item.name === "집월세" ? { ...item, amount: 520000 } : item)),
  };
  assert.equal(getMonthFixedSummary(raised, "2026-12").homeRent, 520000);
  const net = raised.items.find((i) => i.name === "인터넷+씨씨티비");
  assert.deepEqual(getItemMonthAmount(net, "2026-12"), {
    amount: 35000, baseAmount: 35000, overridden: false, overrideAmount: null,
  });
});

console.log(`\n${passed} tests passed`);
void DEFAULT_FIXED_ITEMS;
