// 증빙보관함(윈도우 95 탐색기) 데이터 계층.
//
// 재료비(expenses) 한 건에는 영수증 사진이 1장만 붙는 구조라,
// 세무 확인용 캡처(이체내역·DM·거래명세서)를 여러 장 붙이려면 별도 목록이 필요하다.
//
// 저장 위치(관리자 SQL 없이, 토큰도 키우지 않는 방법):
// - 사진 원본: 기존 `receipts` 버킷 `{user_id}/파일`
// - 목록(날짜·제목·메모·금액·연결 항목·사진 경로): 같은 버킷의 `{user_id}/vouchers.json` 한 파일
//   (expenses 테이블은 kind CHECK 제약 때문에 새 종류를 넣을 수 없고,
//    user_metadata에 쌓으면 로그인 토큰이 커져 사진 업로드가 막힌다.)
// 폰에서 올린 증빙이 PC에서도 보이는 것은 이 파일이 서버에 있기 때문이다.
//
// voucher = {
//   id, date: "YYYY-MM-DD", title, memo, amount: number|null,
//   expenseId: uuid|null,           // 연결된 재료비 항목
//   files: [{ path, thumb, name, size, type }],
//   createdAt, updatedAt
// }

import { supabase, SUPABASE_URL } from "./supabase";
import { syncQuotePrefs } from "../pages/quote/quotePrefsRemote";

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

// 목록 파일 이름은 올릴 때마다 새로 만든다. 같은 이름을 덮어쓰려면 Storage의 UPDATE 권한이
// 필요한데(현재 열려 있지 않음), 새 이름으로 올리면 INSERT 권한만으로 저장된다.
const INDEX_PREFIX = "vouchers";
const indexCache = new Map(); // userId -> { items, years, updatedAt }

async function currentUserId() {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id ?? null;
}

function stateFromJson(raw) {
  if (!raw || typeof raw !== "object") return emptyVoucherState();
  const items = (Array.isArray(raw.items) ? raw.items : []).map(normalizeVoucher).filter(Boolean);
  const years = (Array.isArray(raw.years) ? raw.years : [])
    .map(Number)
    .filter((y) => Number.isInteger(y) && y > 1990 && y < 2200);
  return { v: 1, items: sortItems(items), years: [...new Set(years)].sort(), updatedAt: Number(raw.updatedAt) || 0 };
}

// ── 구독(화면 여러 곳이 같은 목록을 본다) ──────────────────────
let cache = emptyVoucherState();
let cacheUser = null;
const listeners = new Set();

export function getVouchers() {
  return cache;
}

function setCache(state) {
  cache = { ...state, items: sortItems([...(state.items || [])]) };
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

// 서버 목록 파일 중 가장 최근 것을 찾는다.
async function newestIndex(userId) {
  const { data, error } = await supabase.storage.from(VOUCHER_BUCKET).list(userId, {
    limit: 100,
    search: INDEX_PREFIX,
  });
  if (error || !data) return null;
  const files = data
    .filter((f) => f.name === `${INDEX_PREFIX}.json` || f.name.startsWith(`${INDEX_PREFIX}-`))
    .sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0));
  return files[0]?.name ?? null;
}

// 서버에서 목록을 읽는다. 파일이 없으면 빈 목록.
export async function loadVouchers() {
  const userId = await currentUserId();
  if (!userId) return cache;
  cacheUser = userId;

  // 같은 화면에서 여러 번 불러도 한 번만 내려받는다(10초 캐시).
  const hit = indexCache.get(userId);
  if (hit && Date.now() - hit.at < 10000) return setCache(hit.state);

  try {
    const name = await newestIndex(userId);
    if (!name) {
      indexCache.set(userId, { at: Date.now(), state: emptyVoucherState() });
      return setCache(emptyVoucherState());
    }
    const { data, error } = await supabase.storage.from(VOUCHER_BUCKET).download(`${userId}/${name}`);
    if (error || !data) return cache;
    const state = stateFromJson(JSON.parse(await data.text()));
    indexCache.set(userId, { at: Date.now(), state });
    return setCache(state);
  } catch {
    return cache;
  }
}

async function writeIndex(userId, state) {
  const payload = { ...state, updatedAt: Date.now() };
  const name = `${INDEX_PREFIX}-${Date.now()}.json`;
  const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
  const { error } = await supabase.storage
    .from(VOUCHER_BUCKET)
    .upload(`${userId}/${name}`, blob, { contentType: "application/json", upsert: false });
  if (error) throw new Error("목록 저장 실패: " + error.message);
  indexCache.set(userId, { at: Date.now(), state: payload });
  // 예전 목록 파일은 정리한다(권한이 없어 실패해도 그냥 둔다).
  try {
    const prev = await newestIndex(userId);
    if (prev && prev !== name) await supabase.storage.from(VOUCHER_BUCKET).remove([`${userId}/${prev}`]);
  } catch {
    // 정리 실패는 무시
  }
  return payload;
}

// 화면의 변경(새 증빙·수정·삭제)을 서버 목록에 반영한다.
export async function updateVouchers(mutator) {
  const prev = cache;
  const draft = JSON.parse(JSON.stringify(prev));
  const next = mutator(draft) || draft;
  try {
    const userId = cacheUser || (await currentUserId());
    if (!userId) throw new Error("로그인이 필요합니다.");
    const ready = await ensureUploadableSession();
    if (!ready) throw new Error("계정 설정(견적 설정)이 커서 저장이 막혔습니다. 견적 탭을 한 번 열었다가 다시 시도해 주세요.");
    const state = setCache(await writeIndex(userId, next));
    return { state, error: null };
  } catch (e) {
    setCache(prev);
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
// 실측: 15,000자는 통과, 16,000자부터 'Request Header Fields Too Large'.
const SAFE_TOKEN_CHARS = 15000;

async function ensureUploadableSession() {
  const { data } = await supabase.auth.getSession();
  let token = data?.session?.access_token || "";
  if (token.length <= SAFE_TOKEN_CHARS) return true;
  try {
    // 설정을 압축해 올리고, 그 설정이 반영된 토큰으로 갱신한 뒤 다시 확인한다.
    await syncQuotePrefs();
    const { data: refreshed } = await supabase.auth.refreshSession();
    token = refreshed?.session?.access_token || token;
  } catch {
    // 아래 길이 확인에서 걸린다.
  }
  return token.length <= SAFE_TOKEN_CHARS;
}

export async function uploadVoucherFiles(userId, files) {
  const ready = await ensureUploadableSession();
  if (!ready) {
    throw new Error(
      "계정 설정(견적 설정)이 커서 사진 업로드가 막혔습니다. 견적 탭을 한 번 열었다가 다시 시도해 주세요."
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
