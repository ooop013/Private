import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MonthNav } from "../../components/Ui";
import {
  applyMonthRange,
  getMonthFixedSummary,
  isHomeRentItem,
  isShopRentItem,
  isYm,
  listMonthOverrides,
  listMonths,
  loadFixedExpenses,
  readLocalFixedExpenses,
  removeMonthOverride,
  saveFixedExpenses,
} from "../../lib/fixedExpenses";
import { num, onEnter, thisMonth, won } from "../../lib/utils";

const ALL_YEARS = "전체";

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
  const [formItemId, setFormItemId] = useState("");
  const [formFrom, setFormFrom] = useState(thisMonth());
  const [formTo, setFormTo] = useState("");
  const [formAmount, setFormAmount] = useState("");
  const [yearFilter, setYearFilter] = useState(thisMonth().slice(0, 4));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const formRef = useRef(null);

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
  const overrides = useMemo(() => listMonthOverrides(state), [state]);

  const years = useMemo(() => {
    const set = new Set(overrides.map((row) => row.ym.slice(0, 4)));
    set.add(ym.slice(0, 4));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [overrides, ym]);

  const shownOverrides = useMemo(
    () => (yearFilter === ALL_YEARS
      ? overrides
      : overrides.filter((row) => row.ym.startsWith(yearFilter))),
    [overrides, yearFilter]
  );

  // 달별 금액 입력칸의 항목을 항상 실제 항목 중 하나로 맞춘다.
  const activeItemId = state.items?.some((item) => item.id === formItemId)
    ? formItemId
    : state.items?.[0]?.id ?? "";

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
    if ((state.items || []).some((item) => item.name === name)) {
      return alert(`'${name}' 항목이 이미 있어요.`);
    }
    const nextItems = [
      ...(state.items || []),
      { id: `fixed-${Date.now()}`, name, amount: amt, category: newCategory, enabled: true, months: {} },
    ];
    setNewName("");
    setNewAmount("");
    await persist({ ...state, items: nextItems }, `'${name}' (${won(amt)})이 추가되었어요.`);
  }

  async function toggleFixedItem(id) {
    const nextItems = (state.items || []).map((item) =>
      item.id === id ? { ...item, enabled: !item.enabled } : item
    );
    await persist({ ...state, items: nextItems });
  }

  function startEdit(item) {
    setEditingId(item.id);
    setEditName(item.name);
    setEditAmount(String(item.amount));
  }

  async function saveEdit(id) {
    const name = editName.trim();
    const amt = Math.max(0, Math.round(Number(editAmount) || 0));
    if (!name || amt < 0) return;
    const nextItems = (state.items || []).map((item) =>
      item.id === id ? { ...item, name, amount: amt } : item
    );
    setEditingId(null);
    await persist(
      { ...state, items: nextItems },
      `'${name}' 기본 금액을 ${won(amt)}(으)로 저장했어요. 달별 금액이 있는 달은 그대로예요.`
    );
  }

  async function removeFixedItem(item) {
    if (isShopRentItem(item) || isHomeRentItem(item)) {
      return alert("가게세·집월세는 기본 항목이라 지울 수 없어요. 안 쓸 땐 '적용' 체크를 끄면 됩니다.");
    }
    if (!confirm(`'${item.name}' 고정지출 항목을 삭제할까요? 달별 금액도 함께 사라져요.`)) return;
    const nextItems = (state.items || []).filter((row) => row.id !== item.id);
    await persist({ ...state, items: nextItems }, `'${item.name}' 항목이 삭제되었어요.`);
  }

  async function removeUtility(targetYm) {
    if (!confirm(`${targetYm} 공과금 내역을 삭제할까요?`)) return;
    const nextUtilities = { ...(state.utilities || {}) };
    delete nextUtilities[targetYm];
    await persist({ ...state, utilities: nextUtilities }, `${targetYm} 공과금이 삭제되었어요.`);
  }

  async function saveMonthRange() {
    const item = (state.items || []).find((row) => row.id === activeItemId);
    if (!item) return alert("항목을 고르세요.");
    // 2025-1 · 2025.01 · 202501 처럼 넣어도 2025-01 로 맞춰 준다.
    const toYm = (value) => {
      const raw = String(value ?? "").trim().replace(/[./]/g, "-").replace(/\s/g, "");
      if (/^\d{6}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4)}`;
      if (/^(\d{4})-(\d)$/.test(raw)) return `${raw.slice(0, 4)}-0${raw.slice(5)}`;
      return raw;
    };
    const from = toYm(formFrom);
    const to = toYm(formTo);
    if (!isYm(from)) return alert("시작월을 2025-01 처럼 넣어 주세요.");
    if (to && !isYm(to)) return alert("종료월을 2026-10 처럼 넣어 주세요. 한 달만 바꿀 땐 비워 두면 돼요.");
    if (to && to < from) return alert("종료월이 시작월보다 앞이에요.");
    const months = listMonths(from, to || from);
    if (months.length === 0) return alert("기간을 다시 확인해 주세요.");
    if (months.length > 240) return alert("한 번에 20년까지만 넣을 수 있어요.");
    const raw = formAmount.trim();
    if (raw === "") return alert("금액을 입력하세요.");
    const amt = Math.round(Number(raw));
    if (!Number.isFinite(amt) || amt < 0) return alert("0원 이상 금액을 입력하세요.");

    const next = applyMonthRange(state, item.id, from, to || from, amt);
    const label = months.length === 1 ? from : `${from}~${to}`;
    const msg = amt === item.amount
      ? `${item.name} ${label}은 기본 금액(${won(amt)})과 같아서 달별 내역에 넣지 않았어요.`
      : `${item.name} ${label} · ${won(amt)} (${months.length}개월) 저장했어요.`;
    setFormAmount("");
    setFormTo("");
    setYearFilter(from.slice(0, 4));
    await persist(next, msg);
  }

  async function deleteOverride(row) {
    if (!confirm(`${row.ym} ${row.itemName} ${won(row.amount)} 내역을 지울까요? 기본 금액으로 계산돼요.`)) return;
    await persist(
      removeMonthOverride(state, row.itemId, row.ym),
      `${row.ym} ${row.itemName} 달별 금액을 지웠어요.`
    );
  }

  function editOverride(row) {
    setFormItemId(row.itemId);
    setFormFrom(row.ym);
    setFormTo(row.ym);
    setFormAmount(String(row.amount));
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const shopLines = summary.lines.filter((line) => line.shop && line.enabled);
  const personalLines = summary.lines.filter((line) => !line.shop && line.enabled);
  const itemSummary = (lines) =>
    lines.length === 0 ? "없음" : lines.map((line) => `${line.name} ${num(line.monthAmount)}`).join(" · ");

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
          <div className="label">{ym} 총 고정지출 (항목 {summary.itemCount}건 + 공과금)</div>
          <div className="value warn">{won(summary.total)}</div>
          <div className="sub">
            항목 {won(summary.fixedBase)} + 공과금 {won(summary.utility)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">🏢 샵 고정지출 (가게세 + 기타 + 공과금)</div>
          <div className="value">{won(summary.shopFixed + summary.utility)}</div>
          <div className="sub">
            {itemSummary(shopLines)}
            {summary.utility > 0 ? ` · 공과금 ${num(summary.utility)}` : ""}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">🏠 개인 고정지출</div>
          <div className="value">{won(summary.personalFixed)}</div>
          <div className="sub">{itemSummary(personalLines)}</div>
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
        <h3>매달 고정 지출 항목</h3>
        <div style={{ overflowX: "auto" }}>
          <table className="table stack">
            <thead>
              <tr>
                <th style={{ width: "52px", textAlign: "center" }}>적용</th>
                <th style={{ width: "76px" }}>구분</th>
                <th>항목명</th>
                <th className="r" style={{ width: "130px" }}>기본 금액</th>
                <th className="r" style={{ width: "150px" }}>{ym} 금액</th>
                <th style={{ width: "130px", textAlign: "right" }}>관리</th>
              </tr>
            </thead>
            <tbody>
              {(state.items || []).map((item) => {
                const line = summary.lines.find((row) => row.id === item.id);
                return (
                  <tr key={item.id} style={{ opacity: item.enabled ? 1 : 0.55 }}>
                    <td style={{ textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={() => toggleFixedItem(item.id)}
                        aria-label={`${item.name} 적용 여부`}
                      />
                    </td>
                    <td>
                      <span
                        className="badge"
                        style={{
                          background: item.category === "personal" ? "var(--paper-3)" : "var(--olive-soft)",
                          borderColor: item.category === "personal" ? "var(--line)" : "var(--olive)",
                        }}
                      >
                        {item.category === "personal" ? "🏠 개인" : "🏢 샵"}
                      </span>
                    </td>
                    <td className="cell-name">
                      {editingId === item.id ? (
                        <input
                          className="input sm"
                          value={editName}
                          aria-label={`${item.name} 항목명`}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => onEnter(e, () => saveEdit(item.id))}
                        />
                      ) : (
                        <strong>{item.name}</strong>
                      )}
                    </td>
                    <td className="r cell-amount">
                      {editingId === item.id ? (
                        <input
                          className="input sm"
                          type="number"
                          inputMode="numeric"
                          style={{ width: 118, textAlign: "right" }}
                          aria-label={`${item.name} 기본 금액`}
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          onKeyDown={(e) => onEnter(e, () => saveEdit(item.id))}
                        />
                      ) : (
                        <strong>{won(item.amount)}</strong>
                      )}
                    </td>
                    <td className="r cell-amount">
                      <strong style={{ color: line?.overridden ? "var(--accent)" : undefined }}>
                        {won(line?.monthAmount ?? item.amount)}
                      </strong>
                      {line?.overridden && (
                        <small className="muted" style={{ display: "block", fontSize: "10.5px" }}>
                          기본 {won(item.amount)}
                        </small>
                      )}
                    </td>
                    <td className="cell-actions" style={{ textAlign: "right" }}>
                      {editingId === item.id ? (
                        <div style={{ display: "inline-flex", gap: "4px" }}>
                          <button className="btn sm primary" type="button" onClick={() => saveEdit(item.id)}>
                            저장
                          </button>
                          <button className="btn sm" type="button" onClick={() => setEditingId(null)}>
                            취소
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: "inline-flex", gap: "4px" }}>
                          <button className="btn sm" type="button" onClick={() => startEdit(item)}>
                            수정
                          </button>
                          <button
                            className="btn sm danger"
                            type="button"
                            onClick={() => removeFixedItem(item)}
                          >
                            삭제
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="muted" style={{ fontSize: "11.5px", marginTop: "8px" }}>
          여기 금액은 매달 똑같이 나가는 기본 금액이에요. 어떤 달만 금액이 다르면 아래
          <strong> 달별 금액</strong>에서 그 달만 따로 넣으면 그 달은 그 금액으로 계산되고,
          넣지 않은 달은 기본 금액으로 계산됩니다.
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
            style={{ width: 108 }}
            value={newCategory}
            aria-label="새 항목 구분"
            onChange={(e) => setNewCategory(e.target.value)}
          >
            <option value="shop">🏢 샵 항목</option>
            <option value="personal">🏠 개인 항목</option>
          </select>
          <input
            className="input sm"
            placeholder="새 고정 항목명 (예: 인터넷)"
            style={{ width: 180 }}
            aria-label="새 고정 항목명"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => onEnter(e, addFixedItem)}
          />
          <input
            className="input sm"
            type="number"
            placeholder="기본 월 금액 (원)"
            style={{ width: 150 }}
            aria-label="새 항목 기본 월 금액"
            value={newAmount}
            onChange={(e) => setNewAmount(e.target.value)}
            onKeyDown={(e) => onEnter(e, addFixedItem)}
          />
          <button className="btn sm" type="button" onClick={addFixedItem} disabled={saving}>
            + 고정 항목 추가
          </button>
        </div>
      </div>

      <div className="panel" ref={formRef}>
        <h3>달별 금액 (그 달만 다른 금액)</h3>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="input sm"
            style={{ width: 160 }}
            value={activeItemId}
            aria-label="달별 금액 항목"
            onChange={(e) => {
              setFormItemId(e.target.value);
              setFormAmount("");
            }}
          >
            {(state.items || []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({num(item.amount)})
              </option>
            ))}
          </select>
          <input
            className="input sm"
            type="text"
            inputMode="numeric"
            style={{ width: 130 }}
            aria-label="시작월"
            placeholder="시작월 2025-01"
            maxLength={7}
            value={formFrom}
            onChange={(e) => setFormFrom(e.target.value.trim())}
          />
          <span className="muted">~</span>
          <input
            className="input sm"
            type="text"
            inputMode="numeric"
            style={{ width: 150 }}
            aria-label="종료월"
            placeholder="종료월 (비우면 한 달)"
            maxLength={7}
            value={formTo}
            onChange={(e) => setFormTo(e.target.value.trim())}
          />
          <input
            className="input sm"
            type="number"
            inputMode="numeric"
            style={{ width: 140 }}
            aria-label="달별 금액"
            placeholder="금액 (원)"
            value={formAmount}
            onChange={(e) => setFormAmount(e.target.value)}
            onKeyDown={(e) => onEnter(e, saveMonthRange)}
          />
          <button className="btn primary" type="button" onClick={saveMonthRange} disabled={saving}>
            {saving ? "저장 중…" : "저장"}
          </button>
          <button
            className="btn sm"
            type="button"
            onClick={() => {
              setFormFrom(ym);
              setFormTo("");
            }}
          >
            {ym}로 채우기
          </button>
        </div>
        <div className="muted" style={{ fontSize: "11.5px", marginTop: "8px" }}>
          시작월과 종료월을 넣으면 그 사이 달 전체가 한 번에 바뀌어요. 한 달만 바꿀 땐 종료월을 비워 두세요.
          예) 인터넷+씨씨티비 · 2025-01 ~ 2026-10 · 36,100원 → 그 달들은 36,100원, 2026-11부터는 기본 금액 35,000원.
        </div>

        <div
          style={{
            display: "flex",
            gap: "8px",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: "16px",
            paddingTop: "12px",
            borderTop: "1px dashed #c9bfa9",
          }}
        >
          <div className="muted" style={{ fontSize: "11.5px" }}>
            달별 내역 {shownOverrides.length}건
            {yearFilter !== ALL_YEARS && overrides.length !== shownOverrides.length
              ? ` (전체 ${overrides.length}건)`
              : ""}
          </div>
          <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
            <select
              className="input sm"
              style={{ width: 104 }}
              value={yearFilter}
              aria-label="연도 선택"
              onChange={(e) => setYearFilter(e.target.value)}
            >
              <option value={ALL_YEARS}>전체 연도</option>
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}년
                </option>
              ))}
            </select>
          </div>
        </div>

        {shownOverrides.length === 0 ? (
          <div className="muted" style={{ fontSize: "12px", padding: "14px 2px" }}>
            {yearFilter === ALL_YEARS
              ? "아직 달별로 넣은 금액이 없어요. 모든 달은 기본 금액으로 계산됩니다."
              : `${yearFilter}년에는 달별로 넣은 금액이 없어요.`}
          </div>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "8px" }}>
            <table className="table stack">
              <thead>
                <tr>
                  <th style={{ width: "96px" }}>월</th>
                  <th>항목</th>
                  <th className="r" style={{ width: "130px" }}>금액</th>
                  <th className="r" style={{ width: "120px", textAlign: "right" }}>관리</th>
                </tr>
              </thead>
              <tbody>
                {shownOverrides.map((row) => (
                  <tr key={`${row.itemId}-${row.ym}`}>
                    <td>
                      <strong>{row.ym.replace("-", ".")}</strong>
                    </td>
                    <td className="cell-name">
                      <span className="badge">{row.itemName}</span>
                    </td>
                    <td className="r cell-amount">
                      <strong>{won(row.amount)}</strong>
                      {row.amount === row.baseAmount && (
                        <small className="muted" style={{ display: "block", fontSize: "10.5px" }}>
                          기본과 같은 금액
                        </small>
                      )}
                    </td>
                    <td className="cell-actions" style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "4px" }}>
                        <button className="btn sm" type="button" onClick={() => editOverride(row)}>
                          수정
                        </button>
                        <button className="btn sm danger" type="button" onClick={() => deleteOverride(row)}>
                          삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {utilityHistory.length > 0 && (
        <div className="panel">
          <h3>입력된 월별 공과금 내역</h3>
          <div style={{ overflowX: "auto" }}>
            <table className="table stack">
              <thead>
                <tr>
                  <th style={{ width: "96px" }}>월</th>
                  <th>메모</th>
                  <th className="r" style={{ width: "130px" }}>금액</th>
                  <th style={{ width: "130px", textAlign: "right" }}>관리</th>
                </tr>
              </thead>
              <tbody>
                {utilityHistory.map(([monthKey, val]) => (
                  <tr key={monthKey}>
                    <td>
                      <strong>{monthKey.replace("-", ".")}</strong>
                    </td>
                    <td className="cell-name muted">{val.memo || "—"}</td>
                    <td className="r cell-amount">
                      <strong>{won(val.amount)}</strong>
                    </td>
                    <td className="cell-actions" style={{ textAlign: "right" }}>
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
