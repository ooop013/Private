import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { today, onEnter, won } from "../../lib/utils";
import { getBaseMenuOptions, parsePrice } from "./baseMenuOptions";
import { isCareAddon } from "./addonGroups";
import { applyOrder } from "./quoteOrder";
import { getPartCategory, groupParts } from "./partCategories";
import { isPartOn, readPartVisibility } from "./partToggles";
import { isAddonQtyEnabled, readAddonQtyPrefs } from "./addonQtyPrefs";
import { readCoupons, writeCoupons, makeCoupon } from "./coupons";
import {
  gradeAmountTotal,
  gradePrice,
  gradeQtyTotal,
  partLines,
  readRuleGrades,
  selectableGrades,
} from "./ruleGrades";
import { useQuotePrefsSync } from "./useQuotePrefsSync";
import { flushQuotePrefs } from "./quotePrefsRemote";
import { buildReceiptModel } from "./receipt";
import { createReceiptPng } from "./receiptCanvas";
import { readDraft, writeDraft, clearDraft } from "./quoteDraft";
import { encodeMemo } from "./savedQuotes";
import ReceiptModal from "./ReceiptModal";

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

// 파츠 한 줄: 이름·단가와 − 수량 + 스테퍼를 바로 조작한다.
// 등급(grades)이 있는 파츠는 등급마다 한 줄씩 펼쳐, 등급별로 따로 수량을 담는다.
function PartRow({
  part,
  qty,
  price,
  unitPrice,
  onBump,
  categoryLabel,
  grades = [],
  gradeQtys = {},
  onGradeBump = () => {},
}) {
  if (grades.length > 0) {
    const totalQty = gradeQtyTotal(gradeQtys);
    const totalAmount = gradeAmountTotal(grades, gradeQtys);
    return (
      <div className={`part-row grade-part ${totalQty > 0 ? "selected" : ""}`}>
        <div className="grade-part-head">
          <div className="part-row-thumb">
            {part.image_url
              ? <img src={part.image_url} alt="" />
              : <span aria-hidden="true">✦</span>}
          </div>
          <div className="part-row-body">
            <div className="part-row-name">{part.name}</div>
            <div className="part-row-meta">
              {categoryLabel ? `${categoryLabel} · ` : ""}
              등급 {grades.length}개 · 등급별로 담기
            </div>
          </div>
          <div className={`part-row-amt ${totalQty > 0 ? "" : "idle"}`}>
            {totalQty > 0 ? `${totalQty}개 · ${won(totalAmount)}` : `${grades.length}개 등급`}
          </div>
        </div>
        <div className="grade-rows">
          {grades.map((g) => {
            const gQty = Math.max(0, Math.round(Number(gradeQtys[g.id]) || 0));
            const unit = gradePrice(g.price);
            return (
              <div key={g.id} className={`grade-row ${gQty > 0 ? "on" : ""}`}>
                <div className="grade-main">
                  <span className="grade-label">{g.label}</span>
                  <span className="grade-price">{won(unit)}</span>
                  {g.memo ? <span className="grade-memo">{g.memo}</span> : null}
                </div>
                <div className="grade-side">
                  <div className="qty-stepper">
                    <button type="button" onClick={() => onGradeBump(g.id, -1)} disabled={gQty === 0}
                      aria-label={`${g.label} 수량 줄이기`}>−</button>
                    <span>{gQty}</span>
                    <button type="button" onClick={() => onGradeBump(g.id, 1)}
                      aria-label={`${g.label} 수량 늘리기`}>+</button>
                  </div>
                  <div className="grade-amt">{gQty > 0 ? won(unit * gQty) : ""}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const missing = qty > 0 && price == null;
  return (
    <div className={`part-row ${qty > 0 ? "selected" : ""}`}>
      <div className="part-row-thumb">
        {part.image_url
          ? <img src={part.image_url} alt="" />
          : <span aria-hidden="true">✦</span>}
      </div>
      <div className="part-row-body">
        <div className="part-row-name">{part.name}</div>
        <div className="part-row-meta">
          {categoryLabel ? `${categoryLabel} · ` : ""}
          {unitPrice == null ? "가격 규칙 없음" : `1개 ${won(unitPrice)}`}
        </div>
      </div>
      <div className="qty-stepper">
        <button type="button" onClick={() => onBump(-1)} disabled={qty === 0} aria-label="수량 줄이기">−</button>
        <span>{qty}</span>
        <button type="button" onClick={() => onBump(1)} aria-label="수량 늘리기">+</button>
      </div>
      <div className={`part-row-amt ${missing ? "warn" : ""}`}>
        {qty <= 0 ? "" : missing ? "규칙 없음" : won(price)}
      </div>
    </div>
  );
}

// 담은 파츠: 동그란 미니 아이콘 + 우상단 × 배지 + 아래 이름·수량
// 등급으로 담은 줄은 이름 아래에 등급명을 작게 함께 보여 준다.
function PartTrayItem({ part, onOpen, onRemove }) {
  const initials =
    String(part.baseName ?? part.name ?? "").replace(/\s+/g, "").slice(0, 2) || "✦";
  return (
    <div className="tray-item">
      <button type="button" className="tray-thumb" onClick={onOpen}
        title={`${part.name} · ${won(part.price ?? 0)}`}>
        {part.image_url
          ? <img src={part.image_url} alt={part.name} />
          : <span className="tray-initial" aria-hidden="true">{initials}</span>}
      </button>
      <button type="button" className="tray-remove" onClick={onRemove}
        aria-label={`${part.name} 빼기`}>×</button>
      <div className="tray-label">
        <span className="tray-name" onClick={onOpen} title={part.name}>{part.baseName ?? part.name}</span>
        {part.gradeLabel ? <span className="tray-grade">{part.gradeLabel}</span> : null}
        <b className="tray-qty">×{part.qty}</b>
      </div>
    </div>
  );
}

// 세부 옵션의 추가/할인 금액 표기: 0원은 생략, +3,000원 / -3,000원
function optionAmountTag(price) {
  const n = Math.round(Number(price) || 0);
  if (n === 0) return "";
  return `(${n > 0 ? "+" : ""}${won(n)})`;
}

// 금액 합계 옆 표기: +3,000원 / -3,000원 / 0원이면 문구 생략
function signedAmount(amount) {
  return `${amount > 0 ? "+" : ""}${won(amount)}`;
}

// 추가 옵션 칩: 누르면 켜지고, 수량 ON인 항목만 − 수량 + 스테퍼가 붙는다.
function AddonChip({ menu, qty, qtyEnabled, onToggle, onBump }) {
  return (
    <span className={`chip ${qty > 0 ? "on" : ""}`}>
      <span onClick={onToggle}>
        {menu.name} · {won(menu.price)}
      </span>
      {qtyEnabled && qty > 0 && (
        <span className="chip-qty">
          <button type="button" onClick={() => onBump(-1)} aria-label="수량 줄이기">−</button>
          <b>{qty}</b>
          <button type="button" onClick={() => onBump(1)} aria-label="수량 늘리기">+</button>
        </span>
      )}
    </span>
  );
}

export default function Builder({ user, initialDraft = null, onDraftConsumed = null, onSaved = null }) {
  const [baseMenus, setBaseMenus] = useState([]);
  const [addonMenus, setAddonMenus] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [parts, setParts] = useState([]);
  const [discountOptions, setDiscountOptions] = useState([]);

  // 이 화면이 처음 열릴 때 채울 값.
  // ‘저장된 견적’에서 불러왔으면 그 견적(initialDraft), 아니면 브라우저에 남긴 임시저장본을 쓴다.
  // 그래서 아이폰에서 카톡 사진을 보러 나갔다 돌아와 페이지가 새로 열려도 담던 견적이 남아 있다.
  const [draftSource] = useState(() => initialDraft ?? readDraft(user?.id));
  const [selectedBase, setSelectedBase] = useState(draftSource?.selectedBase ?? "");
  const [selectedOptions, setSelectedOptions] = useState(draftSource?.selectedOptions ?? []);
  const [addonQty, setAddonQty] = useState(draftSource?.addonQty ?? {}); // 추가 옵션 { id: 수량 }
  const [partQty, setPartQty] = useState(draftSource?.partQty ?? {});
  // 등급형 파츠의 등급별 수량: { [parts.id]: { [등급 id]: 수량 } }
  // 한 파츠 안에서 베이직 1개 + 프리미엄 1개처럼 등급마다 따로 담는다.
  const [gradeQty, setGradeQty] = useState(draftSource?.gradeQty ?? {});
  const [selectedDiscount, setSelectedDiscount] = useState(draftSource?.selectedDiscount ?? "none");
  const [flatDiscount, setFlatDiscount] = useState(draftSource?.flatDiscount ?? "0");
  const [coupons, setCoupons] = useState(readCoupons);
  const [appliedCouponId, setAppliedCouponId] = useState(draftSource?.appliedCouponId ?? "");
  const [couponName, setCouponName] = useState("");
  const [couponAmount, setCouponAmount] = useState("");
  // 관리 화면에서 정한 추가 옵션의 수량 스테퍼 ON/OFF 설정
  const prefsVersion = useQuotePrefsSync();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const qtyPrefs = useMemo(() => readAddonQtyPrefs(), [prefsVersion]);
  const isQtyOn = (menu) => isAddonQtyEnabled(menu.id, menu.name, qtyPrefs);
  // 규칙별 등급(베이직·스탠다드·프리미엄 …). 가격표 관리>가격규칙에서 원장이 적은 대로 쓴다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ruleGrades = useMemo(() => readRuleGrades(), [prefsVersion]);
  // 이 파츠가 등급 선택형이면 고를 수 있는 등급 목록(이름 있는 등급만), 아니면 빈 배열.
  const gradesOf = useCallback(
    (part) => (part?.rule_id ? selectableGrades(part.rule_id, ruleGrades) : []),
    [ruleGrades]
  );
  const [baseSearch, setBaseSearch] = useState("");
  const [careSearch, setCareSearch] = useState("");
  const [partSearch, setPartSearch] = useState("");
  // 파츠 패널: 평소엔 대분류 칩 한 줄만, 누르면 그 아래에 중분류 → 금액·수량
  const [partMajor, setPartMajor] = useState("");
  const [partMinor, setPartMinor] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null); // { dataUrl, fileName }
  const [receiptBusy, setReceiptBusy] = useState(false);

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

  // ── 견적 임시저장(드래프트) ──────────────────────────────────
  // 담는 내용이 바뀔 때마다 브라우저에 덮어쓴다(빈 상태가 되면 저장본을 지운다).
  useEffect(() => {
    writeDraft(user?.id, {
      selectedBase,
      selectedOptions,
      addonQty,
      partQty,
      gradeQty,
      selectedDiscount,
      flatDiscount,
      appliedCouponId,
    });
  }, [
    user?.id,
    selectedBase,
    selectedOptions,
    addonQty,
    partQty,
    gradeQty,
    selectedDiscount,
    flatDiscount,
    appliedCouponId,
  ]);

  // ‘저장된 견적’에서 넘어온 값은 한 번만 쓰고 부모 쪽에서 지운다(다시 들렀을 때 또 덮어쓰지 않게).
  const consumedRef = useRef(false);
  useEffect(() => {
    if (!initialDraft || consumedRef.current) return;
    consumedRef.current = true;
    onDraftConsumed?.();
  }, [initialDraft, onDraftConsumed]);

  // 세부 옵션은 브라우저 저장소 + 계정(user metadata)을 함께 쓴다.
  // 폰에서 만든 옵션이 웹에서도, 웹에서 만든 옵션이 폰에서도 뜨도록 진입 시 맞춘다.
  // (받아 온 값·바뀐 값은 useQuotePrefsSync 훅이 화면에 반영한다.)

  // 다른 기기에서 발급한 쿠폰도 같이 보이도록 설정이 바뀔 때마다 다시 읽는다.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCoupons(readCoupons());
  }, [prefsVersion]);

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
  // 등급 수량: 그 파츠의 그 등급만 늘리고 줄인다(다른 등급·다른 파츠는 그대로).
  function changeGradeQty(partId, gradeId, delta) {
    setGradeQty((s) => {
      const picked = { ...(s[partId] ?? {}) };
      const qty = Math.max(0, (picked[gradeId] ?? 0) + delta);
      if (qty === 0) delete picked[gradeId];
      else picked[gradeId] = qty;
      const next = { ...s };
      if (Object.keys(picked).length) next[partId] = picked;
      else delete next[partId];
      return next;
    });
  }
  // 파츠 하나에 담긴 총 수량(등급이 있으면 모든 등급 합산, 없으면 기존 수량).
  function partTotalQty(id) {
    return (partQty[id] ?? 0) + gradeQtyTotal(gradeQty[id]);
  }
  // 칩을 누르면 1개로 켜지고, 켜진 상태에서 다시 누르면 해제된다.
  function toggleAddon(id) {
    setAddonQty((s) => {
      const next = { ...s };
      if (next[id]) delete next[id];
      else next[id] = 1;
      return next;
    });
  }
  function bumpAddon(id, delta) {
    setAddonQty((s) => {
      const next = { ...s };
      const qty = Math.max(0, (s[id] ?? 0) + delta);
      if (qty === 0) delete next[id];
      else next[id] = qty;
      return next;
    });
  }

  // 관리 화면에서 ▲▼로 바꾼 순서를 견적 화면에도 그대로 쓴다.
  // 분류는 관리 화면의 두 표에서 정한 소속(저장된 값)을 먼저 따르고,
  // 소속이 없는 예전 항목만 이름 키워드로 나뉜다.
  const orderedBaseMenus = useMemo(() => {
    void prefsVersion; // 계정에서 받은 순서를 반영하려면 다시 계산한다
    return applyOrder(baseMenus, "base");
  }, [baseMenus, prefsVersion]);
  // 견적 화면에는 ‘추가 옵션’ 한 칸만 있다(추가메뉴 칸은 없앴다).
  // 관리 화면에서 추가 옵션 표에 넣은 항목이 그대로 여기 나온다.
  const orderedCare = useMemo(
    () => applyOrder(addonMenus.filter((m) => isCareAddon(m)), "care"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addonMenus, prefsVersion]
  );
  // 예전 ‘추가메뉴’ 칸에만 있던 항목 수(견적 화면에 안 나오는 항목).
  // 추가 옵션으로 옮기면 한 번에 줄어든다.
  const hiddenAddonCount = useMemo(
    () => addonMenus.filter((m) => !isCareAddon(m)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addonMenus, prefsVersion]
  );
  const orderedParts = useMemo(
    () => applyOrder(parts, "parts"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parts, prefsVersion]
  );
  // 가격표 관리 > 파츠에서 OFF로 꺼 둔 파츠는 검색·대분류/중분류 목록에서만 숨긴다.
  // (이미 담아 둔 파츠와 합계는 그대로 두어 진행 중인 견적이 바뀌지 않게 한다.)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const partVisibility = useMemo(() => readPartVisibility(), [prefsVersion]);
  const browsableParts = useMemo(
    () => orderedParts.filter((p) => isPartOn(p.id, partVisibility)),
    [orderedParts, partVisibility]
  );

  const shownBaseMenus = useMemo(
    () => orderedBaseMenus.filter((m) => matchName(m.name, baseSearch)),
    [orderedBaseMenus, baseSearch]
  );
  const shownCareMenus = useMemo(
    () => orderedCare.filter((m) => matchName(m.name, careSearch)),
    [orderedCare, careSearch]
  );
  const shownParts = useMemo(
    () => browsableParts.filter((p) => matchName(p.name, partSearch)),
    [browsableParts, partSearch]
  );

  // 대분류 → 중분류로 묶은 파츠. 대분류 순서는 관리 화면에서 바꾼 순서를 따른다.
  const partGroups = useMemo(
    () => groupParts(browsableParts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [browsableParts, prefsVersion]
  );
  const activeGroup = partGroups.find((g) => g.major === partMajor) ?? null;
  const activeMinorGroup = activeGroup
    ? activeGroup.minors.find((m) => m.minor === partMinor) ?? activeGroup.minors[0]
    : null;
  const partSearchKey = partSearch.trim();

  // 계정에서 받은 파츠 분류(partCategories·partMajors)로 목록이 바뀌면,
  // 골라 둔 대분류·중분류가 사라졌을 수 있다. 그때는 접어 두고
  // 중분류는 유효한 값(첫 번째)으로 정리해, 빈 화면을 보여 주지 않는다.
  useEffect(() => {
    if (!partMajor) {
      // 대분류가 없으면 중분류도 남겨 두지 않는다.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (partMinor) setPartMinor("");
      return;
    }
    const group = partGroups.find((g) => g.major === partMajor);
    if (!group) {
      setPartMajor("");
      setPartMinor("");
      return;
    }
    if (group.minors.length > 0 && !group.minors.some((m) => m.minor === partMinor)) {
      setPartMinor(group.minors[0].minor);
    }
  }, [partGroups, partMajor, partMinor]);

  // 대분류를 누르면 펼치고, 같은 대분류를 다시 누르면 접는다.
  function toggleMajor(major) {
    if (partMajor === major) {
      setPartMajor("");
      setPartMinor("");
      return;
    }
    const group = partGroups.find((g) => g.major === major);
    setPartMajor(major);
    setPartMinor(group?.minors[0]?.minor ?? "");
  }
  // 담은 파츠 아이콘을 누르면 그 파츠의 대분류·중분류로 바로 이동한다.
  function focusPart(part) {
    const { major, minor } = getPartCategory(part);
    setPartSearch("");
    setPartMajor(major);
    setPartMinor(minor);
  }
  const selectedInGroup = (group) =>
    group.minors.reduce(
      (a, m) => a + m.parts.filter((p) => partTotalQty(p.id) > 0).length,
      0
    );

  // 담은 파츠 줄. 등급이 있는 파츠는 등급마다 한 줄(이름 ‘파츠명 (등급명)’)로 펼쳐진다.
  const selectedParts = useMemo(
    () =>
      partLines(orderedParts, {
        gradesByRule: ruleGrades,
        partQty,
        gradeQty,
        priceFor: (p, qty) => tierPrice(p, qty),
      }),
    [orderedParts, ruleGrades, partQty, gradeQty, tierPrice]
  );

  const baseMenu = baseMenus.find((m) => m.id === selectedBase);

  // 선택한 기본메뉴의 세부 옵션 (그라데이션 농도, 자석젤 손톱 가리기 등)
  const baseOptions = useMemo(
    () => {
      void prefsVersion; // 계정에서 옵션을 받아오면 다시 계산한다
      return baseMenu ? getBaseMenuOptions(baseMenu.name) : [];
    },
    [baseMenu, prefsVersion]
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

  const carePicks = orderedCare
    .map((m) => ({ ...m, qty: addonQty[m.id] ?? 0 }))
    .filter((m) => m.qty > 0)
    .map((m) => ({ ...m, amount: Number(m.price) * m.qty }));

  const careAmount = carePicks.reduce((a, m) => a + m.amount, 0);
  const partsAmount = selectedParts.reduce((a, p) => a + (p.price ?? 0), 0);
  const subtotal = baseTotal + careAmount + partsAmount;

  const allDiscounts = useMemo(
    () => [{ id: "none", label: "없음", percent: 0 }, ...applyOrder(discountOptions, "discounts")],
    [discountOptions]
  );
  const discount = allDiscounts.find((d) => d.id === selectedDiscount) ?? allDiscounts[0];
  const percentAmount = subtotal * (Number(discount.percent) / 100);
  const flatAmount = Math.max(0, Math.round(parsePrice(flatDiscount)));
  const discountAmount = percentAmount + flatAmount;
  const rawTotal = subtotal - discountAmount;
  const total = Math.max(0, rawTotal);
  const overDiscounted = rawTotal < 0;
  const hasMissingTier = selectedParts.some((p) => p.price == null);

  // 적용 중인 쿠폰. 정액 할인 금액은 쿠폰 금액을 그대로 따른다.
  const appliedCoupon = coupons.find((c) => c.id === appliedCouponId) ?? null;
  const flatLabel = appliedCoupon ? appliedCoupon.label : "정액 할인";
  const discountLabels = [];
  if (Number(discount.percent) > 0) discountLabels.push(`${discount.label} (${won(-percentAmount)})`);
  if (flatAmount > 0) discountLabels.push(`${flatLabel} (${won(-flatAmount)})`);
  const discountSummary = discountLabels.length
    ? `${discountLabels.join(" + ")}${discountLabels.length > 1 ? ` = ${won(-discountAmount)}` : ""}`
    : discount.label;

  function clearCoupon() {
    setAppliedCouponId("");
  }

  // 쿠폰 발급: 이름과 금액을 받아 칩으로 남기고 바로 이 견적에 적용한다.
  // 이름을 비우면 ‘할인 쿠폰’으로 발급된다.
  function issueCoupon() {
    const amount = Math.round(parsePrice(couponAmount));
    if (amount <= 0) {
      alert("발급할 쿠폰 금액을 입력하세요. (예: 230)");
      return;
    }
    const coupon = makeCoupon({ label: couponName, amount });
    if (!coupon) return;
    setCoupons(writeCoupons([coupon, ...coupons]));
    setAppliedCouponId(coupon.id);
    setFlatDiscount(String(coupon.amount));
    setCouponName("");
    setCouponAmount("");
    // 발급한 쿠폰은 폰에서도 꺼내 쓸 수 있게 계정에 바로 올린다.
    flushQuotePrefs().catch(() => {});
  }

  // 쿠폰 칩: 누르면 이 견적에 적용하고, 적용 중인 칩을 다시 누르면 해제한다.
  function applyCoupon(coupon) {
    if (appliedCouponId === coupon.id) {
      setAppliedCouponId("");
      setFlatDiscount("0");
      return;
    }
    setAppliedCouponId(coupon.id);
    setFlatDiscount(String(coupon.amount));
  }

  function removeCoupon(coupon) {
    setCoupons(writeCoupons(coupons.filter((c) => c.id !== coupon.id)));
    if (appliedCouponId === coupon.id) {
      setAppliedCouponId("");
      setFlatDiscount("0");
    }
    flushQuotePrefs().catch(() => {});
  }

  function resetForm() {
    setSelectedBase("");
    setSelectedOptions([]);
    setAddonQty({});
    setPartQty({});
    setGradeQty({});
    setSelectedDiscount("none");
    setFlatDiscount("0");
    setAppliedCouponId("");
    setCouponName("");
    setCouponAmount("");
    setCopied(false);
    // ‘초기화’를 누를 때만 임시저장된 드래프트도 비운다(새 손님으로 시작).
    clearDraft(user?.id);
  }

  // 수량이 2개 이상이면 ‘항목명 ×2’로 보여준다.
  const withQty = (m) => (m.qty > 1 ? `${m.name} ×${m.qty}` : m.name);
  // 견적서 문구용: ‘연장 1손 ×2 (20,000원)’
  const lineItem = (m) => `${withQty(m)} (${won(m.amount)})`;

  // 손님에게 그대로 붙여넣을 견적 안내 문구
  function quoteText() {
    const lines = ["[Room9 예상 견적 안내]"];
    lines.push(`• 기본: ${baseMenu ? `${baseLabel} ${won(baseTotal)}` : "선택 안 함"}`);
    const pricedOptions = chosenOptions.filter((o) => Math.round(Number(o.price) || 0) !== 0);
    if (pricedOptions.length) {
      lines.push(`• 세부 옵션: ${pricedOptions.map((o) => `${o.label} ${optionAmountTag(o.price)}`).join(", ")}`);
    }
    if (carePicks.length) {
      lines.push(`• 추가 옵션: ${carePicks.map(lineItem).join(", ")}`);
    }
    if (selectedParts.length) {
      lines.push(
        `• 파츠: ${selectedParts.map((p) => `${p.name} ${p.qty}개`).join(", ")} · ${won(partsAmount)}`
      );
    }
    if (discountAmount > 0) {
      lines.push(`• 할인: ${discountSummary}`);
    }
    lines.push(`▶ 총 예상 금액: ${won(total)}`);
    lines.push("* 실제 손톱 상태·디자인 디테일에 따라 현장 상담 후 조정될 수 있습니다.");
    return lines.join("\n");
  }

  const hasSelection =
    Boolean(selectedBase) || carePicks.length > 0 || selectedParts.length > 0;

  async function copyQuote() {
    if (!hasSelection) {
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

  // 현재 선택을 그대로 영수증 이미지로 그려 미리보기 모달에 띄운다.
  async function exportReceipt() {
    if (!hasSelection) {
      alert("영수증으로 만들 견적 내용이 없습니다. 메뉴나 파츠를 먼저 선택하세요.");
      return;
    }
    const discountRowsForReceipt = [];
    if (percentAmount > 0) discountRowsForReceipt.push({ label: discount.label, amount: percentAmount });
    if (flatAmount > 0) discountRowsForReceipt.push({ label: flatLabel, amount: flatAmount });

    const model = buildReceiptModel({
      date: new Date(),
      base: baseMenu
        ? {
            name: baseMenu.name,
            price: baseAmount,
            options: chosenOptions.map((o) => ({ label: o.label, price: Number(o.price) || 0 })),
          }
        : null,
      // 추가메뉴 칸은 없앴으니 영수증에도 추가메뉴 섹션은 넣지 않는다.
      addons: [],
      care: carePicks.map((m) => ({ name: m.name, qty: m.qty, amount: m.amount })),
      parts: selectedParts.map((p) => ({
        name: p.name,
        qty: p.qty,
        amount: p.price ?? 0,
        imageUrl: p.image_url ?? null,
      })),
      discounts: discountRowsForReceipt,
      subtotal,
      total,
    });

    setReceiptBusy(true);
    try {
      const { dataUrl, fileName } = await createReceiptPng(model);
      setReceipt({ dataUrl, fileName: fileName || model.fileName });
    } catch (err) {
      alert("영수증 이미지를 만들지 못했어요. " + (err?.message ?? "잠시 후 다시 시도해 주세요."));
    } finally {
      setReceiptBusy(false);
    }
  }

  // 견적을 quotes에 임시저장한다. ‘저장된 견적’ 탭에서 언제든 다시 불러올 수 있다.
  // quotes 컬럼만 쓰므로 스키마는 그대로 두고, 화면에서 고른 것 그대로 되살리는 데
  // 필요한 값(기본메뉴 id·세부 옵션 id·할인 종류·정액·쿠폰)은 memo 끝에 함께 남긴다.
  async function saveQuote() {
    if (!selectedBase) return alert("기본메뉴를 선택하세요.");
    setBusy(true);
    const memoParts = [];
    if (discountLabels.length) memoParts.push(discountLabels.join(" + "));
    const restoreMeta = {
      v: 1,
      baseId: baseMenu?.id ?? null,
      optionIds: chosenOptions.map((o) => o.id),
      discountId: discount.id,
      flat: flatAmount,
      couponId: appliedCoupon?.id ?? null,
      couponLabel: appliedCoupon?.label ?? null,
      couponAmount: appliedCoupon?.amount ?? null,
    };
    const payload = {
      user_id: user.id,
      quote_date: today(),
      base_menu: baseMenu
        ? {
            id: baseMenu.id,
            name: baseLabel,
            price: baseTotal,
            options: chosenOptions.map((o) => ({ id: o.id, label: o.label, price: Number(o.price) })),
          }
        : null,
      addons: carePicks.map((m) => ({ id: m.id, name: m.name, qty: m.qty, price: m.amount, group: "care" })),
      parts: selectedParts.map((p) => ({
        id: p.id,
        gradeId: p.gradeId ?? null,
        name: p.name,
        qty: p.qty,
        price: p.price ?? 0,
      })),
      discount_percent: Number(discount.percent),
      total_amount: total,
      memo: encodeMemo(memoParts.join(" · "), restoreMeta),
    };
    const { error } = await supabase.from("quotes").insert(payload);
    setBusy(false);
    if (error) return alert("임시저장에 실패했어요: " + error.message);
    // 저장해도 화면은 그대로 둔다(카톡 복사·영수증에 계속 쓸 수 있게). 새 손님은 ‘초기화’로.
    alert("임시저장됐어요. ‘저장된 견적’ 탭에서 언제든 다시 불러올 수 있어요.");
    onSaved?.();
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
            <div className="subhead">
              세부 옵션 · {baseMenu.name} <span className="muted">(여러 개 선택 가능)</span>
            </div>
            <div className="chip-row">
              {baseOptions.map((o) => (
                <span key={o.id}
                  className={`chip ${selectedOptions.includes(o.id) ? "on" : ""}`}
                  onClick={() => toggleOption(o.id)}>
                  {o.label}{optionAmountTag(o.price) ? ` ${optionAmountTag(o.price)}` : ""}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3 style={{ margin: 0 }}>파츠 선택</h3>
          <SearchInput value={partSearch} onChange={setPartSearch} placeholder="파츠 검색" />
        </div>

        {selectedParts.length > 0 && (
          <div className="part-tray-wrap">
            <div className="part-tray-head">
              <span>담은 파츠 <b>{selectedParts.length}</b></span>
              <span className="muted">{won(partsAmount)}</span>
            </div>
            <div className="part-tray">
              {selectedParts.map((p) => (
                <PartTrayItem
                  key={`${p.id}::${p.gradeId ?? ""}`}
                  part={p}
                  onOpen={() => focusPart({ ...p, name: p.baseName ?? p.name })}
                  onRemove={() =>
                    p.gradeId
                      ? changeGradeQty(p.id, p.gradeId, -p.qty)
                      : changeQty(p.id, -p.qty)
                  }
                />
              ))}
            </div>
          </div>
        )}

        {partSearchKey ? (
          <div className="part-open">
            <div className="subhead" style={{ marginTop: 0 }}>
              ‘{partSearchKey}’ 검색 결과 <b>{shownParts.length}</b>
            </div>
            <div className="part-list">
              {parts.length > 0 && shownParts.length === 0 && (
                <span className="chip-empty">
                  {browsableParts.length === 0
                    ? "지금은 꺼 둔 파츠만 있어요. 가격표 관리→파츠에서 켤 수 있어요."
                    : `‘${partSearchKey}’에 맞는 파츠가 없습니다.`}
                </span>
              )}
              {shownParts.map((p) => {
                const qty = partQty[p.id] ?? 0;
                const cat = getPartCategory(p);
                return (
                  <PartRow
                    key={p.id}
                    part={p}
                    qty={qty}
                    price={qty > 0 ? tierPrice(p, qty) : 0}
                    unitPrice={tierPrice(p, 1)}
                    onBump={(d) => changeQty(p.id, d)}
                    categoryLabel={`${cat.major}·${cat.minor}`}
                    grades={gradesOf(p)}
                    gradeQtys={gradeQty[p.id] ?? {}}
                    onGradeBump={(gid, d) => changeGradeQty(p.id, gid, d)}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div className="part-open">
            {parts.length === 0 && <span className="chip-empty">등록된 파츠가 없습니다.</span>}
            {parts.length > 0 && browsableParts.length === 0 && (
              <span className="chip-empty">
                지금은 꺼 둔 파츠만 있어요. 가격표 관리→파츠에서 오른쪽 위 ON/OFF로 켤 수 있어요.
              </span>
            )}
            <div className="chip-row part-major-row">
              {partGroups.map((g) => {
                const on = partMajor === g.major;
                const picked = selectedInGroup(g);
                return (
                  <span
                    key={g.major}
                    className={`chip part-major ${on ? "on" : ""}`}
                    onClick={() => toggleMajor(g.major)}
                    aria-expanded={on}
                  >
                    {g.major}
                    {picked > 0 && <b className="chip-count">{picked}</b>}
                    <b className="major-caret" aria-hidden="true">{on ? "−" : "+"}</b>
                  </span>
                );
              })}
            </div>
            {!activeGroup && browsableParts.length > 0 && (
              <div className="hint" style={{ marginTop: 8 }}>
                대분류를 누르면 그 안의 중분류 · 금액 · 수량이 펼쳐져요. 담은 파츠는 위에 계속 남아 있어요.
              </div>
            )}
            {activeGroup && (
              <div className="part-body">
                {activeGroup.minors.length > 1 && (
                  <div className="chip-row part-minor-row">
                    {activeGroup.minors.map((m) => (
                      <span
                        key={m.minor}
                        className={`chip sm ${activeMinorGroup?.minor === m.minor ? "on" : ""}`}
                        onClick={() => setPartMinor(m.minor)}
                      >
                        {m.minor} <b className="chip-count">{m.parts.length}</b>
                      </span>
                    ))}
                  </div>
                )}
                {activeGroup.minors.length === 1 && (
                  <div className="subhead" style={{ marginTop: 0 }}>
                    {activeGroup.major === activeGroup.minors[0].minor
                      ? activeGroup.major
                      : `${activeGroup.major} · ${activeGroup.minors[0].minor}`}
                  </div>
                )}
                <div className="part-list">
                  {(activeMinorGroup?.parts ?? []).map((p) => {
                    const qty = partQty[p.id] ?? 0;
                    return (
                      <PartRow
                        key={p.id}
                        part={p}
                        qty={qty}
                        price={qty > 0 ? tierPrice(p, qty) : 0}
                        unitPrice={tierPrice(p, 1)}
                        onBump={(d) => changeQty(p.id, d)}
                        grades={gradesOf(p)}
                        gradeQtys={gradeQty[p.id] ?? {}}
                        onGradeBump={(gid, d) => changeGradeQty(p.id, gid, d)}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 메뉴·파츠·추가 옵션을 다 고른 뒤 마지막에 할인을 넣도록, 추가 옵션을 위에 둔다. */}
      <div className="panel">
        <div className="panel-head">
          <h3 style={{ margin: 0 }}>
            추가 옵션 <span className="muted" style={{ fontWeight: 400, fontSize: 11.5 }}>· 보강·케어</span>
          </h3>
          <SearchInput value={careSearch} onChange={setCareSearch} placeholder="추가 옵션 검색" />
        </div>
        <div className="chip-row">
          {orderedCare.length === 0 && (
            <span className="chip-empty">등록된 추가 옵션이 없습니다. ‘가격표 관리’에서 추가할 수 있어요.</span>
          )}
          {orderedCare.length > 0 && shownCareMenus.length === 0 && (
            <span className="chip-empty">‘{careSearch}’에 맞는 추가 옵션이 없습니다.</span>
          )}
          {shownCareMenus.map((m) => (
            <AddonChip key={m.id} menu={m} qty={addonQty[m.id] ?? 0} qtyEnabled={isQtyOn(m)}
              onToggle={() => toggleAddon(m.id)}
              onBump={(d) => bumpAddon(m.id, d)} />
          ))}
        </div>
        {hiddenAddonCount > 0 && (
          <div className="hint" style={{ marginTop: 8 }}>
            예전 ‘추가메뉴’에 있던 항목 {hiddenAddonCount}개는 지금 견적 화면에 안 나와요.
            쓰실 항목은 가격표 관리 → 기본메뉴 · 추가 옵션에서 ‘→ 추가 옵션’을 눌러 주세요.
          </div>
        )}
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
              className={`chip ${!appliedCoupon && String(flatAmount) === f.value ? "on" : ""}`}
              onClick={() => { clearCoupon(); setFlatDiscount(f.value); }}>
              {f.label}
            </span>
          ))}
        </div>

        <div className="subhead">쿠폰 발급</div>
        <div className="chip-row">
          <input
            className="input sm"
            type="text"
            placeholder="쿠폰 이름 (예: 뒷자리 할인)"
            value={couponName}
            maxLength={24}
            onChange={(e) => setCouponName(e.target.value)}
            onKeyDown={(e) => onEnter(e, issueCoupon)}
            style={{ width: 180 }}
          />
          <input
            className="input sm r"
            type="text"
            inputMode="numeric"
            placeholder="금액 (예: 230)"
            value={couponAmount}
            onChange={(e) => setCouponAmount(e.target.value)}
            onKeyDown={(e) => onEnter(e, issueCoupon)}
            style={{ width: 120 }}
          />
          <button className="btn sm primary" onClick={issueCoupon}>발급</button>
        </div>
        {coupons.length > 0 ? (
          <div className="chip-row" style={{ marginTop: 8 }}>
            {coupons.map((c) => (
              <span key={c.id} className={`chip ${appliedCouponId === c.id ? "on" : ""}`}>
                <span onClick={() => applyCoupon(c)}>
                  {c.label} · {won(c.amount)}
                </span>
                <button type="button" className="x"
                  onClick={() => removeCoupon(c)} aria-label={`${c.label} 쿠폰 삭제`}>×</button>
              </span>
            ))}
          </div>
        ) : (
          <div className="hint" style={{ marginTop: 6 }}>
            이름과 금액을 적어 발급을 누르면 바로 이 견적에 적용되고,
            칩은 계정에 남아 폰에서도 그대로 꺼내 쓸 수 있어요.
          </div>
        )}
      </div>

      <div className="panel">
        <h3>견적 요약</h3>
        <div className="summary-row"><span>기본메뉴</span><span>{baseMenu ? `${baseLabel} · ${won(baseTotal)}` : "선택 안 함"}</span></div>
        {chosenOptions.length > 0 && (
          <div className="summary-row"><span>세부옵션</span><span>{chosenOptions.map((o) => `${o.label}${optionAmountTag(o.price) ? ` ${optionAmountTag(o.price)}` : ""}`).join(", ")} · {optionAmount === 0 ? "추가금 없음" : signedAmount(optionAmount)}</span></div>
        )}
        <div className="summary-row"><span>추가 옵션</span><span>{carePicks.length ? `${carePicks.map(withQty).join(", ")} · ${won(careAmount)}` : "없음"}</span></div>
        <div className="summary-row"><span>파츠</span><span>{selectedParts.length ? `${selectedParts.map((p) => `${p.name} ${p.qty}개`).join(", ")} · ${won(partsAmount)}` : "없음"}</span></div>
        <div className="summary-row"><span>할인</span><span>{discountAmount > 0 ? discountSummary : discount.label}</span></div>
        {hasMissingTier && (
          <div className="hint" style={{ color: "var(--danger)" }}>
            선택한 수량에 대한 가격 규칙이 없는 파츠가 있어 0원으로 계산됐습니다. 가격표 관리에서 티어를 추가하세요.
          </div>
        )}
        {overDiscounted && (
          <div className="hint" style={{ color: "var(--danger)" }}>
            할인·마이너스 옵션 합계가 금액보다 커서 최종 금액을 0원으로 처리했습니다.
          </div>
        )}
        <div className="summary-total">
          <span>최종 견적 금액</span>
          <span>{won(total)}</span>
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={copyQuote}>📋 견적서 복사</button>
          <button className="btn" onClick={exportReceipt} disabled={receiptBusy}>
            {receiptBusy ? "🧾 그리는 중…" : "🧾 영수증 이미지"}
          </button>
          <button className="btn" onClick={resetForm}>초기화</button>
          <button className="btn primary" onClick={saveQuote} disabled={busy}>
            {busy ? "임시저장 중…" : "임시저장"}
          </button>
        </div>
      </div>

      {copied && <div className="copy-toast">📋 견적서가 복사됐어요! 카톡·DM에 붙여넣으세요</div>}

      {receipt && (
        <ReceiptModal
          dataUrl={receipt.dataUrl}
          fileName={receipt.fileName}
          onClose={() => setReceipt(null)}
        />
      )}
    </div>
  );
}
