import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { supabase } from "../lib/supabase";
import { YearNav } from "../components/Ui";
import {
  num, salePayments, settledPaymentAmount, thisYear, won,
} from "../lib/utils";

export default function Annual({ onSelectMonth }) {
  const [year, setYear] = useState(thisYear());
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const start = `${year}-01-01`;
    const end = `${year + 1}-01-01`;
    const [s, e] = await Promise.all([
      supabase
        .from("sales")
        .select("*")
        .gte("sale_date", start)
        .lt("sale_date", end)
        .order("sale_date", { ascending: true })
        .range(0, 4999),
      supabase
        .from("expenses")
        .select("*")
        .gte("expense_date", start)
        .lt("expense_date", end)
        .order("expense_date", { ascending: true })
        .range(0, 4999),
    ]);
    setSales(s.data ?? []);
    setExpenses(e.data ?? []);
    setLoading(false);
  }, [year]);

  useEffect(() => {
    load();
  }, [load]);

  const sum = (arr, f) => arr.reduce((a, r) => a + Number(f(r) ?? 0), 0);

  const monthlyData = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      const ym = `${year}-${String(m).padStart(2, "0")}`;
      return { m, ym, label: `${m}월` };
    });

    return months.map(({ m, ym, label }) => {
      const mSales = sales.filter((s) => s.sale_date && s.sale_date.startsWith(ym));
      const mExpenses = expenses.filter((e) => e.expense_date && e.expense_date.startsWith(ym));

      const payments = mSales.flatMap((s) => salePayments(s));
      const card = payments.filter((p) => p.method === "card");
      const cash = payments.filter((p) => p.method === "cash");
      const settled = card.filter((p) => p.net_amount != null);
      const pending = card.filter((p) => p.net_amount == null);

      const cardGross = sum(card, (p) => p.amount);
      const cardNet = sum(settled, settledPaymentAmount) + sum(pending, (p) => p.amount);
      const cashSum = sum(cash, (p) => p.amount);
      const netRevenue = cashSum + cardNet;
      const grossRevenue = cardGross + cashSum;
      const fee = sum(settled, (p) => p.amount - p.net_amount);

      const material = sum(mExpenses.filter((x) => x.kind === "material"), (r) => r.amount);
      const ledgerRows = mExpenses.filter((x) => x.kind === "ledger");
      const ledgerExpense = sum(ledgerRows.filter((x) => x.entry_type === "expense"), (r) => r.amount);
      const ledgerIncome = sum(ledgerRows.filter((x) => x.entry_type === "income"), (r) => r.amount);
      const profit = netRevenue + ledgerIncome - material - ledgerExpense;

      return {
        m,
        ym,
        label,
        salesCount: mSales.length,
        cardCount: card.length,
        cashCount: cash.length,
        cardGross,
        cardNet,
        cashSum,
        netRevenue,
        grossRevenue,
        fee,
        material,
        materialCount: mExpenses.filter((x) => x.kind === "material").length,
        ledgerExpense,
        ledgerIncome,
        profit,
        카드: cardNet,
        현금: cashSum,
        재료비: material,
        순이익: profit,
      };
    });
  }, [sales, expenses, year]);

  const annualStat = useMemo(() => {
    const sumKey = (arr, k) => arr.reduce((a, r) => a + Number(r[k] ?? 0), 0);
    const totalNetRevenue = sumKey(monthlyData, "netRevenue");
    const totalGrossRevenue = sumKey(monthlyData, "grossRevenue");
    const totalCardNet = sumKey(monthlyData, "cardNet");
    const totalCardGross = sumKey(monthlyData, "cardGross");
    const totalCash = sumKey(monthlyData, "cashSum");
    const totalFee = sumKey(monthlyData, "fee");
    const totalMaterial = sumKey(monthlyData, "material");
    const totalLedgerExpense = sumKey(monthlyData, "ledgerExpense");
    const totalLedgerIncome = sumKey(monthlyData, "ledgerIncome");
    const totalProfit = sumKey(monthlyData, "profit");
    const totalSalesCount = sumKey(monthlyData, "salesCount");
    const cardCount = sumKey(monthlyData, "cardCount");
    const cashCount = sumKey(monthlyData, "cashCount");
    const materialCount = sumKey(monthlyData, "materialCount");

    const cardPct = totalGrossRevenue > 0 ? Math.round((totalCardGross / totalGrossRevenue) * 100) : 0;
    const materialRatio = totalNetRevenue > 0 ? ((totalMaterial / totalNetRevenue) * 100).toFixed(1) : "0.0";

    return {
      totalNetRevenue,
      totalGrossRevenue,
      totalCardNet,
      totalCardGross,
      totalCash,
      totalFee,
      totalMaterial,
      totalLedgerExpense,
      totalLedgerIncome,
      totalProfit,
      totalSalesCount,
      cardCount,
      cashCount,
      materialCount,
      cardPct,
      materialRatio,
    };
  }, [monthlyData]);

  const materialCategories = useMemo(() => {
    const catMap = {};
    const mats = expenses.filter((x) => x.kind === "material");
    for (const r of mats) {
      const cat = r.category?.trim() || "기타";
      if (!catMap[cat]) catMap[cat] = { name: cat, amount: 0, count: 0 };
      catMap[cat].amount += Number(r.amount) || 0;
      catMap[cat].count += 1;
    }
    const totalMat = annualStat.totalMaterial;
    return Object.values(catMap)
      .sort((a, b) => b.amount - a.amount)
      .map((c) => ({
        ...c,
        pct: totalMat > 0 ? Math.round((c.amount / totalMat) * 100) : 0,
      }));
  }, [expenses, annualStat.totalMaterial]);

  function downloadCsv() {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["월", "카드매출(정산)", "카드매출(결제)", "현금매출", "총매출(정산기준)", "재료비", "가계부지출", "가계부수입", "순이익"].map(esc).join(","),
      ...monthlyData.map((r) => [
        r.label,
        r.cardNet,
        r.cardGross,
        r.cashSum,
        r.netRevenue,
        r.material,
        r.ledgerExpense,
        r.ledgerIncome,
        r.profit,
      ].map(esc).join(",")),
      [
        "올 한 해 합계",
        annualStat.totalCardNet,
        annualStat.totalCardGross,
        annualStat.totalCash,
        annualStat.totalNetRevenue,
        annualStat.totalMaterial,
        annualStat.totalLedgerExpense,
        annualStat.totalLedgerIncome,
        annualStat.totalProfit,
      ].map(esc).join(","),
    ];

    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${year}년_연간정산_room9.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{year}년 연간정산</h1>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginLeft: "auto" }}>
          <button
            className="btn sm"
            type="button"
            onClick={downloadCsv}
            disabled={sales.length === 0 && expenses.length === 0}
          >
            연간 CSV 저장
          </button>
          <YearNav year={year} onChange={setYear} />
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="label">{year}년 총매출 (수수료 제외 정산 기준)</div>
          <div className="value">{won(annualStat.totalNetRevenue)}</div>
          <div className="sub">
            결제 기준 {won(annualStat.totalGrossRevenue)} · 카드 수수료 -{won(annualStat.totalFee)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">{year}년 순이익 (매출 + 가계부수입 − 재료비 − 지출)</div>
          <div className={`value ${annualStat.totalProfit >= 0 ? "pos" : "neg"}`}>
            {won(annualStat.totalProfit)}
          </div>
          <div className="sub">
            재료비 {won(annualStat.totalMaterial)} · 가계부 지출 {won(annualStat.totalLedgerExpense)} · 수입 {won(annualStat.totalLedgerIncome)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">카드 · 현금 결제 비율</div>
          <div className="value">
            카드 {won(annualStat.totalCardGross)}
          </div>
          <div className="sub">
            카드 {annualStat.cardPct}% ({annualStat.cardCount}건) · 현금 {won(annualStat.totalCash)} ({100 - annualStat.cardPct}%)
          </div>
        </div>
        <div className="stat-card">
          <div className="label">{year}년 연간 재료비</div>
          <div className="value warn">{won(annualStat.totalMaterial)}</div>
          <div className="sub">
            매출 대비 재료비 비중 {annualStat.materialRatio}% · 총 {annualStat.materialCount}건
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>월별 매출 & 재료비 추이</h3>
        <ResponsiveContainer width="100%" height={290}>
          <ComposedChart data={monthlyData} margin={{ top: 8, right: 12, left: 8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="#c9bfa9" vertical={false} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: "#1d1a16" }}
              tick={{ fill: "#6e655c", fontSize: 11, fontFamily: "Galmuri11, monospace" }}
            />
            <YAxis
              tickFormatter={num}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "#6e655c", fontSize: 11, fontFamily: "Galmuri11, monospace" }}
              width={76}
            />
            <Tooltip
              formatter={(v) => won(v)}
              labelFormatter={(label) => `${year}년 ${label}`}
              contentStyle={{
                background: "#fcf8ee",
                border: "2px solid #1d1a16",
                borderRadius: 0,
                boxShadow: "3px 3px 0 #1d1a16",
                fontFamily: "Galmuri11, monospace",
                fontSize: 12,
                color: "#1d1a16",
              }}
              labelStyle={{ color: "#6e655c", marginBottom: 4, fontWeight: 700 }}
            />
            <Legend wrapperStyle={{ fontSize: 12, fontFamily: "Galmuri11, monospace" }} />
            <Bar dataKey="카드" stackId="sales" fill="#8c2f39" radius={[0, 0, 0, 0]} />
            <Bar dataKey="현금" stackId="sales" fill="#4a634d" radius={[0, 0, 0, 0]} />
            <Bar dataKey="재료비" fill="#b9791f" radius={[0, 0, 0, 0]} />
            <Line type="monotone" dataKey="순이익" stroke="#1d1a16" strokeWidth={2} dot={{ r: 3 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
          <h3 style={{ margin: 0 }}>1월 ~ 12월 월별 상세 정산</h3>
          <span className="muted" style={{ fontSize: "11.5px" }}>
            원하는 월을 누르면 해당 월의 홈 화면으로 이동합니다.
          </span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: "64px" }}>월</th>
                <th className="r">카드 매출 (정산)</th>
                <th className="r">현금 매출</th>
                <th className="r">총매출 (정산 기준)</th>
                <th className="r">재료비</th>
                <th className="r">가계부 지출</th>
                <th className="r">순이익</th>
                <th style={{ width: "72px", textAlign: "center" }}>상세</th>
              </tr>
            </thead>
            <tbody>
              {monthlyData.map((r) => {
                const hasData = r.netRevenue > 0 || r.material > 0 || r.ledgerExpense > 0;
                return (
                  <tr
                    key={r.ym}
                    style={{ cursor: "pointer", opacity: hasData ? 1 : 0.6 }}
                    onClick={() => onSelectMonth?.(r.ym)}
                    title={`${r.label} 홈 대시보드로 이동`}
                  >
                    <td>
                      <strong>{r.label}</strong>
                    </td>
                    <td className="r">
                      {won(r.cardNet)}
                      {r.cardGross !== r.cardNet && (
                        <small className="muted" style={{ display: "block", fontSize: "11px" }}>
                          결제 {won(r.cardGross)}
                        </small>
                      )}
                    </td>
                    <td className="r">{won(r.cashSum)}</td>
                    <td className="r">
                      <strong>{won(r.netRevenue)}</strong>
                    </td>
                    <td className="r" style={{ color: r.material > 0 ? "var(--amber)" : undefined }}>
                      {won(r.material)}
                    </td>
                    <td className="r">{won(r.ledgerExpense)}</td>
                    <td className={`r ${r.profit >= 0 ? "pos" : "neg"}`}>
                      <strong>{won(r.profit)}</strong>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        className="btn sm"
                        style={{ padding: "2px 8px", fontSize: "11px", minHeight: "28px" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMonth?.(r.ym);
                        }}
                      >
                        보기 ›
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr style={{ background: "var(--paper-3)", borderTop: "2px solid var(--ink)" }}>
                <td>
                  <strong>올해 합계</strong>
                </td>
                <td className="r">
                  <strong>{won(annualStat.totalCardNet)}</strong>
                  {annualStat.totalCardGross !== annualStat.totalCardNet && (
                    <small className="muted" style={{ display: "block", fontSize: "11px" }}>
                      결제 {won(annualStat.totalCardGross)}
                    </small>
                  )}
                </td>
                <td className="r">
                  <strong>{won(annualStat.totalCash)}</strong>
                </td>
                <td className="r">
                  <strong>{won(annualStat.totalNetRevenue)}</strong>
                </td>
                <td className="r" style={{ color: "var(--amber)" }}>
                  <strong>{won(annualStat.totalMaterial)}</strong>
                </td>
                <td className="r">
                  <strong>{won(annualStat.totalLedgerExpense)}</strong>
                </td>
                <td className={`r ${annualStat.totalProfit >= 0 ? "pos" : "neg"}`}>
                  <strong>{won(annualStat.totalProfit)}</strong>
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {materialCategories.length > 0 && (
        <div className="panel">
          <h3>{year}년 재료비 카테고리별 지출</h3>
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>카테고리</th>
                  <th className="r">지출액</th>
                  <th className="r">건수</th>
                  <th className="r">비중</th>
                </tr>
              </thead>
              <tbody>
                {materialCategories.map((c) => (
                  <tr key={c.name}>
                    <td>
                      <span className="badge">{c.name}</span>
                    </td>
                    <td className="r">
                      <strong>{won(c.amount)}</strong>
                    </td>
                    <td className="r">{c.count}건</td>
                    <td className="r">{c.pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
