// 증빙보관함 공용 창 — 크게 보기(Viewer)와 올리기/수정(Editor).
// 윈도우 95 창 모양은 index.css의 .w95-* 클래스를 쓴다.

import { useEffect, useMemo, useState } from "react";
import { won } from "../lib/utils";
import {
  displayFileName,
  downloadVoucherFile,
  signedUrls,
  updateVouchers,
  uploadVoucherFiles,
  removeVoucherFiles,
  loadMaterialExpenses,
} from "../lib/vouchers";

function isImage(file) {
  if (file?.type?.startsWith("image/")) return true;
  return /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(file?.path || file?.name || "");
}

// ── 크게 보기 ────────────────────────────────────────────────
// files: [{ key, path, thumb, name, label }]  (voucher 파일 + 기존 영수증을 섞어 쓸 수 있다)
export function VoucherViewer({
  title,
  files,
  urls,
  startIndex = 0,
  info,
  onClose,
  onEdit,
  onDelete,
}) {
  const list = files || [];
  const [idx, setIdx] = useState(Math.min(Math.max(0, startIndex), Math.max(0, list.length - 1)));
  const cur = list[idx];

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
      if (e.key === "ArrowRight") setIdx((i) => Math.min(list.length - 1, i + 1));
      if (e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list.length, onClose]);

  const [dlBusy, setDlBusy] = useState(false);
  async function download() {
    if (!cur) return;
    setDlBusy(true);
    try {
      await downloadVoucherFile(cur, cur.label || cur.name || "증빙");
    } catch (e) {
      alert(e.message);
    } finally {
      setDlBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="w95-window w95-viewer" role="dialog" aria-label="증빙 크게 보기">
        <div className="w95-titlebar">
          <span className="w95-title">🖼 {title || cur?.label || "증빙"}</span>
          <div className="w95-titlebar-btns">
            <button type="button" aria-label="닫기" onClick={onClose}>✕</button>
          </div>
        </div>

        <div className="w95-viewer-toolbar">
          <button
            type="button"
            className="w95-btn"
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
            disabled={idx <= 0}
          >
            ◀ 이전
          </button>
          <span className="w95-counter">
            {list.length ? `${idx + 1} / ${list.length}` : "0 / 0"}
          </span>
          <button
            type="button"
            className="w95-btn"
            onClick={() => setIdx((i) => Math.min(list.length - 1, i + 1))}
            disabled={idx >= list.length - 1}
          >
            다음 ▶
          </button>
          <span className="w95-flex" />
          <button type="button" className="w95-btn" onClick={download} disabled={dlBusy || !cur}>
            {dlBusy ? "저장 중…" : "💾 다운로드"}
          </button>
        </div>

        <div className="w95-viewer-body">
          <div className="w95-viewer-stage">
            {!cur && <div className="w95-viewer-empty">표시할 증빙이 없습니다.</div>}
            {cur && isImage(cur) && urls?.[cur.path] && (
              <img src={urls[cur.path]} alt={cur.label || "증빙"} />
            )}
            {cur && isImage(cur) && !urls?.[cur.path] && (
              <div className="w95-viewer-empty">이미지를 불러오는 중…</div>
            )}
            {cur && !isImage(cur) && (
              <div className="w95-viewer-empty">🖹 {cur.label || cur.name || "파일"}<br />다운로드해서 확인하세요.</div>
            )}
          </div>

          <div className="w95-viewer-info">
            <div className="w95-info-title">속성</div>
            <dl>
              {info?.map(([label, value]) =>
                value ? (
                  <div key={label} className="w95-info-row">
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ) : null
              )}
            </dl>
            <div className="w95-flex" />
            <div className="w95-info-actions">
              {onEdit && <button type="button" className="w95-btn" onClick={onEdit}>수정</button>}
              {onDelete && (
                <button type="button" className="w95-btn" onClick={onDelete}>삭제</button>
              )}
              <button type="button" className="w95-btn" onClick={onClose}>닫기</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── 올리기 / 수정 ────────────────────────────────────────────
// voucher: 고칠 증빙(없으면 새로 올리기)
// preset: { expenseId, date, title, amount, memo }
export function VoucherEditor({ user, voucher, preset, defaultYear, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    date: voucher?.date || preset?.date || new Date().toISOString().slice(0, 10),
    title: voucher?.title || preset?.title || "",
    memo: voucher?.memo || preset?.memo || "",
    amount: voucher?.amount != null ? String(voucher.amount) : preset?.amount != null ? String(preset.amount) : "",
    expenseId: voucher?.expenseId || preset?.expenseId || "",
  }));
  const [keepFiles, setKeepFiles] = useState(() => voucher?.files ?? []);
  const [newFiles, setNewFiles] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [expLoading, setExpLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [thumbUrls, setThumbUrls] = useState({});

  const year = Number(form.date.slice(0, 4)) || defaultYear || new Date().getFullYear();

  useEffect(() => {
    let alive = true;
    loadMaterialExpenses(year).then((rows) => {
      if (!alive) return;
      setExpenses(rows);
      setExpLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [year]);

  useEffect(() => {
    let alive = true;
    const paths = keepFiles.filter((f) => f.thumb || isImage(f)).map((f) => f.thumb || f.path);
    if (paths.length === 0) return;
    signedUrls(paths).then((map) => {
      if (alive) setThumbUrls(map);
    });
    return () => {
      alive = false;
    };
  }, [keepFiles]);

  const expenseOptions = useMemo(() => {
    const rows = [...expenses];
    // 연결된 항목이 그 해 목록에 없으면(다른 해로 옮긴 경우 등) 앞에 붙여 준다.
    if (form.expenseId && !rows.some((r) => r.id === form.expenseId)) {
      rows.unshift({ id: form.expenseId, expense_date: "", category: "연결된 항목", amount: 0 });
    }
    return rows;
  }, [expenses, form.expenseId]);

  function pick(e) {
    const files = Array.from(e.target.files || []);
    setNewFiles((prev) => [...prev, ...files].slice(0, 30));
    e.target.value = "";
  }

  async function save() {
    if (!form.date) return alert("날짜를 입력하세요.");
    if (!form.title.trim()) return alert("제목을 입력하세요. (예: 네일바요 50종세트 박람회 DM)");
    if (keepFiles.length + newFiles.length === 0) return alert("증빙 사진을 한 장 이상 올려 주세요.");
    setBusy(true);
    try {
      const uploaded = newFiles.length ? await uploadVoucherFiles(user.id, newFiles) : [];
      const files = [...keepFiles, ...uploaded];
      const removed = (voucher?.files ?? []).filter(
        (f) => !keepFiles.some((k) => k.path === f.path)
      );

      let savedId = voucher?.id;
      const { error } = await updateVouchers((state) => {
        const next = { ...state, items: [...state.items] };
        const row = {
          id: voucher?.id || `v-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          date: form.date,
          title: form.title.trim(),
          memo: form.memo.trim(),
          amount: form.amount === "" ? null : Number(form.amount),
          expenseId: form.expenseId || null,
          files,
          createdAt: voucher?.createdAt || Date.now(),
          updatedAt: Date.now(),
        };
        savedId = row.id;
        const at = next.items.findIndex((v) => v.id === row.id);
        if (at >= 0) next.items[at] = row;
        else next.items.unshift(row);
        return next;
      });
      if (error) throw new Error(error);

      if (removed.length) await removeVoucherFiles(removed);
      onSaved?.(savedId);
      onClose?.();
    } catch (e) {
      alert(e.message || "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="w95-window w95-editor" role="dialog" aria-label="증빙 올리기">
        <div className="w95-titlebar">
          <span className="w95-title">
            📄 {voucher ? "증빙 수정" : "증빙 올리기"} — {year}년 폴더
          </span>
          <div className="w95-titlebar-btns">
            <button type="button" aria-label="닫기" onClick={onClose}>✕</button>
          </div>
        </div>

        <div className="w95-editor-body">
          <div className="w95-grid2">
            <label className="w95-field">
              <span>날짜</span>
              <input
                className="w95-input"
                type="date"
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              />
            </label>
            <label className="w95-field">
              <span>금액 (모르면 비워 두세요)</span>
              <input
                className="w95-input"
                type="number"
                inputMode="numeric"
                placeholder="예: 120000"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              />
            </label>
          </div>

          <label className="w95-field">
            <span>제목</span>
            <input
              className="w95-input"
              placeholder="예: 네일바요 50종세트 박람회 DM"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </label>

          <label className="w95-field">
            <span>메모 (선택)</span>
            <input
              className="w95-input"
              placeholder="예: 현금 결제, 영수증 없음"
              value={form.memo}
              onChange={(e) => setForm((f) => ({ ...f, memo: e.target.value }))}
            />
          </label>

          <label className="w95-field">
            <span>재료비 항목 연결 (선택)</span>
            <select
              className="w95-input"
              value={form.expenseId}
              onChange={(e) => setForm((f) => ({ ...f, expenseId: e.target.value }))}
              disabled={expLoading}
            >
              <option value="">연결 안 함 (단독 증빙)</option>
              {expenseOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.expense_date ? `${r.expense_date} · ` : ""}
                  {r.category || "재료비"}
                  {r.amount ? ` · ${won(r.amount)}` : ""}
                  {r.memo ? ` · ${r.memo}` : ""}
                </option>
              ))}
            </select>
          </label>

          <div className="w95-field">
            <span>증빙 사진 / 파일 (여러 장 선택 가능)</span>
            <input
              className="w95-input"
              type="file"
              accept="image/*,application/pdf"
              multiple
              onChange={pick}
            />
            {(keepFiles.length > 0 || newFiles.length > 0) && (
              <div className="w95-filelist">
                {keepFiles.map((f, i) => (
                  <div key={f.path} className="w95-filechip">
                    {(f.thumb || isImage(f)) && thumbUrls[f.thumb || f.path] ? (
                      <img src={thumbUrls[f.thumb || f.path]} alt="" />
                    ) : (
                      <span className="w95-filechip-icon">🖹</span>
                    )}
                    <span className="w95-filechip-name">{displayFileName({ ...form, files: [...keepFiles, ...newFiles] }, f, i)}</span>
                    <button
                      type="button"
                      className="w95-x"
                      aria-label="이 사진 빼기"
                      onClick={() => setKeepFiles((prev) => prev.filter((x) => x.path !== f.path))}
                    >
                      ×
                    </button>
                  </div>
                ))}
                {newFiles.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="w95-filechip">
                    <span className="w95-filechip-icon">＋</span>
                    <span className="w95-filechip-name">{f.name}</span>
                    <button
                      type="button"
                      className="w95-x"
                      aria-label="이 사진 빼기"
                      onClick={() => setNewFiles((prev) => prev.filter((_, j) => j !== i))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="w95-hint">
              현금 결제라 영수증이 없어도 이체내역·DM·거래명세서 캡처를 그대로 올려 두면 됩니다.
            </div>
          </div>
        </div>

        <div className="w95-editor-actions">
          <button type="button" className="w95-btn" onClick={onClose}>취소</button>
          <button type="button" className="w95-btn w95-btn-default" onClick={save} disabled={busy}>
            {busy ? "저장 중…" : voucher ? "💾 저장" : "💾 올리기"}
          </button>
        </div>
      </div>
    </div>
  );
}
