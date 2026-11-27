// 파츠 사진 Data URL 변환기(partImage.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/partImage.test.mjs)
import assert from "node:assert/strict";

const {
  PART_IMAGE_MAX_PX,
  PART_IMAGE_MAX_BYTES,
  fitImageSize,
  dataUrlBytes,
  pickDataUrlType,
  pickSmoothing,
} = await import("../src/pages/quote/partImage.js");

// 1) 비율 유지 + 128px 상한
assert.deepEqual(fitImageSize(1024, 512), { width: 128, height: 64, scale: 0.125, resized: true });
assert.deepEqual(fitImageSize(64, 46), { width: 64, height: 46, scale: 1, resized: false });
{
  const square = fitImageSize(300, 300);
  assert.equal(square.width, PART_IMAGE_MAX_PX);
  assert.equal(square.height, PART_IMAGE_MAX_PX);
}
// 작은 도트 아이콘은 늘리지 않는다
{
  const icon = fitImageSize(46, 46);
  assert.equal(icon.width, 46);
  assert.equal(icon.height, 46);
  assert.equal(icon.resized, false);
}
// 1px짜리라도 0이 되지 않는다
assert.ok(fitImageSize(1000, 3).height >= 1);

// 2) Data URL 바이트 계산
assert.equal(dataUrlBytes("data:image/png;base64,AAAA"), 3);
assert.equal(dataUrlBytes("data:image/png;base64,AAA="), 2);
assert.equal(dataUrlBytes("data:image/png;base64,AA=="), 1);
assert.equal(dataUrlBytes(""), 0);
assert.equal(dataUrlBytes(null), 0);
assert.ok(PART_IMAGE_MAX_BYTES > 0);

// 3) 저장 형식 선택: 투명하면 무조건 PNG, PNG 계열은 PNG, 사진은 WebP
assert.equal(pickDataUrlType("image/jpeg", true), "image/png");
assert.equal(pickDataUrlType("image/png", false), "image/png");
assert.equal(pickDataUrlType("image/jpeg", false), "image/webp");
assert.equal(pickDataUrlType("", false), "image/webp");
assert.equal(pickDataUrlType("image/jpeg", false), "image/webp");

// 4) 보간: 사진은 켜고, 작은 PNG 아이콘을 줄일 때만 끈다
assert.equal(pickSmoothing("image/jpeg", true, 2000), true);
assert.equal(pickSmoothing("image/png", true, 200), false);
assert.equal(pickSmoothing("image/png", true, 1024), true);
assert.equal(pickSmoothing("image/jpeg", false, 100), true);

console.log("partImage.test.mjs 통과");
