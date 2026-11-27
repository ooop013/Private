import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { onEnter } from "../../../lib/utils";
import { applyOrder, moveToIndex } from "../quoteOrder";
import { resolveTargetIndex, useLongPressSort } from "../useLongPressSort";

export default function Discounts({ user }) {
  const [rows, setRows] = useState([]);
  const [label, setLabel] = useState("");
  const [percent, setPercent] = useState("");
  const [orderTick, setOrderTick] = useState(0);

  const orderedRows = applyOrder(rows, "discounts");
  // 드래그 도중에도 항상 최신 목록을 보도록 ref에 담아 둔다.
  const listRef = useRef(orderedRows);
  useEffect(() => {
    listRef.current = orderedRows;
  }, [orderedRows]);

  // 꾹 눌러 끌어 순서 이동 (표 행 기준 세로)
  const sort = useLongPressSort({
    axis: "y",
    onMove: (fromId, hoverId, after) => {
      const current = listRef.current ?? [];
      const ids = current.map((r) => String(r.id));
      const from = ids.indexOf(String(fromId));
      const hover = ids.indexOf(String(hoverId));
      if (from < 0 || hover < 0) return;
      const target = resolveTargetIndex(from, hover, after);
      if (target === from) return;
      moveToIndex(current, "discounts", fromId, target);
      setOrderTick((n) => n + 1);
    },
  });

  const load = useCallback(async () => {
    const { data } = await supabase.from("discount_options").select("*").order("percent");
    setRows(data ?? []);
  }, []);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function add() {
    if (!label.trim() || percent === "") return alert("이름과 할인율을 입력하세요.");
    const { error } = await supabase
      .from("discount_options")
      .insert({ user_id: user.id, label: label.trim(), percent: Number(percent) });
    if (error) return alert("추가 실패: " + error.message);
    setLabel("");
    setPercent("");
    load();
  }
  async function updatePercent(r, value) {
    const percent = Number(value);
    if (Number.isNaN(percent) || percent === Number(r.percent)) return;
    await supabase.from("discount_options").update({ percent }).eq("id", r.id);
    load();
  }
  async function rename(r) {
    const label = prompt("이름 수정", r.label)?.trim();
    if (!label || label === r.label) return;
    await supabase.from("discount_options").update({ label }).eq("id", r.id);
    load();
  }
  async function remove(r) {
    if (!confirm(`'${r.label}' 할인 옵션을 삭제할까요?`)) return;
    await supabase.from("discount_options").delete().eq("id", r.id);
    load();
  }

  void orderTick;

  return (
    <div>
      <div className="page-head">
        <h1 className="page-title">할인율 옵션 관리</h1>
      </div>
      <div className="panel">
        <div className="hint" style={{ marginBottom: 10 }}>
          견적 작성 화면에는 ‘없음(0%)’이 항상 기본으로 표시되고, 아래 등록한 옵션이 그 뒤에 추가됩니다.
          항목이나 <b>⠿</b>을 꾹 눌러(0.25초) 위아래로 끌면 순서가 바뀝니다.
        </div>
        <table className="table stack sortable-table">
          <thead><tr><th style={{ width: 40 }} aria-label="순서 이동" /><th>이름</th><th className="r">할인율(%)</th><th></th></tr></thead>
          <tbody {...sort.containerProps}>
            {orderedRows.length === 0 && (
              <tr><td colSpan={4} className="empty">등록된 할인 옵션이 없습니다.</td></tr>
            )}
            {orderedRows.map((r) => (
              <tr
                key={r.id}
                data-sort-id={r.id}
                className={`sortable-row ${sort.dragId === String(r.id) ? "is-dragging" : ""}`}
              >
                <td className="drag-cell">
                  <span className="drag-handle" aria-hidden="true">⠿</span>
                </td>
                <td className="cell-name"><span className="chip" onClick={() => rename(r)}>{r.label}</span></td>
                <td className="r cell-amount">
                  <input
                    key={r.percent}
                    className="input sm r"
                    type="number"
                    defaultValue={r.percent}
                    onBlur={(e) => updatePercent(r, e.target.value)}
                    onKeyDown={(e) => onEnter(e, () => e.currentTarget.blur())}
                  />
                </td>
                <td className="r cell-actions"><button className="btn sm danger" onClick={() => remove(r)}>삭제</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <input className="input" placeholder="이름 (예: 10%)" value={label}
            onChange={(e) => setLabel(e.target.value)} />
          <input className="input r" style={{ width: 120 }} type="number" placeholder="할인율"
            value={percent} onChange={(e) => setPercent(e.target.value)} />
          <button className="btn primary" onClick={add}>추가</button>
        </div>
      </div>
    </div>
  );
}
