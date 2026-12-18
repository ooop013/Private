import { DEDUCTION_KEYS, DEFAULT_DEDUCTION_PREFS, UTILITY_CATEGORIES } from "../lib/fixedExpensesCore";
import { won } from "../lib/utils";

const UTILITY_LABELS = Object.fromEntries(UTILITY_CATEGORIES.map((c) => [c.key, c.label]));

// 순이익에서 무엇을 뺄지 고르는 바.
// KPI 카드 안에 넣으면 4번째 카드가 다음 줄로 밀리므로, 카드 아래 전체 폭 바에 둔다.
export default function ProfitDeductionChips({
  deductions,
  onChange,
  amounts = {},
  onOpenFixed,
}) {
  const {
    material = 0,
    shopRent = 770000,
    otherFixed = 0,
    shopElec = 0,
    shopMgmt = 0,
    homeElec = 0,
    homeMgmt = 0,
    homeRent = 504000,
    living = 0,
  } = amounts;

  // 예전 저장본(단일 utility 토글)도 새 4항목 토글로 읽는다.
  const d = { ...DEFAULT_DEDUCTION_PREFS, ...(deductions || {}) };
  const hasSplit = ["shopElec", "shopMgmt", "homeElec", "homeMgmt"].some(
    (key) => deductions && Object.prototype.hasOwnProperty.call(deductions, key)
  );
  if (!hasSplit && deductions && Object.prototype.hasOwnProperty.call(deductions, "utility")) {
    d.shopElec = !!deductions.utility;
    d.shopMgmt = !!deductions.utility;
    d.homeElec = false;
    d.homeMgmt = false;
  }

  function toggle(key) {
    const next = {};
    for (const k of DEDUCTION_KEYS) next[k] = !!d[k];
    next[key] = !next[key];
    onChange(next);
  }

  function setPreset(mode) {
    if (mode === "shop") {
      onChange({
        material: true,
        shopRent: true,
        shopElec: true,
        shopMgmt: true,
        homeRent: false,
        homeElec: false,
        homeMgmt: false,
        living: false,
      });
    } else if (mode === "personal") {
      const all = {};
      for (const k of DEDUCTION_KEYS) all[k] = true;
      onChange(all);
    }
  }

  const isShop =
    d.material && d.shopRent && d.shopElec && d.shopMgmt &&
    !d.homeRent && !d.homeElec && !d.homeMgmt && !d.living;

  const isPersonal = DEDUCTION_KEYS.every((k) => d[k]);

  const fmt = (v) => (Number(v) > 0 ? won(v) : "0원");

  // 토글 칩 한 개. shopOnly면 🏢/🏠 구분 없이 라벨만 보여 준다.
  function chip(key, label, amount, title, extraClass = "") {
    const on = !!d[key];
    return (
      <button
        key={key}
        type="button"
        className={`chip sm ${on ? "on" : ""} ${extraClass}`.trim()}
        onClick={() => toggle(key)}
        title={title}
      >
        {on ? "✓" : "+"} {label} {fmt(amount)}
      </button>
    );
  }

  return (
    <div className="profit-deduction-bar">
      <div className="pdb-head">
        <span className="pdb-title">순이익 차감 기준</span>
        <button
          type="button"
          className={`chip sm ${isShop ? "on" : ""}`}
          style={{ cursor: "pointer" }}
          onClick={() => setPreset("shop")}
          title="재료비 + 가게세·기타 + 가게전기세·가게관리비만 차감"
        >
          🏢 샵 순이익
        </button>
        <button
          type="button"
          className={`chip sm ${isPersonal ? "on" : ""}`}
          style={{ cursor: "pointer" }}
          onClick={() => setPreset("personal")}
          title="집월세 + 집전기세·집관리비 + 생활비까지 모두 차감한 최종 통장 잔액"
        >
          🏠 최종 순수익
        </button>

        {onOpenFixed && (
          <button type="button" className="btn sm pdb-settings" onClick={onOpenFixed}>
            월세·전기·관리비 설정 ⚙️
          </button>
        )}
      </div>

      <div className="pdb-chips">
        {chip("material", "재료비", material, "재료비 지출 차감 여부")}
        {chip(
          "shopRent",
          otherFixed > 0 ? "가게세+기타" : "가게세",
          shopRent + otherFixed,
          "가게세 + 기타 고정지출(인터넷 등) 차감 여부"
        )}
        {chip(
          "shopElec",
          `🏢 ${UTILITY_LABELS.shopElec}`,
          shopElec,
          "가게전기세 차감 여부 (비용처리 O)"
        )}
        {chip(
          "shopMgmt",
          `🏢 ${UTILITY_LABELS.shopMgmt}`,
          shopMgmt,
          "가게관리비 차감 여부 (비용처리 O)"
        )}
        {chip("homeRent", "집월세", homeRent, "집월세 차감 여부")}
        {chip(
          "homeElec",
          `🏠 ${UTILITY_LABELS.homeElec}`,
          homeElec,
          "집전기세 차감 여부 (비용처리 X · 최종 순수익에서만 차감)"
        )}
        {chip(
          "homeMgmt",
          `🏠 ${UTILITY_LABELS.homeMgmt}`,
          homeMgmt,
          "집관리비 차감 여부 (비용처리 X · 최종 순수익에서만 차감)"
        )}
        {chip("living", "생활비", living, "가계부에 등록된 개인 생활비 지출 차감 여부")}
      </div>
    </div>
  );
}
