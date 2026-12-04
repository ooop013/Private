import { supabase } from "./supabase";

export const FIXED_EXPENSES_STORAGE_KEY = "room9_fixed_expenses_v2";
export const FIXED_EXPENSES_META_KEY = "room9_fixed_expenses_v2";

export const DEFAULT_FIXED_ITEMS = [
  { id: "fixed-shop-rent", name: "가게세", amount: 770000, category: "shop", enabled: true },
  { id: "fixed-home-rent", name: "집월세", amount: 504000, category: "personal", enabled: true },
];

// 가게세는 계약 변경으로 달마다 금액이 다르다.
// 규칙(기간)으로 기본값을 잡고, 특정 월만 따로 고칠 수 있다(shopRentByMonth).
// 2024년은 개업 전(1~10월) 0원, 개업한 11~12월은 2025년과 같은 99만 원.
export const RENT_RULES_VERSION = 2;

export const DEFAULT_SHOP_RENT_PERIODS = [
  { from: "2024-01", to: "2024-10", amount: 0, label: "2024-01~2024-10 (개업 전)" },
  { from: "2024-11", to: "2024-12", amount: 990000, label: "2024-11~2024-12" },
  { from: "2025-01", to: "2026-03", amount: 990000, label: "2025-01~2026-03" },
  { from: "2026-04", to: "2026-05", amount: 902000, label: "2026-04~2026-05" },
  { from: "2026-06", to: "", amount: 770000, label: "2026-06~" },
];

function normalizePeriods(raw) {
  const fallback = () => DEFAULT_SHOP_RENT_PERIODS.map((p) => ({ ...p }));
  if (!Array.isArray(raw) || raw.length === 0) return fallback();
  const periods = raw
    .filter((p) => p && /^\d{4}-\d{2}$/.test(String(p.from || "")))
    .map((p) => {
      const to = /^\d{4}-\d{2}$/.test(String(p.to || "")) ? String(p.to) : "";
      return {
        from: String(p.from),
        to,
        amount: Math.max(0, Math.round(Number(p.amount) || 0)),
        label: typeof p.label === "string" && p.label ? p.label : to ? `${p.from}~${to}` : `${p.from}~`,
      };
    })
    .sort((a, b) => a.from.localeCompare(b.from));
  return periods.length > 0 ? periods : fallback();
}

function normalizeRentByMonth(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [ym, val] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const amount = Math.round(Number(val));
    if (Number.isFinite(amount) && amount >= 0) out[ym] = amount;
  }
  return out;
}

export const DEFAULT_DEDUCTION_PREFS = {
  material: true,       // 재료비
  shopRent: true,       // 가게세
  utility: true,        // 샵 공과금
  homeRent: false,      // 집월세
  living: false,        // 가계부 생활비 지출
};

