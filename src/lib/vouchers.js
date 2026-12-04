// 증빙보관함(윈도우 95 탐색기) 데이터 계층.
//
// 재료비(expenses) 한 건에는 영수증 사진이 1장만 붙는 구조라,
// 세무 확인용 캡처(이체내역·DM·거래명세서)를 여러 장 붙이려면 별도 목록이 필요하다.
// DB 스키마는 건드리지 않고, 견적 설정·고정지출과 같은 방식(Supabase user metadata)으로
// 목록을 계정에 올린다. 사진 원본은 기존 `receipts` 버킷에 올린다.
//   · 폰에서 올린 사진이 PC에서도 보이고, 그 반대도 되게 하는 것이 목적.
//   · localStorage는 오프라인·즉시 읽기용 1차 저장소.
//
// voucher = {
//   id, date: "YYYY-MM-DD", title, memo, amount: number|null,
//   expenseId: uuid|null,           // 연결된 재료비 항목
//   files: [{ path, thumb, name, size, type }],
//   createdAt, updatedAt
// }

import { supabase, SUPABASE_URL } from "./supabase";

export const VOUCHERS_META_KEY = "room9_vouchers_v1";
export const VOUCHERS_STORAGE_KEY = "room9_vouchers_v1";
export const VOUCHER_BUCKET = "receipts";

const MAX_FILES = 30;

export function emptyVoucherState() {
  return { v: 1, items: [], years: [], updatedAt: 0 };
}

