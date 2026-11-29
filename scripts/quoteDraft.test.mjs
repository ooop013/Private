// 견적 임시저장(quoteDraft) · 저장된 견적 살리기(savedQuotes) 단위 테스트.
// 실행: npm run test:quote  (node scripts/quoteDraft.test.mjs)
import assert from "node:assert/strict";

// 브라우저 localStorage 대신 쓰는 간단한 저장소
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

const {
  DRAFT_VERSION,
  draftKey,
  normalizeDraft,
  isEmptyDraft,
  readDraft,
  writeDraft,
  clearDraft,
} = await import("../src/pages/quote/quoteDraft.js");

const { QUOTE_META_MARK, encodeMemo, decodeMemo, quoteRowToDraft, quoteRowSummary, quoteRowDateText } =
  await import("../src/pages/quote/savedQuotes.js");

const USER = "user-1";
const OTHER = "user-2";

function reset() {
  store.clear();
}

// 1) 드래프트: 담은 그대로 저장했다가 그대로 읽힌다
{
  reset();
  const draft = {
    selectedBase: "base-1",
    selectedOptions: ["opt-a", "opt-b"],
    addonQty: { "add-1": 2 },
    partQty: { "part-1": 3 },
    gradeQty: { "part-2": { "grade-a": 1, "grade-b": 2 } },
    selectedDiscount: "disc-1",
    flatDiscount: "3000",
    appliedCouponId: "coupon-1",
  };
  assert.equal(writeDraft(USER, draft), true);
  assert.deepEqual(readDraft(USER), draft);
  const raw = JSON.parse(store.get(draftKey(USER)));
  assert.equal(raw.v, DRAFT_VERSION);
  assert.ok(raw.savedAt);
}

// 2) 빈 상태는 저장하지 않고, 저장본은 지운다
{
  reset();
  writeDraft(USER, { selectedBase: "base-1", selectedDiscount: "none" });
  assert.ok(readDraft(USER));
  writeDraft(USER, {});
  assert.equal(readDraft(USER), null);
  assert.equal(store.has(draftKey(USER)), false);
  assert.equal(clearDraft(USER), true);
}

// 3) 계정마다 따로 남는다
{
  reset();
  writeDraft(USER, { selectedBase: "base-1" });
  writeDraft(OTHER, { selectedBase: "base-2" });
  assert.equal(readDraft(USER).selectedBase, "base-1");
  assert.equal(readDraft(OTHER).selectedBase, "base-2");
  clearDraft(USER);
  assert.equal(readDraft(USER), null);
  assert.equal(readDraft(OTHER).selectedBase, "base-2");
}

// 4) 망가진 값이 들어와도 화면이 쓸 수 있는 모양으로 다듬는다
{
  reset();
  const cleaned = normalizeDraft({
    selectedBase: 42,
    selectedOptions: ["a", "", null, 3],
    addonQty: { x: "2", y: 0, z: -1, w: "abc" },
    partQty: null,
    gradeQty: { p1: { g1: "1", g2: 0 }, p2: "nope" },
    selectedDiscount: "",
    flatDiscount: null,
    appliedCouponId: 7,
  });
  assert.equal(cleaned.selectedBase, "");
  assert.deepEqual(cleaned.selectedOptions, ["a"]);
  assert.deepEqual(cleaned.addonQty, { x: 2 });
  assert.deepEqual(cleaned.partQty, {});
  assert.deepEqual(cleaned.gradeQty, { p1: { g1: 1 } });
  assert.equal(cleaned.selectedDiscount, "none");
  assert.equal(cleaned.flatDiscount, "0");
  assert.equal(cleaned.appliedCouponId, "");
  assert.equal(isEmptyDraft(cleaned), false, "담은 수량이 남아 있으면 빈 드래프트가 아니다");
  assert.equal(isEmptyDraft({ selectedBase: "", selectedDiscount: "none" }), true);
}

// 5) 저장된 견적: memo에 남긴 복원용 값은 표시 글과 분리해 읽힌다
{
  const meta = { v: 1, baseId: "base-1", optionIds: ["opt-a"], discountId: "disc-1", flat: 3000, couponId: "c1" };
  const memo = encodeMemo("할인율 10% (-5,000)", meta);
  assert.ok(memo.includes(QUOTE_META_MARK));
  const decoded = decodeMemo(memo);
  assert.equal(decoded.text, "할인율 10% (-5,000)");
  assert.deepEqual(decoded.meta, meta);

  // 표시가 없는 옛 견적은 글 그대로
  assert.deepEqual(decodeMemo("정액 할인 (-3,000)"), { text: "정액 할인 (-3,000)", meta: null });
  // 표시 뒤가 망가져도 글은 살린다
  const broken = decodeMemo(`메모 ${QUOTE_META_MARK}{망가진`);
  assert.equal(broken.text, "메모");
  assert.equal(broken.meta, null);
  // 아무것도 없으면 null
  assert.equal(encodeMemo("", null), null);
}

