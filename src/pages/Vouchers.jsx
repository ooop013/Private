// 📁 증빙보관함 — 윈도우 95/98 탐색기 감성의 연도별 증빙 폴더.
// 세무 확인·감사 때 "그 달 그 항목의 캡처"를 바로 찾는 것이 목적이다.

import { useCallback, useEffect, useMemo, useState } from "react";
import { won } from "../lib/utils";
import { supabase } from "../lib/supabase";
import {
  buildAuditZip,
  downloadZip,
  monthEnd,
  monthStart,
  validateRange,
} from "../lib/voucherExport";
import {
  displayFileName,
  getVouchers,
  loadMaterialExpenses,
  loadVouchers,
  removeVoucherFiles,
  signedUrls,
  subscribeVouchers,
  updateVouchers,
  voucherAmountLabel,
  vouchersInYear,
  yearsWithVouchers,
} from "../lib/vouchers";
import { VoucherEditor, VoucherViewer } from "../components/VoucherDialogs";

// ── 윈도우 95 그림들 ─────────────────────────────────────────
function FolderIcon({ open = false, small = false }) {
  const w = small ? 22 : 64;
  const h = small ? 18 : 52;
  return (
    <svg width={w} height={h} viewBox="0 0 64 52" aria-hidden="true" className="w95-folder-svg">
      <path d="M2 8h20l5 6h33v30a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" fill={open ? "#ffe9a8" : "#f7d267"} stroke="#1d1a16" strokeWidth="2" />
      <path d="M2 8h20l5 6H2z" fill="#e2b13c" stroke="#1d1a16" strokeWidth="2" />
      <rect x="2" y="16" width="58" height="26" fill={open ? "#fff7dc" : "#ffe9a8"} stroke="none" opacity="0.5" />
    </svg>
  );
}

function FileIcon({ url, isImg }) {
  return (
    <div className="w95-file-icon-img">
      {isImg && url ? (
        <img src={url} alt="" loading="lazy" />
      ) : (
        <div className="w95-file-icon-paper">
          <span>📄</span>
        </div>
      )}
      <span className="w95-file-fold" />
    </div>
  );
}

function isImage(file) {
  if (file?.type?.startsWith("image/")) return true;
  return /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(file?.path || file?.name || "");
}

