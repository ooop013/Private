import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { today, onEnter, won } from "../../lib/utils";
import { getBaseMenuOptions, parsePrice } from "./baseMenuOptions";
import { syncBaseMenuOptions } from "./baseMenuOptionsRemote";
import { isCareAddon } from "./addonGroups";
import { applyOrder } from "./quoteOrder";
import { getPartCategory, groupParts } from "./partCategories";
import { isAddonQtyEnabled, readAddonQtyPrefs } from "./addonQtyPrefs";
import { buildReceiptModel } from "./receipt";
import { createReceiptPng } from "./receiptCanvas";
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
function PartRow({ part, qty, price, unitPrice, onBump, categoryLabel }) {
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
function PartTrayItem({ part, onOpen, onRemove }) {
  const initials = String(part.name ?? "").replace(/\s+/g, "").slice(0, 2) || "✦";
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
        <span className="tray-name" onClick={onOpen} title={part.name}>{part.name}</span>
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

// 이달아가격할인 쿠폰: 발급한 쿠폰 목록은 이 브라우저에 남긴다.
const IDALA_COUPON_KEY = "room9_idala_coupons_v1";
const IDALA_COUPON_LABEL = "이달아가격할인";

function readIdalaCoupons() {
  try {
    const raw = localStorage.getItem(IDALA_COUPON_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((c) => ({
        id: String(c?.id ?? crypto.randomUUID()),
        label: IDALA_COUPON_LABEL,
        amount: Math.round(Number(c?.amount) || 0),
      }))
      .filter((c) => c.amount > 0);
  } catch {
    return [];
  }
}

function writeIdalaCoupons(list) {
  try {
    localStorage.setItem(IDALA_COUPON_KEY, JSON.stringify(list));
  } catch {
    // 저장 공간이 없으면 이번 화면에서만 쓰도록 둔다.
  }
}

// 추가메뉴·추가 옵션 칩: 누르면 켜지고, 수량 ON인 항목만 − 수량 + 스테퍼가 붙는다.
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

export default function Builder({ user }) {
  const [baseMenus, setBaseMenus] = useState([]);
  const [addonMenus, setAddonMenus] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [parts, setParts] = useState([]);
  const [discountOptions, setDiscountOptions] = useState([]);

  const [selectedBase, setSelectedBase] = useState("");
  const [selectedOptions, setSelectedOptions] = useState([]);
  const [addonQty, setAddonQty] = useState({}); // 추가메뉴·추가 옵션 공통 { id: 수량 }
  const [partQty, setPartQty] = useState({});
  const [selectedDiscount, setSelectedDiscount] = useState("none");
  const [flatDiscount, setFlatDiscount] = useState("0");
  const [coupons, setCoupons] = useState(readIdalaCoupons);
  const [appliedCouponId, setAppliedCouponId] = useState("");
  const [couponAmount, setCouponAmount] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  // 관리 화면에서 정한 추가메뉴·추가 옵션의 수량 스테퍼 ON/OFF 설정
  const qtyPrefs = useMemo(() => readAddonQtyPrefs(), []);
  const isQtyOn = (menu) => isAddonQtyEnabled(menu.id, menu.name, qtyPrefs);
  const [baseSearch, setBaseSearch] = useState("");
  const [addonSearch, setAddonSearch] = useState("");
  const [careSearch, setCareSearch] = useState("");
  const [partSearch, setPartSearch] = useState("");
  // 파츠 패널: 평소엔 대분류 칩 한 줄만, 누르면 그 아래에 중분류 → 금액·수량
  const [partMajor, setPartMajor] = useState("");
  const [partMinor, setPartMinor] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null); // { dataUrl, fileName }
  const [receiptBusy, setReceiptBusy] = useState(false);
  // 계정에 올려 둔 세부 옵션을 불러오면 화면을 다시 그리기 위한 카운터
  const [optionsTick, setOptionsTick] = useState(0);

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

  // 세부 옵션은 브라우저 저장소 + 계정(user metadata)을 함께 쓴다.
  // 폰에서 만든 옵션이 웹에서도, 웹에서 만든 옵션이 폰에서도 뜨도록 진입 시 맞춘다.
  useEffect(() => {
    let alive = true;
    syncBaseMenuOptions()
      .then((r) => {
        if (alive && r.changed) setOptionsTick((n) => n + 1);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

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
  const orderedBaseMenus = useMemo(() => applyOrder(baseMenus, "base"), [baseMenus]);
  const orderedAddons = useMemo(
    () => applyOrder(addonMenus.filter((m) => !isCareAddon(m)), "addon"),
    [addonMenus]
  );
  const orderedCare = useMemo(
    () => applyOrder(addonMenus.filter((m) => isCareAddon(m)), "care"),
    [addonMenus]
  );
  const orderedParts = useMemo(() => applyOrder(parts, "parts"), [parts]);

  const shownBaseMenus = useMemo(
    () => orderedBaseMenus.filter((m) => matchName(m.name, baseSearch)),
    [orderedBaseMenus, baseSearch]
  );
  const shownAddonMenus = useMemo(
    () => orderedAddons.filter((m) => matchName(m.name, addonSearch)),
    [orderedAddons, addonSearch]
  );
  const shownCareMenus = useMemo(
    () => orderedCare.filter((m) => matchName(m.name, careSearch)),
    [orderedCare, careSearch]
  );
  const shownParts = useMemo(
    () => orderedParts.filter((p) => matchName(p.name, partSearch)),
    [orderedParts, partSearch]
  );

  // 대분류 → 중분류로 묶은 파츠. 대분류 순서는 관리 화면에서 바꾼 순서를 따른다.
  const partGroups = useMemo(() => groupParts(orderedParts), [orderedParts]);
  const activeGroup = partGroups.find((g) => g.major === partMajor) ?? null;
  const activeMinorGroup = activeGroup
    ? activeGroup.minors.find((m) => m.minor === partMinor) ?? activeGroup.minors[0]
    : null;
  const partSearchKey = partSearch.trim();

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
      (a, m) => a + m.parts.filter((p) => (partQty[p.id] ?? 0) > 0).length,
      0
    );

  const selectedParts = useMemo(
    () => orderedParts
      .map((p) => ({ ...p, qty: partQty[p.id] ?? 0 }))
      .filter((p) => p.qty > 0)
      .map((p) => ({ ...p, price: tierPrice(p, p.qty) })),
    [orderedParts, partQty, tierPrice]
  );

  const baseMenu = baseMenus.find((m) => m.id === selectedBase);

  // 선택한 기본메뉴의 세부 옵션 (그라데이션 농도, 자석젤 손톱 가리기 등)
  const baseOptions = useMemo(
    () => {
      void optionsTick; // 계정에서 옵션을 받아오면 다시 계산한다
      return baseMenu ? getBaseMenuOptions(baseMenu.name) : [];
    },
    [baseMenu, optionsTick]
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

  const addons = orderedAddons
    .map((m) => ({ ...m, qty: addonQty[m.id] ?? 0 }))
    .filter((m) => m.qty > 0)
    .map((m) => ({ ...m, amount: Number(m.price) * m.qty }));
  const carePicks = orderedCare
    .map((m) => ({ ...m, qty: addonQty[m.id] ?? 0 }))
    .filter((m) => m.qty > 0)
    .map((m) => ({ ...m, amount: Number(m.price) * m.qty }));

  const addonAmount = addons.reduce((a, m) => a + m.amount, 0);
  const careAmount = carePicks.reduce((a, m) => a + m.amount, 0);
  const partsAmount = selectedParts.reduce((a, p) => a + (p.price ?? 0), 0);
  const subtotal = baseTotal + addonAmount + careAmount + partsAmount;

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

  // 적용 중인 이달아가격할인 쿠폰. 금액을 직접 고치면 쿠폰 적용은 풀린다.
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

  // 쿠폰 발급: 금액을 받아 칩으로 남기고 바로 이 견적에 적용한다.
  function issueIdalaCoupon() {
    const amount = Math.round(parsePrice(couponAmount));
    if (amount <= 0) {
      alert("이달아가격할인 쿠폰 금액을 입력하세요. (예: 10000)");
      return;
    }
    const coupon = { id: crypto.randomUUID(), label: IDALA_COUPON_LABEL, amount };
    const next = [coupon, ...coupons];
    setCoupons(next);
    writeIdalaCoupons(next);
    setAppliedCouponId(coupon.id);
    setFlatDiscount(String(amount));
    setCouponAmount("");
  }

  function applyIdalaCoupon(coupon) {
    setAppliedCouponId(coupon.id);
    setFlatDiscount(String(coupon.amount));
  }

  function removeIdalaCoupon(coupon) {
    const next = coupons.filter((c) => c.id !== coupon.id);
    setCoupons(next);
    writeIdalaCoupons(next);
    if (appliedCouponId === coupon.id) {
      setAppliedCouponId("");
      setFlatDiscount("0");
    }
  }

  // 최종 금액을 목표 이달아가(예: 69,000원)에 딱 맞게 만드는 정액 할인을 계산한다.
  function matchIdalaTarget() {
    const target = Math.round(parsePrice(targetAmount));
    if (target <= 0) {
      alert("맞출 목표 금액을 입력하세요. (예: 69000)");
      return;
    }
    const beforeFlat = subtotal - percentAmount;
    const needed = Math.round(beforeFlat - target);
    if (needed < 0) {
      alert(`목표 금액이 할인 전 금액(${won(beforeFlat)})보다 커서 맞출 수 없어요.`);
      return;
    }
    setAppliedCouponId("");
    setFlatDiscount(String(needed));
  }

  function resetForm() {
    setSelectedBase("");
    setSelectedOptions([]);
    setAddonQty({});
    setPartQty({});
    setSelectedDiscount("none");
    setFlatDiscount("0");
    setAppliedCouponId("");
    setCouponAmount("");
    setTargetAmount("");
    setCopied(false);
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
    if (addons.length) {
      lines.push(`• 추가: ${addons.map(lineItem).join(", ")}`);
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
    Boolean(selectedBase) || addons.length > 0 || carePicks.length > 0 || selectedParts.length > 0;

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
      addons: addons.map((m) => ({ name: m.name, qty: m.qty, amount: m.amount })),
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

  async function saveQuote() {
    if (!selectedBase) return alert("기본메뉴를 선택하세요.");
    setBusy(true);
    const memoParts = [];
    if (discountLabels.length) memoParts.push(discountLabels.join(" + "));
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
      addons: [
        ...addons.map((m) => ({ id: m.id, name: m.name, qty: m.qty, price: m.amount, group: "addon" })),
        ...carePicks.map((m) => ({ id: m.id, name: m.name, qty: m.qty, price: m.amount, group: "care" })),
      ],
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

        {baseMenu && baseOptions.length === 0 && (
          <div className="base-options">
            <div className="subhead">세부 옵션 · {baseMenu.name}</div>
            <div className="hint">
              이 메뉴에는 아직 세부 옵션이 없어요. <b>가격표 관리 → 기본/추가메뉴</b>에서
              이 메뉴의 <b>옵션 (0)</b> 버튼을 눌러 ‘연하게 / 보통 / 진하게’처럼 추가하면
              여기에 칩으로 펼쳐지고, 옵션마다 추가금도 넣을 수 있어요.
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
          {orderedAddons.length === 0 && <span className="chip-empty">등록된 추가메뉴가 없습니다.</span>}
          {orderedAddons.length > 0 && shownAddonMenus.length === 0 && (
            <span className="chip-empty">‘{addonSearch}’에 맞는 추가메뉴가 없습니다.</span>
          )}
          {shownAddonMenus.map((m) => (
            <AddonChip key={m.id} menu={m} qty={addonQty[m.id] ?? 0} qtyEnabled={isQtyOn(m)}
              onToggle={() => toggleAddon(m.id)}
              onBump={(d) => bumpAddon(m.id, d)} />
          ))}
        </div>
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
                  key={p.id}
                  part={p}
                  onOpen={() => focusPart(p)}
                  onRemove={() => changeQty(p.id, -p.qty)}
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
                <span className="chip-empty">‘{partSearchKey}’에 맞는 파츠가 없습니다.</span>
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
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div className="part-open">
            {parts.length === 0 && <span className="chip-empty">등록된 파츠가 없습니다.</span>}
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
            {!activeGroup && parts.length > 0 && (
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
                      />
                    );
                  })}
                </div>
              </div>
            )}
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
          <input
            className="input sm r"
            type="text"
            inputMode="numeric"
            placeholder="직접 입력"
            value={flatDiscount}
            onChange={(e) => { clearCoupon(); setFlatDiscount(e.target.value); }}
            style={{ width: 120 }}
          />
        </div>

        <div className="subhead">이달아가격할인 쿠폰</div>
        <div className="chip-row">
          <input
            className="input sm r"
            type="text"
            inputMode="numeric"
            placeholder="할인 금액 (예: 10000)"
            value={couponAmount}
            onChange={(e) => setCouponAmount(e.target.value)}
            onKeyDown={(e) => onEnter(e, issueIdalaCoupon)}
            style={{ width: 180 }}
          />
          <button className="btn sm primary" onClick={issueIdalaCoupon}>
            이달아가격할인 쿠폰 발급
          </button>
        </div>
        {coupons.length > 0 ? (
          <div className="chip-row" style={{ marginTop: 8 }}>
            {coupons.map((c) => (
              <span key={c.id} className={`chip ${appliedCouponId === c.id ? "on" : ""}`}>
                <span onClick={() => applyIdalaCoupon(c)}>
                  {c.label} · {won(c.amount)}
                </span>
                <button type="button" className="x"
                  onClick={() => removeIdalaCoupon(c)} aria-label="쿠폰 삭제">×</button>
              </span>
            ))}
          </div>
        ) : (
          <div className="hint" style={{ marginTop: 6 }}>
            금액을 넣고 발급을 누르면 바로 이 견적에 적용되고, 칩은 새로고침해도 남아 있어요.
          </div>
        )}

        <div className="subhead">목표 이달아가로 맞추기</div>
        <div className="chip-row">
          <input
            className="input sm r"
            type="text"
            inputMode="numeric"
            placeholder="목표 금액 (예: 69000)"
            value={targetAmount}
            onChange={(e) => setTargetAmount(e.target.value)}
            onKeyDown={(e) => onEnter(e, matchIdalaTarget)}
            style={{ width: 180 }}
          />
          <button className="btn sm" onClick={matchIdalaTarget}>
            목표 이달아가로 맞추기
          </button>
        </div>
        <div className="hint" style={{ marginTop: 6 }}>
          할인 전 금액에서 목표 금액만큼 남도록 정액 할인을 자동으로 계산해요.
        </div>
      </div>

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
      </div>

      <div className="panel">
        <h3>견적 요약</h3>
        <div className="summary-row"><span>기본메뉴</span><span>{baseMenu ? `${baseLabel} · ${won(baseTotal)}` : "선택 안 함"}</span></div>
        {chosenOptions.length > 0 && (
          <div className="summary-row"><span>세부옵션</span><span>{chosenOptions.map((o) => `${o.label}${optionAmountTag(o.price) ? ` ${optionAmountTag(o.price)}` : ""}`).join(", ")} · {optionAmount === 0 ? "추가금 없음" : signedAmount(optionAmount)}</span></div>
        )}
        <div className="summary-row"><span>추가메뉴</span><span>{addons.length ? `${addons.map(withQty).join(", ")} · ${won(addonAmount)}` : "없음"}</span></div>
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
            {busy ? "저장 중…" : "견적 저장"}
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
