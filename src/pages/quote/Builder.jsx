import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { today, won } from "../../lib/utils";
import { getBaseMenuOptions } from "./baseMenuOptions";

// 이름으로 빠르게 걸러보는 입력창 (검색어가 비면 전체를 그대로 보여준다)
function SearchInput({ value, onChange, placeholder }) {
  return (
    <input
      className="input sm quote-search"
      type="search"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function matchName(name, keyword) {
  const k = keyword.trim().toLowerCase();
  if (!k) return true;
  return String(name).toLowerCase().includes(k);
}

export default function Builder({ user }) {
  const [baseMenus, setBaseMenus] = useState([]);
  const [addonMenus, setAddonMenus] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [parts, setParts] = useState([]);
  const [discountOptions, setDiscountOptions] = useState([]);

  const [selectedBase, setSelectedBase] = useState("");
  const [selectedOptions, setSelectedOptions] = useState([]);
  const [selectedAddons, setSelectedAddons] = useState([]);
  const [partQty, setPartQty] = useState({});
  const [selectedDiscount, setSelectedDiscount] = useState("none");
  const [flatDiscount, setFlatDiscount] = useState("0");
  const [baseSearch, setBaseSearch] = useState("");
  const [addonSearch, setAddonSearch] = useState("");
  const [partSearch, setPartSearch] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [b, a, t, p, d] = await Promise.all([
      supabase.from("base_menus").select("*").order("created_at"),
      supabase.from("addon_menus").select("*").order("created_at"),
      supabase.from("price_rule_tiers").select("*").order("qty"),
      supabase.from("parts").select("*").order("created_at"),
      supabase.from("discount_options").select("*").order("percent"),
    ]);
    setBaseMenus(b.data ?? []);
    setAddonMenus(a.data ?? []);
    setTiers(t.data ?? []);
    setParts(p.data ?? []);
    setDiscountOptions(d.data ?? []);
  }, []);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // 같은 수량 티어가 있으면 그 금액을, 없으면 등록된 티어를 조합해 가장 싼 금액을 낸다.
  // (예: 1개=1,000원 규칙에서 3개 → 3,000원 / 크롬 3개 → 2개 12,000 + 1개 7,000 = 19,000원)
  const tierPrice = useCallback((part, qty) => {
    if (!part.rule_id || qty <= 0) return 0;
    const ruleTiers = tiers
      .filter((x) => x.rule_id === part.rule_id)
      .map((x) => ({ qty: Number(x.qty), price: Number(x.price) }))
      .filter((x) => x.qty > 0 && Number.isFinite(x.price));
    if (ruleTiers.length === 0) return null; // 규칙에 티어가 하나도 없음
    const exact = ruleTiers.find((x) => x.qty === qty);
    if (exact) return exact.price;

    // qty개를 티어 조합으로 정확히 채울 때의 최소 금액
    const best = new Array(qty + 1).fill(null);
    best[0] = 0;
    for (let n = 1; n <= qty; n++) {
      for (const t of ruleTiers) {
        if (t.qty > n) continue;
        const prev = best[n - t.qty];
        if (prev == null) continue;
        const sum = prev + t.price;
        if (best[n] == null || sum < best[n]) best[n] = sum;
      }
    }
    return best[qty]; // null = 이 수량을 만들 조합이 없음
  }, [tiers]);

  // 기본메뉴를 바꾸면 그 메뉴에 딸린 세부 옵션 선택은 초기화한다.
  function selectBase(id) {
    setSelectedBase(id);
    setSelectedOptions([]);
  }
  function toggleOption(id) {
    setSelectedOptions((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  function changeQty(partId, delta) {
    setPartQty((s) => ({ ...s, [partId]: Math.max(0, (s[partId] ?? 0) + delta) }));
  }
  function toggleAddon(id) {
    setSelectedAddons((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  const shownBaseMenus = useMemo(
    () => baseMenus.filter((m) => matchName(m.name, baseSearch)),
    [baseMenus, baseSearch]
  );
  const shownAddonMenus = useMemo(
    () => addonMenus.filter((m) => matchName(m.name, addonSearch)),
    [addonMenus, addonSearch]
  );
  const shownParts = useMemo(
    () => parts.filter((p) => matchName(p.name, partSearch)),
    [parts, partSearch]
  );

  const selectedParts = useMemo(
    () => parts
      .map((p) => ({ ...p, qty: partQty[p.id] ?? 0 }))
      .filter((p) => p.qty > 0)
      .map((p) => ({ ...p, price: tierPrice(p, p.qty) })),
    [parts, partQty, tierPrice]
  );

  const baseMenu = baseMenus.find((m) => m.id === selectedBase);
  const addons = addonMenus.filter((m) => selectedAddons.includes(m.id));

  // 선택한 기본메뉴의 세부 옵션 (그라데이션 농도, 자석젤 손톱 가리기 등)
  const baseOptions = useMemo(
    () => (baseMenu ? getBaseMenuOptions(baseMenu.name) : []),
    [baseMenu]
  );
  const chosenOptions = baseOptions.filter((o) => selectedOptions.includes(o.id));

  const baseAmount = Number(baseMenu?.price ?? 0);
  const optionAmount = chosenOptions.reduce((a, o) => a + Number(o.price ?? 0), 0);
  const baseTotal = baseAmount + optionAmount;
  // 저장·복사에는 ‘그라데이션 전체 (연하게)’처럼 옵션을 이름에 함께 남긴다.
  const baseLabel = baseMenu
    ? chosenOptions.length
      ? `${baseMenu.name} (${chosenOptions.map((o) => o.label).join(", ")})`
      : baseMenu.name
    : "";
  const addonAmount = addons.reduce((a, m) => a + Number(m.price), 0);
  const partsAmount = selectedParts.reduce((a, p) => a + (p.price ?? 0), 0);
  const subtotal = baseTotal + addonAmount + partsAmount;

  const allDiscounts = useMemo(
    () => [{ id: "none", label: "없음", percent: 0 }, ...discountOptions],
    [discountOptions]
  );
  const discount = allDiscounts.find((d) => d.id === selectedDiscount) ?? allDiscounts[0];
  const percentAmount = subtotal * (Number(discount.percent) / 100);
  const flatAmount = Math.max(0, Math.round(Number(flatDiscount) || 0));
  const discountAmount = percentAmount + flatAmount;
  const rawTotal = subtotal - discountAmount;
  const total = Math.max(0, rawTotal);
  const overDiscounted = rawTotal < 0;
  const hasMissingTier = selectedParts.some((p) => p.price == null);

  function resetForm() {
    setSelectedBase("");
    setSelectedOptions([]);
    setSelectedAddons([]);
    setPartQty({});
    setSelectedDiscount("none");
    setFlatDiscount("0");
    setCopied(false);
  }

  // 손님에게 그대로 붙여넣을 견적 안내 문구
  function quoteText() {
    const lines = ["[Room9 예상 견적 안내]"];
    lines.push(`• 기본: ${baseMenu ? `${baseLabel} ${won(baseTotal)}` : "선택 안 함"}`);
    if (addons.length) {
      lines.push(`• 추가: ${addons.map((m) => `${m.name} ${won(m.price)}`).join(", ")} · ${won(addonAmount)}`);
    }
    if (selectedParts.length) {
      lines.push(
        `• 파츠: ${selectedParts.map((p) => `${p.name} ${p.qty}개`).join(", ")} · ${won(partsAmount)}`
      );
    }
    if (discountAmount > 0) {
      const labels = [];
      if (Number(discount.percent) > 0) labels.push(discount.label);
      if (flatAmount > 0) labels.push(`정액 ${won(flatAmount)}`);
      lines.push(`• 할인: ${labels.join(" + ")} (−${won(discountAmount)})`);
    }
    lines.push(`▶ 총 예상 금액: ${won(total)}`);
    lines.push("* 실제 손톱 상태·디자인 디테일에 따라 현장 상담 후 조정될 수 있습니다.");
    return lines.join("\n");
  }

  async function copyQuote() {
    if (!selectedBase && addons.length === 0 && selectedParts.length === 0) {
      alert("복사할 견적 내용이 없습니다. 메뉴나 파츠를 먼저 선택하세요.");
      return;
    }
    const text = quoteText();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      alert("복사에 실패했습니다. 아래 견적 요약을 직접 선택해 복사해 주세요.");
    }
  }

  async function saveQuote() {
    if (!selectedBase) return alert("기본메뉴를 선택하세요.");
    setBusy(true);
    const memoParts = [];
    if (flatAmount > 0) memoParts.push(`정액할인 ${flatAmount.toLocaleString("ko-KR")}원`);
    const payload = {
      user_id: user.id,
      quote_date: today(),
      base_menu: baseMenu
        ? {
            id: baseMenu.id,
            name: baseLabel,
            price: baseTotal,
            options: chosenOptions.map((o) => ({ label: o.label, price: Number(o.price) })),
          }
        : null,
      addons: addons.map((m) => ({ id: m.id, name: m.name, price: Number(m.price) })),
      parts: selectedParts.map((p) => ({ id: p.id, name: p.name, qty: p.qty, price: p.price ?? 0 })),
      discount_percent: Number(discount.percent),
      total_amount: total,
      memo: memoParts.length ? memoParts.join(" · ") : null,
    };
    const { error } = await supabase.from("quotes").insert(payload);
    setBusy(false);
    if (error) return alert("저장 실패: " + error.message);
    alert("견적이 저장되었습니다.");
    resetForm();
  }

  return (
    <div>
      <div className="page-head">
        <h1 className="page-title">견적 작성</h1>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3 style={{ margin: 0 }}>기본메뉴</h3>
          <SearchInput value={baseSearch} onChange={setBaseSearch} placeholder="기본메뉴 검색" />
        </div>
        <div className="chip-row">
          {baseMenus.length === 0 && <span className="chip-empty">등록된 기본메뉴가 없습니다. ‘가격표 관리’에서 추가하세요.</span>}
          {baseMenus.length > 0 && shownBaseMenus.length === 0 && (
            <span className="chip-empty">‘{baseSearch}’에 맞는 기본메뉴가 없습니다.</span>
          )}
          {shownBaseMenus.map((m) => (
            <span key={m.id}
              className={`chip ${selectedBase === m.id ? "on" : ""}`}
              onClick={() => selectBase(m.id)}>
              {m.name} · {won(m.price)}
            </span>
          ))}
        </div>

        {baseMenu && baseOptions.length > 0 && (
          <div className="base-options">
            <div className="subhead">세부 옵션 · {baseMenu.name} <span className="muted">(여러 개 선택 가능)</span></div>
            <div className="chip-row">
              {baseOptions.map((o) => (
                <span key={o.id}
                  className={`chip ${selectedOptions.includes(o.id) ? "on" : ""}`}
                  onClick={() => toggleOption(o.id)}>
                  {o.label}{Number(o.price) > 0 ? ` +${won(o.price)}` : ""}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3 style={{ margin: 0 }}>추가메뉴</h3>
          <SearchInput value={addonSearch} onChange={setAddonSearch} placeholder="추가메뉴 검색" />
        </div>
        <div className="chip-row">
          {addonMenus.length === 0 && <span className="chip-empty">등록된 추가메뉴가 없습니다.</span>}
          {addonMenus.length > 0 && shownAddonMenus.length === 0 && (
            <span className="chip-empty">‘{addonSearch}’에 맞는 추가메뉴가 없습니다.</span>
          )}
          {shownAddonMenus.map((m) => (
            <span key={m.id}
              className={`chip ${selectedAddons.includes(m.id) ? "on" : ""}`}
              onClick={() => toggleAddon(m.id)}>
              {m.name} · {won(m.price)}
            </span>
          ))}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3 style={{ margin: 0 }}>파츠 선택</h3>
          <SearchInput value={partSearch} onChange={setPartSearch} placeholder="파츠 검색" />
        </div>
        <div className="part-grid">
          {parts.length === 0 && <span className="chip-empty">등록된 파츠가 없습니다.</span>}
          {parts.length > 0 && shownParts.length === 0 && (
            <span className="chip-empty">‘{partSearch}’에 맞는 파츠가 없습니다.</span>
          )}
          {shownParts.map((p) => {
            const qty = partQty[p.id] ?? 0;
            const price = qty > 0 ? tierPrice(p, qty) : 0;
            return (
              <div className={`part-card ${qty > 0 ? "selected" : ""}`} key={p.id}>
                {p.image_url
                  ? <img src={p.image_url} alt={p.name} />
                  : <div className="part-noimg">사진 없음</div>}
                <div className="name">{p.name}</div>
                <div className="qty-stepper">
                  <button onClick={() => changeQty(p.id, -1)} disabled={qty === 0}>−</button>
                  <span>{qty}</span>
                  <button onClick={() => changeQty(p.id, 1)}>+</button>
                </div>
                {qty > 0 && (
                  price == null
                    ? <div className="part-warn">이 수량 가격 규칙 없음</div>
                    : <div className="part-amt">{won(price)}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel">
        <h3>할인</h3>
        <div className="subhead">할인율</div>
        <div className="chip-row">
          {allDiscounts.map((d) => (
            <span key={d.id}
              className={`chip ${selectedDiscount === d.id ? "on" : ""}`}
              onClick={() => setSelectedDiscount(d.id)}>
              {d.label}
            </span>
          ))}
        </div>

        <div className="subhead">정액 할인 (원)</div>
        <div className="chip-row">
          {[
            { value: "0", label: "없음" },
            { value: "3000", label: "3,000원 쿠폰/리뷰" },
            { value: "5000", label: "5,000원 쿠폰" },
          ].map((f) => (
            <span key={f.value}
              className={`chip ${String(flatAmount) === f.value ? "on" : ""}`}
              onClick={() => setFlatDiscount(f.value)}>
              {f.label}
            </span>
          ))}
          <input
            className="input sm r"
            type="number"
            min="0"
            step="1000"
            placeholder="직접 입력"
            value={flatDiscount}
            onChange={(e) => setFlatDiscount(e.target.value)}
            style={{ width: 120 }}
          />
        </div>
      </div>

      <div className="panel">
        <h3>견적 요약</h3>
        <div className="summary-row"><span>기본메뉴</span><span>{baseMenu ? `${baseLabel} · ${won(baseTotal)}` : "선택 안 함"}</span></div>
        {chosenOptions.length > 0 && (
          <div className="summary-row"><span>세부옵션</span><span>{chosenOptions.map((o) => o.label).join(", ")} · {optionAmount > 0 ? `+${won(optionAmount)}` : "추가금 없음"}</span></div>
        )}
        <div className="summary-row"><span>추가메뉴</span><span>{addons.length ? `${addons.map((m) => m.name).join(", ")} · ${won(addonAmount)}` : "없음"}</span></div>
        <div className="summary-row"><span>파츠</span><span>{selectedParts.length ? `${selectedParts.map((p) => `${p.name} ${p.qty}개`).join(", ")} · ${won(partsAmount)}` : "없음"}</span></div>
        <div className="summary-row"><span>할인</span><span>{discountAmount > 0 ? `${Number(discount.percent) > 0 ? discount.label : ""}${Number(discount.percent) > 0 && flatAmount > 0 ? " + " : ""}${flatAmount > 0 ? `정액 ${won(flatAmount)}` : ""} (−${won(discountAmount)})` : discount.label}</span></div>
        {hasMissingTier && (
          <div className="hint" style={{ color: "var(--danger)" }}>
            선택한 수량에 대한 가격 규칙이 없는 파츠가 있어 0원으로 계산됐습니다. 가격표 관리에서 티어를 추가하세요.
          </div>
        )}
        {overDiscounted && (
          <div className="hint" style={{ color: "var(--danger)" }}>
            할인 합계가 금액보다 커서 최종 금액을 0원으로 처리했습니다.
          </div>
        )}
        <div className="summary-total">
          <span>최종 견적 금액</span>
          <span>{won(total)}</span>
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={copyQuote}>📋 견적서 복사</button>
          <button className="btn" onClick={resetForm}>초기화</button>
          <button className="btn primary" onClick={saveQuote} disabled={busy}>
            {busy ? "저장 중…" : "견적 저장"}
          </button>
        </div>
      </div>

      {copied && <div className="copy-toast">📋 견적서가 복사됐어요! 카톡·DM에 붙여넣으세요</div>}
    </div>
  );
}
