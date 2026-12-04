// 견적 설정 압축 포장(prefsCodec) 단위 테스트.
import assert from "node:assert/strict";
import { packPrefsPayload, unpackPrefsPayload } from "../src/pages/quote/prefsCodec.js";

const sample = {
  v: 1,
  at: 1764000000000,
  keys: {
    partCategories: { at: 1764000000000, data: { "p-001": "젤", "p-002": "파츠" } },
    quoteOrder: { at: 0, data: ["p-002", "p-001"] },
  },
};

const packed = packPrefsPayload(sample);
assert.equal(packed.v, 2);
assert.equal(typeof packed.z, "string");

const back = unpackPrefsPayload(packed);
assert.deepEqual(back, sample);

// 예전(압축 전) 값도 그대로 읽는다.
assert.deepEqual(unpackPrefsPayload(sample), sample);

// 깨진 값은 null
assert.equal(unpackPrefsPayload(null), null);
assert.equal(unpackPrefsPayload({ z: "!!not-base64!!" }), null);
assert.equal(unpackPrefsPayload({ v: 1 }), null);

// 한글·긴 목록도 왕복
const big = { v: 1, at: 1, keys: { baseMenuOptions: { at: 1, data: Object.fromEntries(
  Array.from({ length: 60 }, (_, i) => [`네일 메뉴 ${i}`, [{ name: `옵션 ${i}`, price: 5000 + i }]])
) } } };
const bigPacked = packPrefsPayload(big);
const bigBack = unpackPrefsPayload(bigPacked);
assert.deepEqual(bigBack, big);
assert.ok(
  bigPacked.z.length < JSON.stringify(big).length * 0.6,
  "큰 설정은 절반 이하로 줄어야 한다(토큰 17KB 문제 해결)"
);
console.log(`prefsCodec.test.mjs 통과 (${JSON.stringify(big).length}자 → ${packPrefsPayload(big).z.length}자)`);
