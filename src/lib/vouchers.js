// 증빙보관함(윈도우 95 탐색기) 데이터 계층.
//
// 재료비(expenses) 한 건에는 영수증 사진이 1장만 붙는 구조라,
// 세무 확인용 캡처(이체내역·DM·거래명세서)를 여러 장 붙이려면 별도 목록이 필요하다.
//
// 저장 위치는 이미 RLS가 열려 있는 `expenses` 테이블을 그대로 쓴다(kind = 'voucher').
// - 새 테이블·버킷을 만들려면 관리자 SQL이 필요하고, user_metadata에 목록을 쌓으면
//   로그인 토큰(JWT)이 커져 사진 업로드가 막힌다. 그래서 행으로 저장한다.
// - 재료비 화면·연간정산·가계부는 모두 kind로 걸러 읽으므로 이 행들은 계산에 섞이지 않는다.
// - 사진 원본은 기존 `receipts` 버킷(`{user_id}/파일`)에 올린다.
//
// voucher = {
//   id, date: "YYYY-MM-DD", title, memo, amount: number|null,
//   expenseId: uuid|null,           // 연결된 재료비 항목
//   files: [{ path, thumb, name, size, type }],
//   createdAt, updatedAt
// }

import { supabase, SUPABASE_URL } from "./supabase";
import { syncQuotePrefs } from "../pages/quote/quotePrefsRemote";

export const VOUCHER_KIND = "voucher";
export const VOUCHER_BUCKET = "receipts";

const MAX_FILES = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    id: String(raw.id || ""),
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

const sortItems = (items) =>
  items.sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : b.date.localeCompare(a.date)));

// ── DB 행 ↔ 화면 값 ───────────────────────────────────────────
// 메모 칸에 JSON({ m: 메모, l: 사진들, e: 연결 항목, na: 금액 미상 })을 담는다.
function rowToVoucher(row) {
  let meta = {};
  let plainMemo = "";
  const raw = row.memo ?? "";
  if (raw.trim().startsWith("{")) {
    try {
      meta = JSON.parse(raw) || {};
    } catch {
      meta = {};
    }
  } else {
    plainMemo = raw;
  }
  const files = (Array.isArray(meta.l) ? meta.l : []).map(normalizeFile).filter(Boolean);
  const createdAt = row.created_at ? new Date(row.created_at).getTime() : Date.now();
  return {
    id: row.id,
    date: row.expense_date,
    title: row.category || "",
    memo: typeof meta.m === "string" ? meta.m : plainMemo,
    amount: meta.na ? null : row.amount == null ? null : Number(row.amount),
    expenseId: meta.e || null,
    files,
    createdAt,
    updatedAt: createdAt,
  };
}

function voucherToRow(v, userId) {
  return {
    user_id: userId,
    expense_date: v.date,
    // amount는 not null이라 ‘모르면 0’으로 두고, 미상 여부는 메모(na)에 남긴다.
    amount: v.amount == null ? 0 : Number(v.amount),
    category: (v.title || "증빙").slice(0, 200),
    memo: JSON.stringify({
      m: v.memo || "",
      l: v.files,
      e: v.expenseId || null,
      na: v.amount == null ? 1 : 0,
    }),
    kind: VOUCHER_KIND,
  };
}

// ── 구독(화면 여러 곳이 같은 목록을 본다) ──────────────────────
let cache = emptyVoucherState();
const listeners = new Set();

export function getVouchers() {
  return cache;
}

function setCache(state) {
  cache = { ...state, items: sortItems([...state.items]) };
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

export async function loadVouchers() {
  const { data, error } = await supabase
    .from("expenses")
    .select("id,expense_date,amount,category,memo,created_at")
    .eq("kind", VOUCHER_KIND)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) return cache;
  return setCache({
    v: 1,
    items: (data ?? []).map(rowToVoucher).filter((v) => v.date),
    years: [],
    updatedAt: Date.now(),
  });
}

