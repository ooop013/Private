// 고정지출 데이터의 순수 로직 (저장소·브라우저 없음).
// 화면(FixedExpenses.jsx)과 홈·연간정산 집계가 함께 쓰고, 노드 테스트(scripts/fixedExpenses.test.mjs)도 이 파일만 읽는다.
//
// 구조 (v3)
//   items: [{ id, name, amount(기본 월 금액), category, enabled, months: { "YYYY-MM": 금액 } }]
//   months 는 "그 달만 다른 금액"이다. 값이 없는 달은 기본 금액(amount)으로 계산한다.
//   예전(v2)의 가게세 기간 규칙(shopRentPeriods)과 달별 예외(shopRentByMonth)는 읽을 때 months 로 옮긴다.

export const FIXED_STATE_VERSION = 3;
// 저장 키는 v2 그대로 둔다. 이미 저장된 계정 데이터( user_metadata )를 그대로 읽어 v3로 옮기기 위해서다.
export const FIXED_EXPENSES_STORAGE_KEY = "room9_fixed_expenses_v2";
export const FIXED_EXPENSES_META_KEY = "room9_fixed_expenses_v2";
export const RENT_RULES_VERSION = FIXED_STATE_VERSION;

export const DEFAULT_FIXED_ITEMS = [
  { id: "fixed-shop-rent", name: "가게세", amount: 770000, category: "shop", enabled: true },
  { id: "fixed-home-rent", name: "집월세", amount: 504000, category: "personal", enabled: true },
];

export const DEFAULT_DEDUCTION_PREFS = {
  material: true,       // 재료비
  shopRent: true,       // 가게세 + 기타 샵 고정지출
  utility: true,        // 샵 공과금
  homeRent: false,      // 집월세
  living: false,        // 가계부 생활비 지출
};

const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_RANGE_MONTHS = 600;

export const isYm = (value) => YM_RE.test(String(value ?? ""));

const pad2 = (n) => String(n).padStart(2, "0");

export function nextMonth(ym) {
  const [y, m] = String(ym).split("-").map(Number);
  if (!y || !m) return "";
  return m === 12 ? `${y + 1}-01` : `${y}-${pad2(m + 1)}`;
}

// 시작월~종료월(포함) 사이의 달 목록. 형식이 틀리거나 시작이 종료보다 뒤면 빈 배열.
export function listMonths(from, to = from) {
  const start = String(from ?? "");
  const end = String(to || from);
  if (!isYm(start) || !isYm(end) || start > end) return [];
  const out = [];
  let cur = start;
  let guard = 0;
  while (cur && cur <= end && guard < MAX_RANGE_MONTHS) {
    out.push(cur);
    cur = nextMonth(cur);
    guard += 1;
  }
  return out;
}

// 예전 기간 규칙(구간별 금액)을 달별 금액으로 편다.
// 끝이 없는 구간이 기본 금액과 같으면 저장하지 않는다(기본 금액이 그대로 적용되므로).
export function expandRanges(ranges, { baseAmount = 0, openEndCap = "2035-12" } = {}) {
  const out = {};
  if (!Array.isArray(ranges)) return out;
  for (const range of ranges) {
    if (!range || !isYm(range.from)) continue;
    const amount = Math.max(0, Math.round(Number(range.amount) || 0));
    const to = isYm(range.to) ? String(range.to) : openEndCap;
    if (range.from > to) continue;
    if (!range.to && amount === Math.round(Number(baseAmount) || 0)) continue;
    for (const ym of listMonths(range.from, to)) out[ym] = amount;
  }
  return out;
}

// 2024-10까지는 개업 전이라 0원, 2026-06부터는 기본 금액(770,000원)이다.
export const DEFAULT_SHOP_RENT_RANGES = [
  { from: "2024-01", to: "2024-10", amount: 0 },
  { from: "2024-11", to: "2026-03", amount: 990000 },
  { from: "2026-04", to: "2026-05", amount: 902000 },
  { from: "2026-06", to: "", amount: 770000 },
];

export const DEFAULT_SHOP_RENT_MONTHS = expandRanges(DEFAULT_SHOP_RENT_RANGES, { baseAmount: 770000 });

export const isShopRentItem = (item) =>
  !!item && (item.id === "fixed-shop-rent" || String(item.name || "").includes("가게세"));

export const isHomeRentItem = (item) =>
  !!item &&
  !isShopRentItem(item) &&
  (item.id === "fixed-home-rent" ||
    String(item.name || "").includes("집월세") ||
    String(item.name || "").includes("집세"));

function normalizeMonths(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [ym, value] of Object.entries(raw)) {
    if (!isYm(ym)) continue;
    const amount = Math.round(Number(value));
    if (Number.isFinite(amount) && amount >= 0) out[ym] = amount;
  }
  return out;
}

function normalizeItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const out = [];
  list.forEach((item, idx) => {
    if (!item || typeof item.name !== "string" || !item.name.trim()) return;
    out.push({
      id: String(item.id || `fixed-${idx}`),
      name: item.name.trim(),
      amount: Math.max(0, Math.round(Number(item.amount) || 0)),
      category: item.category === "personal" ? "personal" : "shop",
      enabled: item.enabled !== false,
      months: normalizeMonths(item.months),
    });
  });
  return out;
}

function normalizeUtilities(raw) {
  const utilities = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return utilities;
  for (const [ym, value] of Object.entries(raw)) {
    if (!isYm(ym)) continue;
    if (typeof value === "number") {
      utilities[ym] = { amount: Math.max(0, Math.round(value)), memo: "" };
    } else if (value && typeof value === "object") {
      const amount = Math.max(0, Math.round(Number(value.amount) || 0));
      utilities[ym] = { amount, memo: typeof value.memo === "string" ? value.memo : "" };
    }
  }
  return utilities;
}

export function defaultFixedState() {
  return {
    v: FIXED_STATE_VERSION,
    items: DEFAULT_FIXED_ITEMS.map((item) => ({
      ...item,
      months: isShopRentItem(item) ? { ...DEFAULT_SHOP_RENT_MONTHS } : {},
    })),
    utilities: {},
    deductions: { ...DEFAULT_DEDUCTION_PREFS },
    updatedAt: 0,
  };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return defaultFixedState();

  const items = normalizeItems(raw.items);

  if (!items.some(isShopRentItem)) {
    items.unshift({ ...DEFAULT_FIXED_ITEMS[0], months: { ...DEFAULT_SHOP_RENT_MONTHS } });
  }
  if (!items.some(isHomeRentItem)) {
    items.push({ ...DEFAULT_FIXED_ITEMS[1], months: {} });
  }

  const shopItem = items.find(isShopRentItem);
  const rawShopItem = (Array.isArray(raw.items) ? raw.items : []).find(isShopRentItem);
  // v2 이하에서 저장된 예전 기간 규칙을 달별 금액으로 옮긴다.
  // (v3 저장본은 규칙이 이미 months 로 바뀌었으니 다시 펼치지 않는다.)
  const isCurrentShape = Number(raw.v) >= FIXED_STATE_VERSION;
  if (!isCurrentShape && (!rawShopItem || !Object.prototype.hasOwnProperty.call(rawShopItem, "months"))) {
    const legacyPeriods = Array.isArray(raw.shopRentPeriods) && raw.shopRentPeriods.length > 0
      ? raw.shopRentPeriods
      : raw.rentRulesVersion
        ? []
        : DEFAULT_SHOP_RENT_RANGES;
    shopItem.months = {
      ...shopItem.months,
      ...expandRanges(legacyPeriods, { baseAmount: shopItem.amount }),
    };
  }
  // 예전 "이 달만 저장" 값은 기간 규칙보다 우선한다.
  shopItem.months = { ...shopItem.months, ...normalizeMonths(raw.shopRentByMonth) };

  // 기본 금액과 같은 달별 값은 남겨 두지 않는다(저장 용량만 차지한다).
  for (const item of items) {
    for (const [ym, amount] of Object.entries(item.months)) {
      if (amount === item.amount) delete item.months[ym];
    }
  }

  const deductions = {
    ...DEFAULT_DEDUCTION_PREFS,
    ...(raw.deductions && typeof raw.deductions === "object" ? raw.deductions : {}),
  };

  return {
    v: FIXED_STATE_VERSION,
    items,
    utilities: normalizeUtilities(raw.utilities),
    deductions,
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

// 한 항목의 특정 달 금액. 달별 값이 없으면 기본 금액.
export function getItemMonthAmount(item, ym) {
  const baseAmount = Number(item?.amount || 0);
  const has = !!item?.months && Object.prototype.hasOwnProperty.call(item.months, ym);
  return {
    amount: has ? Number(item.months[ym]) : baseAmount,
    baseAmount,
    overridden: has,
    overrideAmount: has ? Number(item.months[ym]) : null,
  };
}

// 특정 달의 고정비 집계. lines 는 화면 표에 그대로 쓰는 항목별 내역이다.
export function getMonthFixedSummary(state, ym) {
  const safe = normalizeState(state);
  const lines = safe.items.map((item) => {
    const info = getItemMonthAmount(item, ym);
    return {
      id: item.id,
      name: item.name,
      category: item.category,
      enabled: item.enabled,
      baseAmount: info.baseAmount,
      monthAmount: info.amount,
      amount: item.enabled ? info.amount : 0,
      overridden: info.overridden,
      overrideAmount: info.overrideAmount,
      shop: item.category !== "personal",
    };
  });

  const shopRentLine = lines.find((line) => isShopRentItem(line));
  const homeRentLine = lines.find((line) => isHomeRentItem(line));
  const otherLines = lines.filter((line) => line !== shopRentLine && line !== homeRentLine);

  const shopRent = shopRentLine?.amount ?? 0;
  const homeRent = homeRentLine?.amount ?? 0;
  const otherFixed = otherLines.reduce((acc, line) => acc + line.amount, 0);
  const shopFixed = lines.filter((line) => line.shop).reduce((acc, line) => acc + line.amount, 0);
  const personalFixed = lines.filter((line) => !line.shop).reduce((acc, line) => acc + line.amount, 0);

  const utilEntry = safe.utilities[ym];
  const utility = utilEntry ? Number(utilEntry.amount || 0) : 0;
  const utilityMemo = utilEntry?.memo ?? "";

  return {
    ym,
    lines,
    shopRent,
    homeRent,
    otherFixed,
    shopFixed,
    personalFixed,
    fixedBase: shopRent + homeRent + otherFixed,
    utility,
    utilityMemo,
    total: shopRent + homeRent + otherFixed + utility,
    itemCount: lines.filter((line) => line.enabled).length,
    // 예전 화면 호환용
    shopRentSource: shopRentLine?.overridden ? "month" : "item",
    shopRentPeriod: null,
    shopRentBase: shopRentLine?.baseAmount ?? 0,
    shopRentOverridden: !!shopRentLine?.overridden,
  };
}

export function getShopRentForMonth(state, ym) {
  const safe = normalizeState(state);
  const item = safe.items.find(isShopRentItem);
  const info = getItemMonthAmount(item, ym);
  return {
    amount: info.amount,
    source: info.overridden ? "month" : "item",
    period: null,
    baseAmount: info.baseAmount,
  };
}

// 화면 "달별 금액 내역" 표에 쓰는 목록. 최근 달부터.
export function listMonthOverrides(state) {
  const safe = normalizeState(state);
  const rows = [];
  safe.items.forEach((item, idx) => {
    for (const [ym, amount] of Object.entries(item.months || {})) {
      rows.push({
        ym,
        itemId: item.id,
        itemName: item.name,
        category: item.category,
        amount,
        baseAmount: item.amount,
        itemIndex: idx,
      });
    }
  });
  return rows.sort((a, b) => b.ym.localeCompare(a.ym) || a.itemIndex - b.itemIndex);
}

// 항목의 시작월~종료월 금액을 한 번에 넣는다. 기본 금액과 같아지면 달별 값은 지운다.
export function applyMonthRange(state, itemId, from, to, amount) {
  const safe = normalizeState(state);
  const item = safe.items.find((i) => i.id === itemId);
  if (!item) return safe;
  const months = listMonths(from, to);
  if (months.length === 0) return safe;
  const target = Math.max(0, Math.round(Number(amount) || 0));
  const nextMonths = { ...(item.months || {}) };
  for (const ym of months) {
    if (target === item.amount) delete nextMonths[ym];
    else nextMonths[ym] = target;
  }
  return {
    ...safe,
    items: safe.items.map((i) => (i.id === itemId ? { ...i, months: nextMonths } : i)),
  };
}

export function removeMonthOverride(state, itemId, ym) {
  const safe = normalizeState(state);
  return {
    ...safe,
    items: safe.items.map((i) => {
      if (i.id !== itemId) return i;
      const next = { ...(i.months || {}) };
      delete next[ym];
      return { ...i, months: next };
    }),
  };
}

// 체크박스 설정(deductions)에 따른 당월 순이익 계산
export function calculateProfitWithDeductions({
  netRevenue = 0,
  ledgerIncome = 0,
  material = 0,
  ledgerExpense = 0,
  fixedSummary,
  deductions = DEFAULT_DEDUCTION_PREFS,
}) {
  const d = { ...DEFAULT_DEDUCTION_PREFS, ...deductions };
  const summary = fixedSummary || getMonthFixedSummary(defaultFixedState(), "0000-00");
  const dMaterial = d.material ? material : 0;
  const dShopRent = d.shopRent ? summary.shopRent : 0;
  const dUtility = d.utility ? summary.utility : 0;
  const dHomeRent = d.homeRent ? summary.homeRent : 0;
  const dLiving = d.living ? ledgerExpense : 0;
  const dOtherFixed = d.shopRent ? summary.otherFixed : 0;

  const totalDeductions = dMaterial + dShopRent + dUtility + dHomeRent + dLiving + dOtherFixed;
  const profit = netRevenue + ledgerIncome - totalDeductions;

  // 모드 판별: shop (가게 순이익), personal (최종 순수익), custom (사용자 지정)
  const isShopOnly = d.material && d.shopRent && d.utility && !d.homeRent && !d.living;
  const isPersonalFull = d.material && d.shopRent && d.utility && d.homeRent && d.living;
  const mode = isShopOnly ? "shop" : isPersonalFull ? "personal" : "custom";

  return {
    profit,
    totalDeductions,
    dMaterial,
    dShopRent,
    dUtility,
    dHomeRent,
    dLiving,
    dOtherFixed,
    mode,
    activeCount: Object.values(d).filter(Boolean).length,
  };
}
