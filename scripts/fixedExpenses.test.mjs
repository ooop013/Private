// 고정지출 계산 테스트: node scripts/fixedExpenses.test.mjs
import assert from "node:assert/strict";
import {
  DEFAULT_FIXED_ITEMS,
  DEFAULT_SHOP_RENT_MONTHS,
  applyMonthRange,
  calculateProfitWithDeductions,
  getDeductionMode,
  getItemMonthAmount,
  getMonthFixedSummary,
  listMonthOverrides,
  listMonths,
  normalizeState,
  removeMonthOverride,
  removeUtilityMonth,
  setUtilityAmount,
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
  // 예전 한 덩어리 공과금은 가게관리비 50,000 + 가게전기세 66,130으로 나뉜다(합계 그대로).
  assert.equal(jan.shopMgmt, 50000);
  assert.equal(jan.shopElec, 66130);
  assert.equal(jan.shopUtility, 116130);
  assert.equal(jan.homeElec, 0);
  assert.equal(jan.utilityMemo, "", "금액만 적힌 메모는 4항목으로 옮겼으니 남기지 않는다");
  assert.equal(jan.total, 990000 + 504000 + 36100 + 116130);
  const feb = getMonthFixedSummary(migrated, "2026-02");
  assert.equal(feb.shopMgmt, 45740);
  assert.equal(feb.shopElec, 0, "바우처 지원으로 제외한 전기는 전기세로 잡지 않는다");
  assert.equal(feb.utilityMemo, "", "금액만 적힌 메모는 남기지 않는다");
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

// 2026-12-18 라이브 데이터(실제로 저장돼 있던 8개월 공과금)
const liveUtilities = {
  "2026-01": { amount: 116130, memo: "관리비 50,000 + 전기 66,130" },
  "2026-02": { amount: 45740, memo: "관리비 45,740 (전기 82,320은 바우처 지원으로 제외)" },
  "2026-03": { amount: 48100, memo: "가게 관리비(이현주) 3월" },
  "2026-05": { amount: 48900, memo: "가게 관리비(이현주) 5월" },
  "2026-07": { amount: 48040, memo: "가게 관리비(이현주) 7월" },
  "2026-08": { amount: 45200, memo: "가게 관리비(이현주) 8월" },
  "2026-10": { amount: 47460, memo: "가게 관리비(이현주) 10월" },
  "2026-11": { amount: 49250, memo: "가게 관리비(이현주) 11월" },
};
const liveNow = normalizeState({ ...live, v: 3, utilities: liveUtilities });

test("실제 저장돼 있던 8개월 공과금이 한 원도 안 잃고 4항목으로 옮겨진다", () => {
  let legacyTotal = 0;
  for (const [ym, value] of Object.entries(liveUtilities)) {
    const fromLegacy = value.amount;
    legacyTotal += fromLegacy;
    const s = getMonthFixedSummary(liveNow, ym);
    assert.equal(s.utility, fromLegacy, `${ym} 합계 유지`);
  }
  const annual = listMonths("2026-01", "2026-12").reduce(
    (acc, ym) => acc + getMonthFixedSummary(liveNow, ym).utility,
    0
  );
  assert.equal(annual, legacyTotal);
  assert.equal(getMonthFixedSummary(liveNow, "2026-01").shopElec, 66130);
  assert.equal(getMonthFixedSummary(liveNow, "2026-01").shopMgmt, 50000);
  assert.equal(getMonthFixedSummary(liveNow, "2026-02").shopMgmt, 45740);
  assert.equal(getMonthFixedSummary(liveNow, "2026-02").shopElec, 0);
  assert.equal(
    getMonthFixedSummary(liveNow, "2026-02").utilityMemo,
    "관리비 45,740 (전기 82,320은 바우처 지원으로 제외)",
    "제외 사유 메모는 남긴다"
  );
  for (const ym of ["2026-03", "2026-05", "2026-07", "2026-08", "2026-10", "2026-11"]) {
    const s = getMonthFixedSummary(liveNow, ym);
    assert.equal(s.shopMgmt, liveUtilities[ym].amount, `${ym} 가게관리비`);
    assert.equal(s.shopElec, 0);
  }
});

test("월·항목별로 따로 넣고 고치고 지운다 (가게/집 전기세·관리비 4항목)", () => {
  let state = normalizeState(liveNow);
  state = setUtilityAmount(state, "2026-02", "homeElec", 21450);
  state = setUtilityAmount(state, "2026-02", "shopElec", 82320);
  state = setUtilityAmount(state, "2026-03", "homeElec", 41490);
  state = setUtilityAmount(state, "2026-03", "shopElec", 61670);

  const feb = getMonthFixedSummary(state, "2026-02");
  assert.equal(feb.homeElec, 21450);
  assert.equal(feb.shopElec, 82320);
  assert.equal(feb.shopMgmt, 45740, "기존 가게관리비는 그대로");
  assert.equal(feb.shopUtility, 82320 + 45740);
  assert.equal(feb.homeUtility, 21450);
  assert.equal(feb.utility, 82320 + 45740 + 21450);

  const mar = getMonthFixedSummary(state, "2026-03");
  assert.equal(mar.homeElec, 41490);
  assert.equal(mar.shopElec, 61670);
  assert.equal(mar.shopMgmt, 48100, "기존 가게관리비는 그대로");

  // 고치기
  state = setUtilityAmount(state, "2026-03", "homeElec", 50000);
  assert.equal(getMonthFixedSummary(state, "2026-03").homeElec, 50000);
  // 한 항목 지우기: 같은 달의 다른 항목은 남는다
  state = setUtilityAmount(state, "2026-03", "homeElec", 0);
  const mar2 = getMonthFixedSummary(state, "2026-03");
  assert.equal(mar2.homeElec, 0);
  assert.equal(mar2.shopElec, 61670);
  assert.equal(mar2.shopMgmt, 48100);
  // 달 통째로 지우기
  const removed = removeUtilityMonth(state, "2026-03");
  assert.equal(getMonthFixedSummary(removed, "2026-03").utility, 0);
  assert.equal(getMonthFixedSummary(removed, "2026-02").utility, 82320 + 45740 + 21450);
});

test("새 4항목 차감: 샵 순이익은 가게 것만, 최종 순수익은 집 것까지", () => {
  let state = normalizeState(liveNow);
  state = setUtilityAmount(state, "2026-02", "homeElec", 21450);
  state = setUtilityAmount(state, "2026-02", "shopElec", 82320);
  state = setUtilityAmount(state, "2026-02", "homeMgmt", 30000);
  const s = getMonthFixedSummary(state, "2026-02");

  const shop = calculateProfitWithDeductions({
    netRevenue: 3000000,
    material: 300000,
    fixedSummary: s,
    deductions: {
      material: true, shopRent: true, shopElec: true, shopMgmt: true,
      homeRent: false, homeElec: false, homeMgmt: false, living: false,
    },
  });
  assert.equal(shop.mode, "shop");
  assert.equal(shop.dShopElec, 82320);
  assert.equal(shop.dShopMgmt, 45740);
  assert.equal(shop.dHomeElec, 0);
  assert.equal(shop.dHomeMgmt, 0);
  assert.equal(shop.totalDeductions, 300000 + 990000 + 36100 + 82320 + 45740);
  assert.equal(shop.profit, 3000000 - shop.totalDeductions);

  const personal = calculateProfitWithDeductions({
    netRevenue: 3000000,
    material: 300000,
    fixedSummary: s,
    deductions: {
      material: true, shopRent: true, shopElec: true, shopMgmt: true,
      homeRent: true, homeElec: true, homeMgmt: true, living: true,
    },
    ledgerExpense: 100000,
  });
  assert.equal(personal.mode, "personal");
  assert.equal(personal.dHomeElec, 21450);
  assert.equal(personal.dHomeMgmt, 30000);
  assert.equal(
    personal.totalDeductions,
    300000 + 990000 + 36100 + 82320 + 45740 + 504000 + 21450 + 30000 + 100000
  );

  // 가게전기세만 끄기 → 샵 순이익에서도 빠지고 custom 모드
  const offShopElec = calculateProfitWithDeductions({
    netRevenue: 3000000,
    material: 300000,
    fixedSummary: s,
    deductions: {
      material: true, shopRent: true, shopElec: false, shopMgmt: true,
      homeRent: false, homeElec: false, homeMgmt: false, living: false,
    },
  });
  assert.equal(offShopElec.mode, "custom");
  assert.equal(offShopElec.dShopElec, 0);
  assert.equal(offShopElec.totalDeductions, 300000 + 990000 + 36100 + 45740);
  assert.equal(getDeductionMode({ material: true, shopRent: true, utility: true }), "shop");
});

test("예전 단일 공과금 토글은 가게전기세·가게관리비 토글로 옮겨진다", () => {
  const old = normalizeState({
    ...liveNow,
    deductions: { material: true, shopRent: true, utility: true, homeRent: false, living: false },
  });
  assert.equal(old.deductions.shopElec, true);
  assert.equal(old.deductions.shopMgmt, true);
  assert.equal(old.deductions.homeElec, false);
  assert.equal(old.deductions.homeMgmt, false);
  assert.equal(old.deductions.utility, undefined, "예전 토글은 남기지 않는다");
  assert.equal(getDeductionMode(old.deductions), "shop");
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
