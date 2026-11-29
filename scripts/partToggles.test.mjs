// 파츠 박스 ON/OFF(partToggles.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/partToggles.test.mjs)
//
// 브라우저가 아닌 node에서 돌리기 위해 localStorage를 가짜로 채워 둔다.
import assert from "node:assert/strict";

const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  clear: () => memory.clear(),
};

const {
  PART_VISIBILITY_PREF,
  readPartVisibility,
  isPartOn,
  setPartOn,
  togglePartOn,
  forgetPartVisibility,
  visibleParts,
  countOffParts,
} = await import("../src/pages/quote/partToggles.js");
const { PREF_KEYS, readPref, subscribePrefs, setPrefsPushHandler } = await import(
  "../src/pages/quote/quotePrefs.js"
);

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
  }
}

const PARTS = [
  { id: "p1", name: "스톤·진주 S" },
  { id: "p2", name: "리본A" },
  { id: "p3", name: "스티커 M" },
];

test("기본값: 저장된 값이 없으면 모두 ON", () => {
  memory.clear();
  assert.deepEqual(readPartVisibility(), {});
  for (const p of PARTS) assert.equal(isPartOn(p.id), true, `${p.name}는 기본 ON`);
  assert.deepEqual(visibleParts(PARTS).map((p) => p.id), ["p1", "p2", "p3"]);
  assert.equal(countOffParts(PARTS), 0);
});

test("끄기: 꺼 둔 파츠만 저장되고 나머지는 그대로 ON", () => {
  memory.clear();
  assert.equal(setPartOn("p2", false), true);
  assert.deepEqual(readPartVisibility(), { p2: false });
  assert.equal(isPartOn("p2"), false);
  assert.equal(isPartOn("p1"), true);
  assert.deepEqual(
    visibleParts(PARTS, readPartVisibility()).map((p) => p.id),
    ["p1", "p3"]
  );
  assert.equal(countOffParts(PARTS, readPartVisibility()), 1);
});

test("다시 켜기: 저장값에서 빠지고 새로 등록한 파츠도 ON", () => {
  memory.clear();
  setPartOn("p2", false);
  assert.equal(setPartOn("p2", true), true);
  assert.deepEqual(readPartVisibility(), {}, "켜면 항목을 남기지 않는다");
  assert.equal(isPartOn("p2"), true);
  assert.equal(isPartOn("새파츠id"), true, "저장값이 없는 새 파츠는 ON");
});

test("토글: 누를 때마다 켜짐/꺼짐이 바뀐다", () => {
  memory.clear();
  togglePartOn("p1");
  assert.equal(isPartOn("p1"), false);
  togglePartOn("p1");
  assert.equal(isPartOn("p1"), true);
});

test("계정 동기화: 견적 기기 설정(pref)으로 저장되고 바뀐 키를 알린다", () => {
  memory.clear();
  assert.equal(PREF_KEYS.partVisibility, "room9_part_visibility_v1");
  assert.equal(PART_VISIBILITY_PREF, "partVisibility");

  const seen = [];
  const pushed = [];
  const offSub = subscribePrefs((keys) => seen.push(keys));
  const offPush = setPrefsPushHandler((keys) => pushed.push(keys));

  setPartOn("p3", false);
  assert.deepEqual(readPref("partVisibility"), { p3: false });
  assert.deepEqual(seen, [["partVisibility"]], "화면에 다시 그리라고 알린다");
  assert.deepEqual(pushed, [["partVisibility"]], "계정 업로드를 예약한다");

  offSub();
  offPush();
});

test("저장값이 깨졌으면 없는 것으로 보고 모두 ON으로 둔다", () => {
  memory.clear();
  memory.set(PREF_KEYS.partVisibility, "{깨진 json");
  assert.deepEqual(readPartVisibility(), {});
  assert.equal(isPartOn("p1"), true);
  // 객체가 아닌 값(배열)도 버린다
  memory.set(PREF_KEYS.partVisibility, '["p1"]');
  assert.deepEqual(readPartVisibility(), {});
  assert.equal(isPartOn("p1"), true);
});

test("파츠 삭제: 그 파츠의 OFF 표시만 지운다", () => {
  memory.clear();
  setPartOn("p1", false);
  setPartOn("p2", false);
  forgetPartVisibility("p1");
  assert.deepEqual(readPartVisibility(), { p2: false });
  assert.equal(forgetPartVisibility("없는id"), true, "없는 파츠는 그냥 통과");
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (!r.ok) console.error(`✗ ${r.name}\n  ${r.error}`);
}
assert.equal(failed.length, 0, `${failed.length}개 실패`);
console.log(`partToggles.test.mjs 통과 (${results.length}개)`);