function numOrNull(v) {
  if (v === "" || v == null) return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normalizeFile(raw) {
  if (!raw || typeof raw !== "object") return null;
  const path = typeof raw.path === "string" ? raw.path : "";
  if (!path) return null;
  return {
    path,
    thumb: typeof raw.thumb === "string" ? raw.thumb : "",
    name: typeof raw.name === "string" ? raw.name : "",
    size: Number(raw.size) || 0,
    type: typeof raw.type === "string" ? raw.type : "",
  };
}

export function normalizeVoucher(raw) {
  if (!raw || typeof raw !== "object") return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : "";
  if (!date) return null;
  const files = (Array.isArray(raw.files) ? raw.files : []).map(normalizeFile).filter(Boolean);
  if (files.length === 0) return null;
  return {
    id: String(raw.id || `v-${date}-${Math.random().toString(36).slice(2, 10)}`),
    date,
    title: typeof raw.title === "string" ? raw.title.trim() : "",
    memo: typeof raw.memo === "string" ? raw.memo : "",
    amount: numOrNull(raw.amount),
    expenseId: raw.expenseId ? String(raw.expenseId) : null,
    files,
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function normalizeVoucherState(raw) {
  if (!raw || typeof raw !== "object") return emptyVoucherState();
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map(normalizeVoucher)
    .filter(Boolean)
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : b.date.localeCompare(a.date)));
  const years = (Array.isArray(raw.years) ? raw.years : [])
    .map((y) => Number(y))
    .filter((y) => Number.isInteger(y) && y > 1990 && y < 2200);
  return { v: 1, items, years: [...new Set(years)].sort(), updatedAt: Number(raw.updatedAt) || 0 };
}

export function readLocalVouchers() {
  try {
    const raw = localStorage.getItem(VOUCHERS_STORAGE_KEY);
    if (!raw) return emptyVoucherState();
    return normalizeVoucherState(JSON.parse(raw));
  } catch {
    return emptyVoucherState();
  }
}

export function writeLocalVouchers(state) {
  const normalized = normalizeVoucherState(state);
  try {
    localStorage.setItem(VOUCHERS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // 저장 공간이 모자라면 화면 상태만 유지한다.
  }
  return normalized;
}

// ── 구독(화면 여러 곳이 같은 목록을 본다) ──────────────────────
let cache = null;
const listeners = new Set();

export function getVouchers() {
  if (!cache) cache = readLocalVouchers();
  return cache;
}

function setCache(state) {
  cache = writeLocalVouchers(state);
  listeners.forEach((fn) => {
    try {
      fn(cache);
    } catch {
      // 리스너 오류는 무시
    }
  });
  return cache;
}

export function subscribeVouchers(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// 계정(서버)에 올라온 목록을 우선하고, 이 브라우저가 더 새로우면 그대로 쓴다.
export async function loadVouchers() {
  const local = getVouchers();
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) return local;
    const remoteRaw = data.user.user_metadata?.[VOUCHERS_META_KEY];
    if (!remoteRaw) return local;
    const remote = normalizeVoucherState(remoteRaw);
    if (remote.updatedAt >= local.updatedAt) return setCache(remote);
    // 이 브라우저에만 있는 최신 변경을 서버로 올린다.
    await supabase.auth.updateUser({ data: { [VOUCHERS_META_KEY]: local } });
    return local;
  } catch {
    return local;
  }
}

export async function saveVouchers(state) {
  const payload = { ...normalizeVoucherState(state), updatedAt: Date.now() };
  setCache(payload);
  try {
    const { error } = await supabase.auth.updateUser({
      data: { [VOUCHERS_META_KEY]: payload },
    });
    return { state: payload, error: error ? error.message : null };
  } catch (err) {
    return { state: payload, error: err?.message || "동기화 실패" };
  }
}

// 최신 목록을 기준으로 고치고 저장한다(다른 화면에서 방금 추가한 것도 유지).
export async function updateVouchers(mutator) {
  const prev = getVouchers();
  const draft = JSON.parse(JSON.stringify(prev));
  const next = mutator(draft) || draft;
  return saveVouchers(next);
}

// ── 조회 도우미 ────────────────────────────────────────────────
export function voucherYear(v) {
  return Number(String(v.date).slice(0, 4));
}

export function yearsWithVouchers(state) {
  const set = new Set(state.items.map(voucherYear));
  (state.years || []).forEach((y) => set.add(Number(y)));
  return [...set].filter(Boolean).sort((a, b) => b - a);
}

export function vouchersInYear(state, year) {
  return state.items.filter((v) => voucherYear(v) === Number(year));
}

export function vouchersForExpense(state, expenseId) {
  if (!expenseId) return [];
  return state.items.filter((v) => v.expenseId === expenseId);
}

// 파일명 표시: 04.08_네일바요_DM.jpg
export function displayFileName(v, file, index = 0) {
  const [, m, d] = String(v.date).split("-");
  const title = (v.title || "증빙").replace(/\s+/g, "_").replace(/[\\/:*?"<>|]/g, "");
  const src = file?.name || "";
  const ext = (src.includes(".") ? src.split(".").pop() : "jpg").toLowerCase();
  const suffix = v.files.length > 1 ? `_${index + 1}` : "";
  return `${m}.${d}_${title}${suffix}.${ext}`;
}

export function voucherAmountLabel(v) {
  if (v.amount == null) return "";
  return `${Number(v.amount).toLocaleString("ko-KR")}원`;
}

// ── 파일 업로드/주소 ───────────────────────────────────────────
async function makeThumb(file) {
  if (!file.type?.startsWith("image/")) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const max = 420;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));
  } catch {
    return null;
  }
}

