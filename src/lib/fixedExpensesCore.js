// 고정지출 데이터의 순수 로직 (저장소·브라우저 없음).
// 화면(FixedExpenses.jsx)과 홈·연간정산 집계가 함께 쓰고, 노드 테스트(scripts/fixedExpenses.test.mjs)도 이 파일만 읽는다.
//
// 구조 (v4)
//   items: [{ id, name, amount(기본 월 금액), category, enabled, months: { "YYYY-MM": 금액 } }]
//   months 는 "그 달만 다른 금액"이다. 값이 없는 달은 기본 금액(amount)으로 계산한다.
//   utilities: { "YYYY-MM": { shopElec?, shopMgmt?, homeElec?, homeMgmt?, memo? } }
//     가게전기세·가게관리비(🏢 비용처리 O) / 집전기세·집관리비(🏠 비용처리 X)를 달마다 따로 넣는다.
//   예전(v3 이하)의 한 덩어리 공과금({ amount, memo })과 단일 utility 토글은 읽을 때 새 구조로 옮긴다.

export const FIXED_STATE_VERSION = 4;
// 저장 키는 v2 그대로 둔다. 이미 저장된 계정 데이터( user_metadata )를 그대로 읽어 v4로 옮기기 위해서다.
export const FIXED_EXPENSES_STORAGE_KEY = "room9_fixed_expenses_v2";
export const FIXED_EXPENSES_META_KEY = "room9_fixed_expenses_v2";
export const RENT_RULES_VERSION = FIXED_STATE_VERSION;

export const DEFAULT_FIXED_ITEMS = [
  { id: "fixed-shop-rent", name: "가게세", amount: 770000, category: "shop", enabled: true },
  { id: "fixed-home-rent", name: "집월세", amount: 504000, category: "personal", enabled: true },
];

// 달마다 따로 입력하는 전기세·관리비 4항목.
// shop: 🏢 샵(비용처리 O) / personal: 🏠 집(비용처리 X)
export const UTILITY_CATEGORIES = [
  { key: "shopElec", label: "가게전기세", emoji: "🏢", shop: true, deductible: true },
  { key: "shopMgmt", label: "가게관리비", emoji: "🏢", shop: true, deductible: true },
  { key: "homeElec", label: "집전기세", emoji: "🏠", shop: false, deductible: false },
  { key: "homeMgmt", label: "집관리비", emoji: "🏠", shop: false, deductible: false },
];
export const UTILITY_KEYS = UTILITY_CATEGORIES.map((category) => category.key);

// 순이익 차감 체크 항목. 가게전기세·가게관리비는 샵 순이익에, 집전기세·집관리비는 최종 순수익에 들어간다.
export const DEDUCTION_KEYS = [
  "material",
  "shopRent",
  "shopElec",
  "shopMgmt",
  "homeRent",
  "homeElec",
  "homeMgmt",
  "living",
];

