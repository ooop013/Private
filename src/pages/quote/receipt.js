// 견적 내용을 ‘영수증’ 이미지로 그리기 위한 순수 데이터 모델.
// Canvas 코드와 분리해 두어 Node에서 그대로 단위 테스트할 수 있다.
// (receiptCanvas.js가 이 모델을 받아 2배 해상도로 그린다.)

export const RECEIPT_TITLE = "ROOM9";
export const RECEIPT_SUBTITLE = "NAIL SALON · RECEIPT";
export const RECEIPT_DATE_NOTE = "룸나인 견적 영수증";
export const RECEIPT_THANKS = "THANK YOU";
export const RECEIPT_FOOTER = "room9 · 대구 수성구 알파시티";
export const RECEIPT_DISCLAIMER = "* 실제 손톱 상태·디자인 디테일에 따라 조정될 수 있어요.";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const pad2 = (n) => String(n).padStart(2, "0");

// 금액 표기: 25000 → "25,000" (원 단위는 영수증에서 따로 붙인다)
export function receiptNumber(n) {
  return new Intl.NumberFormat("ko-KR").format(Math.round(Number(n) || 0));
}

// 세부 옵션처럼 부호가 필요한 금액: +3,000 / -3,000 / 0원이면 "무료"
export function receiptSignedNumber(n) {
  const v = Math.round(Number(n) || 0);
  if (v === 0) return "무료";
  return `${v > 0 ? "+" : "-"}${receiptNumber(Math.abs(v))}`;
}

// 영수증에 찍히는 날짜·시간 정보. 앱과 같은 로컬 시간대를 쓴다.
export function receiptDateInfo(input = new Date()) {
  const d = input instanceof Date ? input : new Date(input);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const y = safe.getFullYear();
  const m = safe.getMonth() + 1;
  const day = safe.getDate();
  const compact = `${y}${pad2(m)}${pad2(day)}`;
  const hhmm = `${pad2(safe.getHours())}${pad2(safe.getMinutes())}`;
  return {
    ymd: `${y}-${pad2(m)}-${pad2(day)}`,
    compact,
    hhmm,
    label: `${y}. ${pad2(m)}. ${pad2(day)} (${WEEKDAYS[safe.getDay()]})`,
    time: `${pad2(safe.getHours())}:${pad2(safe.getMinutes())}`,
  };
}

// 다운로드·공유에 쓰는 파일 이름
export function receiptFileName(date = new Date()) {
  return `room9-receipt-${receiptDateInfo(date).compact}.png`;
}

// 견적 번호: R9-20261128-0010
export function receiptCode(date = new Date()) {
  const info = receiptDateInfo(date);
  return `R9-${info.compact}-${info.hhmm}`;
}

// 바코드에 찍히는 16자리 숫자 (날짜 + 시각 + 금액 뒤 4자리)
export function barcodeDigits(date = new Date(), total = 0) {
  const info = receiptDateInfo(date);
  const tail = String(Math.abs(Math.round(Number(total) || 0)) % 10000).padStart(4, "0");
  return `${info.compact}${info.hhmm}${tail}`;
}

