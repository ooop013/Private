// 견적 영수증을 HTML5 Canvas 2D로 직접 그린다.
// - 웹폰트는 앱에 이미 로드된 Galmuri11 / GalmuriMono11만 쓴다(외부 네트워크 폰트 없음).
// - 파츠 사진은 Data URL이면 그대로, Storage URL이면 crossOrigin="anonymous"로 시도하고
//   실패하거나 캔버스가 오염되면 픽셀 플레이스홀더로 대신한다.
// - 1배 좌표로 그린 뒤 scale(기본 2배)로 확대해 아이폰에서도 또렷하다.

import { barcodeBars, receiptNumber } from "./receipt";
import logoUrl from "../../assets/room9-receipt-logo.png";

export const RECEIPT_WIDTH = 380; // 1배 기준 폭
export const RECEIPT_SCALE = 2; // 저장 해상도 배율

const PAD = 26;
const EDGE = 9; // 위·아래 톱니 절취선 높이
const TOOTH = 12; // 톱니 한 칸 폭
const RIGHT = RECEIPT_WIDTH - PAD;

const INK = "#1d1a16";
const INK_SOFT = "#6e655c";
const INK_FAINT = "#a2957f";
const PAPER = "#faf6ee";
const PAPER_WHITE = "#ffffff";
const ACCENT = "#8c2f39";
const AMBER_SOFT = "#fbe9c8";

const FONT_UI = '"Galmuri11", "NeoDunggeunmo", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const FONT_NUM = '"GalmuriMono11", "Galmuri11", "NeoDunggeunmo", monospace';

// ── 폰트 ──────────────────────────────────────────────
let fontsPromise = null;

export function ensureReceiptFonts() {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  fontsPromise ??= (async () => {
    try {
      await Promise.all([
        document.fonts.load(`400 12px "Galmuri11"`, "룸나인 견적 영수증"),
        document.fonts.load(`700 12px "Galmuri11"`, "룸나인 견적 영수증"),
        document.fonts.load(`400 12px "GalmuriMono11"`, "0123456789원"),
      ]);
      await document.fonts.ready;
    } catch {
      // 폰트를 못 받아도 기본 글꼴로 그린다(빈 이미지보다 낫다).
    }
  })();
  return fontsPromise;
}

// ── 파츠 사진 ─────────────────────────────────────────
function loadImageElement(url) {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!/^data:/i.test(url)) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function loadPartImages(rows) {
  const map = new Map();
  const pending = [];
  for (const row of rows ?? []) {
    const url = row?.imageUrl;
    if (!url || map.has(url)) continue;
    map.set(url, null);
    pending.push(loadImageElement(url).then((img) => map.set(url, img)));
  }
  await Promise.all(pending);
  return map;
}

// 실제 room9 studio 픽셀 로고(타원형 올리브). 한 번만 불러온다.
let logoPromise = null;
export function loadReceiptLogo() {
  logoPromise ??= loadImageElement(logoUrl);
  return logoPromise;
}

// ── 그리기 도구 ───────────────────────────────────────
function fontOf(size, weight = 400, mono = false) {
  return `${weight} ${size}px ${mono ? FONT_NUM : FONT_UI}`;
}

function measure(ctx, str, size, weight, mono) {
  ctx.font = fontOf(size, weight, mono);
  return ctx.measureText(String(str)).width;
}

function drawText(ctx, str, x, y, { size = 10.5, weight = 400, mono = false, color = INK } = {}) {
  ctx.font = fontOf(size, weight, mono);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(String(str), x, y);
}

function drawRight(ctx, str, x, y, opts = {}) {
  ctx.font = fontOf(opts.size ?? 10.5, opts.weight ?? 400, opts.mono ?? false);
  ctx.fillStyle = opts.color ?? INK;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(String(str), x, y);
}

function drawSpaced(ctx, str, centerX, y, spacing, { size = 12, weight = 400, mono = false, color = INK, align = "center" } = {}) {
  ctx.font = fontOf(size, weight, mono);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const chars = Array.from(String(str));
  const widths = chars.map((c) => ctx.measureText(c).width);
  const totalW = widths.reduce((a, w) => a + w, 0) + spacing * Math.max(0, chars.length - 1);
  let x = align === "center" ? centerX - totalW / 2 : align === "right" ? centerX - totalW : centerX;
  chars.forEach((c, i) => {
    ctx.fillText(c, x, y);
    x += widths[i] + spacing;
  });
  return totalW;
}

