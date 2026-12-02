import { useCallback, useEffect, useMemo, useState } from "react";
import { MonthNav } from "../../components/Ui";
import {
  getMonthFixedSummary,
  loadFixedExpenses,
  readLocalFixedExpenses,
  saveFixedExpenses,
} from "../../lib/fixedExpenses";
import { onEnter, thisMonth, won } from "../../lib/utils";

export default function FixedExpenses() {
  const [ym, setYm] = useState(thisMonth());
  const [state, setState] = useState(readLocalFixedExpenses);
  const [utilAmount, setUtilAmount] = useState("");
  const [utilMemo, setUtilMemo] = useState("");
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newCategory, setNewCategory] = useState("shop");
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const syncFromRemote = useCallback(async () => {
    const loaded = await loadFixedExpenses();
    setState(loaded);
  }, []);

  useEffect(() => {
    syncFromRemote();
  }, [syncFromRemote]);

  // 월이 바뀌거나 상태가 바뀔 때 공과금 입력칸을 현재 월 값으로 맞춘다.
  useEffect(() => {
    const entry = state.utilities?.[ym];
    setUtilAmount(entry && entry.amount > 0 ? String(entry.amount) : "");
    setUtilMemo(entry?.memo ?? "");
  }, [ym, state]);

  const summary = useMemo(() => getMonthFixedSummary(state, ym), [state, ym]);

  const utilityHistory = useMemo(() => {
    return Object.entries(state.utilities || {})
      .filter(([, val]) => Number(val?.amount || 0) > 0)
      .sort(([a], [b]) => b.localeCompare(a));
  }, [state.utilities]);

  async function persist(nextState, msg) {
    setSaving(true);
    setNotice("");
    const { state: saved, error } = await saveFixedExpenses(nextState);
    setState(saved);
    setSaving(false);
    if (error) {
      setNotice(`동기화 경고: ${error}`);
    } else if (msg) {
      setNotice(msg);
    }
  }

  async function saveUtility() {
    const amt = Math.max(0, Math.round(Number(utilAmount) || 0));
    const nextUtilities = { ...(state.utilities || {}) };
    if (amt === 0 && !utilMemo.trim()) {
      delete nextUtilities[ym];
    } else {
      nextUtilities[ym] = { amount: amt, memo: utilMemo.trim() };
    }
    await persist(
      { ...state, utilities: nextUtilities },
      `${ym} 공과금 ${won(amt)}이 저장되어 순이익에 반영되었어요.`
    );
  }

  async function addFixedItem() {
    const name = newName.trim();
    const amt = Math.max(0, Math.round(Number(newAmount) || 0));
    if (!name) return alert("고정지출 항목 이름을 입력하세요.");
    if (amt <= 0) return alert("금액을 입력하세요.");
    const nextItems = [
      ...(state.items || []),
      { id: `fixed-${Date.now()}`, name, amount: amt, category: newCategory, enabled: true },
    ];
    setNewName("");
    setNewAmount("");
    await persist({ ...state, items: nextItems }, `'${name}' (${won(amt)})이 추가되었어요.`);
  }

  async function toggleFixedItem(id) {
    const nextItems = (state.items || []).map((it) =>
      it.id === id ? { ...it, enabled: !it.enabled } : it
    );
    await persist({ ...state, items: nextItems });
  }

  function startEdit(it) {
    setEditingId(it.id);
    setEditName(it.name);
    setEditAmount(String(it.amount));
  }

  async function saveEdit(id) {
    const name = editName.trim();
    const amt = Math.max(0, Math.round(Number(editAmount) || 0));
    if (!name || amt < 0) return;
    const nextItems = (state.items || []).map((it) =>
      it.id === id ? { ...it, name, amount: amt } : it
    );
    setEditingId(null);
    await persist({ ...state, items: nextItems }, "고정지출 항목이 수정되었어요.");
  }

  async function removeFixedItem(id, name) {
    if (!confirm(`'${name}' 고정지출 항목을 삭제할까요?`)) return;
    const nextItems = (state.items || []).filter((it) => it.id !== id);
    await persist({ ...state, items: nextItems }, `'${name}' 항목이 삭제되었어요.`);
  }

  async function removeUtility(targetYm) {
    if (!confirm(`${targetYm} 공과금 내역을 삭제할까요?`)) return;
    const nextUtilities = { ...(state.utilities || {}) };
    delete nextUtilities[targetYm];
    await persist({ ...state, utilities: nextUtilities }, `${targetYm} 공과금이 삭제되었어요.`);
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">고정지출 관리</h1>
        <MonthNav ym={ym} onChange={setYm} />
      </div>

      {notice && (
        <div
          className="panel"
          style={{
            padding: "10px 14px",
            marginBottom: "14px",
            background: "var(--olive-soft)",
            borderColor: "var(--olive)",
            fontSize: "13px",
          }}
        >
          {notice}
        </div>
      )}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="label">{ym} 총 고정지출 (월세 2건 + 공과금)</div>
          <div className="value warn">{won(summary.total)}</div>
          <div className="sub">
            가게세 {won(summary.shopRent)} + 집월세 {won(summary.homeRent)}{summary.utility > 0 ? ` + 공과금 ${won(summary.utility)}` : ""}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">🏢 샵 고정지출 (가게세 + 공과금)</div>
          <div className="value">{won(summary.shopRent + summary.utility)}</div>
          <div className="sub">가게세 {won(summary.shopRent)} · 공과금 {won(summary.utility)}</div>
        </div>
        <div className="stat-card">
          <div className="label">🏠 개인 고정지출 (집월세)</div>
          <div className="value">{won(summary.homeRent)}</div>
          <div className="sub">매달 고정 차감</div>
        </div>
      </div>

      <div className="panel">
        <h3>{ym} 공과금 입력</h3>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            className="input"
            type="number"
            placeholder="공과금 합계 (원)"
            style={{ width: 170 }}
            value={utilAmount}
            onChange={(e) => setUtilAmount(e.target.value)}
            onKeyDown={(e) => onEnter(e, saveUtility)}
          />
          <input
            className="input"
            type="text"
            placeholder="메모 (예: 전기 4만 + 가스 3만)"
            style={{ flex: "1 1 200px", minWidth: 0 }}
            value={utilMemo}
            onChange={(e) => setUtilMemo(e.target.value)}
            onKeyDown={(e) => onEnter(e, saveUtility)}
          />
          <button className="btn primary" type="button" onClick={saveUtility} disabled={saving}>
            {saving ? "저장 중…" : "공과금 저장"}
          </button>
        </div>
        <div className="muted" style={{ fontSize: "11.5px", marginTop: "8px" }}>
          매달 금액이 다른 공과금을 여기에 입력하면 홈 화면과 연간정산의 {ym} 순이익에서 바로 차감됩니다.
        </div>
      </div>

      <div className="panel">
        <h3>매달 고정 지출 항목 (무조건 차감)</h3>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: "60px", textAlign: "center" }}>적용</th>
                <th style={{ width: "80px" }}>구분</th>
                <th>항목명</th>
                <th className="r">월 금액</th>
                <th style={{ width: "130px", textAlign: "right" }}>관리</th>
              </tr>
            </thead>
            <tbody>
              {(state.items || []).map((it) => (
                <tr key={it.id} style={{ opacity: it.enabled ? 1 : 0.55 }}>
                  <td style={{ textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={it.enabled}
                      onChange={() => toggleFixedItem(it.id)}
                      aria-label={`${it.name} 적용 여부`}
                    />
                  </td>
                  <td>
                    <span
                      className="badge"
                      style={{
                        background: it.category === "personal" ? "var(--paper-3)" : "var(--olive-soft)",
                        borderColor: it.category === "personal" ? "var(--line)" : "var(--olive)",
                      }}
                    >
                      {it.category === "personal" ? "🏠 개인" : "🏢 샵"}
                    </span>
                  </td>
                  <td>
                    {editingId === it.id ? (
                      <input
                        className="input sm"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => onEnter(e, () => saveEdit(it.id))}
                      />
                    ) : (
                      <strong>{it.name}</strong>
                    )}
                  </td>
                  <td className="r">
                    {editingId === it.id ? (
                      <input
                        className="input sm"
                        type="number"
                        style={{ width: 120, textAlign: "right" }}
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        onKeyDown={(e) => onEnter(e, () => saveEdit(it.id))}
                      />
                    ) : (
                      <strong>{won(it.amount)}</strong>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {editingId === it.id ? (
                      <div style={{ display: "inline-flex", gap: "4px" }}>
                        <button className="btn sm primary" type="button" onClick={() => saveEdit(it.id)}>
                          저장
                        </button>
                        <button className="btn sm" type="button" onClick={() => setEditingId(null)}>
                          취소
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "inline-flex", gap: "4px" }}>
                        <button className="btn sm" type="button" onClick={() => startEdit(it)}>
                          수정
                        </button>
                        <button
                          className="btn sm danger"
                          type="button"
                          onClick={() => removeFixedItem(it.id, it.name)}
                        >
                          삭제
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: "flex",
            gap: "8px",
            flexWrap: "wrap",
            alignItems: "center",
            marginTop: "12px",
            paddingTop: "12px",
            borderTop: "1px dashed #c9bfa9",
          }}
        >
          <select
            className="input sm"
            style={{ width: 100 }}
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
          >
            <option value="shop">🏢 샵 항목</option>
            <option value="personal">🏠 개인 항목</option>
          </select>
          <input
            className="input sm"
            placeholder="새 고정 항목명 (예: 인터넷)"
            style={{ width: 180 }}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => onEnter(e, addFixedItem)}
          />
          <input
            className="input sm"
            type="number"
            placeholder="월 금액 (원)"
            style={{ width: 140 }}
            value={newAmount}
            onChange={(e) => setNewAmount(e.target.value)}
            onKeyDown={(e) => onEnter(e, addFixedItem)}
          />
          <button className="btn sm" type="button" onClick={addFixedItem} disabled={saving}>
            + 고정 항목 추가
          </button>
        </div>
      </div>

      {utilityHistory.length > 0 && (
        <div className="panel">
          <h3>입력된 월별 공과금 내역</h3>
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: "100px" }}>월</th>
                  <th>메모</th>
                  <th className="r">금액</th>
                  <th style={{ width: "120px", textAlign: "right" }}>관리</th>
                </tr>
              </thead>
              <tbody>
                {utilityHistory.map(([monthKey, val]) => (
                  <tr key={monthKey}>
                    <td>
                      <strong>{monthKey}</strong>
                    </td>
                    <td className="muted">{val.memo || "—"}</td>
                    <td className="r">
                      <strong>{won(val.amount)}</strong>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "4px" }}>
                        <button className="btn sm" type="button" onClick={() => setYm(monthKey)}>
                          선택
                        </button>
                        <button
                          className="btn sm danger"
                          type="button"
                          onClick={() => removeUtility(monthKey)}
                        >
                          삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
