import { useState } from "react";
import Rules from "./admin/Rules";
import Parts from "./admin/Parts";
import Menus from "./admin/Menus";
import Discounts from "./admin/Discounts";
import Room9PresetButton from "./Room9PresetButton";

const TABS = [
  { key: "rules", label: "가격규칙" },
  { key: "parts", label: "파츠" },
  { key: "menus", label: "기본메뉴·추가 옵션" },
  { key: "discounts", label: "할인율" },
];

export default function PriceAdmin({ user }) {
  const [tab, setTab] = useState("rules");
  const [reloadKey, setReloadKey] = useState(0);
  const bump = () => setReloadKey((n) => n + 1);

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 14 }}>
        <div className="spacer" />
        <Room9PresetButton user={user} onDone={bump} />
      </div>

      <div className="subtabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={`subtab ${tab === t.key ? "active" : ""}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "rules" && <Rules key={`rules-${reloadKey}`} user={user} />}
      {tab === "parts" && <Parts key={`parts-${reloadKey}`} user={user} />}
      {tab === "menus" && <Menus key={`menus-${reloadKey}`} user={user} />}
      {tab === "discounts" && <Discounts key={`discounts-${reloadKey}`} user={user} />}
    </div>
  );
}
