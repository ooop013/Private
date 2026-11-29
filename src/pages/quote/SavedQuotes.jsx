import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { won } from "../../lib/utils";
import { quoteRowSummary, quoteRowToDraft } from "./savedQuotes";

// 저장된 견적(quotes) 목록.
// 임시저장한 견적을 날짜·기본메뉴·담은 항목·총액으로 보여 주고,
// ‘불러오기’를 누르면 견적 작성 화면에 그대로 다시 채워 넣는다.
export default function SavedQuotes({ user, onLoad }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("quotes")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    setLoading(false);
    if (error) {
      setErrorText(error.message);
      setRows([]);
      return;
    }
    setErrorText("");
    setRows(Array.isArray(data) ? data : []);
  }, [user.id]);

  useEffect(() => {
    // Supabase의 저장된 견적을 화면 진입 시 읽어 온다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function remove(row) {
    if (!confirm("이 견적을 삭제할까요? 되돌릴 수 없어요.")) return;
    setBusyId(row.id);
    const { error } = await supabase.from("quotes").delete().eq("id", row.id);
    setBusyId(null);
    if (error) {
      alert("삭제에 실패했어요: " + error.message);
      return;
    }
    setRows((list) => list.filter((x) => x.id !== row.id));
  }

  return (
    <div>
      <div className="panel">
        <div className="panel-head">
          <h3 style={{ margin: 0 }}>
            저장된 견적 <span className="muted" style={{ fontWeight: 400, fontSize: 11.5 }}>· {rows.length}건</span>
          </h3>
          <button className="btn sm" onClick={load} disabled={loading}>
            {loading ? "읽는 중…" : "새로고침"}
          </button>
        </div>
        <div className="hint">
          견적 작성 화면에서 ‘임시저장’한 견적이에요. ‘불러오기’를 누르면 그때 담았던 기본메뉴·세부 옵션·추가 옵션·파츠·할인이
          그대로 견적 작성 화면에 채워집니다.
        </div>
      </div>

      {errorText && (
        <div className="panel">
          <div className="hint" style={{ color: "var(--danger)" }}>
            저장된 견적을 읽지 못했어요. {errorText}
          </div>
          <button className="btn sm" onClick={load}>다시 시도</button>
        </div>
      )}

      {!errorText && loading && (
        <div className="panel">
          <div className="hint">저장된 견적을 읽는 중…</div>
        </div>
      )}

      {!errorText && !loading && rows.length === 0 && (
        <div className="panel">
          <div className="hint">
            아직 임시저장한 견적이 없어요. 견적 작성 화면에서 메뉴와 파츠를 고른 뒤 아래 ‘임시저장’을 누르면 여기에 쌓입니다.
          </div>
        </div>
      )}

      {!errorText && !loading && rows.map((row) => {
        const s = quoteRowSummary(row);
        return (
          <div className="panel" key={row.id}>
            <div className="panel-head">
              <h3 style={{ margin: 0 }}>{s.baseName}</h3>
              <span className="muted" style={{ fontSize: 12 }}>{s.dateText}</span>
            </div>
            {s.optionNames.length > 0 && (
              <div className="hint">세부 옵션 · {s.optionNames.join(", ")}</div>
            )}
            <div className="hint">
              담은 항목 · {s.itemCount > 0 ? `${s.itemsText} (${s.itemCount}개)` : "없음"}
            </div>
            {s.memoText && <div className="hint">메모 · {s.memoText}</div>}
            <div className="summary-row" style={{ marginTop: 8 }}>
              <span>총액</span>
              <span>{won(s.total)}</span>
            </div>
            <div className="modal-actions">
              <button className="btn sm primary" onClick={() => onLoad?.(quoteRowToDraft(row))}>
                불러오기
              </button>
              <button className="btn sm danger" onClick={() => remove(row)} disabled={busyId === row.id}>
                {busyId === row.id ? "지우는 중…" : "삭제"}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
