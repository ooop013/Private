// 파츠 사진을 Supabase Storage 없이 parts.image_url(text)에 바로 저장하기 위한 변환기.
// Storage 'parts' 버킷의 RLS/용량 정책에 막혀도 사진 등록·수정이 되도록
// 브라우저 Canvas로 128px 이하 Data URL을 만든다.

export const PART_IMAGE_MAX_PX = 128;
export const PART_IMAGE_RETRY_PX = 96;
export const PART_IMAGE_MIN_PX = 64;
export const PART_IMAGE_MAX_BYTES = 100 * 1024;

// 알파 채널이 살아 있어야 하는 형식(도트·스티커·라인아트).
const ALPHA_SAFE_TYPES = ["image/png", "image/webp", "image/gif", "image/svg+xml"];

// 원본 비율을 유지하며 maxPx 안으로 줄인다. 원본이 작으면 늘리지 않는다.
export function fitImageSize(width, height, maxPx = PART_IMAGE_MAX_PX) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0) return { width: 1, height: 1, scale: 1, resized: false };
  const scale = Math.min(1, maxPx / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
    resized: scale < 1,
  };
}

// Data URL의 실제 바이트 수(대략 base64 길이에서 역산).
export function dataUrlBytes(dataUrl) {
  if (typeof dataUrl !== "string") return 0;
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return 0;
  const body = dataUrl.slice(comma + 1);
  if (!body) return 0;
  const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
}

// 투명한 부분이 있거나 원본이 PNG 계열이면 알파를 지키는 PNG로, 일반 사진은 WebP로.
export function pickDataUrlType(fileType, hasTransparency) {
  if (hasTransparency) return "image/png";
  if (ALPHA_SAFE_TYPES.includes(String(fileType || "").toLowerCase())) return "image/png";
  return "image/webp";
}

// 사진은 부드럽게(보간 켜기), 작은 픽셀 아이콘을 줄일 때는 보간을 꺼서 도트가 뭉개지지 않게.
export function pickSmoothing(fileType, resized, sourceMaxPx = 0) {
  if (!resized) return true;
  const looksLikeIcon =
    ALPHA_SAFE_TYPES.includes(String(fileType || "").toLowerCase()) &&
    sourceMaxPx > 0 &&
    sourceMaxPx <= 256;
  return !looksLikeIcon;
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("사진 파일을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요."));
    };
    img.src = url;
  });
}

function detectTransparency(ctx, width, height) {
  try {
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true;
    }
  } catch {
    // 픽셀을 읽을 수 없는 브라우저 환경이면 알파 없음으로 보고 WebP로 저장한다.
    return false;
  }
  return false;
}

// 파일 → 128px 이하 Data URL. 100KB가 넘으면 96px → 64px로 한 번 더 줄여 본다.
export async function compressPartImage(
  file,
  { maxPx = PART_IMAGE_MAX_PX, maxBytes = PART_IMAGE_MAX_BYTES } = {}
) {
  if (!file) throw new Error("사진 파일이 없어요.");
  const img = await loadImageElement(file);
  const sourceW = img.naturalWidth || img.width || 0;
  const sourceH = img.naturalHeight || img.height || 0;
  if (!sourceW || !sourceH) throw new Error("사진 크기를 읽지 못했어요.");

  const steps = [
    { size: maxPx, quality: 0.86 },
    { size: Math.min(PART_IMAGE_RETRY_PX, maxPx), quality: 0.8 },
    { size: Math.min(PART_IMAGE_MIN_PX, maxPx), quality: 0.72 },
  ];

  let smallest = "";
  for (const step of steps) {
    const fit = fitImageSize(sourceW, sourceH, step.size);
    const canvas = document.createElement("canvas");
    canvas.width = fit.width;
    canvas.height = fit.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("이 브라우저에서는 사진을 변환할 수 없어요.");

    // clearRect로 투명 배경을 유지한다(도트/스티커 PNG).
    ctx.clearRect(0, 0, fit.width, fit.height);
    const smoothing = pickSmoothing(file.type, fit.resized, Math.max(sourceW, sourceH));
    ctx.imageSmoothingEnabled = smoothing;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, fit.width, fit.height);

    const hasTransparency = detectTransparency(ctx, fit.width, fit.height);
    const type = pickDataUrlType(file.type, hasTransparency);
    const dataUrl = canvas.toDataURL(type, step.quality);
    if (!dataUrl || dataUrl === "data:,") continue;

    if (dataUrlBytes(dataUrl) <= maxBytes) return dataUrl;
    smallest = dataUrl;
  }

  if (smallest) return smallest;
  throw new Error("사진을 저장할 수 있는 형식으로 변환하지 못했어요. 다른 사진으로 다시 시도해 주세요.");
}