export const DEFAULT_DEDUCTION_PREFS = {
  material: true,       // 재료비
  shopRent: true,       // 가게세 + 기타 샵 고정지출
  shopElec: true,       // 가게전기세 (비용처리 O)
  shopMgmt: true,       // 가게관리비 (비용처리 O)
  homeRent: false,      // 집월세
  homeElec: false,      // 집전기세 (비용처리 X)
  homeMgmt: false,      // 집관리비 (비용처리 X)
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

const toWonOrZero = (value) => {
  const n = Math.round(Number(String(value ?? "").replace(/,/g, "")));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// "관리비 50,000 + 전기 66,130" 같은 메모에서 숫자를 다 빼고 남는 게 있으면(제외 사유·이름 등)
// 메모를 남긴다. 숫자만 적힌 메모는 4항목 금액으로 이미 옮겼으니 저장하지 않는다.
function memoHasExtraInfo(memo) {
  const stripped = String(memo || "")
    .replace(/관리비\s*[\d,]+/g, "")
    .replace(/전기(?:료)?\s*[\d,]+/g, "")
    .replace(/[\s+()]/g, "");
  return stripped.length > 0;
}

// 예전 한 덩어리 공과금({ amount, memo })을 새 4항목으로 옮긴다.
// 합계는 한 원도 잃지 않는다: 어느 쪽인지 알 수 없으면 예전처럼 샵 공과금(가게관리비)으로 전액 보존.
export function migrateLegacyUtility(amount, memo) {
  const total = Math.max(0, Math.round(Number(amount) || 0));
  if (total <= 0) return {};
  const text = String(memo || "");
  const mgmtMatch = text.match(/관리비\s*([\d,]+)/);
  const elecMatch = text.match(/전기(?:료)?\s*([\d,]+)/);
  const mgmtVal = mgmtMatch ? toWonOrZero(mgmtMatch[1]) : 0;
  let elecVal = elecMatch ? toWonOrZero(elecMatch[1]) : 0;
  if (elecMatch) {
    // "전기 82,320은 바우처 지원으로 제외"처럼 뺀 금액이면 전기로 잡지 않는다.
    const tail = text.slice(elecMatch.index, elecMatch.index + elecMatch[0].length + 16);
    if (/제외|지원|바우처/.test(tail)) elecVal = 0;
  }
  if (mgmtVal > 0 && elecVal > 0) {
    if (mgmtVal + elecVal === total) return { shopMgmt: mgmtVal, shopElec: elecVal };
    if (mgmtVal < total) return { shopMgmt: mgmtVal, shopElec: total - mgmtVal };
    return { shopMgmt: total };
  }
  if (mgmtVal > 0) return { shopMgmt: total };
  if (elecVal > 0) return { shopElec: total };
  return { shopMgmt: total };
}

function cleanUtilityEntry(entry) {
  const out = {};
  for (const key of UTILITY_KEYS) {
    const amount = Math.round(Number(entry?.[key]) || 0);
    if (Number.isFinite(amount) && amount > 0) out[key] = amount;
  }
  if (!UTILITY_KEYS.some((key) => out[key] > 0)) return null;
  const memo = typeof entry?.memo === "string" ? entry.memo.trim() : "";
  if (memo) out.memo = memo;
  return out;
}

export function normalizeUtilities(raw) {
  const utilities = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return utilities;
  for (const [ym, value] of Object.entries(raw)) {
    if (!isYm(ym)) continue;
    let entry = null;
    if (typeof value === "number") {
      const amount = Math.round(value);
      if (Number.isFinite(amount) && amount > 0) entry = { shopMgmt: amount };
    } else if (value && typeof value === "object") {
      const hasNewKeys = UTILITY_KEYS.some((key) =>
        Object.prototype.hasOwnProperty.call(value, key)
      );
      if (hasNewKeys) {
        entry = cleanUtilityEntry(value);
      } else {
        const amount = Math.max(0, Math.round(Number(value.amount) || 0));
        if (amount > 0) {
          const memo = typeof value.memo === "string" ? value.memo.trim() : "";
          entry = cleanUtilityEntry({
            ...migrateLegacyUtility(amount, memo),
            memo: memoHasExtraInfo(memo) ? memo : "",
          });
        }
      }
    }
    if (entry) utilities[ym] = entry;
  }
  return utilities;
}

// 체크박스 설정(deductions) 정리. 예전 단일 공과금 토글(utility)은 가게전기세·가게관리비로 옮긴다.
export function normalizeDeductions(raw) {
  const out = { ...DEFAULT_DEDUCTION_PREFS };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const key of DEDUCTION_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) out[key] = !!raw[key];
  }
  const hasSplit = ["shopElec", "shopMgmt", "homeElec", "homeMgmt"].some((key) =>
    Object.prototype.hasOwnProperty.call(raw, key)
  );
  if (!hasSplit && Object.prototype.hasOwnProperty.call(raw, "utility")) {
    const on = !!raw.utility;
    out.shopElec = on;
    out.shopMgmt = on;
    out.homeElec = false;
    out.homeMgmt = false;
  }
  return out;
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
  // (v3 이상 저장본은 규칙이 이미 months 로 바뀌었으니 다시 펼치지 않는다.)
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

  const deductions = normalizeDeductions(raw.deductions);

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

// 특정 달의 전기세·관리비 항목 금액. 없으면 0.
export function getUtilityAmounts(state, ym) {
  const safe = normalizeState(state);
  const entry = safe.utilities?.[ym] || {};
  const out = {};
  for (const key of UTILITY_KEYS) out[key] = Math.max(0, Number(entry[key] || 0));
  return out;
}

// 한 달에 전기세·관리비 한 항목을 넣거나 고친다. 0으로 넣으면 그 항목을 지우고,
// 그 달에 남는 금액이 없으면 달 자체를 지운다. 메모는 그 달에 남아 있으면 유지한다.
export function setUtilityAmount(state, ym, key, amount) {
  const safe = normalizeState(state);
  if (!isYm(ym) || !UTILITY_KEYS.includes(key)) return safe;
  const value = Math.max(0, Math.round(Number(amount) || 0));
  const next = { ...(safe.utilities || {}) };
  const entry = { ...(next[ym] || {}) };
  if (value > 0) entry[key] = value;
  else delete entry[key];
  const cleaned = cleanUtilityEntry(entry);
  if (cleaned) next[ym] = cleaned;
  else delete next[ym];
  return { ...safe, utilities: next };
}

export function removeUtilityMonth(state, ym) {
  const safe = normalizeState(state);
  const next = { ...(safe.utilities || {}) };
  delete next[ym];
  return { ...safe, utilities: next };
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

  const utilEntry = safe.utilities?.[ym];
  const shopElec = Number(utilEntry?.shopElec || 0);
  const shopMgmt = Number(utilEntry?.shopMgmt || 0);
  const homeElec = Number(utilEntry?.homeElec || 0);
  const homeMgmt = Number(utilEntry?.homeMgmt || 0);
  const shopUtility = shopElec + shopMgmt;
  const homeUtility = homeElec + homeMgmt;
  const utility = shopUtility + homeUtility;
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
    shopElec,
    shopMgmt,
    homeElec,
    homeMgmt,
    shopUtility,
    homeUtility,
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

// 체크 상태에 따른 모드: shop(🏢 샵 순이익), personal(🏠 최종 순수익), custom(사용자 지정)
export function getDeductionMode(deductions) {
  const d = normalizeDeductions(deductions);
  const isShopOnly =
    d.material && d.shopRent && d.shopElec && d.shopMgmt &&
    !d.homeRent && !d.homeElec && !d.homeMgmt && !d.living;
  const isPersonalFull =
    d.material && d.shopRent && d.shopElec && d.shopMgmt &&
    d.homeRent && d.homeElec && d.homeMgmt && d.living;
  return isShopOnly ? "shop" : isPersonalFull ? "personal" : "custom";
}

export function countActiveDeductions(deductions) {
  const d = normalizeDeductions(deductions);
  return DEDUCTION_KEYS.filter((key) => d[key]).length;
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
  const d = normalizeDeductions(deductions);
  const summary = fixedSummary || getMonthFixedSummary(defaultFixedState(), "0000-00");
  const dMaterial = d.material ? material : 0;
  const dShopRent = d.shopRent ? summary.shopRent : 0;
  const dOtherFixed = d.shopRent ? summary.otherFixed : 0;
  const dShopElec = d.shopElec ? Number(summary.shopElec || 0) : 0;
  const dShopMgmt = d.shopMgmt ? Number(summary.shopMgmt || 0) : 0;
  const dHomeElec = d.homeElec ? Number(summary.homeElec || 0) : 0;
  const dHomeMgmt = d.homeMgmt ? Number(summary.homeMgmt || 0) : 0;
  const dHomeRent = d.homeRent ? summary.homeRent : 0;
  const dLiving = d.living ? ledgerExpense : 0;
  const dUtility = dShopElec + dShopMgmt + dHomeElec + dHomeMgmt;

  const totalDeductions =
    dMaterial + dShopRent + dOtherFixed + dUtility + dHomeRent + dLiving;
  const profit = netRevenue + ledgerIncome - totalDeductions;
  const mode = getDeductionMode(d);

  return {
    profit,
    totalDeductions,
    dMaterial,
    dShopRent,
    dOtherFixed,
    dShopElec,
    dShopMgmt,
    dHomeElec,
    dHomeMgmt,
    dUtility,
    dHomeRent,
    dLiving,
    mode,
    activeCount: countActiveDeductions(d),
  };
}
