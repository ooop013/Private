// 견적 자유 쿠폰(coupons.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/coupons.test.mjs)
import assert from "node:assert/strict";

const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  clear: () => memory.clear(),
};

const {
  COUPON_KEY,
  LEGACY_COUPON_KEY,
  DEFAULT_COUPON_LABEL,
  normalizeCoupon,
  normalizeCoupons,
  makeCoupon,
  readCoupons,
  writeCoupons,
} = await import("../src/pages/quote/coupons.js");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
}

test("쿠폰 다듬기: 이름은 앞뒤 공백을 지우고, 비면 ‘할인 쿠폰’, 금액 0원 이하는 쿠폰이 아니다", () => {
  assert.deepEqual(normalizeCoupon({ id: "c1", label: "  뒷자리 할인 ", amount: "230" }), {
    id: "c1",
    label: "뒷자리 할인",
    amount: 230,
  });
  assert.equal(normalizeCoupon({ label: "", amount: 3000 }).label, DEFAULT_COUPON_LABEL);
  assert.equal(normalizeCoupon({ label: "공짜", amount: 0 }), null);
  assert.equal(normalizeCoupon({ label: "마이너스", amount: -100 }), null);
  assert.equal(normalizeCoupon({ label: "긴이름", amount: 100 }).label.length <= 24, true);
});

test("쿠폰 목록: id가 겹치거나 깨진 값은 버린다", () => {
  const list = normalizeCoupons([
    { id: "a", label: "뒷자리 할인", amount: 230 },
    { id: "a", label: "같은 id", amount: 500 },
    { id: "b", label: "리뷰", amount: 3000 },
    null,
    { id: "c", label: "0원", amount: 0 },
  ]);
  assert.deepEqual(list.map((c) => c.id), ["a", "b"]);
  assert.equal(list[0].label, "뒷자리 할인");
});

test("발급: 이름과 금액으로 쿠폰을 만들고 저장하면 그대로 다시 읽힌다", () => {
  memory.clear();
  const coupon = makeCoupon({ label: "뒷자리 할인", amount: 230 });
  assert.ok(coupon.id);
  const saved = writeCoupons([coupon]);
  assert.deepEqual(saved, [coupon]);
  assert.deepEqual(readCoupons(), [coupon]);
  assert.ok(memory.get(COUPON_KEY).includes("뒷자리 할인"));
});

test("발급: 이름을 비우면 ‘할인 쿠폰’으로 만들어진다", () => {
  const coupon = makeCoupon({ label: "   ", amount: "5,000" });
  assert.equal(coupon.label, DEFAULT_COUPON_LABEL);
  assert.equal(coupon.amount, 5000);
});

test("삭제: 목록에서 빼면 저장소에서도 사라진다", () => {
  memory.clear();
  const a = makeCoupon({ label: "A", amount: 100 });
  const b = makeCoupon({ label: "B", amount: 200 });
  writeCoupons([a, b]);
  writeCoupons(readCoupons().filter((c) => c.id !== a.id));
  assert.deepEqual(readCoupons().map((c) => c.label), ["B"]);
});

test("예전 ‘이달아가격할인’ 쿠폰은 처음 읽을 때 새 저장소로 옮기고 예전 칸은 지운다", () => {
  memory.clear();
  memory.set(
    LEGACY_COUPON_KEY,
    JSON.stringify([{ id: "old1", label: "이달아가격할인", amount: 10000 }])
  );
  const list = readCoupons();
  assert.equal(list.length, 1);
  assert.equal(list[0].label, "이달아가격할인");
  assert.equal(list[0].amount, 10000);
  assert.ok(memory.has(COUPON_KEY), "새 저장소에 옮겨 담는다");
  assert.equal(memory.has(LEGACY_COUPON_KEY), false, "예전 칸은 지운다");
  assert.deepEqual(readCoupons(), list, "다시 읽어도 같은 목록");
});

test("저장된 값이 없으면 빈 목록", () => {
  memory.clear();
  assert.deepEqual(readCoupons(), []);
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (!r.ok) console.error(`✗ ${r.name}\n  ${r.error}`);
}
assert.equal(failed.length, 0, `${failed.length}개 실패`);
console.log(`coupons.test.mjs 통과 (${results.length}개)`);
