export function InviteGate({ email, busy, onRetry, onSignOut }) {
  return (
    <div className="auth-wrap">
      <div className="auth-box">
        <div className="gate-icon" aria-hidden="true">🔒</div>
        <h1>초대된 계정만 접근 가능합니다</h1>
        <p>
          {email ? <><b>{email}</b> 계정은 아직 초대 명단에 없어요.</> : "이 계정은 아직 초대 명단에 없어요."}
          {" "}관리자에게 이 이메일로 초대를 요청한 뒤 다시 확인해 주세요.
        </p>
        <div className="gate-actions">
          <button className="btn primary" onClick={onRetry} disabled={busy}>
            {busy ? "확인 중…" : "다시 확인"}
          </button>
          <button className="btn" onClick={onSignOut} disabled={busy}>로그아웃</button>
        </div>
        <div className="auth-note">
          초대는 앱 오른쪽 위 <b>초대 관리</b>에서 관리자가 추가할 수 있어요.
          계정 자체는 정상적으로 만들어져 있으니, 초대만 받으면 바로 들어올 수 있습니다.
        </div>
      </div>
    </div>
  );
}

export function SetupNotice({ missing }) {
  return (
    <div className="auth-wrap">
      <div className="auth-box setup-box">
        <h1>Supabase 설정이 필요해요</h1>
        <p>
          앱을 빌드할 때 <code>VITE_SUPABASE_URL</code> 과{" "}
          <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>(= anon public key) 가 필요합니다.
        </p>
        <div className="auth-note">
          <b>빌드 방법</b>
          <br />
          <code>.env.example</code> 을 <code>.env.local</code> 로 복사한 뒤 값을 채우고{" "}
          <code>npm run build</code> 를 실행하세요. Vercel·Netlify·GitHub Pages 같은 배포
          서비스에서는 같은 이름으로 환경변수를 넣어 주면 됩니다.
        </div>
        {missing?.length > 0 && (
          <div className="auth-error">비어 있는 값: {missing.join(", ")}</div>
        )}
      </div>
    </div>
  );
}