export async function uploadVoucherFiles(userId, files) {
  const list = Array.from(files || []).slice(0, MAX_FILES);
  const out = [];
  for (const file of list) {
    const ext = (file.name?.includes(".") ? file.name.split(".").pop() : "jpg").toLowerCase();
    // 기존 영수증 사진과 같은 저장 모양새(`${user_id}/파일`)를 쓴다.
    // `receipts` 버킷의 저장 정책이 이 모양으로만 열려 있어, 하위 폴더를 만들면 400으로 막힌다.
    const id = crypto.randomUUID();
    const path = `${userId}/${id}.${ext}`;
    const up = await supabase.storage.from(VOUCHER_BUCKET).upload(path, file, {
      contentType: file.type || undefined,
      upsert: false,
    });
    if (up.error) {
      // storage-js는 응답 본문을 못 읽으면 "HTTP 400 error"만 남긴다.
      // 원인(권한·용량·형식)을 알 수 있게 실제 응답을 한 번 더 확인한다.
      let detail = "";
      try {
        const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
        const { data: sess } = await supabase.auth.getSession();
        const probe = async (label, auth, body) => {
          const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${VOUCHER_BUCKET}/${path}`, {
            method: "POST",
            headers: { apikey: key, Authorization: `Bearer ${auth}`, "content-type": "image/jpeg" },
            body,
          });
          const text = await res.text();
          return `${label}=${res.status}:${text.replace(/\s+/g, " ").slice(0, 120)}`;
        };
        const tok = sess?.session?.access_token || "";
        const md = sess?.session?.user?.user_metadata || {};
        const sizes = Object.entries(md)
          .map(([k, v]) => `${k}=${JSON.stringify(v)?.length || 0}`)
          .sort((a, b) => Number(b.split("=")[1]) - Number(a.split("=")[1]))
          .slice(0, 6)
          .join(", ");
        const inner = (md.quote_prefs_v1 && md.quote_prefs_v1.keys)
          ? Object.entries(md.quote_prefs_v1.keys)
              .map(([k, v]) => `${k}=${JSON.stringify(v)?.length || 0}`)
              .sort((a, b) => Number(b.split("=")[1]) - Number(a.split("=")[1]))
              .slice(0, 6)
              .join(", ")
          : "";
        detail = ` [token=${tok.length} md:${sizes} | prefs:${inner}` + " [" + [
          await probe("jwt+file", sess?.session?.access_token || "", file),
          await probe("key+file", key, file),
          await probe("jwt+json", tok, JSON.stringify({ a: 1 })),
        ].join(" | ") + "]";
      } catch (e) {
        detail = ` [진단 실패: ${e?.message || e}]`;
      }
      throw new Error(`업로드 실패(${file.name}): ${up.error.message}${detail}`);
    }

    // 원본은 그대로 두고, 목록용 작은 썸네일만 따로 만든다.
    let thumb = "";
    const blob = await makeThumb(file);
    if (blob) {
      const thumbPath = `${userId}/thumb_${id}.jpg`;
      const t = await supabase.storage
        .from(VOUCHER_BUCKET)
        .upload(thumbPath, blob, { contentType: "image/jpeg", upsert: true });
      if (!t.error) thumb = thumbPath;
    }
    out.push({ path, thumb, name: file.name || "", size: file.size || 0, type: file.type || "" });
  }
  return out;
}

export async function removeVoucherFiles(files) {
  const paths = (files || []).flatMap((f) => [f.path, f.thumb].filter(Boolean));
  if (paths.length === 0) return;
  await supabase.storage.from(VOUCHER_BUCKET).remove(paths);
}

export async function signedUrls(paths, expires = 3600) {
  const wanted = [...new Set((paths || []).filter(Boolean))];
  const map = {};
  if (wanted.length === 0) return map;
  const { data, error } = await supabase.storage
    .from(VOUCHER_BUCKET)
    .createSignedUrls(wanted, expires);
  if (error || !data) return map;
  data.forEach((row, i) => {
    if (row?.signedUrl) map[wanted[i]] = row.signedUrl;
  });
  return map;
}

// 연결할 재료비 항목 목록(해당 연도)
export async function loadMaterialExpenses(year) {
  const y = Number(year);
  const { data, error } = await supabase
    .from("expenses")
    .select("id,expense_date,amount,category,memo")
    .eq("kind", "material")
    .gte("expense_date", `${y}-01-01`)
    .lte("expense_date", `${y}-12-31`)
    .order("expense_date", { ascending: false });
  if (error) return [];
  return data ?? [];
}

export async function downloadVoucherFile(file, name) {
  const { data, error } = await supabase.storage
    .from(VOUCHER_BUCKET)
    .createSignedUrl(file.path, 600, { download: name });
  if (error || !data?.signedUrl) throw new Error("다운로드 주소를 만들지 못했습니다.");
  const a = document.createElement("a");
  a.href = data.signedUrl;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