function drawDashedLine(ctx, y, x0, x1, color = INK_FAINT, dash = [3, 3], width = 1) {
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
  ctx.restore();
}

// 작은 픽셀 다이아(십자) 장식
function drawDiamond(ctx, cx, cy, r, color = INK) {
  const t = Math.max(1, Math.round(r * 0.7));
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(cx - t / 2), Math.round(cy - r), t, Math.round(r * 2));
  ctx.fillRect(Math.round(cx - r), Math.round(cy - t / 2), Math.round(r * 2), t);
}

// 톱니 절취선까지 포함한 영수증 종이 윤곽
function paperPath(ctx, height, width) {
  const top = EDGE;
  const bottom = height - EDGE;
  ctx.beginPath();
  ctx.moveTo(0, top - EDGE);
  for (let x = 0; x < width; x += TOOTH) {
    const w = Math.min(TOOTH, width - x);
    ctx.lineTo(x + w / 2, top);
    ctx.lineTo(x + w, top - EDGE);
  }
  ctx.lineTo(width, bottom);
  for (let x = width; x > 0; x -= TOOTH) {
    const w = Math.min(TOOTH, x);
    ctx.lineTo(x - w / 2, bottom + EDGE);
    ctx.lineTo(x - w, bottom);
  }
  ctx.lineTo(0, top - EDGE);
  ctx.closePath();
}

