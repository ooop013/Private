// 견적 화면에서 발급하는 ‘자유 쿠폰’.
//
// 이름과 금액을 직접 적어 발급하면 견적의 정액 할인으로 바로 적용된다.
// (예: 230원 · ‘뒷자리 할인’)
//
// 발급한 쿠폰은 이 브라우저와 계정(user_metadata)에 함께 남아
// 폰에서도 같은 쿠폰을 꺼내 쓸 수 있다. 계정 동기화는 quotePrefsRemote가 맡는다.

import { markPrefsChanged } from "./quotePrefs.js";

export const COUPON_KEY = "room9_quote_coupons_v1";
// 예전 ‘이달아가격할인 쿠폰’ 저장소. 처음 읽을 때 새 저장소로 옮긴다.
export const LEGACY_COUPON_KEY = "room9_idala_coupons_v1";
export const DEFAULT_COUPON_LABEL = "할인 쿠폰";
export const MAX_COUPON_LABEL = 24;

function makeId() {
  try {
    return globalThis.crypto?.randomUUID?.() ?? `c-${Date.now()}`;
  } catch {
    return `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// 금액 입력값을 숫자로. 쉬뽜·공백을 지우고, 읽을 수 없으면 0원.
export function parseAmount(value) {
  const raw = String(value ?? "")
    .trim()
    .replace(/[,\s]/g, "")
    .replace(/[−–—]/g, "-");
  if (!raw || raw === "-") return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

// 이름은 앞뒤 공백을 지우고 너무 길면 자른다. 금액은 1원 이상만 쿠폰으로 본다.
// 금액에 쉬뽜·공백이 섮여도 읽는다(‘5,000’ → 5000).
export function normalizeCoupon(coupon) {
  const amount = parseAmount(coupon?.amount);
  if (amount <= 0) return null;
  const rawLabel = String(coupon?.label ?? "").trim();
  const label = (rawLabel || DEFAULT_COUPON_LABEL).slice(0, MAX_COUPON_LABEL);
  const id = String(coupon?.id ?? "").trim() || makeId();
  return { id, label, amount };
}

export function normalizeCoupons(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const ids = new Set();
  for (const item of list) {
    const coupon = normalizeCoupon(item);
    if (!coupon || ids.has(coupon.id)) continue;
    ids.add(coupon.id);
    out.push(coupon);
  }
  return out;
}

// 발급할 쿠폰 하나를 만든다. 금액이 0원 이하면 null.
export function makeCoupon({ label, amount } = {}) {
  return normalizeCoupon({ id: makeId(), label, amount });
}

export function readCoupons() {
  const s = storage();
  if (!s) return [];
  try {
    const raw = s.getItem(COUPON_KEY);
    if (raw != null) {
      try {
        return normalizeCoupons(JSON.parse(raw));
      } catch {
        return [];
      }
    }
    // 예전 저장소가 있으면 새 저장소로 옮겨 두고 지운다.
    const legacy = s.getItem(LEGACY_COUPON_KEY);
    if (legacy == null) return [];
    let parsed = [];
    try {
      parsed = JSON.parse(legacy);
    } catch {
      parsed = [];
    }
    const list = normalizeCoupons(parsed);
    // 화면을 그리는 중에 알림이 돌지 않도록, 옮겨 담은 뒤에 변경을 알린다.
    writeCoupons(list, { mark: false });
    queueMicrotask(() => markPrefsChanged("coupons"));
    try {
      s.removeItem(LEGACY_COUPON_KEY);
    } catch {
      // 지우지 못해도 다음에 새 저장소를 먼저 읽으므로 문제없다.
    }
    return list;
  } catch {
    return [];
  }
}

export function writeCoupons(list, { mark = true } = {}) {
  const s = storage();
  const next = normalizeCoupons(list);
  if (!s) return next;
  try {
    s.setItem(COUPON_KEY, JSON.stringify(next));
    if (mark) markPrefsChanged("coupons");
  } catch {
    // 저장 공간이 없으면 이번 화면에서만 쓰도록 둔다.
  }
  return next;
}
