// 저장된 견적(quotes) 행을 다루는 작은 도우미들.
//
// quotes 테이블에는 base_menu · addons · parts · discount_percent · total_amount · memo 컬럼만 있다.
// 그래서 화면에서 고른 것을 그대로 되살리려면, 컬럼으로는 담기지 않는 값
// (기본메뉴 id·세부 옵션 id·할인 종류·정액 할인액·쿠폰)을 memo 끝에 표시와 함께 남겨 둔다.
//   memo = "할인 요약 글 · @@room9quote:{...json...}"
// 표시에 쓰는 앞부분은 사람이 읽는 글이라, 옛 견적처럼 표시가 없는 memo도 그대로 읽힌다.

export const QUOTE_META_MARK = "@@room9quote:";

function pad(n) {
  return String(n).padStart(2, "0");
}

export function encodeMemo(text, meta) {
  const head = String(text ?? "").trim();
  if (!meta) return head || null;
  let json;
  try {
    json = JSON.stringify(meta);
  } catch {
    json = "";
  }
  if (!json) return head || null;
  return head ? `${head} ${QUOTE_META_MARK}${json}` : `${QUOTE_META_MARK}${json}`;
}

export function decodeMemo(memo) {
  const raw = String(memo ?? "");
  const at = raw.indexOf(QUOTE_META_MARK);
  if (at < 0) return { text: raw.trim(), meta: null };
  const text = raw.slice(0, at).replace(/[·\s]+$/, "").trim();
  const jsonText = raw.slice(at + QUOTE_META_MARK.length).trim();
  try {
    const parsed = JSON.parse(jsonText);
    return { text, meta: parsed && typeof parsed === "object" ? parsed : null };
  } catch {
    return { text, meta: null };
  }
}

export function quoteRowDate(row) {
  if (!row) return null;
  if (row.created_at) {
    const d = new Date(row.created_at);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const ymd = String(row.quote_date ?? "").trim();
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return null;
}

export function quoteRowDateText(row) {
  const d = quoteRowDate(row);
  if (!d) return "";
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function idOf(row) {
  return row?.id != null ? String(row.id) : null;
}

// 저장된 견적 한 줄을 견적 작성 화면의 드래프트 모양으로 되돌린다.
export function quoteRowToDraft(row) {
  const meta = decodeMemo(row?.memo).meta ?? {};
  const base = row?.base_menu && typeof row.base_menu === "object" ? row.base_menu : null;

  const optionIds = Array.isArray(meta.optionIds)
    ? meta.optionIds.filter((x) => typeof x === "string" && x)
    : [];
  const savedBaseOptions = Array.isArray(base?.options) ? base.options : [];
  const selectedOptions = optionIds.length
    ? optionIds
    : savedBaseOptions.map((o) => (typeof o?.id === "string" ? o.id : null)).filter(Boolean);

  const addonQty = {};
  for (const rowAddon of Array.isArray(row?.addons) ? row.addons : []) {
    const id = idOf(rowAddon);
    const qty = Math.round(Number(rowAddon?.qty) || 0);
    if (!id || qty <= 0) continue;
    addonQty[id] = (addonQty[id] ?? 0) + qty;
  }

  const partQty = {};
  const gradeQty = {};
  for (const rowPart of Array.isArray(row?.parts) ? row.parts : []) {
    const id = idOf(rowPart);
    const qty = Math.round(Number(rowPart?.qty) || 0);
    if (!id || qty <= 0) continue;
    const gradeId = rowPart?.gradeId != null ? String(rowPart.gradeId) : "";
    if (gradeId) {
      gradeQty[id] = { ...(gradeQty[id] ?? {}), [gradeId]: (gradeQty[id]?.[gradeId] ?? 0) + qty };
    } else {
      partQty[id] = (partQty[id] ?? 0) + qty;
    }
  }
  // 예전에 등급 정보 없이 저장된 견적은 memo에 남은 등급 수량으로 살린다.
  if (Object.keys(gradeQty).length === 0 && meta.gradeQty && typeof meta.gradeQty === "object") {
    for (const [partId, inner] of Object.entries(meta.gradeQty)) {
      if (!inner || typeof inner !== "object") continue;
      const picked = {};
      for (const [gradeId, raw] of Object.entries(inner)) {
        const qty = Math.round(Number(raw) || 0);
        if (gradeId && qty > 0) picked[gradeId] = qty;
      }
      if (Object.keys(picked).length) {
        gradeQty[partId] = picked;
        delete partQty[partId];
      }
    }
  }

  const flat = Math.round(Number(meta.flat) || 0);
  return {
    selectedBase: idOf(base) ?? "",
    selectedOptions,
    addonQty,
    partQty,
    gradeQty,
    selectedDiscount: typeof meta.discountId === "string" && meta.discountId ? meta.discountId : "none",
    flatDiscount: flat > 0 ? String(flat) : "0",
    appliedCouponId: typeof meta.couponId === "string" ? meta.couponId : "",
  };
}

// 목록 카드에 보여 줄 요약: 기본메뉴 이름 · 담은 항목 몇 개 · 총액 · 메모
export function quoteRowSummary(row, { maxItems = 4 } = {}) {
  const base = row?.base_menu && typeof row.base_menu === "object" ? row.base_menu : null;
  const baseName = String(base?.name ?? "").trim();
  const optionNames = (Array.isArray(base?.options) ? base.options : [])
    .map((o) => String(o?.label ?? "").trim())
    .filter(Boolean);

  const items = [];
  for (const a of Array.isArray(row?.addons) ? row.addons : []) {
    const name = String(a?.name ?? "").trim();
    if (!name) continue;
    const qty = Math.round(Number(a?.qty) || 1);
    items.push(qty > 1 ? `${name} ×${qty}` : name);
  }
  for (const p of Array.isArray(row?.parts) ? row.parts : []) {
    const name = String(p?.name ?? "").trim();
    if (!name) continue;
    const qty = Math.round(Number(p?.qty) || 1);
    items.push(qty > 1 ? `${name} ×${qty}` : name);
  }

  const shown = items.slice(0, maxItems);
  const rest = items.length - shown.length;

  return {
    baseName: baseName || "기본메뉴 없음",
    optionNames,
    itemCount: items.length,
    itemsText: items.length
      ? `${shown.join(", ")}${rest > 0 ? ` 외 ${rest}개` : ""}`
      : "",
    total: Math.round(Number(row?.total_amount) || 0),
    memoText: decodeMemo(row?.memo).text,
    dateText: quoteRowDateText(row),
  };
}