export default function Vouchers({ user }) {
  const [state, setState] = useState(() => getVouchers());
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState(null); // null = 연도 폴더 화면
  const [urls, setUrls] = useState({});
  const [viewer, setViewer] = useState(null); // { voucher, index }
  const [editor, setEditor] = useState(null); // {} 새로 올리기 | { voucher }
  const [expenses, setExpenses] = useState([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [syncNote, setSyncNote] = useState("");

  // 감사자료 일괄 내보내기(기간 지정 → ZIP)
  const now = new Date();
  const [expFrom, setExpFrom] = useState(`${now.getFullYear()}-01`);
  const [expTo, setExpTo] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [exporting, setExporting] = useState(null); // { done, total }
  const [exportNote, setExportNote] = useState("");

  async function exportAudit() {
    const err = validateRange(expFrom, expTo);
    if (err) return setExportNote(err);
    const from = monthStart(expFrom);
    const to = monthEnd(expTo);
    setExportNote("");
    setExporting({ done: 0, total: 0 });
    try {
      const { data, error } = await supabase
        .from("expenses")
        .select("*")
        .gte("expense_date", from)
        .lte("expense_date", to)
        .order("expense_date", { ascending: true });
      if (error) throw new Error("내역을 불러오지 못했습니다: " + error.message);
      const rows = (data ?? []).filter(
        (r) => r.kind === "material" || (r.kind === "ledger" && r.entry_type === "expense")
      );
      const vs = state.items.filter((v) => v.date >= from && v.date <= to);
      const { blob, failed, fileCount } = await buildAuditZip({
        from,
        to,
        expenses: rows,
        vouchers: vs,
        onProgress: setExporting,
      });
      downloadZip(blob, `증빙감사자료_${expFrom}~${expTo}.zip`);
      setExportNote(
        `📦 내려받았습니다 — 내역 ${rows.length}건 · 증빙 ${vs.length}건 ${fileCount}장` +
          (failed.length ? ` (사진 ${failed.length}장은 받지 못해 빠졌습니다)` : "")
      );
    } catch (e) {
      setExportNote("내보내기 실패: " + (e.message || "알 수 없는 오류"));
    } finally {
      setExporting(null);
    }
  }

  useEffect(() => subscribeVouchers(setState), []);

  useEffect(() => {
    let alive = true;
    loadVouchers().then((s) => {
      if (!alive) return;
      setState(s);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  const years = useMemo(() => yearsWithVouchers(state), [state]);
  const yearList = useMemo(() => {
    const set = new Set(years);
    set.add(new Date().getFullYear());
    return [...set].sort((a, b) => b - a);
  }, [years]);

  const yearItems = useMemo(() => (year ? vouchersInYear(state, year) : []), [state, year]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return yearItems;
    return yearItems.filter((v) =>
      [v.title, v.memo, v.date, String(v.amount ?? "")].join(" ").toLowerCase().includes(q)
    );
  }, [yearItems, query]);

  const expenseMap = useMemo(() => {
    const m = {};
    expenses.forEach((r) => {
      m[r.id] = r;
    });
    return m;
  }, [expenses]);

  // 그 해 재료비 항목(연결 표시·편집용)
  useEffect(() => {
    if (!year) return;
    let alive = true;
    loadMaterialExpenses(year).then((rows) => {
      if (alive) setExpenses(rows);
    });
    return () => {
      alive = false;
    };
  }, [year]);

  // 썸네일·원본 서명 주소
  const loadUrls = useCallback(async () => {
    const paths = [];
    yearItems.forEach((v) =>
      v.files.forEach((f) => {
        paths.push(f.path);
        if (f.thumb) paths.push(f.thumb);
      })
    );
    if (paths.length === 0) {
      setUrls({});
      return;
    }
    const map = await signedUrls(paths);
    setUrls(map);
  }, [yearItems]);

  useEffect(() => {
    // 서명 주소는 비동기로 받아 온다(개체가 없으면 빈 목록으로 정리).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadUrls();
  }, [loadUrls]);

  const totalSize = useMemo(
    () => yearItems.reduce((acc, v) => acc + v.files.reduce((a, f) => a + (f.size || 0), 0), 0),
    [yearItems]
  );

  function yearStats(y) {
    const items = vouchersInYear(state, y);
    const count = items.reduce((a, v) => a + v.files.length, 0);
    return { items: items.length, files: count };
  }

  async function addYearFolder() {
    const input = prompt("새 연도 폴더 이름 (예: 2027)");
    if (!input) return;
    const y = Number(input.trim());
    if (!Number.isInteger(y) || y < 1990 || y > 2199) return alert("연도 4자리를 입력하세요.");
    const { error } = await updateVouchers((draft) => {
      draft.years = [...new Set([...(draft.years || []), y])];
      return draft;
    });
    if (error) setSyncNote("계정 동기화 실패: " + error);
    setYear(y);
  }

  async function deleteVoucher(v) {
    if (!confirm(`'${v.title}' 증빙 ${v.files.length}장을 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`)) return;
    const { error } = await updateVouchers((draft) => {
      draft.items = draft.items.filter((x) => x.id !== v.id);
      return draft;
    });
    if (error) {
      setSyncNote("계정 동기화 실패: " + error);
      return;
    }
    await removeVoucherFiles(v.files);
    setViewer(null);
    setSelected(null);
  }

  function openVoucher(v, index = 0) {
    setSelected(v.id);
    setViewer({ voucher: v, index });
  }

  const viewerFiles = useMemo(() => {
    if (!viewer?.voucher) return [];
    return viewer.voucher.files.map((f, i) => ({
      ...f,
      label: displayFileName(viewer.voucher, f, i),
    }));
  }, [viewer]);

  const viewerInfo = useMemo(() => {
    const v = viewer?.voucher;
    if (!v) return [];
    const exp = v.expenseId ? expenseMap[v.expenseId] : null;
    return [
      ["날짜", v.date],
      ["제목", v.title],
      ["메모", v.memo],
      ["금액", v.amount != null ? won(v.amount) : "미상"],
      [
        "연결 재료비",
        exp
          ? `${exp.expense_date} · ${exp.category || "재료비"}${exp.amount ? ` · ${won(exp.amount)}` : ""}`
          : v.expenseId
            ? "연결된 항목(이 해 목록에 없음)"
            : "단독 증빙",
      ],
      ["파일", `${(viewer.index || 0) + 1} / ${v.files.length}장`],
    ];
  }, [viewer, expenseMap]);

  const path = year ? `C:\\증빙보관함\\${year}` : "C:\\증빙보관함";

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">📁 증빙보관함</h1>
        <div className="spacer" />
        <span className="voucher-head-note">
          세무 확인·감사용 · {state.items.length}건 {state.items.reduce((a, v) => a + v.files.length, 0)}장
        </span>
        <button type="button" className="btn primary" onClick={() => setEditor({})}>
          ＋ 증빙 올리기
        </button>
      </div>

      {syncNote && <div className="w95-alert">{syncNote}</div>}

      <div className="w95-window w95-explorer">
        <div className="w95-titlebar">
          <span className="w95-title">🗂 증빙보관함 — {path}</span>
          <div className="w95-titlebar-btns">
            <button type="button" aria-label="최소화">_</button>
            <button type="button" aria-label="최대화">□</button>
            <button type="button" aria-label="닫기" onClick={() => setYear(null)}>✕</button>
          </div>
        </div>

        <div className="w95-menubar">
          <span>파일(F)</span>
          <span>편집(E)</span>
          <span>보기(V)</span>
          <span>도움말(H)</span>
        </div>

        <div className="w95-toolbar">
          <button
            type="button"
            className="w95-btn"
            onClick={() => (year ? setYear(null) : null)}
            disabled={!year}
          >
            ⬆ 상위로
          </button>
          <button type="button" className="w95-btn" onClick={() => setEditor({})}>
            ＋ 새 증빙
          </button>
          {!year && (
            <button type="button" className="w95-btn" onClick={addYearFolder}>
              📁 새 연도 폴더
            </button>
          )}
          <div className="w95-address">
            <span className="w95-address-label">주소</span>
            <div className="w95-address-box">{path}</div>
          </div>
          {year && (
            <input
              className="w95-input w95-search"
              placeholder="제목·메모 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
        </div>

        <div className="w95-body">
          {loading && <div className="w95-empty">불러오는 중…</div>}

          {!loading && !year && (
            <>
              <div className="w95-group-title">
                <FolderIcon small /> 연도별 폴더
              </div>
              <div className="w95-icon-grid">
                {yearList.map((y) => {
                  const st = yearStats(y);
                  return (
                    <button
                      type="button"
                      key={y}
                      className={`w95-icon ${selected === `year-${y}` ? "selected" : ""}`}
                      onClick={() => {
                        setSelected(`year-${y}`);
                        setQuery("");
                        setYear(y);
                      }}
                      onDoubleClick={() => setYear(y)}
                    >
                      <FolderIcon />
                      <span className="w95-icon-label">📁 {y}</span>
                      <span className="w95-icon-sub">
                        {st.files}장 · {st.items}건
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="w95-hint" style={{ marginTop: 18 }}>
                폴더를 누르면 그 해 증빙이 파일 아이콘으로 펼쳐집니다. 아직 재료비에 연결하지 않은
                단독 증빙(현금 결제·박람회 DM 등)도 날짜와 제목만 넣어 바로 보관할 수 있습니다.
              </div>
            </>
          )}

          {!loading && year && (
            <>
              <div className="w95-group-title">
                <FolderIcon small open /> {year}년 증빙 파일
                <span className="w95-count">{shown.length}개</span>
              </div>
              {shown.length === 0 && (
                <div className="w95-empty">
                  {query ? "검색 결과가 없습니다." : `${year}년 폴더가 비어 있습니다.`}
                  <br />
                  <button type="button" className="w95-btn" style={{ marginTop: 10 }} onClick={() => setEditor({})}>
                    ＋ 증빙 올리기
                  </button>
                </div>
              )}
              <div className="w95-icon-grid files">
                {shown.map((v) => {
                  const first = v.files[0];
                  const url = urls[first?.thumb] || urls[first?.path];
                  return (
                    <button
                      type="button"
                      key={v.id}
                      className={`w95-icon file ${selected === v.id ? "selected" : ""}`}
                      onClick={() => openVoucher(v, 0)}
                      title={displayFileName(v, first, 0)}
                    >
                      <FileIcon url={url} isImg={isImage(first)} />
                      {v.files.length > 1 && <span className="w95-badge-count">+{v.files.length - 1}</span>}
                      <span className="w95-icon-label">{displayFileName(v, first, 0)}</span>
                      <span className="w95-icon-sub">
                        {v.expenseId ? "📎 재료비 연결" : "단독"}
                        {voucherAmountLabel(v) ? ` · ${voucherAmountLabel(v)}` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="w95-statusbar">
          <span>{year ? `${shown.length}개 개체` : `${yearList.length}개 폴더`}</span>
          <span>{year ? `합계 ${(totalSize / 1024 / 1024).toFixed(1)}MB` : `증빙 ${state.items.length}건`}</span>
          <span className="w95-flex" />
          <span>동기화: 계정 저장(Supabase)</span>
        </div>
      </div>

      <div className="panel w95-export">
        <h3>📦 감사자료 일괄 내보내기 (ZIP)</h3>
        <div className="w95-export-body">
          <div className="w95-export-fields">
            <label className="w95-field">
              <span>시작월</span>
              <input
                className="w95-input"
                type="month"
                value={expFrom}
                max={expTo || undefined}
                onChange={(e) => setExpFrom(e.target.value)}
              />
            </label>
            <span className="w95-export-tilde">~</span>
            <label className="w95-field">
              <span>종료월</span>
              <input
                className="w95-input"
                type="month"
                value={expTo}
                min={expFrom || undefined}
                onChange={(e) => setExpTo(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn primary"
              onClick={exportAudit}
              disabled={Boolean(exporting)}
            >
              {exporting
                ? exporting.total
                  ? `사진 담는 중 ${exporting.done}/${exporting.total}`
                  : "준비 중…"
                : "📦 감사자료 일괄 내보내기 (ZIP)"}
            </button>
          </div>
          <div className="w95-export-presets">
            <button
              type="button"
              className="w95-link"
              onClick={() => {
                setExpFrom("2025-03");
                setExpTo("2026-12");
              }}
            >
              2025.03 ~ 2026.12
            </button>
            <button
              type="button"
              className="w95-link"
              onClick={() => {
                setExpFrom("2026-01");
                setExpTo("2026-12");
              }}
            >
              2026년 전체
            </button>
            <button
              type="button"
              className="w95-link"
              onClick={() => {
                setExpFrom("2025-01");
                setExpTo("2025-12");
              }}
            >
              2025년 전체
            </button>
          </div>
          <div className="w95-hint">
            ZIP 안에 ① 재료비·경비 내역 CSV(엑셀용, 증빙 파일명 열 포함) ② 증빙사진 폴더
            ③ 인쇄·PDF 저장용 <b>증빙모음_목차.html</b>이 함께 담깁니다. 사진이 많으면
            잠시 걸립니다.
          </div>
          {exportNote && <div className="w95-alert">{exportNote}</div>}
        </div>
      </div>

      {viewer?.voucher && (
        <VoucherViewer
          title={displayFileName(viewer.voucher, viewer.voucher.files[viewer.index || 0], viewer.index || 0)}
          files={viewerFiles}
          urls={urls}
          startIndex={viewer.index || 0}
          info={viewerInfo}
          onClose={() => setViewer(null)}
          onEdit={() => {
            setEditor({ voucher: viewer.voucher });
            setViewer(null);
          }}
          onDelete={() => deleteVoucher(viewer.voucher)}
        />
      )}

      {editor && (
        <VoucherEditor
          user={user}
          voucher={editor.voucher || null}
          preset={editor.preset || null}
          defaultYear={year || new Date().getFullYear()}
          onClose={() => setEditor(null)}
          onSaved={() => setSyncNote("")}
        />
      )}
    </div>
  );
}
