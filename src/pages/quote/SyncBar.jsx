import { useEffect, useState } from "react";
import { forcePullAllQuotePrefs, forcePushAllQuotePrefs, syncQuotePrefs } from "./quotePrefsRemote.js";
import { useQuoteSyncStatus } from "./useQuotePrefsSync.js";

// 견적 화면·가격표 관리 화면 위에 한 줄로 붙는 ‘기기 설정 동기화’ 상태 줄.
//
// · 지금 계정과 맞추는 중인지 / 마지막으로 맞춘 때 / 실패 사유를 그대로 보여 준다.
// · 버튼 두 개로 사용자가 직접 확정할 수 있다.
//     이 기기 → 계정 올리기 : 지금 이 브라우저(예: PC 웹)에 저장된 파츠 분류·세부 옵션·순서를
//                            계정에 강제로 덮어쓴다.
//     계정 → 불러오기      : 계정에 저장된 값을 이 브라우저(예: 모바일)에 그대로 내려받는다.
function clockLabel(at) {
  if (!at) return "";
  const d = new Date(at);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

function statusTextOf(status) {
  if (status.status === "syncing") return "동기화 중…";
  if (status.status === "error") return `동기화 실패: ${status.errorMessage || "알 수 없는 오류"}`;
  if (status.status === "ok") {
    const at = clockLabel(status.lastSyncedAt);
    return at ? `✓ 동기화됨 ${at}` : "✓ 동기화됨";
  }
  return "기기 설정 동기화";
}

export default function SyncBar() {
  const status = useQuoteSyncStatus();
  const [busy, setBusy] = useState(""); // "" | "push" | "pull"
  const [note, setNote] = useState(null); // { ok, text }

  // 견적 화면에 들어오면 계정 값과 한 번 맞춰 본다(상태 줄·버튼이 항상 실제 값과 맞도록).
  useEffect(() => {
    syncQuotePrefs().catch(() => {});
  }, []);

  // 결과 안내는 잠깐만 보여 주고 지운다(줄이 계속 길어지지 않게).
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(t);
  }, [note]);

  async function push() {
    if (busy) return;
    setBusy("push");
    setNote(null);
    try {
      const result = await forcePushAllQuotePrefs();
      if (result?.ok) {
        setNote({
          ok: true,
          text: `이 기기 설정 ${result.count}개를 계정에 올렸어요. 다른 기기에서 ‘계정 → 불러오기’를 누르면 바로 맞춰져요.`,
        });
      } else {
        setNote({ ok: false, text: result?.error || "계정에 올리지 못했어요." });
      }
    } catch (e) {
      setNote({ ok: false, text: e?.message ?? String(e) });
    } finally {
      setBusy("");
    }
  }

  async function pull() {
    if (busy) return;
    setBusy("pull");
    setNote(null);
    try {
      const result = await forcePullAllQuotePrefs();
      if (result?.ok) {
        setNote({ ok: true, text: `계정 설정 ${result.count}개를 이 기기에 불러왔어요.` });
      } else {
        setNote({ ok: false, text: result?.error || "계정에서 불러오지 못했어요." });
      }
    } catch (e) {
      setNote({ ok: false, text: e?.message ?? String(e) });
    } finally {
      setBusy("");
    }
  }

  const text = statusTextOf(status);

  return (
    <div className={`sync-bar ${status.status}`}>
      <span className="sync-state" title={text}>
        <span className="sync-dot" aria-hidden="true" />
        <span className="sync-text">{text}</span>
      </span>
      <span className="sync-btns">
        <button
          type="button"
          className="btn sm"
          onClick={push}
          disabled={Boolean(busy)}
          title="이 브라우저에 저장된 파츠 분류·세부 옵션·순서를 계정에 덮어씁니다."
        >
          {busy === "push" ? "올리는 중…" : "이 기기 → 계정 올리기"}
        </button>
        <button
          type="button"
          className="btn sm"
          onClick={pull}
          disabled={Boolean(busy)}
          title="계정에 저장된 설정을 이 브라우저로 그대로 내려받습니다."
        >
          {busy === "pull" ? "불러오는 중…" : "계정 → 불러오기"}
        </button>
      </span>
      {note && (
        <span className={`sync-note ${note.ok ? "" : "warn"}`} role="status">
          {note.text}
        </span>
      )}
    </div>
  );
}
