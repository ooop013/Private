import { useCallback, useEffect, useState } from "react";
import { Modal } from "./Ui";
import { addInvite, listInvites, removeInvite } from "../lib/invites";

export default function InviteManager({ me, setup, onClose }) {
  const [rows, setRows] = useState(null);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setRows(await listInvites());
    } catch (failure) {
      setRows([]);
      setError(
        failure.message.includes("Could not find the function")
          ? "초대 기능 SQL(supabase/invite-gate.sql)이 아직 적용되지 않았습니다."
          : "초대 명단을 불러오지 못했습니다: " + failure.message
      );
    }
  }, []);

  useEffect(() => {
    // Supabase의 외부 데이터를 모달 진입 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function add(event) {
    event.preventDefault();
    const value = email.trim().toLowerCase();
    if (!value.includes("@")) return setError("이메일 주소를 확인하세요.");
    setBusy(true);
    setError("");
    try {
      await addInvite(value, note.trim());
      setEmail("");
      setNote("");
      await load();
    } catch (failure) {
      setError("추가 실패: " + failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(target) {
    if (!confirm(`${target} 님의 초대를 취소할까요?\n이 계정은 앱에 들어올 수 없게 됩니다.`)) return;
    setBusy(true);
    setError("");
    try {
      await removeInvite(target);
      await load();
    } catch (failure) {
      setError("삭제 실패: " + failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="초대 관리" onClose={onClose}>
      <p className="invite-hint" style={{ marginTop: 0 }}>
        명단에 있는 이메일만 앱에 들어올 수 있어요. 초대받은 사람은 로그인 화면에서
        같은 이메일로 <b>회원가입</b>한 뒤 사용하면 됩니다.
      </p>

      {setup && (
        <div className="notice-bar" style={{ marginTop: 14 }}>
          명단이 비어 있어 잠금이 열려 있어요. 본인 이메일을 먼저 추가해 주세요.
        </div>
      )}

      {error && <div className="auth-error" style={{ marginTop: 0 }}>{error}</div>}

      <div className="invite-list">
        {rows === null && <div className="chip-empty">불러오는 중…</div>}
        {rows?.length === 0 && !error && (
          <div className="chip-empty">아직 초대한 계정이 없습니다.</div>
        )}
        {rows?.map((row) => (
          <div className="invite-row" key={row.email}>
            <span className="who">
              {row.email}
              {row.note ? <span className="muted"> · {row.note}</span> : null}
            </span>
            {row.role === "owner" && <span className="me">관리자</span>}
            {row.email?.toLowerCase() === (me ?? "").toLowerCase() && (
              <span className="me">나</span>
            )}
            <button
              className="btn sm danger"
              onClick={() => remove(row.email)}
              disabled={busy}
            >
              삭제
            </button>
          </div>
        ))}
      </div>

      <form className="invite-form" onSubmit={add}>
        <div className="field">
          <label>이메일</label>
          <input
            className="input"
            type="email"
            value={email}
            placeholder="someone@example.com"
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="field">
          <label>메모 (선택)</label>
          <input
            className="input"
            value={note}
            placeholder="예: 직원 지은"
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? "저장 중…" : "초대 추가"}
        </button>
      </form>

      <div className="invite-hint">
        · 명단에서 삭제해도 이미 만든 계정은 남지만, 앱에는 들어올 수 없습니다.
        <br />· 관리자(owner) 계정이 하나도 없으면 아무도 명단을 고칠 수 없으니 본인은 지우지 마세요.
      </div>
    </Modal>
  );
}