function fitText(ctx, str, maxWidth, size, weight = 400, mono = false) {
  const text = String(str);
  if (measure(ctx, text, size, weight, mono) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && measure(ctx, `${cut}..`, size, weight, mono) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}..`;
}

// 파츠 아이콘을 동그란 사진칸에 꽉 차게(cover) 그린다.
function drawThumb(ctx, row, images, cx, cy, r) {
  const img = row.imageUrl ? images.get(row.imageUrl) : null;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = PAPER_WHITE;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  if (img && img.width > 0 && img.height > 0) {
    const scale = Math.max((r * 2) / img.width, (r * 2) / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  } else {
    // 사진이 없거나 못 불러왔을 때: 이름 두 글자를 넣은 픽셀 칸
    ctx.fillStyle = row.color ?? ACCENT;
    ctx.font = fontOf(8.5, 700, true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(row.initial ?? "✦", cx, cy + 0.5);
  }
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

// ── 본문 ─────────────────────────────────────────────
const LOGO_W = 136; // 816×456 원본을 3:1로 정수 축소(2배 저장 시 272×152 픽셀 그대로)
const LOGO_H = 76;

function drawBody(ctx, model, images, logo) {
  // 헤더: room9 studio 픽셀 로고
  const logoTop = EDGE + 20;
  const logoX = (RECEIPT_WIDTH - LOGO_W) / 2;
  if (logo && logo.width > 0) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(logo, logoX, logoTop, LOGO_W, LOGO_H);
    ctx.imageSmoothingEnabled = true;
    drawDiamond(ctx, logoX - 12, logoTop + LOGO_H / 2, 4, ACCENT);
    drawDiamond(ctx, logoX + LOGO_W + 12, logoTop + LOGO_H / 2, 4, ACCENT);
  } else {
    // 로고를 못 불러온 경우에만 글자로 대신한다.
    drawSpaced(ctx, "ROOM9", RECEIPT_WIDTH / 2, logoTop + 48, 6, { size: 32, weight: 700, color: INK });
  }

  let y = logoTop + LOGO_H + 15;
  drawSpaced(ctx, model.subtitle, RECEIPT_WIDTH / 2, y, 2.6, { size: 7.5, color: INK_SOFT });
  y += 17;
  drawSpaced(ctx, model.dateNote, RECEIPT_WIDTH / 2, y, 1, { size: 9.5, weight: 700, color: ACCENT });

  y += 12;
  drawDashedLine(ctx, y, PAD, RIGHT, INK_SOFT, [4, 3], 1);

  // 날짜 · 시간 · 견적번호
  y += 16;
  for (const row of model.meta) {
    drawText(ctx, row.label, PAD, y, { size: 7.5, mono: true, color: INK_FAINT });
    drawRight(ctx, row.value, RIGHT, y, { size: 9, mono: true, color: INK });
    y += 14;
  }

  y += 4;
  drawDashedLine(ctx, y, PAD, RIGHT, INK_SOFT, [4, 3], 1);
  y += 16;

  // 항목들
  for (const section of model.sections) {
    drawText(ctx, section.title, PAD, y, { size: 9, weight: 700, color: ACCENT });
    const tw = measure(ctx, section.title, 9, 700, false);
    drawDashedLine(ctx, y - 3, PAD + tw + 8, RIGHT, INK_FAINT, [2, 3], 1);
    y += 15;

    for (const row of section.rows) {
      const isPart = section.key === "parts";
      const thumbR = 11;
      const nameX = isPart ? PAD + thumbR * 2 + 8 : PAD;
      if (isPart) drawThumb(ctx, row, images, PAD + thumbR, y - 3.5, thumbR);

      const amountText = `${receiptNumber(row.amount)}원`;
      const amountW = measure(ctx, amountText, 10.5, 700, true);
      const qtyText = row.showQty ? `×${row.qty}` : "";
      const qtyW = qtyText ? measure(ctx, qtyText, 9, 700, true) + 4 : 0;
      const nameMax = RIGHT - nameX - amountW - qtyW - 8;
      const name = fitText(ctx, row.name, Math.max(24, nameMax), 10.5, isPart ? 700 : 400, false);

      drawText(ctx, name, nameX, y, { size: 10.5, weight: isPart ? 700 : 400, color: INK });
      if (qtyText) {
        const nameW = measure(ctx, name, 10.5, isPart ? 700 : 400, false);
        drawText(ctx, qtyText, nameX + nameW + 4, y, { size: 9, weight: 700, mono: true, color: ACCENT });
      }
      drawRight(ctx, amountText, RIGHT, y, { size: 10.5, weight: 700, mono: true, color: INK });
      y += isPart ? 26 : 15;

      // 세부 옵션(그라데이션 농도 등)
      for (const sub of row.subRows ?? []) {
        const subAmount = sub.amount === 0 ? "무료" : `${sub.amount > 0 ? "+" : "-"}${receiptNumber(Math.abs(sub.amount))}원`;
        const subAmountW = measure(ctx, subAmount, 9, 400, true);
        const subName = fitText(ctx, `· ${sub.name}`, Math.max(24, RIGHT - (PAD + 9) - subAmountW - 8), 9, 400, false);
        drawText(ctx, subName, PAD + 9, y, { size: 9, color: INK_SOFT });
        drawRight(ctx, subAmount, RIGHT, y, { size: 9, mono: true, color: INK_SOFT });
        y += 14;
      }
    }
    y += 7;
  }

  // 할인
  if (model.discounts.length > 0) {
    drawText(ctx, "할인", PAD, y, { size: 9, weight: 700, color: ACCENT });
    const tw = measure(ctx, "할인", 9, 700, false);
    drawDashedLine(ctx, y - 3, PAD + tw + 8, RIGHT, INK_FAINT, [2, 3], 1);
    y += 15;

    drawText(ctx, "소계", PAD, y, { size: 9.5, color: INK_SOFT });
    drawRight(ctx, `${receiptNumber(model.subtotal)}원`, RIGHT, y, { size: 9.5, mono: true, color: INK_SOFT });
    y += 15;

    for (const d of model.discounts) {
      const amountW = measure(ctx, `-${receiptNumber(d.amount)}원`, 10, 700, true);
      const label = fitText(ctx, d.label, Math.max(40, RIGHT - PAD - amountW - 8), 10, 400, false);
      drawText(ctx, label, PAD, y, { size: 10, color: INK });
      drawRight(ctx, `-${receiptNumber(d.amount)}원`, RIGHT, y, { size: 10, weight: 700, mono: true, color: ACCENT });
      y += 15;
    }
    y += 4;
  }

  // 합계 상자
  y += 6;
  const boxTop = y;
  const boxH = 54;
  ctx.fillStyle = PAPER_WHITE;
  ctx.fillRect(PAD - 6, boxTop, RIGHT - PAD + 12, boxH);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(PAD - 6, boxTop, RIGHT - PAD + 12, boxH);
  ctx.fillStyle = AMBER_SOFT;
  ctx.fillRect(PAD - 6, boxTop, RIGHT - PAD + 12, 4);

  drawText(ctx, "합계", PAD + 4, boxTop + 24, { size: 10.5, weight: 700, color: INK });
  drawText(ctx, "TOTAL", PAD + 4, boxTop + 40, { size: 7.5, mono: true, color: INK_FAINT });
  const totalSize = 23;
  const wonSize = 11;
  const wonW = measure(ctx, "원", wonSize, 700, true);
  const amountRight = RIGHT - 12 - wonW - 4;
  drawRight(ctx, model.totalText, amountRight, boxTop + 36, { size: totalSize, weight: 700, mono: true, color: INK });
  drawText(ctx, "원", amountRight + 7, boxTop + 36, { size: wonSize, weight: 700, color: INK });

  // 픽셀 바코드 (합계 상자 아래에 겹치지 않게 띄운다)
  const barcodeW = 190;
  const barcodeX = (RECEIPT_WIDTH - barcodeW) / 2;
  const barcodeBottom = boxTop + boxH + 44;
  ctx.fillStyle = INK;
  for (const bar of model.barcode.bars) {
    ctx.fillRect(barcodeX + bar.x, barcodeBottom - 30, Math.max(1, bar.w), 30);
  }
  y = barcodeBottom + 9;
  drawSpaced(ctx, model.barcode.text, RECEIPT_WIDTH / 2, y, 1.4, { size: 7.5, mono: true, color: INK_SOFT });

  y += 22;
  drawSpaced(ctx, model.thanks, RECEIPT_WIDTH / 2, y, 3, { size: 11, weight: 700, color: INK });
  y += 14;
  drawSpaced(ctx, model.footer, RECEIPT_WIDTH / 2, y, 0.6, { size: 7.5, color: INK_FAINT });

  // 안내 문구(2줄까지)
  y += 16;
  const maxW = RIGHT - PAD;
  const words = String(model.disclaimer).split("");
  let line = "";
  const lines = [];
  for (const ch of words) {
    if (measure(ctx, line + ch, 7, 400, false) > maxW) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  for (const l of lines.slice(0, 3)) {
    drawText(ctx, l, PAD, y, { size: 7, color: INK_FAINT });
    y += 10;
  }

  return y + EDGE - 2;
}

// ── 공개 API ──────────────────────────────────────────
export function renderReceiptCanvas(model, { images = new Map(), logo = null, scale = RECEIPT_SCALE } = {}) {
  const data = {
    ...model,
    barcode: {
      ...model.barcode,
      bars: model.barcode?.bars?.length
        ? model.barcode.bars
        : barcodeBars(model.barcode?.digits ?? "", 190),
    },
  };

  // 1) 높이를 재기 위해 한 번 그린다(글자 폭 측정 포함).
  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = RECEIPT_WIDTH * scale;
  measureCanvas.height = 10;
  const mctx = measureCanvas.getContext("2d");
  const bottom = drawBody(mctx, data, images, logo);
  const height = Math.ceil(bottom + EDGE + 6);

  // 2) 실제 캔버스에 종이를 깔고 같은 내용을 그린다.
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(RECEIPT_WIDTH * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);

  paperPath(ctx, height, RECEIPT_WIDTH);
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  ctx.stroke();

  drawBody(ctx, data, images, logo);
  return canvas;
}

// 버튼 한 번으로: 폰트 기다리기 → 파츠 사진 로드 → PNG 생성
export async function createReceiptPng(model) {
  await ensureReceiptFonts();

  const partRows = model.sections.find((s) => s.key === "parts")?.rows ?? [];
  const [images, logo] = await Promise.all([loadPartImages(partRows), loadReceiptLogo()]);

  const attempt = (map) => {
    const canvas = renderReceiptCanvas(model, { images: map, logo });
    return { canvas, dataUrl: canvas.toDataURL("image/png"), fileName: model.fileName };
  };

  try {
    return attempt(images);
  } catch {
    // Storage 사진이 캔버스를 오염시킨 경우: 사진 없이 다시 그린다.
    return attempt(new Map());
  }
}
