import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { Modal, YearNav } from "../components/Ui";
import { onEnter, thisYear, today, won } from "../lib/utils";
import {
  displayFileName,
  getVouchers,
  loadVouchers,
  removeVoucherFiles,
  signedUrls,
  subscribeVouchers,
  updateVouchers,
  voucherAmountLabel,
  vouchersForExpense,
} from "../lib/vouchers";
import { VoucherEditor, VoucherViewer } from "../components/VoucherDialogs";

const EMPTY = { expense_date: "", category: "", amount: "", memo: "", file: null };
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const monthKey = (m) => String(m).padStart(2, "0");
const yearRange = (y) => ({ from: `${y}-01-01`, to: `${y}-12-31` });

export default function Materials({ user, onOpenVouchers }) {
  // 재료비는 건수가 많지 않아 기본을 '연도 전체'로 보여 준다. (월 필터는 보조)
  const [year, setYear] = useState(thisYear());
  const [month, setMonth] = useState("all"); // "all" | "01" ~ "12"
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const reqRef = useRef(0);
  const [cats, setCats] = useState([]);
  const [modal, setModal] = useState(null);
  const [catModal, setCatModal] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState(() => yearRange(thisYear()));
  const [dlBusy, setDlBusy] = useState(false);

  // ── 증빙(📎) ──────────────────────────
  const [vouchers, setVouchers] = useState(() => getVouchers());
  const [proof, setProof] = useState(null); // { row, urls, busy }
  const [proofViewer, setProofViewer] = useState(null); // { files, index }
  const [voucherEditor, setVoucherEditor] = useState(null); // { preset } | { voucher }

  useEffect(() => subscribeVouchers(setVouchers), []);
  useEffect(() => {
    // 다른 기기(폰/PC)에서 올린 증빙도 이 화면에서 보이게 한다.
    loadVouchers();
  }, []);

  const linkedProofs = (row) => (row ? vouchersForExpense(vouchers, row.id) : []);
  const proofCount = (row) =>
    (row?.receipt_path ? 1 : 0) + linkedProofs(row).length;

  // 📎 버튼을 누르면 그 항목에 연결된 캡처(기존 영수증 + 증빙보관함 사진)를 모아 크게 보여 준다.
  async function openProof(row) {
    const rows = linkedProofs(row);
    const paths = [];
    if (row.receipt_path) paths.push(row.receipt_path);
    rows.forEach((v) => v.files.forEach((f) => { paths.push(f.path); if (f.thumb) paths.push(f.thumb); }));
    setProof({ row, urls: {}, busy: paths.length > 0 });
    if (paths.length === 0) return;
    const map = await signedUrls(paths);
    setProof((p) => (p && p.row?.id === row.id ? { ...p, urls: map, busy: false } : p));
  }

  // 보기 창에 넣을 파일 목록(기존 영수증 먼저, 그다음 증빙 사진들)
  function proofFilesOf(row) {
    if (!row) return [];
    const files = [];
    if (row.receipt_path) {
      files.push({
        path: row.receipt_path,
        thumb: "",
        name: "영수증",
        label: "영수증 (기존 등록 사진)",
        type: "image/*",
      });
    }
    linkedProofs(row).forEach((v) => {
      v.files.forEach((f, i) => files.push({ ...f, label: displayFileName(v, f, i), voucherId: v.id }));
    });
    return files;
  }

  const loadCats = useCallback(async () => {
    const { data } = await supabase
      .from("material_categories")
      .select("*")
      .order("created_at");
    setCats(data ?? []);
  }, []);

  // 한 해치를 한 번에 불러온다. (목록이 하루 1,000건을 넘어도 빠지지 않게 나눠 받는다)
  const load = useCallback(async () => {
    const token = ++reqRef.current;
    setLoading(true);
    const collected = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("expenses")
        .select("*")
        .eq("kind", "material")
        .gte("expense_date", `${year}-01-01`)
        .lt("expense_date", `${year + 1}-01-01`)
        .order("expense_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(from, from + 999);
      if (error) {
        console.error("재료비 불러오기 실패", error.message);
        break;
      }
      collected.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    // 연도를 빠르게 바뀌었을 때 먼젓번 응답이 나중에 도착해 덮어쓰지 않게 한다.
    if (token !== reqRef.current) return;
    setRows(collected);
    setLoading(false);
  }, [year]);

  function changeYear(next) {
    if (next === year) return;
    setYear(next);
    setMonth("all");
    setRange(yearRange(next));
    setRows([]); // 새 연도 데이터를 받기 전까지 앞 연도 내역을 남겨 두지 않는다.
  }

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 및 월 변경 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    loadCats();
  }, [load, loadCats]);

  const visibleRows = useMemo(
    () =>
      month === "all"
        ? rows
        : rows.filter((r) => (r.expense_date || "").slice(5, 7) === month),
    [rows, month]
  );
  const sumOf = (list) => list.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const total = useMemo(() => sumOf(rows), [rows]);
  const visibleTotal = useMemo(() => sumOf(visibleRows), [visibleRows]);

  // 월별 합계·건수 (연도 전체 기준)
  const monthStats = useMemo(() => {
    const map = {};
    for (const r of rows) {
      const m = (r.expense_date || "").slice(5, 7);
      if (!m) continue;
      if (!map[m]) map[m] = { amount: 0, count: 0 };
      map[m].amount += Number(r.amount) || 0;
      map[m].count += 1;
    }
    return map;
  }, [rows]);

  const activeMonthCount = useMemo(
    () => MONTHS.filter((m) => monthStats[monthKey(m)]?.count).length,
    [monthStats]
  );
  const monthAverage = activeMonthCount > 0 ? total / activeMonthCount : 0;

  // 카테고리(품목)별 요약 — 연도 전체 기준, 금액 큰 순
  const catSummary = useMemo(() => {
    const map = {};
    for (const r of rows) {
      const name = (r.category || "").trim() || "미분류";
      if (!map[name]) map[name] = { name, amount: 0, count: 0 };
      map[name].amount += Number(r.amount) || 0;
      map[name].count += 1;
    }
    return Object.values(map).sort((a, b) => b.amount - a.amount);
  }, [rows]);
  const topCat = catSummary[0];

  const setForm = (patch) => setModal((m) => ({ ...m, form: { ...m.form, ...patch } }));

  // ── CSV 다운로드 ──────────────────────
  async function downloadCsv() {
    if (!range.from || !range.to) return alert("기간을 선택하세요.");
    if (range.from > range.to) return alert("시작일이 종료일보다 늦을 수 없습니다.");
    setDlBusy(true);
    const { data, error } = await supabase
      .from("expenses")
      .select("*")
      .eq("kind", "material")
      .gte("expense_date", range.from)
      .lte("expense_date", range.to)
      .order("expense_date", { ascending: true });
    setDlBusy(false);
    if (error) return alert("다운로드 실패: " + error.message);
    if (!data || data.length === 0) return alert("해당 기간에 재료비 내역이 없습니다.");

    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["날짜", "품목", "메모", "금액"].map(esc).join(","),
      ...data.map((r) => [r.expense_date, r.category, r.memo, r.amount].map(esc).join(",")),
    ];
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `재료비_${range.from}_${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── 카테고리 관리 ──────────────────────
  async function addCat() {
    const name = newCat.trim();
    if (!name) return;
    if (cats.some((c) => c.name === name)) return alert("이미 있는 카테고리입니다.");
    const { error } = await supabase
      .from("material_categories")
      .insert({ user_id: user.id, name });
    if (error) return alert("추가 실패: " + error.message);
    setNewCat("");
    loadCats();
  }
  async function renameCat(c) {
    const name = prompt("카테고리 이름 수정", c.name)?.trim();
    if (!name || name === c.name) return;
    const { error } = await supabase
      .from("material_categories")
      .update({ name })
      .eq("id", c.id);
    if (error) return alert("수정 실패: " + error.message);
    loadCats();
  }
  async function removeCat(c) {
    if (!confirm(`'${c.name}' 카테고리를 삭제할까요?\n(기존 등록 건의 품목명은 유지됩니다)`)) return;
    await supabase.from("material_categories").delete().eq("id", c.id);
    loadCats();
  }

  // ── 영수증 ────────────────────────────
  async function uploadReceipt(file) {
    const ext = file.name.split(".").pop() || "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("receipts").upload(path, file);
    if (error) throw new Error("영수증 업로드 실패: " + error.message);
    return path;
  }
  async function viewReceipt(path) {
    const { data, error } = await supabase.storage
      .from("receipts")
      .createSignedUrl(path, 600);
    if (error || !data?.signedUrl) return alert("영수증을 불러오지 못했습니다.");
    window.open(data.signedUrl, "_blank");
  }

  // ── 저장/삭제 ─────────────────────────
  async function save() {
    const f = modal.form;
    if (!f.expense_date || !f.amount) return alert("날짜와 금액을 입력하세요.");
    if (!f.category) return alert("품목(카테고리)을 선택하세요.");
    setBusy(true);
    try {
      let receipt_path = modal.receipt_path ?? null;
      if (f.file) receipt_path = await uploadReceipt(f.file);
      const payload = {
        expense_date: f.expense_date,
        amount: Number(f.amount),
        category: f.category,
        memo: f.memo || null,
        kind: "material",
        receipt_path,
      };
      const q =
        modal.mode === "new"
          ? supabase.from("expenses").insert({ ...payload, user_id: user.id })
          : supabase.from("expenses").update(payload).eq("id", modal.id);
      const { error } = await q;
      if (error) throw new Error("저장 실패: " + error.message);
      setModal(null);
      load();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(r) {
    if (!confirm("삭제할까요?")) return;
    await supabase.from("expenses").delete().eq("id", r.id);
    if (r.receipt_path) await supabase.storage.from("receipts").remove([r.receipt_path]);
    load();
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">재료비관리</h1>
        <YearNav year={year} onChange={changeYear} />
        <div className="spacer" />
        <div className="range-picker">
          <input
            className="input sm"
            type="date"
            value={range.from}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
          />
          <span>~</span>
          <input
            className="input sm"
            type="date"
            value={range.to}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
          />
          <button className="btn" onClick={downloadCsv} disabled={dlBusy}>
            {dlBusy ? "다운로드 중…" : "CSV 다운로드"}
          </button>
        </div>
        <button type="button" className="btn sm" onClick={() => onOpenVouchers?.()}>
          📁 증빙보관함
        </button>
        <button className="btn" onClick={() => setCatModal(true)}>카테고리 관리</button>
        <button
          className="btn primary"
          onClick={() =>
            setModal({ mode: "new", form: { ...EMPTY, expense_date: today() } })
          }
        >
          + 재료비 등록
        </button>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="label">{year}년 재료비 합계</div>
          <div className="value">{loading ? "…" : won(total)}</div>
          <div className="sub">{loading ? "불러오는 중…" : `전체 ${rows.length}건`}</div>
        </div>
        <div className="stat-card">
          <div className="label">지출 있는 달</div>
          <div className="value">{loading ? "…" : `${activeMonthCount}개월`}</div>
          <div className="sub">한 달 평균 {won(monthAverage)}</div>
        </div>
        <div className="stat-card">
          <div className="label">가장 많이 쓴 품목</div>
          <div className="value">{loading ? "…" : topCat ? topCat.name : "—"}</div>
          <div className="sub">
            {topCat ? `${won(topCat.amount)} · ${topCat.count}건` : "내역이 없습니다"}
          </div>
        </div>
      </div>

      {/* 연도 요약 — 월별(눌러서 그 달만 보기) + 카테고리별 */}
      <div className="panel">
        <h3>{year}년 월별 · 카테고리 요약</h3>
        <div className="materials-summary">
          <div>
            <div className="subhead">
              월별 지출 <span className="muted">— 달을 누르면 그 달만 보여요</span>
            </div>
            <div className="month-strip">
              {MONTHS.map((m) => {
                const key = monthKey(m);
                const stat = monthStats[key];
                const on = month === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`${stat?.count ? "" : "empty"} ${on ? "on" : ""}`.trim()}
                    aria-pressed={on}
                    onClick={() => setMonth(on ? "all" : key)}
                    title={on ? "눌러서 연도 전체 보기" : `${m}월만 보기`}
                  >
                    <span className="m">{m}월</span>
                    <span className="a">
                      {stat?.count ? won(stat.amount).replace("원", "") : "–"}
                    </span>
                    <span className="c">{stat?.count ? `${stat.count}건` : " "}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="subhead">
              카테고리별 <span className="muted">{catSummary.length}종 · 금액순</span>
            </div>
            <div className="chip-row">
              {catSummary.length === 0 && (
                <span className="chip-empty">등록된 재료비가 없습니다.</span>
              )}
              {catSummary.map((c) => (
                <span key={c.name} className="chip static">
                  {c.name}
                  <b className="chip-amt">{won(c.amount)}</b>
                  <span className="muted">{c.count}건</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>
          {year}년 {month === "all" ? "전체 내역" : `${Number(month)}월 내역`}
          <span className="muted" style={{ fontSize: 11.5, fontWeight: 400 }}>
            {visibleRows.length}건 · {won(visibleTotal)}
          </span>
          {month !== "all" && (
            <button
              type="button"
              className="btn sm"
              style={{ marginLeft: "auto" }}
              onClick={() => setMonth("all")}
            >
              전체 보기
            </button>
          )}
        </h3>
        <table className="table">
          <thead>
            <tr>
              <th>날짜</th><th>품목</th><th>메모</th><th className="r">금액</th><th>증빙</th><th></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={6} className="empty">불러오는 중…</td></tr>
            )}
            {!loading && visibleRows.length === 0 && (
              <tr>
                <td colSpan={6} className="empty">
                  {year}년{month === "all" ? "" : ` ${Number(month)}월`}에 등록된 재료비가 없습니다.
                </td>
              </tr>
            )}
            {visibleRows.map((r) => (
              <tr key={r.id}>
                <td className="nowrap">{r.expense_date}</td>
                <td><span className="badge done">{r.category}</span></td>
                <td className="muted">{r.memo}</td>
                <td className="r nowrap">{won(r.amount)}</td>
                <td>
                  <button
                    type="button"
                    className={`btn sm proof-btn ${proofCount(r) ? "has" : ""}`}
                    onClick={() => openProof(r)}
                    title="이 항목에 연결된 증빙 캡처 보기 / 추가"
                  >
                    📎 증빙{proofCount(r) ? ` ${proofCount(r)}` : ""}
                  </button>
                </td>
                <td className="r" style={{ whiteSpace: "nowrap" }}>
                  <button
                    className="btn sm"
                    onClick={() =>
                      setModal({
                        mode: "edit",
                        id: r.id,
                        receipt_path: r.receipt_path,
                        form: {
                          expense_date: r.expense_date,
                          category: r.category ?? "",
                          amount: String(r.amount),
                          memo: r.memo ?? "",
                          file: null,
                        },
                      })
                    }
                  >
                    수정
                  </button>{" "}
                  <button className="btn sm danger" onClick={() => remove(r)}>삭제</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 카테고리 관리 모달 */}
      {catModal && (
        <Modal title="재료비 카테고리 관리" onClose={() => setCatModal(false)}>
          <div className="field">
            <label>새 카테고리 추가</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input className="input" placeholder="예: 원두, 유제품, 포장재"
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                onKeyDown={(e) => onEnter(e, addCat)} />
              <button className="btn primary" onClick={addCat}>추가</button>
            </div>
          </div>
          <div className="subhead">카테고리 (클릭=이름 수정, ×=삭제)</div>
          <div className="chip-row">
            {cats.length === 0 && <span className="chip-empty">아직 카테고리가 없습니다.</span>}
            {cats.map((c) => (
              <span key={c.id} className="chip" onClick={() => renameCat(c)}>
                {c.name}
                <button className="x" onClick={(e) => { e.stopPropagation(); removeCat(c); }}>×</button>
              </span>
            ))}
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={() => setCatModal(false)}>닫기</button>
          </div>
        </Modal>
      )}

      {/* 등록/수정 모달 */}
      {modal && (
        <Modal title={modal.mode === "new" ? "재료비 등록" : "재료비 수정"} onClose={() => setModal(null)}>
          <div className="field">
            <label>날짜</label>
            <input className="input" type="date" value={modal.form.expense_date}
              onChange={(e) => setForm({ expense_date: e.target.value })} />
          </div>
          <div className="field">
            <label>품목 (카테고리)</label>
            <div className="chip-row">
              {cats.length === 0 && (
                <span className="chip-empty">‘카테고리 관리’에서 먼저 추가하세요.</span>
              )}
              {cats.map((c) => (
                <span key={c.id}
                  className={`chip ${modal.form.category === c.name ? "on" : ""}`}
                  onClick={() => setForm({ category: c.name })}>
                  {c.name}
                </span>
              ))}
            </div>
          </div>
          <div className="field">
            <label>금액</label>
            <input className="input r" type="number" value={modal.form.amount}
              onChange={(e) => setForm({ amount: e.target.value })} />
          </div>
          <div className="field">
            <label>메모 (선택)</label>
            <input className="input" placeholder="예: ○○상사, 원두 5kg" value={modal.form.memo}
              onChange={(e) => setForm({ memo: e.target.value })} />
          </div>
          <div className="field">
            <label>영수증 사진 (선택)</label>
            <input className="input" type="file" accept="image/*"
              onChange={(e) => setForm({ file: e.target.files?.[0] ?? null })} />
            {modal.receipt_path && !modal.form.file && (
              <div className="hint">기존 영수증 있음 — 새 파일을 선택하면 교체됩니다.</div>
            )}
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={() => setModal(null)}>취소</button>
            <button className="btn primary" onClick={save} disabled={busy}>
              {busy ? "저장 중…" : modal.mode === "new" ? "등록" : "저장"}
            </button>
          </div>
        </Modal>
      )}

      {/* 📎 증빙 창 — 이 재료비 항목에 연결된 캡처 모아 보기 */}
      {proof && (
        <div className="overlay" onClick={(e) => e.target === e.currentTarget && setProof(null)}>
          <div className="w95-window w95-editor" role="dialog" aria-label="이 항목의 증빙">
            <div className="w95-titlebar">
              <span className="w95-title">
                📎 증빙 — {proof.row.expense_date} · {proof.row.category}
                {proof.row.amount ? ` · ${won(proof.row.amount)}` : ""}
              </span>
              <div className="w95-titlebar-btns">
                <button type="button" aria-label="닫기" onClick={() => setProof(null)}>✕</button>
              </div>
            </div>
            <div className="w95-editor-body">
              {proof.row.memo && <div className="w95-hint">메모: {proof.row.memo}</div>}
              {proof.busy && <div className="w95-empty">불러오는 중…</div>}

              {!proof.busy && proofFilesOf(proof.row).length === 0 && (
                <div className="w95-empty">
                  연결된 증빙이 없습니다.
                  <br />
                  현금 결제로 영수증이 없어도 이체내역·DM·거래명세서 캡처를 올려 두면 됩니다.
                </div>
              )}

              {!proof.busy && (
                <div className="w95-icon-grid files proof-grid">
                  {proof.row.receipt_path && (
                    <div className="w95-icon file static">
                      <button
                        type="button"
                        className="w95-thumb-btn"
                        onClick={() => {
                          const files = proofFilesOf(proof.row);
                          setProofViewer({ files, index: 0 });
                        }}
                      >
                        {proof.urls[proof.row.receipt_path] ? (
                          <img src={proof.urls[proof.row.receipt_path]} alt="영수증" loading="lazy" />
                        ) : (
                          <div className="w95-file-icon-paper"><span>📄</span></div>
                        )}
                      </button>
                      <span className="w95-icon-label">영수증 (기존)</span>
                      <button
                        type="button"
                        className="w95-link"
                        onClick={() => viewReceipt(proof.row.receipt_path)}
                      >
                        원본 열기
                      </button>
                    </div>
                  )}

                  {linkedProofs(proof.row).map((v) => (
                    <div key={v.id} className="w95-icon file static">
                      <button
                        type="button"
                        className="w95-thumb-btn"
                        onClick={() => {
                          const files = proofFilesOf(proof.row);
                          const firstOfVoucher = v.files[0];
                          const at = files.findIndex((f) => f.path === firstOfVoucher?.path);
                          setProofViewer({ files, index: at < 0 ? 0 : at });
                        }}
                      >
                        {proof.urls[v.files[0]?.thumb] ? (
                          <img src={proof.urls[v.files[0].thumb]} alt={v.title} loading="lazy" />
                        ) : proof.urls[v.files[0]?.path] ? (
                          <img src={proof.urls[v.files[0].path]} alt={v.title} loading="lazy" />
                        ) : (
                          <div className="w95-file-icon-paper"><span>📄</span></div>
                        )}
                      </button>
                      {v.files.length > 1 && <span className="w95-badge-count">+{v.files.length - 1}</span>}
                      <span className="w95-icon-label">{v.title || v.date}</span>
                      <span className="w95-icon-sub">
                        {v.date}
                        {voucherAmountLabel(v) ? ` · ${voucherAmountLabel(v)}` : ""}
                      </span>
                      <span className="w95-row-actions">
                        <button
                          type="button"
                          className="w95-link"
                          onClick={() => {
                            setVoucherEditor({ voucher: v });
                            setProof(null);
                          }}
                        >
                          수정
                        </button>
                        <button
                          type="button"
                          className="w95-link danger"
                          onClick={async () => {
                            if (!confirm(`'${v.title}' 증빙 ${v.files.length}장을 삭제할까요?`)) return;
                            const { error } = await updateVouchers((draft) => {
                              draft.items = draft.items.filter((x) => x.id !== v.id);
                              return draft;
                            });
                            if (error) return alert("동기화 실패: " + error);
                            await removeVoucherFiles(v.files);
                            openProof(proof.row);
                          }}
                        >
                          삭제
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="w95-editor-actions">
              <button type="button" className="w95-btn" onClick={() => setProof(null)}>닫기</button>
              <button
                type="button"
                className="w95-btn w95-btn-default"
                onClick={() => {
                  setVoucherEditor({
                    preset: {
                      expenseId: proof.row.id,
                      date: proof.row.expense_date,
                      title: [proof.row.category, proof.row.memo].filter(Boolean).join(" "),
                      amount: proof.row.amount,
                      memo: "",
                    },
                  });
                  setProof(null);
                }}
              >
                ＋ 캡처 추가
              </button>
            </div>
          </div>
        </div>
      )}

      {proofViewer && (
        <VoucherViewer
          title={`${proofViewer.files[proofViewer.index]?.label || "증빙"}`}
          files={proofViewer.files}
          urls={proof?.urls || {}}
          startIndex={proofViewer.index}
          info={[
            ["재료비", `${proof?.row?.expense_date || ""} · ${proof?.row?.category || ""}`],
            ["금액", proof?.row?.amount ? won(proof.row.amount) : ""],
            ["파일", `${proofViewer.index + 1} / ${proofViewer.files.length}장`],
          ]}
          onClose={() => setProofViewer(null)}
        />
      )}

      {voucherEditor && (
        <VoucherEditor
          user={user}
          voucher={voucherEditor.voucher || null}
          preset={voucherEditor.preset || null}
          defaultYear={Number((voucherEditor.voucher?.date || voucherEditor.preset?.date || today()).slice(0, 4))}
          onClose={() => setVoucherEditor(null)}
        />
      )}
    </div>
  );
}
