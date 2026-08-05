import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { DayNav, Modal } from "../components/Ui";
import { salePayments, settledPaymentAmount, today, won } from "../lib/utils";

const EMPTY = {
  sale_date: "",
  payment_method: "card",
  amount: "",
  net_amount: "",
  memo: "",
  split_payment: false,
  splits: [],
};
const EMPTY_SPLIT = (method = "card") => ({ method, amount: "", net_amount: "" });

export default function Sales({ user, initialDate, initialFilter = "all", focusPending = false }) {
  const [date, setDate] = useState(initialDate ?? today());
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState(initialFilter); // all | card | cash | pending
  const [modal, setModal] = useState(null);
  const [settleInput, setSettleInput] = useState({});
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const settlingRef = useRef(new Set());

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("sales")
      .select("*")
      .eq("sale_date", date)
      .order("created_at", { ascending: false });
    if (!error) setRows(data ?? []);
  }, [date]);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 및 날짜 변경 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useEffect(() => {
    if (!focusPending || filter !== "pending" || rows.length === 0) return;
    requestAnimationFrame(() => document.querySelector("[data-settlement-input]")?.focus());
  }, [focusPending, filter, rows]);

  const view = useMemo(() => {
    if (filter === "card") return rows.filter((r) => salePayments(r).some((p) => p.method === "card"));
    if (filter === "cash") return rows.filter((r) => salePayments(r).some((p) => p.method === "cash"));
    if (filter === "pending")
      return rows.filter((r) => salePayments(r).some((p) => p.method === "card" && p.net_amount == null));
    return rows;
  }, [rows, filter]);

  const stat = useMemo(() => {
    const sum = (arr, f) => arr.reduce((a, r) => a + Number(f(r) ?? 0), 0);
    const payments = rows.flatMap(salePayments);
    const card = payments.filter((payment) => payment.method === "card");
    const cash = payments.filter((payment) => payment.method === "cash");
    const settled = card.filter((payment) => payment.net_amount != null);
    const pending = card.filter((payment) => payment.net_amount == null);
    const cardNet = sum(card, settledPaymentAmount); // 정산 기준 (미정산은 결제금액 임시)
    const cashSum = sum(cash, (payment) => payment.amount);
    return {
      totalNet: cardNet + cashSum,              // 총매출 (정산 기준)
      totalGross: sum(payments, (payment) => payment.amount),
      cardNet,
      cardGross: sum(card, (payment) => payment.amount),
      cash: cashSum,
      fee: sum(settled, (payment) => payment.amount - payment.net_amount),
      pendingCnt: pending.length,
      pendingAmt: sum(pending, (payment) => payment.amount),
    };
  }, [rows]);

  function openNew() {
    setModal({ mode: "new", wasSplit: false, form: { ...EMPTY, sale_date: date } });
  }
  function openEdit(r) {
    const payments = salePayments(r);
    const isSplit = Array.isArray(r.payment_splits) && r.payment_splits.length > 1;
    setModal({
      mode: "edit",
      id: r.id,
      wasSplit: isSplit,
      form: {
        sale_date: r.sale_date,
        payment_method: r.payment_method,
        amount: String(r.amount),
        net_amount: r.net_amount == null ? "" : String(r.net_amount),
        memo: r.memo ?? "",
        split_payment: isSplit,
        splits: isSplit ? payments.map((payment) => ({
          method: payment.method,
          amount: String(payment.amount),
          net_amount: payment.net_amount == null ? "" : String(payment.net_amount),
        })) : [],
      },
    });
  }
  const setForm = (patch) => setModal((m) => ({ ...m, form: { ...m.form, ...patch } }));
  const updateSplit = (index, patch) => setModal((current) => ({
    ...current,
    form: {
      ...current.form,
      splits: current.form.splits.map((split, splitIndex) =>
        splitIndex === index ? { ...split, ...patch } : split
      ),
    },
  }));

  async function save() {
    if (savingRef.current) return;
    const f = modal.form;
    if (!f.sale_date) return alert("날짜를 입력하세요.");
    let payments;
    if (f.split_payment) {
      payments = f.splits
        .filter((split) => split.amount !== "")
        .map((split) => ({
          method: split.method,
          amount: Number(split.amount),
          net_amount: split.method === "card" && split.net_amount !== ""
            ? Number(split.net_amount)
            : null,
        }));
      if (payments.length < 2 || payments.some((payment) => payment.amount <= 0)) {
        return alert("분할결제 금액을 두 개 이상 입력하세요.");
      }
    } else {
      if (!f.amount || Number(f.amount) <= 0) return alert("결제금액을 입력하세요.");
      payments = [{
        method: f.payment_method,
        amount: Number(f.amount),
        net_amount: f.payment_method === "card" && f.net_amount !== ""
          ? Number(f.net_amount)
          : null,
      }];
    }

    const totalAmount = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const payload = {
      sale_date: f.sale_date,
      payment_method: payments[0].method,
      amount: totalAmount,
      net_amount: f.split_payment ? null : payments[0].net_amount,
      memo: f.memo || null,
    };
    if (f.split_payment) payload.payment_splits = payments;
    else if (modal.wasSplit) payload.payment_splits = null;
    savingRef.current = true;
    setBusy(true);
    try {
      const q = modal.mode === "new"
        ? supabase.from("sales").insert({ ...payload, user_id: user.id })
        : supabase.from("sales").update(payload).eq("id", modal.id);
      const { error } = await q;
      if (error) return alert("저장 실패: " + error.message);
      if (modal.mode === "new") {
        setForm({
          amount: "",
          net_amount: "",
          memo: "",
          splits: f.split_payment
            ? f.splits.map((split) => ({ ...split, amount: "", net_amount: "" }))
            : [],
        });
      } else {
        setModal(null);
      }
      load();
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  async function remove(id) {
    if (!confirm("이 매출 건을 삭제할까요?")) return;
    const { error } = await supabase.from("sales").delete().eq("id", id);
    if (error) return alert("삭제 실패: " + error.message);
    load();
  }

  async function settle(r, paymentIndex = 0) {
    const inputKey = `${r.id}:${paymentIndex}`;
    if (settlingRef.current.has(inputKey)) return;
    const v = settleInput[inputKey];
    if (v == null || v === "") return;
    settlingRef.current.add(inputKey);
    try {
      const isSplit = Array.isArray(r.payment_splits) && r.payment_splits.length > 0;
      const payload = isSplit
        ? {
          payment_splits: salePayments(r).map((payment, index) =>
            index === paymentIndex ? { ...payment, net_amount: Number(v) } : payment
          ),
        }
        : { net_amount: Number(v) };
      const { error } = await supabase.from("sales").update(payload).eq("id", r.id);
      if (error) return alert("저장 실패: " + error.message);
      setSettleInput((state) => ({ ...state, [inputKey]: "" }));
      load();
    } finally {
      settlingRef.current.delete(inputKey);
    }
  }

  const isCard = modal?.form.payment_method === "card";

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">매출관리</h1>
        <DayNav date={date} onChange={setDate} />
        <div className="spacer" />
        <div className="filters">
          <select className="input" style={{ width: 150 }} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">전체</option>
            <option value="card">카드만</option>
            <option value="cash">현금만</option>
            <option value="pending">정산대기만</option>
          </select>
          <button className="btn primary" onClick={openNew}>+ 매출 등록</button>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="label">총매출 (수수료 제외 정산 기준)</div>
          <div className="value">{won(stat.totalNet)}</div>
          <div className="sub">결제 기준 {won(stat.totalGross)}</div>
        </div>
        <div className="stat-card">
          <div className="label">카드 (수수료 제외)</div>
          <div className="value">{won(stat.cardNet)}</div>
          <div className="sub">결제 기준 {won(stat.cardGross)}</div>
        </div>
        <div className="stat-card">
          <div className="label">현금</div>
          <div className="value">{won(stat.cash)}</div>
        </div>
        <div className="stat-card">
          <div className="label">카드 수수료 (정산 완료분)</div>
          <div className="value warn">{won(stat.fee)}</div>
          <div className="sub">정산대기 {stat.pendingCnt}건 · {won(stat.pendingAmt)}</div>
        </div>
      </div>

      <div className="panel">
        <table className="table">
          <thead>
            <tr>
              <th>구분</th>
              <th className="r">결제금액</th>
              <th className="r">정산금액 (수수료 제외)</th>
              <th className="r">수수료</th>
              <th>상태</th>
              <th>메모</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {view.length === 0 && (
              <tr><td colSpan={7} className="empty">{date} 매출이 없습니다. ‘매출 등록’으로 추가하세요.</td></tr>
            )}
            {view.map((r) => {
              const payments = salePayments(r);
              return (
                <tr key={r.id}>
                  <td>
                    <div className="payment-stack">
                      {payments.map((payment, index) => (
                        <span className={`badge ${payment.method}`} key={index}>
                          {payment.method === "card" ? "카드" : "현금"}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="r">
                    <div className="payment-stack align-right">
                      {payments.map((payment, index) => <span key={index}>{won(payment.amount)}</span>)}
                      {payments.length > 1 && <strong className="payment-total">합계 {won(r.amount)}</strong>}
                    </div>
                  </td>
                  <td className="r">
                    <div className="payment-stack align-right">
                      {payments.map((payment, index) => {
                        if (payment.method === "cash") return <span className="muted" key={index}>—</span>;
                        if (payment.net_amount != null) return <span key={index}>{won(payment.net_amount)}</span>;
                        const inputKey = `${r.id}:${index}`;
                        return (
                          <form className="settlement-form" key={index} onSubmit={(event) => {
                            event.preventDefault();
                            settle(r, index);
                          }}>
                            <input
                              className="input sm r"
                              data-settlement-input
                              type="number"
                              inputMode="numeric"
                              placeholder="정산액 입력"
                              value={settleInput[inputKey] ?? ""}
                              onChange={(event) => setSettleInput((state) => ({
                                ...state,
                                [inputKey]: event.target.value,
                              }))}
                            />
                            <button className="btn sm" type="submit">저장</button>
                          </form>
                        );
                      })}
                    </div>
                  </td>
                  <td className="r">
                    <div className="payment-stack align-right">
                      {payments.map((payment, index) => {
                        const fee = payment.method === "card" && payment.net_amount != null
                          ? payment.amount - payment.net_amount
                          : null;
                        return <span key={index}>{fee == null ? <span className="muted">—</span> : won(fee)}</span>;
                      })}
                    </div>
                  </td>
                  <td>
                    <div className="payment-stack">
                      {payments.map((payment, index) => {
                        const pending = payment.method === "card" && payment.net_amount == null;
                        return (
                          <span className={`badge ${pending ? "pending" : "done"}`} key={index}>
                            {pending ? "정산대기" : "완료"}
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td className="muted">{r.memo}</td>
                  <td className="r" style={{ whiteSpace: "nowrap" }}>
                    <button className="btn sm" onClick={() => openEdit(r)}>수정</button>{" "}
                    <button className="btn sm danger" onClick={() => remove(r.id)}>삭제</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modal && (
        <Modal
          title={modal.mode === "new" ? "매출 등록" : "매출 수정"}
          onClose={() => setModal(null)}
        >
          <form onSubmit={(event) => { event.preventDefault(); save(); }}>
          <div className="field">
            <label>날짜</label>
            <input className="input" type="date" value={modal.form.sale_date}
              onChange={(e) => setForm({ sale_date: e.target.value })} />
          </div>

          <label className="split-toggle">
            <input
              type="checkbox"
              checked={modal.form.split_payment}
              onChange={(event) => setForm({
                split_payment: event.target.checked,
                splits: event.target.checked && modal.form.splits.length === 0
                  ? [EMPTY_SPLIT("card"), EMPTY_SPLIT("cash")]
                  : modal.form.splits,
              })}
            />
            <span>분할결제</span>
          </label>

          {modal.form.split_payment ? (
            <div className="field">
              <label>분할 결제금액</label>
              <div className="split-payment-list">
                {modal.form.splits.map((split, index) => (
                  <div className="split-payment-row" key={index}>
                    <select className="input" value={split.method}
                      onChange={(event) => updateSplit(index, {
                        method: event.target.value,
                        net_amount: event.target.value === "cash" ? "" : split.net_amount,
                      })}>
                      <option value="card">카드</option>
                      <option value="cash">현금</option>
                    </select>
                    <input className="input r" type="number" inputMode="numeric" placeholder="결제금액"
                      value={split.amount}
                      onChange={(event) => updateSplit(index, { amount: event.target.value })} />
                    {split.method === "card" ? (
                      <input className="input r" type="number" inputMode="numeric" placeholder="정산금액(선택)"
                        value={split.net_amount}
                        onChange={(event) => updateSplit(index, { net_amount: event.target.value })} />
                    ) : <span className="split-cash-hint">정산 없음</span>}
                    {modal.form.splits.length > 2 && (
                      <button className="btn sm danger" type="button"
                        onClick={() => setForm({
                          splits: modal.form.splits.filter((_, splitIndex) => splitIndex !== index),
                        })}>
                        삭제
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <button className="btn sm" type="button"
                onClick={() => setForm({ splits: [...modal.form.splits, EMPTY_SPLIT("card")] })}>
                + 결제금액 추가
              </button>
              <div className="split-payment-total">
                합계 {won(modal.form.splits.reduce((sum, split) => sum + Number(split.amount || 0), 0))}
              </div>
            </div>
          ) : (
            <>
              <div className="field">
                <label>결제수단</label>
                <div className="seg">
                  <button type="button" className={`card ${isCard ? "on" : ""}`}
                    onClick={() => setForm({ payment_method: "card" })}>카드</button>
                  <button type="button" className={`cash ${!isCard ? "on" : ""}`}
                    onClick={() => setForm({ payment_method: "cash", net_amount: "" })}>현금</button>
                </div>
              </div>
              <div className="field">
                <label>결제금액</label>
                <input className="input r" type="number" inputMode="numeric" placeholder="예: 50000"
                  value={modal.form.amount}
                  onChange={(e) => setForm({ amount: e.target.value })} />
              </div>
              {isCard && (
                <div className="field">
                  <label>정산금액 (수수료 제외)</label>
                  <input className="input r" type="number" inputMode="numeric" placeholder="아직 모르면 비워두세요"
                    value={modal.form.net_amount}
                    onChange={(e) => setForm({ net_amount: e.target.value })} />
                  <div className="hint">
                    비워두면 ‘정산대기’로 표시되고, 목록에서 바로 입력할 수 있습니다.
                  </div>
                </div>
              )}
            </>
          )}
          <div className="field">
            <label>메모 (선택)</label>
            <input className="input" value={modal.form.memo}
              onChange={(e) => setForm({ memo: e.target.value })} placeholder="손님/품목 등" />
          </div>
          <div className="modal-actions">
            <button className="btn" type="button" onClick={() => setModal(null)}>취소</button>
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? "저장 중…" : modal.mode === "new" ? "등록" : "저장"}
            </button>
          </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
