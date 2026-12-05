import { won } from "../lib/utils";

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
    utility = 0,
    homeRent = 504000,
    living = 0,
  } = amounts;

  function toggle(key) {
    onChange({
      ...deductions,
      [key]: !deductions[key],
    });
  }

  function setPreset(mode) {
    if (mode === "shop") {
      onChange({
        material: true,
        shopRent: true,
        utility: true,
        homeRent: false,
        living: false,
      });
    } else if (mode === "personal") {
      onChange({
        material: true,
        shopRent: true,
        utility: true,
        homeRent: true,
        living: true,
      });
    }
  }

  const isShop =
    deductions.material &&
    deductions.shopRent &&
    deductions.utility &&
    !deductions.homeRent &&
    !deductions.living;

  const isPersonal =
    deductions.material &&
    deductions.shopRent &&
    deductions.utility &&
    deductions.homeRent &&
    deductions.living;

  return (
    <div className="profit-deduction-bar">
      <div className="pdb-head">
        <span className="pdb-title">순이익 차감 기준</span>
        <button
          type="button"
          className={`chip sm ${isShop ? "on" : ""}`}
          style={{ cursor: "pointer" }}
          onClick={() => setPreset("shop")}
          title="재료비 + 가게세 + 샵공과금만 차감"
        >
          🏢 샵 순이익
        </button>
        <button
          type="button"
          className={`chip sm ${isPersonal ? "on" : ""}`}
          style={{ cursor: "pointer" }}
          onClick={() => setPreset("personal")}
          title="집월세 + 생활비까지 모두 차감한 최종 통장 잔액"
        >
          🏠 최종 순수익
        </button>

        {onOpenFixed && (
          <button type="button" className="btn sm pdb-settings" onClick={onOpenFixed}>
            월세·공과금 설정 ⚙️
          </button>
        )}
      </div>

      <div className="pdb-chips">
        <button
          type="button"
          className={`chip sm ${deductions.material ? "on" : ""}`}
          onClick={() => toggle("material")}
          title="재료비 지출 차감 여부"
        >
          {deductions.material ? "✓" : "+"} 재료비 {won(material)}
        </button>

        <button
          type="button"
          className={`chip sm ${deductions.shopRent ? "on" : ""}`}
          onClick={() => toggle("shopRent")}
          title="가게세 + 기타 고정지출(인터넷 등) 차감 여부"
        >
          {deductions.shopRent ? "✓" : "+"} {otherFixed > 0 ? "가게세+기타" : "가게세"} {won(shopRent + otherFixed)}
        </button>

        <button
          type="button"
          className={`chip sm ${deductions.utility ? "on" : ""}`}
          onClick={() => toggle("utility")}
          title="이번 달 공과금 차감 여부 (매달 직접 입력)"
        >
          {deductions.utility ? "✓" : "+"} 공과금 {utility > 0 ? won(utility) : "0원"}
        </button>

        <button
          type="button"
          className={`chip sm ${deductions.homeRent ? "on" : ""}`}
          onClick={() => toggle("homeRent")}
          title="집월세(504,000원) 차감 여부"
        >
          {deductions.homeRent ? "✓" : "+"} 집월세 {won(homeRent)}
        </button>

        <button
          type="button"
          className={`chip sm ${deductions.living ? "on" : ""}`}
          onClick={() => toggle("living")}
          title="가계부에 등록된 개인 생활비 지출 차감 여부"
        >
          {deductions.living ? "✓" : "+"} 생활비 {won(living)}
        </button>
      </div>
    </div>
  );
}
