import { supabase } from "./supabase";
import { FIXED_EXPENSES_META_KEY, FIXED_EXPENSES_STORAGE_KEY, normalizeState } from "./fixedExpensesCore";

export {
  DEDUCTION_KEYS,
  DEFAULT_DEDUCTION_PREFS,
  DEFAULT_FIXED_ITEMS,
  DEFAULT_SHOP_RENT_MONTHS,
  DEFAULT_SHOP_RENT_RANGES,
  FIXED_EXPENSES_META_KEY,
  FIXED_EXPENSES_STORAGE_KEY,
  FIXED_STATE_VERSION,
  RENT_RULES_VERSION,
  UTILITY_CATEGORIES,
  UTILITY_KEYS,
  applyMonthRange,
  calculateProfitWithDeductions,
  countActiveDeductions,
  defaultFixedState,
  expandRanges,
  getDeductionMode,
  getItemMonthAmount,
  getMonthFixedSummary,
  getShopRentForMonth,
  getUtilityAmounts,
  isHomeRentItem,
  isShopRentItem,
  isYm,
  listMonthOverrides,
  listMonths,
  migrateLegacyUtility,
  nextMonth,
  normalizeDeductions,
  normalizeState,
  normalizeUtilities,
  removeMonthOverride,
  removeUtilityMonth,
  setUtilityAmount,
} from "./fixedExpensesCore";

// 기기(localStorage)에 먼저 저장하고, 로그인한 계정의 user_metadata 로 동기화한다.
// 저장 크기를 키우지 않으려고 값이 비어 있는 항목은 넣지 않는다.
function compactState(state) {
  const normalized = normalizeState(state);
  const payload = {
    v: normalized.v,
    items: normalized.items.map((item) => {
      const out = {
        id: item.id,
        name: item.name,
        amount: item.amount,
        category: item.category,
        enabled: item.enabled,
        months: item.months,
      };
      return out;
    }),
    deductions: normalized.deductions,
    updatedAt: normalized.updatedAt,
  };
  if (Object.keys(normalized.utilities || {}).length > 0) payload.utilities = normalized.utilities;
  return payload;
}

export function readLocalFixedExpenses() {
  try {
    const raw = localStorage.getItem(FIXED_EXPENSES_STORAGE_KEY);
    if (!raw) return normalizeState(null);
    return normalizeState(JSON.parse(raw));
  } catch {
    return normalizeState(null);
  }
}

export function writeLocalFixedExpenses(state) {
  const normalized = normalizeState(state);
  try {
    localStorage.setItem(FIXED_EXPENSES_STORAGE_KEY, JSON.stringify(compactState(normalized)));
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
      const initial = { ...local, updatedAt: local.updatedAt || Date.now() };
      writeLocalFixedExpenses(initial);
      await supabase.auth.updateUser({
        data: { [FIXED_EXPENSES_META_KEY]: compactState(initial) },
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
  const payload = compactState({
    ...nextState,
    updatedAt: Date.now(),
  });
  const normalized = writeLocalFixedExpenses(payload);
  try {
    const { error } = await supabase.auth.updateUser({
      data: { [FIXED_EXPENSES_META_KEY]: payload },
    });
    return { state: normalized, error: error ? error.message : null };
  } catch (err) {
    return { state: normalized, error: err?.message || "동기화 실패" };
  }
}