export function defaultFixedState() {
  return {
    items: DEFAULT_FIXED_ITEMS.map((item) => ({ ...item })),
    utilities: {},
    shopRentPeriods: DEFAULT_SHOP_RENT_PERIODS.map((p) => ({ ...p })),
    shopRentByMonth: {},
    rentRulesVersion: RENT_RULES_VERSION,
    deductions: { ...DEFAULT_DEDUCTION_PREFS },
    updatedAt: 0,
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return defaultFixedState();

  const items = Array.isArray(raw.items) && raw.items.length > 0
    ? raw.items
        .filter((it) => it && typeof it.name === "string" && it.name.trim())
        .map((it, idx) => ({
          id: String(it.id || `fixed-${idx}-${Date.now()}`),
          name: it.name.trim(),
          amount: Math.max(0, Math.round(Number(it.amount) || 0)),
          category: it.category === "personal" ? "personal" : "shop",
          enabled: it.enabled !== false,
        }))
    : DEFAULT_FIXED_ITEMS.map((item) => ({ ...item }));

  // 가게세와 집월세가 누락되지 않도록 보장
  if (!items.some((i) => i.id === "fixed-shop-rent" || i.name.includes("가게세"))) {
    items.unshift({ id: "fixed-shop-rent", name: "가게세", amount: 770000, category: "shop", enabled: true });
  }
  if (!items.some((i) => i.id === "fixed-home-rent" || i.name.includes("집월세") || i.name.includes("집세"))) {
    items.push({ id: "fixed-home-rent", name: "집월세", amount: 504000, category: "personal", enabled: true });
  }

  const utilities = {};
  if (raw.utilities && typeof raw.utilities === "object") {
    for (const [ym, val] of Object.entries(raw.utilities)) {
      if (!/^\d{4}-\d{2}$/.test(ym)) continue;
      if (typeof val === "number") {
        utilities[ym] = { amount: Math.max(0, Math.round(val)), memo: "" };
      } else if (val && typeof val === "object") {
        utilities[ym] = {
          amount: Math.max(0, Math.round(Number(val.amount) || 0)),
          memo: typeof val.memo === "string" ? val.memo : "",
        };
      }
    }
  }

  const deductions = {
    ...DEFAULT_DEDUCTION_PREFS,
    ...(raw.deductions && typeof raw.deductions === "object" ? raw.deductions : {}),
  };

  // 기간 규칙은 코드 기본값이 바뀔 때(버전이 올라갈 때) 새 기본값으로 한 번 교체한다.
  // 공과금·월별 예외·체크 설정은 그대로 둔다.
  const storedRulesVersion = Number(raw.rentRulesVersion) || 1;
  const shopRentPeriods = storedRulesVersion < RENT_RULES_VERSION
    ? DEFAULT_SHOP_RENT_PERIODS.map((p) => ({ ...p }))
    : normalizePeriods(raw.shopRentPeriods);

  return {
    items,
    utilities,
    shopRentPeriods,
    shopRentByMonth: normalizeRentByMonth(raw.shopRentByMonth),
    rentRulesVersion: RENT_RULES_VERSION,
    deductions,
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

// 해당 월에 실제로 적용되는 가게세 금액과 근거(월 지정 / 기간 규칙 / 기본값)
export function getShopRentForMonth(state, ym) {
  const safe = normalizeState(state);
  const item = safe.items.find((i) => i.id === "fixed-shop-rent" || i.name.includes("가게세"));
  const baseAmount = Number(item?.amount || 0);

  const monthOverride = safe.shopRentByMonth?.[ym];
  if (monthOverride != null) {
    return { amount: monthOverride, source: "month", period: null, baseAmount };
  }

  const period = (safe.shopRentPeriods || []).find(
    (p) => ym >= p.from && (!p.to || ym <= p.to)
  );
  if (period) {
    return { amount: Number(period.amount || 0), source: "period", period, baseAmount };
  }

  return { amount: baseAmount, source: "item", period: null, baseAmount };
}

export function readLocalFixedExpenses() {
  try {
    const raw = localStorage.getItem(FIXED_EXPENSES_STORAGE_KEY);
    if (!raw) return defaultFixedState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return defaultFixedState();
  }
}

export function writeLocalFixedExpenses(state) {
  const normalized = normalizeState(state);
  try {
    localStorage.setItem(FIXED_EXPENSES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // 저장 오류 무시
  }
  return normalized;
}

export async function loadFixedExpenses() {
  const local = readLocalFixedExpenses();
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) return local;

    const remoteRaw = data.user.user_metadata?.[FIXED_EXPENSES_META_KEY];
    if (!remoteRaw) {
      const initial = {
        ...local,
        updatedAt: local.updatedAt || Date.now(),
      };
      writeLocalFixedExpenses(initial);
      await supabase.auth.updateUser({
        data: { [FIXED_EXPENSES_META_KEY]: initial },
      });
      return initial;
    }

    const remote = normalizeState(remoteRaw);
    if (remote.updatedAt >= local.updatedAt) {
      return writeLocalFixedExpenses(remote);
    }
    return local;
  } catch {
    return local;
  }
}

export async function saveFixedExpenses(nextState) {
  const payload = writeLocalFixedExpenses({
    ...nextState,
    updatedAt: Date.now(),
  });
  try {
    const { error } = await supabase.auth.updateUser({
      data: { [FIXED_EXPENSES_META_KEY]: payload },
    });
    return { state: payload, error: error ? error.message : null };
  } catch (err) {
    return { state: payload, error: err?.message || "동기화 실패" };
  }
}

// 특정 월의 고정비 및 공과금 집계
export function getMonthFixedSummary(state, ym) {
  const safe = normalizeState(state);
  const shopRentItem = safe.items.find((i) => i.id === "fixed-shop-rent" || i.name.includes("가게세"));
  const homeRentItem = safe.items.find((i) => i.id === "fixed-home-rent" || i.name.includes("집월세") || i.name.includes("집세"));

  const rentInfo = getShopRentForMonth(safe, ym);
  const shopRent = shopRentItem && shopRentItem.enabled ? rentInfo.amount : 0;
  const homeRent = homeRentItem && homeRentItem.enabled ? Number(homeRentItem.amount || 0) : 0;

  const otherFixed = safe.items
    .filter((i) => i !== shopRentItem && i !== homeRentItem && i.enabled)
    .reduce((acc, it) => acc + Number(it.amount || 0), 0);

  const utilEntry = safe.utilities[ym];
  const utility = utilEntry ? Number(utilEntry.amount || 0) : 0;
  const utilityMemo = utilEntry?.memo ?? "";

  return {
    shopRent,
    shopRentSource: rentInfo.source,      // month | period | item
    shopRentPeriod: rentInfo.period,      // 적용된 기간 규칙(있으면)
    shopRentBase: rentInfo.baseAmount,    // 항목 기본 금액
    shopRentOverridden: rentInfo.source === "month",
    homeRent,
    otherFixed,
    fixedBase: shopRent + homeRent + otherFixed,
    utility,
    utilityMemo,
    total: shopRent + homeRent + otherFixed + utility,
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
  const dMaterial = d.material ? material : 0;
  const dShopRent = d.shopRent ? fixedSummary.shopRent : 0;
  const dUtility = d.utility ? fixedSummary.utility : 0;
  const dHomeRent = d.homeRent ? fixedSummary.homeRent : 0;
  const dLiving = d.living ? ledgerExpense : 0;
  const dOtherFixed = d.shopRent ? fixedSummary.otherFixed : 0;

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