// 16자리를 4개씩 띄워 사람이 읽는 형태로
export function barcodeText(digits) {
  return String(digits ?? "").replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ");
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// 같은 숫자열이면 항상 같은 굵기·간격의 막대가 나오도록 고정 시드 난수를 쓴다.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 픽셀 바코드 막대 목록: [{ x, w }] (1배 기준 폭 단위)
export function barcodeBars(digits, width = 190) {
  const total = Math.max(0, Math.round(Number(width) || 0));
  if (!total) return [];
  const rand = mulberry32(hashString(`${digits}|${total}`));
  const bars = [];
  let x = 0;
  while (x < total) {
    const w = 1 + Math.floor(rand() * 3);
    bars.push({ x, w: Math.min(w, total - x) });
    x += w + 1 + Math.floor(rand() * 2);
  }
  return bars;
}

// 파츠 사진이 없을 때 넣을 두 글자(예: ‘크롬 스톤’ → ‘크스’, ‘하트’ → ‘하트’)
export function partInitials(name) {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "✦";
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`;
  return words[0].slice(0, 2);
}

// 플레이스홀더 색: 이름마다 항상 같은 색을 고른다.
const PLACEHOLDER_COLORS = ["#8c2f39", "#4a634d", "#b9791f"];
export function placeholderColor(name) {
  return PLACEHOLDER_COLORS[hashString(String(name ?? "")) % PLACEHOLDER_COLORS.length];
}

function menuRows(list, { qtyAlways = false } = {}) {
  return (Array.isArray(list) ? list : [])
    .map((item) => {
      const qty = Math.max(1, Math.round(Number(item?.qty) || 1));
      const amount =
        item?.amount != null
          ? Math.round(Number(item.amount) || 0)
          : Math.round(Number(item?.price) || 0) * qty;
      return {
        name: String(item?.name ?? ""),
        qty,
        showQty: qtyAlways || qty > 1,
        amount,
        subRows: [],
        imageUrl: null,
      };
    })
    .filter((row) => row.name);
}

function sumRows(rows) {
  return rows.reduce((a, r) => a + r.amount + r.subRows.reduce((s, x) => s + x.amount, 0), 0);
}

// Builder의 현재 선택을 영수증 모델로 바꾼다.
// 기본메뉴(세부 옵션 포함) · 추가메뉴 · 추가 옵션 · 담은 파츠 · 할인 · 합계가 모두 들어간다.
export function buildReceiptModel({
  date = new Date(),
  base = null,
  addons = [],
  care = [],
  parts = [],
  discounts = [],
  subtotal = null,
  total = null,
} = {}) {
  const info = receiptDateInfo(date);
  const sections = [];

  if (base && String(base.name ?? "").trim()) {
    const baseAmount = Math.round(Number(base.price) || 0);
    const optionRows = (Array.isArray(base.options) ? base.options : [])
      .map((o) => ({
        name: String(o?.label ?? o?.name ?? ""),
        amount: Math.round(Number(o?.price) || 0),
      }))
      .filter((o) => o.name);
    const rows = [
      { name: String(base.name), qty: 1, showQty: false, amount: baseAmount, subRows: optionRows, imageUrl: null },
    ];
    sections.push({ key: "base", title: "기본메뉴", rows });
  }

  const addonRows = menuRows(addons);
  if (addonRows.length) sections.push({ key: "addons", title: "추가메뉴", rows: addonRows });

  const careRows = menuRows(care);
  if (careRows.length) sections.push({ key: "care", title: "추가 옵션", rows: careRows });

  const partRows = (Array.isArray(parts) ? parts : [])
    .filter((p) => String(p?.name ?? "").trim())
    .map((p) => {
      const qty = Math.max(1, Math.round(Number(p?.qty) || 1));
      const amount =
        p?.amount != null
          ? Math.round(Number(p.amount) || 0)
          : Math.round(Number(p?.price) || 0) * qty;
      const name = String(p.name);
      const url = typeof p.imageUrl === "string" ? p.imageUrl : p?.image_url;
      return {
        name,
        qty,
        showQty: true,
        amount,
        subRows: [],
        imageUrl: typeof url === "string" && url ? url : null,
        initial: partInitials(name),
        color: placeholderColor(name),
      };
    });
  if (partRows.length) sections.push({ key: "parts", title: "담은 파츠 & 개당아트", rows: partRows });

  const discountRows = (Array.isArray(discounts) ? discounts : [])
    .map((d) => ({
      label: String(d?.label ?? "").trim() || "할인",
      amount: Math.max(0, Math.round(Number(d?.amount) || 0)),
    }))
    .filter((d) => d.amount > 0);

  const computedSubtotal = sections.reduce((a, s) => a + sumRows(s.rows), 0);
  const sub = Math.round(Number(subtotal ?? computedSubtotal) || 0);
  const discountTotal = discountRows.reduce((a, d) => a + d.amount, 0);
  const computed = Math.max(0, sub - discountTotal);
  const finalTotal = total == null ? computed : Math.max(0, Math.round(Number(total) || 0));

  return {
    title: RECEIPT_TITLE,
    subtitle: RECEIPT_SUBTITLE,
    dateNote: RECEIPT_DATE_NOTE,
    date: info,
    code: receiptCode(date),
    meta: [
      { label: "DATE", value: info.label },
      { label: "TIME", value: info.time },
      { label: "NO.", value: receiptCode(date) },
    ],
    sections,
    discounts: discountRows,
    subtotal: sub,
    discountTotal,
    total: finalTotal,
    totalText: receiptNumber(finalTotal),
    barcode: { digits: barcodeDigits(date, finalTotal), text: barcodeText(barcodeDigits(date, finalTotal)) },
    footer: RECEIPT_FOOTER,
    thanks: RECEIPT_THANKS,
    disclaimer: RECEIPT_DISCLAIMER,
    fileName: receiptFileName(date),
    isEmpty: sections.length === 0 && discountRows.length === 0,
  };
}