// 6) 저장된 견적 행 → 견적 작성 화면 드래프트
{
  const row = {
    id: "q1",
    quote_date: "2026-11-30",
    created_at: "2026-11-29T16:10:00.000Z",
    base_menu: {
      id: "base-1",
      name: "자석젤 (연하게)",
      price: 63000,
      options: [{ id: "opt-a", label: "연하게", price: 3000 }],
    },
    addons: [
      { id: "add-1", name: "연장 1손", qty: 2, price: 20000, group: "care" },
      { id: "add-1", name: "연장 1손", qty: 1, price: 10000, group: "care" },
    ],
    parts: [
      { id: "part-1", name: "스티커 S", qty: 3, price: 3000 },
      { id: "part-2", gradeId: "grade-a", name: "엠보 (베이직)", qty: 2, price: 6000 },
    ],
    discount_percent: 10,
    total_amount: 80000,
    memo: encodeMemo("할인율 10% (-5,000)", {
      v: 1,
      baseId: "base-1",
      optionIds: ["opt-a"],
      discountId: "disc-1",
      flat: 3000,
      couponId: "coupon-9",
    }),
  };

  const draft = quoteRowToDraft(row);
  assert.equal(draft.selectedBase, "base-1");
  assert.deepEqual(draft.selectedOptions, ["opt-a"]);
  assert.deepEqual(draft.addonQty, { "add-1": 3 }, "같은 항목이 여러 줄이면 수량을 더한다");
  assert.deepEqual(draft.partQty, { "part-1": 3 });
  assert.deepEqual(draft.gradeQty, { "part-2": { "grade-a": 2 } }, "등급 파츠는 등급별 수량으로 살린다");
  assert.equal(draft.selectedDiscount, "disc-1");
  assert.equal(draft.flatDiscount, "3000");
  assert.equal(draft.appliedCouponId, "coupon-9");

  // 다시 그대로 담아도 모양이 유지된다(임시저장 → 목록 → 불러오기 반복)
  reset();
  writeDraft(USER, draft);
  assert.deepEqual(readDraft(USER), draft);
}

// 7) 복원용 값이 없는 옛 견적도 깨지지 않는다
{
  const draft = quoteRowToDraft({
    base_menu: { id: "base-1", name: "원컬러", price: 40000, options: [{ label: "연하게", price: 0 }] },
    addons: null,
    parts: [{ name: "이름만 있는 줄", qty: 1 }],
    discount_percent: 0,
    total_amount: 40000,
    memo: null,
  });
  assert.equal(draft.selectedBase, "base-1");
  assert.deepEqual(draft.selectedOptions, []);
  assert.deepEqual(draft.addonQty, {});
  assert.deepEqual(draft.partQty, {});
  assert.deepEqual(draft.gradeQty, {});
  assert.equal(draft.selectedDiscount, "none");
  assert.equal(draft.flatDiscount, "0");
  assert.equal(draft.appliedCouponId, "");

  // 완전히 빈 행도 예외 없이
  const empty = quoteRowToDraft({});
  assert.equal(empty.selectedBase, "");
  assert.equal(isEmptyDraft(empty), true);
}

// 8) 목록 카드 요약
{
  const row = {
    created_at: "2026-11-29T16:10:00.000Z",
    base_menu: { id: "base-1", name: "자석젤", price: 60000, options: [{ label: "연하게", price: 3000 }] },
    addons: [{ id: "a", name: "", qty: 1 }],
    parts: [
      { id: "p1", name: "스티커 S", qty: 3 },
      { id: "p2", name: "스톤 M", qty: 1 },
      { id: "p3", name: "진주 S", qty: 1 },
      { id: "p4", name: "크롬", qty: 1 },
      { id: "p5", name: "하트", qty: 1 },
    ],
    total_amount: "72500",
    memo: encodeMemo("할인율 10%", { v: 1, discountId: "disc-1" }),
  };
  const s = quoteRowSummary(row);
  assert.equal(s.baseName, "자석젤");
  assert.deepEqual(s.optionNames, ["연하게"]);
  assert.equal(s.itemCount, 5);
  assert.equal(s.itemsText, "스티커 S ×3, 스톤 M, 진주 S, 크롬 외 1개");
  assert.equal(s.total, 72500);
  assert.equal(s.memoText, "할인율 10%");

  const emptySummary = quoteRowSummary({ total_amount: null });
  assert.equal(emptySummary.baseName, "기본메뉴 없음");
  assert.equal(emptySummary.itemCount, 0);
  assert.equal(emptySummary.itemsText, "");
  assert.equal(emptySummary.total, 0);

  // 날짜: created_at이 있으면 그 날짜(로컬 시간), 없으면 quote_date
  assert.match(quoteRowDateText({ quote_date: "2026-11-30" }), /^2026\.11\.30/);
  assert.match(quoteRowDateText({ created_at: "2026-11-29T16:10:00.000Z" }), /^2026\.11\.(29|30)/);
  assert.equal(quoteRowDateText({}), "");
}

console.log("quoteDraft.test.mjs 통과 (8개)");
