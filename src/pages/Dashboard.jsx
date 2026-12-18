import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { supabase } from "../lib/supabase";
import { MonthNav } from "../components/Ui";
import ProfitDeductionChips from "../components/ProfitDeductionChips";
import {
  calculateProfitWithDeductions,
  getMonthFixedSummary,
  loadFixedExpenses,
  readLocalFixedExpenses,
  saveFixedExpenses,
} from "../lib/fixedExpenses";
import {
  daysInMonth, monthRange, num, salePayments, settledPaymentAmount, thisMonth, won,
} from "../lib/utils";
import {
  displayFileName,
  getVouchers,
  loadVouchers,
  removeVoucherFiles,
  signedUrls,
  subscribeVouchers,
  updateVouchers,
  voucherAmountLabel,
} from "../lib/vouchers";
import { VoucherEditor, VoucherViewer } from "../components/VoucherDialogs";

export default function Dashboard({
  user, initialYm, onOpenPending, onOpenDate, onOpenAnnual, onOpenFixed, onOpenVouchers,
}) {
  const [ym, setYm] = useState(initialYm ?? thisMonth());
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [fixedState, setFixedState] = useState(readLocalFixedExpenses);

  // 증빙(📎) — 달력 날짜 셀에 건수를 보여 주고, 누르면 그날 캡처를 연다.
  const [vouchers, setVouchers] = useState(() => getVouchers());
  const [dayProof, setDayProof] = useState(null); // { date, urls, busy }
  const [dayViewer, setDayViewer] = useState(null); // { files, index }
  const [voucherEditor, setVoucherEditor] = useState(null);

  useEffect(() => subscribeVouchers(setVouchers), []);
  useEffect(() => {
    loadVouchers();
  }, []);

  const proofsByDate = useMemo(() => {
    const map = {};
    vouchers.items.forEach((v) => {
      map[v.date] = map[v.date] || [];
      map[v.date].push(v);
    });
    return map;
  }, [vouchers]);

  async function openDayProof(date) {
    const rows = proofsByDate[date] ?? [];
    const paths = rows.flatMap((v) => v.files.flatMap((f) => [f.path, f.thumb].filter(Boolean)));
    setDayProof({ date, urls: {}, busy: paths.length > 0 });
    if (paths.length === 0) return;
    const map = await signedUrls(paths);
    setDayProof((p) => (p && p.date === date ? { ...p, urls: map, busy: false } : p));
  }

  function dayProofFiles(date) {
    const rows = proofsByDate[date] ?? [];
    return rows.flatMap((v) =>
      v.files.map((f, i) => ({ ...f, label: displayFileName(v, f, i), voucherId: v.id }))
    );
  }

  useEffect(() => {
    loadFixedExpenses().then(setFixedState);
  }, []);

  useEffect(() => {
    if (initialYm) setYm(initialYm);
  }, [initialYm]);

  const load = useCallback(async () => {
    const { start, end } = monthRange(ym);
    const [s, e] = await Promise.all([
      supabase.from("sales").select("*").gte("sale_date", start).lt("sale_date", end),
      supabase.from("expenses").select("*").gte("expense_date", start).lt("expense_date", end),
    ]);
    setSales(s.data ?? []);
    setExpenses(e.data ?? []);
  }, [ym]);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 및 월 변경 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const stat = useMemo(() => {
    const sum = (arr, f) => arr.reduce((a, r) => a + Number(f(r) ?? 0), 0);
    const payments = sales.flatMap((sale) => salePayments(sale).map((payment) => ({
      ...payment,
      sale_date: sale.sale_date,
    })));
    const card = payments.filter((payment) => payment.method === "card");
    const cash = payments.filter((payment) => payment.method === "cash");
    const settled = card.filter((payment) => payment.net_amount != null);
    const pending = card.filter((payment) => payment.net_amount == null);

    const cardGross = sum(card, (payment) => payment.amount);
    const cashSum = sum(cash, (payment) => payment.amount);
    // 실수령 기준 매출: 현금 + 카드 정산액(미정산 건은 결제금액으로 임시 집계)
    const netRevenue =
      cashSum + sum(settled, settledPaymentAmount) + sum(pending, (payment) => payment.amount);
    const fee = sum(settled, (payment) => payment.amount - payment.net_amount);
    const feeRate = sum(settled, (payment) => payment.amount) > 0
      ? (fee / sum(settled, (payment) => payment.amount)) * 100
      : 0;

    const material = sum(expenses.filter((x) => x.kind === "material"), (r) => r.amount);
    const ledgerRows = expenses.filter((x) => x.kind === "ledger");
    const ledgerExpense = sum(ledgerRows.filter((x) => x.entry_type === "expense"), (r) => r.amount);
    const ledgerIncome = sum(ledgerRows.filter((x) => x.entry_type === "income"), (r) => r.amount);

    const fixedSummary = getMonthFixedSummary(fixedState, ym);
    const profitCalc = calculateProfitWithDeductions({
      netRevenue,
      ledgerIncome,
      material,
      ledgerExpense,
      fixedSummary,
      deductions: fixedState.deductions,
    });

    return {
      gross: cardGross + cashSum,
      cardGross,
      cashSum,
      netRevenue,
      fee,
      feeRate,
      pendingCnt: pending.length,
      pendingAmt: sum(pending, (payment) => payment.amount),
      pendingDate: pending.map((payment) => payment.sale_date).sort()[0] ?? null,
      material,
      ledgerExpense,
      ledgerIncome,
      fixedSummary,
      profitCalc,
      profit: profitCalc.profit,
    };
  }, [sales, expenses, fixedState, ym]);

  const daily = useMemo(() => {
    const n = daysInMonth(ym);
    const arr = Array.from({ length: n }, (_, i) => ({ day: `${i + 1}`, 카드: 0, 현금: 0 }));
    for (const r of sales) {
      const d = Number(r.sale_date.slice(8, 10)) - 1;
      if (!arr[d]) continue;
      for (const payment of salePayments(r)) {
        arr[d][payment.method === "card" ? "카드" : "현금"] += Number(payment.amount);
      }
    }
    for (const row of arr) row.총합 = row.카드 + row.현금;
    return arr;
  }, [sales, ym]);

  // 지출 = 재료비 + 가계부 거래내역의 지출 항목 (수입 제외)
  const calendarDays = useMemo(() => {
    const expenseByDay = {};
    for (const r of expenses) {
      if (r.kind === "material" || (r.kind === "ledger" && r.entry_type === "expense")) {
        const d = Number(r.expense_date.slice(8, 10));
        expenseByDay[d] = (expenseByDay[d] ?? 0) + Number(r.amount);
      }
    }
    return daily.map((row, i) => {
      const day = i + 1;
      const expense = expenseByDay[day] ?? 0;
      return { day, sales: row.총합, expense, total: row.총합 - expense };
    });
  }, [daily, expenses]);

  const [calY, calM] = ym.split("-").map(Number);
  const calLeadBlanks = new Date(calY, calM - 1, 1).getDay();
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];

  const cardPct = stat.gross > 0 ? Math.round((stat.cardGross / stat.gross) * 100) : 0;

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">홈</h1>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginLeft: "auto" }}>
          {onOpenAnnual && (
            <button className="btn sm" type="button" onClick={onOpenAnnual}>
              올 한 해 연간정산 보기 →
            </button>
          )}
          {onOpenVouchers && (
            <button className="btn sm" type="button" onClick={onOpenVouchers}>
              📁 증빙보관함
            </button>
          )}
          <MonthNav ym={ym} onChange={setYm} />
        </div>
      </div>

      <div className="stat-grid stat-grid-4">
        <div className="stat-card">
          <div className="label">{ym} 총매출 (수수료 제외 정산 기준)</div>
          <div className="value">{won(stat.netRevenue)}</div>
          <div className="sub">결제 기준 {won(stat.gross)}</div>
        </div>
        <div className="stat-card">
          <div className="label">
            {stat.profitCalc.mode === "shop"
              ? "🏢 이번 달 샵 순이익 (매출 − 재료비 − 가게세 − 가게 전기·관리비)"
              : stat.profitCalc.mode === "personal"
              ? "🏠 이번 달 최종 순수익 (가게 + 집세·생활비까지 모두 차감)"
              : `순이익 (체크 항목 ${stat.profitCalc.activeCount}개 차감)`}
          </div>
          <div className={`value ${stat.profit >= 0 ? "pos" : "neg"}`}>{won(stat.profit)}</div>
          <div className="sub">
            총매출 {won(stat.netRevenue)} − 총차감 {won(stat.profitCalc.totalDeductions)}
            {stat.ledgerIncome > 0 ? ` + 기타수입 ${won(stat.ledgerIncome)}` : ""}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">카드 수수료</div>
          <div className="value warn">{won(stat.fee)}</div>
          <div className="sub">실효 수수료율 {stat.feeRate.toFixed(2)}% (정산 완료분 기준)</div>
        </div>
        <div
          className={`stat-card ${stat.pendingCnt > 0 ? "clickable" : ""}`}
          role={stat.pendingCnt > 0 ? "button" : undefined}
          tabIndex={stat.pendingCnt > 0 ? 0 : undefined}
          onClick={() => stat.pendingCnt > 0 && onOpenPending?.(stat.pendingDate)}
          onKeyDown={(event) => {
            if (stat.pendingCnt > 0 && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              onOpenPending?.(stat.pendingDate);
            }
          }}
        >
          <div className="label">정산대기 카드</div>
          <div className="value">{stat.pendingCnt}건</div>
          <div className="sub">{won(stat.pendingAmt)} · 매출관리 탭에서 정산액 입력</div>
        </div>
      </div>

      <ProfitDeductionChips
        deductions={fixedState.deductions}
        onChange={async (nextDeductions) => {
          const nextState = { ...fixedState, deductions: nextDeductions };
          setFixedState(nextState);
          await saveFixedExpenses(nextState);
        }}
        amounts={{
          material: stat.material,
          shopRent: stat.fixedSummary.shopRent,
          otherFixed: stat.fixedSummary.otherFixed,
          shopElec: stat.fixedSummary.shopElec,
          shopMgmt: stat.fixedSummary.shopMgmt,
          homeElec: stat.fixedSummary.homeElec,
          homeMgmt: stat.fixedSummary.homeMgmt,
          homeRent: stat.fixedSummary.homeRent,
          living: stat.ledgerExpense,
        }}
        onOpenFixed={onOpenFixed}
      />

      <div className="panel">
        <h3>{ym} 캘린더</h3>
        <div className="calendar">
          {DOW.map((d) => <div key={d} className="cal-dow">{d}</div>)}
          {Array.from({ length: calLeadBlanks }).map((_, i) => (
            <div key={`b${i}`} className="cal-day empty" />
          ))}
          {calendarDays.map((c) => {
            const dateStr = `${ym}-${String(c.day).padStart(2, "0")}`;
            const proofRows = proofsByDate[dateStr] ?? [];
            const proofFiles = proofRows.reduce((a, v) => a + v.files.length, 0);
            return (
              <div
                key={c.day}
                className="cal-day clickable"
                role="button"
                tabIndex={0}
                title={`${dateStr} 매출관리 열기`}
                aria-label={`${dateStr} 매출관리 열기`}
                onClick={() => onOpenDate?.(dateStr)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpenDate?.(dateStr);
                  }
                }}
              >
                <div className="cal-day-top">
                  <span className="d">{c.day}</span>
                  {proofFiles > 0 && (
                    <button
                      type="button"
                      className="cal-proof"
                      title={`${dateStr} 증빙 ${proofFiles}장 보기`}
                      aria-label={`${dateStr} 증빙 ${proofFiles}장 보기`}
                      onClick={(event) => {
                        // 날짜 클릭(매출관리 이동)과 겹치지 않게 막는다.
                        event.stopPropagation();
                        openDayProof(dateStr);
                      }}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openDayProof(dateStr);
                        }
                      }}
                    >
                      📎{proofFiles > 1 ? ` ${proofFiles}` : ""}
                    </button>
                  )}
                </div>
                {c.sales > 0 && <div className="cal-sales">+{num(c.sales)}</div>}
                {c.expense > 0 && <div className="cal-expense">-{num(c.expense)}</div>}
                {(c.sales > 0 || c.expense > 0) && (
                  <div className={`cal-total ${c.total >= 0 ? "pos" : "neg"}`}>{num(c.total)}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel">
        <h3>일별 매출</h3>
        <ResponsiveContainer width="100%" height={280}>
          <ComposedChart data={daily} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="#c9bfa9" vertical={false} />
            <XAxis
              dataKey="day"
              tickLine={false}
              axisLine={{ stroke: "#1d1a16" }}
              tick={{ fill: "#6e655c", fontSize: 11, fontFamily: "Galmuri11, monospace" }}
            />
            <YAxis
              tickFormatter={num}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "#6e655c", fontSize: 11, fontFamily: "Galmuri11, monospace" }}
              width={72}
            />
            <Tooltip
              formatter={(v) => won(v)}
              labelFormatter={(d) => `${ym}-${String(d).padStart(2, "0")}`}
              contentStyle={{
                background: "#fcf8ee",
                border: "2px solid #1d1a16",
                borderRadius: 0,
                boxShadow: "3px 3px 0 #1d1a16",
                fontFamily: "Galmuri11, monospace",
                fontSize: 12,
                color: "#1d1a16",
              }}
              labelStyle={{ color: "#6e655c", marginBottom: 4 }}
            />
            <Legend wrapperStyle={{ fontSize: 12, fontFamily: "Galmuri11, monospace" }} />
            <Bar dataKey="카드" stackId="a" fill="#8c2f39" radius={[0, 0, 0, 0]} />
            <Bar dataKey="현금" stackId="a" fill="#4a634d" radius={[0, 0, 0, 0]} />
            <Line type="monotone" dataKey="총합" stroke="#b9791f" strokeWidth={2} dot={{ r: 3 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="panel">
        <h3>카드 · 현금 비중</h3>
        <div className="ratio-bar">
          <div className="card" style={{ width: `${cardPct}%` }} />
          <div className="cash" style={{ width: `${100 - cardPct}%` }} />
        </div>
        <div className="legend">
          <span><span className="dot" style={{ background: "#8c2f39" }} />카드 {cardPct}% · {won(stat.cardGross)}</span>
          <span><span className="dot" style={{ background: "#4a634d" }} />현금 {100 - cardPct}% · {won(stat.cashSum)}</span>
        </div>
      </div>

      {/* 📎 그날의 증빙 — 달력 배지를 누르면 열린다 */}
      {dayProof && (
        <div className="overlay" onClick={(e) => e.target === e.currentTarget && setDayProof(null)}>
          <div className="w95-window w95-editor" role="dialog" aria-label="그날의 증빙">
            <div className="w95-titlebar">
              <span className="w95-title">📎 {dayProof.date} 증빙</span>
              <div className="w95-titlebar-btns">
                <button type="button" aria-label="닫기" onClick={() => setDayProof(null)}>✕</button>
              </div>
            </div>
            <div className="w95-editor-body">
              {dayProof.busy && <div className="w95-empty">불러오는 중…</div>}
              {!dayProof.busy && (proofsByDate[dayProof.date] ?? []).length === 0 && (
                <div className="w95-empty">이 날짜에 등록된 증빙이 없습니다.</div>
              )}
              {!dayProof.busy && (
                <div className="w95-icon-grid files proof-grid">
                  {(proofsByDate[dayProof.date] ?? []).map((v) => (
                    <div key={v.id} className="w95-icon file static">
                      <button
                        type="button"
                        className="w95-thumb-btn"
                        onClick={() => {
                          const files = dayProofFiles(dayProof.date);
                          const at = files.findIndex((f) => f.path === v.files[0]?.path);
                          setDayViewer({ files, index: at < 0 ? 0 : at });
                        }}
                      >
                        {dayProof.urls[v.files[0]?.thumb] ? (
                          <img src={dayProof.urls[v.files[0].thumb]} alt={v.title} loading="lazy" />
                        ) : dayProof.urls[v.files[0]?.path] ? (
                          <img src={dayProof.urls[v.files[0].path]} alt={v.title} loading="lazy" />
                        ) : (
                          <div className="w95-file-icon-paper"><span>📄</span></div>
                        )}
                      </button>
                      {v.files.length > 1 && <span className="w95-badge-count">+{v.files.length - 1}</span>}
                      <span className="w95-icon-label">{v.title || v.date}</span>
                      <span className="w95-icon-sub">
                        {v.expenseId ? "📎 재료비 연결" : "단독"}
                        {voucherAmountLabel(v) ? ` · ${voucherAmountLabel(v)}` : ""}
                      </span>
                      <span className="w95-row-actions">
                        <button
                          type="button"
                          className="w95-link"
                          onClick={() => {
                            setVoucherEditor({ voucher: v });
                            setDayProof(null);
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
                            openDayProof(dayProof.date);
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
              <button type="button" className="w95-btn" onClick={() => setDayProof(null)}>닫기</button>
              <button
                type="button"
                className="w95-btn w95-btn-default"
                onClick={() => {
                  setVoucherEditor({ preset: { date: dayProof.date } });
                  setDayProof(null);
                }}
              >
                ＋ 증빙 올리기
              </button>
            </div>
          </div>
        </div>
      )}

      {dayViewer && (
        <VoucherViewer
          title={dayViewer.files[dayViewer.index]?.label || "증빙"}
          files={dayViewer.files}
          urls={dayProof?.urls || {}}
          startIndex={dayViewer.index}
          info={[["날짜", dayProof?.date || ""], ["파일", `${dayViewer.index + 1} / ${dayViewer.files.length}장`]]}
          onClose={() => setDayViewer(null)}
        />
      )}

      {voucherEditor && (
        <VoucherEditor
          user={user}
          voucher={voucherEditor.voucher || null}
          preset={voucherEditor.preset || null}
          defaultYear={Number((voucherEditor.voucher?.date || voucherEditor.preset?.date || ym).slice(0, 4))}
          onClose={() => setVoucherEditor(null)}
        />
      )}
    </div>
  );
}
