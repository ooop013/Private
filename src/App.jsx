import { useCallback, useEffect, useState } from "react";
import { supabase, supabaseReady } from "./lib/supabase";
import { checkAccess } from "./lib/invites";
import AuthForm from "./components/AuthForm";
import { InviteGate, SetupNotice } from "./components/InviteGate";
import InviteManager from "./components/InviteManager";
import Dashboard from "./pages/Dashboard";
import Sales from "./pages/Sales";
import Materials from "./pages/Materials";
import Ledger from "./pages/Ledger";
import Quote from "./pages/Quote";
import Visits from "./pages/Visits";
import Annual from "./pages/Annual";
import Vouchers from "./pages/Vouchers";

const TABS = [
  { key: "home", label: "홈" },
  { key: "sales", label: "매출관리" },
  { key: "materials", label: "재료비관리" },
  { key: "vouchers", label: "📁 증빙보관함" },
  { key: "ledger", label: "가계부" },
  { key: "quote", label: "견적" },
  { key: "visits", label: "방문예정" },
  { key: "annual", label: "연간정산" },
];

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("home");
  const [homeYm, setHomeYm] = useState(null);
  const [salesRequest, setSalesRequest] = useState(null);
  const [access, setAccess] = useState(null); // null=확인 전, {state, role, setup}
  const [inviteOpen, setInviteOpen] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const verify = useCallback(async () => {
    setAccess({ state: "checking" });
    const result = await checkAccess();
    setAccess(result);
    return result;
  }, []);

  // 세션 객체는 user metadata만 바뀌어도 새로 만들어진다(예: 세부 옵션 저장).
  // 그때마다 '확인 중…'으로 화면을 갈아 끼우면 작성 중인 견적이 날아가므로,
  // 로그인 자체가 바뀌었을 때(사용자·토큰)만 초대 명단을 다시 확인한다.
  // 토큰(access_token)은 설정 저장·자동 갱신 때마다 새로 발급된다. 토큰까지 키에 넣으면
  // 그때마다 '확인 중…'으로 화면이 갈아 끼워져 작성 중인 화면이 사라지므로 사용자만 본다.
  const sessionKey = session ? `${session.user?.id ?? ""}` : "";

  useEffect(() => {
    if (!session || !supabaseReady) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAccess(null);
      return;
    }
    verify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey, supabaseReady, verify]);

  if (!supabaseReady) {
    return <SetupNotice missing={["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"]} />;
  }
  if (loading) return null;
  if (!session) return <AuthForm />;

  const user = session.user;

  if (!access || access.state === "checking") {
    return (
      <div className="auth-wrap">
        <div className="auth-box">
          <h1>확인 중…</h1>
          <p>초대 명단을 확인하고 있어요.</p>
        </div>
      </div>
    );
  }

  if (access.state === "denied") {
    return (
      <InviteGate
        email={user.email}
        busy={false}
        onRetry={verify}
        onSignOut={() => supabase.auth.signOut()}
      />
    );
  }

  const isOwner = access.role === "owner" || access.setup;

  return (
    <>
      <header className="app-header">
        <div className="brand">
          매출관리<small>사업 장부</small>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button
              key={t.key}
              className={`tab ${tab === t.key ? "active" : ""}`}
              onClick={() => {
                if (t.key === "sales") setSalesRequest(null);
                setTab(t.key);
              }}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="header-right">
          <span>{user.email}</span>
          {isOwner && (
            <button className="btn sm" onClick={() => setInviteOpen(true)}>
              초대 관리
            </button>
          )}
          <button className="btn sm" onClick={() => supabase.auth.signOut()}>
            로그아웃
          </button>
        </div>
      </header>

      {access.setup && (
        <div className="notice-wrap">
          <div className="notice-bar">
            <span>
              초대 명단이 비어 있어 잠금이 열려 있어요. 본인 이메일을 추가하면 초대한
              계정만 들어올 수 있습니다.
            </span>
            <button className="btn sm" onClick={() => setInviteOpen(true)}>본인 이메일 추가</button>
          </div>
        </div>
      )}

      {tab === "home" && (
        <Dashboard
          user={user}
          initialYm={homeYm}
          onOpenPending={(pendingDate) => {
            setSalesRequest({ key: Date.now(), date: pendingDate, filter: "pending" });
            setTab("sales");
          }}
          onOpenDate={(selectedDate) => {
            setSalesRequest({ key: Date.now(), date: selectedDate, filter: "all" });
            setTab("sales");
          }}
          onOpenAnnual={() => setTab("annual")}
          onOpenVouchers={() => setTab("vouchers")}
          onOpenFixed={() => setTab("ledger")}
        />
      )}
      {tab === "sales" && (
        <Sales
          key={salesRequest?.key ?? "sales"}
          user={user}
          initialDate={salesRequest?.date}
          initialFilter={salesRequest?.filter}
          focusPending={salesRequest?.filter === "pending"}
        />
      )}
      {tab === "materials" && (
        <Materials user={user} onOpenVouchers={() => setTab("vouchers")} />
      )}
      {tab === "vouchers" && <Vouchers user={user} />}
      {tab === "ledger" && <Ledger user={user} />}
      {tab === "quote" && <Quote user={user} />}
      {tab === "visits" && <Visits user={user} />}
      {tab === "annual" && (
        <Annual
          onSelectMonth={(targetYm) => {
            setHomeYm(targetYm);
            setTab("home");
          }}
          onOpenFixed={() => setTab("ledger")}
        />
      )}

      {inviteOpen && (
        <InviteManager
          me={user.email}
          setup={Boolean(access.setup)}
          onClose={() => {
            setInviteOpen(false);
            verify();
          }}
        />
      )}
    </>
  );
}
