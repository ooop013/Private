import { useState } from "react";
import Builder from "./quote/Builder";
import SavedQuotes from "./quote/SavedQuotes";
import PriceAdmin from "./quote/PriceAdmin";
import SyncBar from "./quote/SyncBar";

const SUB_TABS = [
  { key: "builder", label: "견적 작성" },
  { key: "saved", label: "저장된 견적" },
  { key: "admin", label: "가격표 관리" },
];

export default function Quote({ user }) {
  const [sub, setSub] = useState("builder");
  // ‘저장된 견적’에서 불러온 견적. 견적 작성 화면이 이 값으로 그대로 채워진다.
  const [pendingDraft, setPendingDraft] = useState(null);

  function loadSaved(draft) {
    setPendingDraft(draft);
    setSub("builder");
  }

  return (
    <div className="page">
      <div className="subtabs">
        {SUB_TABS.map((t) => (
          <button
            key={t.key}
            className={`subtab ${sub === t.key ? "active" : ""}`}
            onClick={() => setSub(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 기기 설정(파츠 분류·세부 옵션·순서)이 계정과 맞춰졌는지 한 줄로 보여 주고,
          필요하면 이 기기 값 / 계정 값을 직접 확정할 수 있게 한다. */}
      <SyncBar />

      {sub === "builder" && (
        <Builder
          user={user}
          initialDraft={pendingDraft}
          onDraftConsumed={() => setPendingDraft(null)}
        />
      )}
      {sub === "saved" && <SavedQuotes user={user} onLoad={loadSaved} />}
      {sub === "admin" && <PriceAdmin user={user} />}
    </div>
  );
}
