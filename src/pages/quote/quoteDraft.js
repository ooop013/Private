// 견적 작성 중인 내용을 브라우저(localStorage)에 그때그때 남긴다.
// 아이폰에서 카톡 사진을 보러 나갔다 돌아오면 페이지가 새로 열리는데,
// 그때까지 담아 둔 기본메뉴·옵션·파츠·할인이 사라지지 않고 그대로 다시 뜨게 하는 것이 목적이다.
//
// - 계정마다 따로 남긴다(같은 브라우저에서 다른 계정으로 들어와도 섞이지 않게).
// - DB에 없는 옛 메뉴·파츠 id가 남아 있어도 값만 들고 있을 뿐이라 화면이 깨지지 않는다.
//   (목록에 없는 id는 화면에 그려지지도, 합계에 잡히지도 않는다.)
// - 아무것도 안 담은 빈 상태는 저장하지 않고 지운다.

export const DRAFT_VERSION = 1;

const KEY_PREFIX = "room9_quote_draft_v1";

export function draftKey(userId) {
  return userId ? `${KEY_PREFIX}_${userId}` : KEY_PREFIX;
}

function numberMap(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    const n = Math.round(Number(raw));
    if (key && Number.isFinite(n) && n > 0) out[key] = n;
  }
  return out;
}

function nestedNumberMap(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, inner] of Object.entries(value)) {
    if (!key) continue;
    const picked = numberMap(inner);
    if (Object.keys(picked).length) out[key] = picked;
  }
  return out;
}

// 어떤 모양의 값이 들어와도 화면이 받아들일 수 있는 모양으로 다듬는다.
export function normalizeDraft(input) {
  const d = input && typeof input === "object" ? input : {};
  const flat = d.flatDiscount == null ? "0" : String(d.flatDiscount);
  return {
    selectedBase: typeof d.selectedBase === "string" ? d.selectedBase : "",
    selectedOptions: Array.isArray(d.selectedOptions)
      ? d.selectedOptions.filter((x) => typeof x === "string" && x)
      : [],
    addonQty: numberMap(d.addonQty),
    partQty: numberMap(d.partQty),
    gradeQty: nestedNumberMap(d.gradeQty),
    selectedDiscount: typeof d.selectedDiscount === "string" && d.selectedDiscount ? d.selectedDiscount : "none",
    flatDiscount: flat,
    appliedCouponId: typeof d.appliedCouponId === "string" ? d.appliedCouponId : "",
  };
}

export function isEmptyDraft(draft) {
  const d = normalizeDraft(draft);
  return (
    !d.selectedBase &&
    d.selectedOptions.length === 0 &&
    Object.keys(d.addonQty).length === 0 &&
    Object.keys(d.partQty).length === 0 &&
    Object.keys(d.gradeQty).length === 0 &&
    (d.selectedDiscount === "none" || !d.selectedDiscount) &&
    !(Math.abs(Number(d.flatDiscount) || 0) > 0) &&
    !d.appliedCouponId
  );
}

// 저장된 드래프트를 읽는다. 없거나 망가졌으면 null.
export function readDraft(userId) {
  try {
    const raw = localStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const draft = normalizeDraft(parsed);
    return isEmptyDraft(draft) ? null : draft;
  } catch {
    return null;
  }
}

// 지금 담아 둔 내용을 저장한다. 빈 상태면 저장본을 지운다.
export function writeDraft(userId, draft) {
  try {
    if (isEmptyDraft(draft)) {
      localStorage.removeItem(draftKey(userId));
      return true;
    }
    localStorage.setItem(
      draftKey(userId),
      JSON.stringify({ v: DRAFT_VERSION, savedAt: new Date().toISOString(), ...normalizeDraft(draft) })
    );
    return true;
  } catch {
    // 저장 공간이 막혀 있어도 견적 자체는 계속 쓸 수 있어야 하므로 조용히 넘어간다.
    return false;
  }
}

export function clearDraft(userId) {
  try {
    localStorage.removeItem(draftKey(userId));
    return true;
  } catch {
    return false;
  }
}