// 화면의 변경을 DB에 반영한다(새 증빙·수정·삭제를 한꺼번에).
export async function updateVouchers(mutator) {
  const prev = cache;
  const draft = JSON.parse(JSON.stringify(prev));
  const next = mutator(draft) || draft;
  try {
    let userId = null;
    const { data: userData } = await supabase.auth.getUser();
    userId = userData?.user?.id ?? null;
    if (!userId) throw new Error("로그인이 필요합니다.");

    const prevById = new Map(prev.items.map((v) => [v.id, v]));
    const nextIds = new Set(next.items.map((v) => v.id));

    const removed = prev.items.filter((v) => !nextIds.has(v.id) && UUID_RE.test(v.id));
    if (removed.length) {
      const { error } = await supabase
        .from("expenses")
        .delete()
        .in("id", removed.map((v) => v.id));
      if (error) throw error;
    }

    const updated = [];
    for (const v of next.items) {
      const before = prevById.get(v.id);
      if (!before || !UUID_RE.test(v.id)) continue;
      if (JSON.stringify(before) === JSON.stringify(v)) continue;
      const { error } = await supabase.from("expenses").update(voucherToRow(v, userId)).eq("id", v.id);
      if (error) throw error;
      updated.push(v.id);
    }

    const inserted = next.items.filter((v) => !prevById.has(v.id));
    const saved = [];
    for (const v of inserted) {
      const { data, error } = await supabase
        .from("expenses")
        .insert(voucherToRow(v, userId))
        .select("id,expense_date,amount,category,memo,created_at")
        .single();
      if (error) throw error;
      saved.push(rowToVoucher(data));
    }

    // 새로 넣은 증빙은 DB가 준 id로 바꿔 목록을 다시 만든다.
    const savedByKey = new Map(inserted.map((v, i) => [v, saved[i]]));
    const items = next.items.map((v) => (savedByKey.has(v) ? savedByKey.get(v) : v));
    const state = setCache({ ...next, items });
    return { state, error: null };
  } catch (e) {
    return { state: prev, error: e?.message || "저장하지 못했습니다." };
  }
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
  const suffix = (v.files?.length ?? 0) > 1 ? `_${index + 1}` : "";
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

// Supabase Storage 게이트웨이는 큰 Authorization 헤더를 400으로 막는다.
// 계정 설정(user_metadata)이 토큰에 들어가 커졌을 때가 그렇다. 업로드 전에 한 번 정리한다.
const SAFE_TOKEN_CHARS = 12000;
let lastUploadNote = "";

async function ensureUploadableSession() {
  const { data } = await supabase.auth.getSession();
  let token = data?.session?.access_token || "";
  if (token.length <= SAFE_TOKEN_CHARS) return true;
  const before = token.length;
  let note = "";
  try {
    await syncQuotePrefs();
    const { data: now } = await supabase.auth.getUser();
    const raw = now?.user?.user_metadata?.quote_prefs_v1;
    note = ` prefs=${raw ? (typeof raw.z === "string" ? "packed" : "raw") : "none"}`;
    const { data: refreshed, error: rerr } = await supabase.auth.refreshSession();
    token = refreshed?.session?.access_token || token;
    if (rerr) note += ` rerr=${rerr.message}`;
  } catch (e) {
    note += ` err=${e?.message || e}`;
  }
  lastUploadNote = `token ${before}→${token.length}${note}`;
  return token.length <= SAFE_TOKEN_CHARS;
}

export async function uploadVoucherFiles(userId, files) {
  const ready = await ensureUploadableSession();
  if (!ready) {
    throw new Error(
      `계정 설정(견적 설정)이 커서 사진 업로드가 막혔습니다. [${lastUploadNote}]`
    );
  }
  const list = Array.from(files || []).slice(0, MAX_FILES);
  const out = [];
  for (const file of list) {
    const ext = (file.name?.includes(".") ? file.name.split(".").pop() : "jpg").toLowerCase();
    // 기존 영수증 사진과 같은 저장 모양새(`${user_id}/파일`)를 쓴다.
    const id = crypto.randomUUID();
    const path = `${userId}/${id}.${ext}`;
    const up = await supabase.storage.from(VOUCHER_BUCKET).upload(path, file, {
      contentType: file.type || undefined,
      upsert: false,
    });
    if (up.error) throw new Error(`업로드 실패(${file.name}): ${up.error.message}`);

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

// SUPABASE_URL은 다른 모듈이 함께 쓰도록 다시 내보낸다.
export { SUPABASE_URL };
