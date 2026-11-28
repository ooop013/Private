// 견적 영수증 모델(receipt.js) 단위 테스트.
// 실행: npm run test:quote  (node scripts/receipt.test.mjs)
import assert from "node:assert/strict";

const {
  RECEIPT_TITLE,
  RECEIPT_DATE_NOTE,
  RECEIPT_THANKS,
  RECEIPT_FOOTER,
  receiptNumber,
  receiptSignedNumber,
  receiptDateInfo,
  receiptFileName,
  receiptCode,
  partInitials,
  placeholderColor,
  buildReceiptModel,
} = await import("../src/pages/quote/receipt.js");

// 1) 날짜 · 파일 이름 · 견적 번호 (로컬 시간 기준)
{
  const d = new Date(2026, 10, 28, 0, 10);
  const info = receiptDateInfo(d);
  assert.equal(info.ymd, "2026-11-28");
  assert.equal(info.label, "2026. 11. 28 (토)");
  assert.equal(info.time, "00:10");
  assert.equal(info.compact, "20261128");
  assert.equal(info.hhmm, "0010");
  assert.equal(receiptFileName(d), "room9-receipt-20261128.png");
  assert.equal(receiptCode(d), "R9-20261128-0010");
}

// 2) 금액 표기
assert.equal(receiptNumber(25000), "25,000");
assert.equal(receiptNumber("69000"), "69,000");
assert.equal(receiptNumber(null), "0");
assert.equal(receiptNumber(-1200), "-1,200");
assert.equal(receiptSignedNumber(3000), "+3,000");
assert.equal(receiptSignedNumber(-3000), "-3,000");
assert.equal(receiptSignedNumber(0), "무료");

// 3) 영수증 문구: 영어 부제 없음 · ‘룸나인 예상 영수증’ · 하단은 room9만
assert.equal(RECEIPT_DATE_NOTE, "룸나인 예상 영수증");
assert.equal(RECEIPT_THANKS, "THANK YOU");
assert.equal(RECEIPT_FOOTER, "room9");
assert.ok(!String(RECEIPT_FOOTER).includes("알파시티"), "대구 수성구 알파시티는 빠진다");

// 4) 파츠 플레이스홀더
assert.equal(partInitials("크롬 스톤"), "크스");
assert.equal(partInitials("  "), "✦");
assert.equal(partInitials("하트"), "하트");
assert.match(placeholderColor("크롬 스톤"), /^#[0-9a-f]{6}$/);
assert.equal(placeholderColor("크롬 스톤"), placeholderColor("크롬 스톤"));

// 5) 전체 모델: 기본메뉴(세부 옵션) · 추가메뉴 · 추가 옵션 · 파츠 · 할인 · 합계
{
  const d = new Date(2026, 10, 28, 0, 10);
  const model = buildReceiptModel({
    date: d,
    base: {
      name: "젤네일",
      price: 35000,
      options: [
        { label: "그라데이션 전체 (연하게)", price: 5000 },
        { label: "자석젤 손톱 가리기", price: 0 },
      ],
    },
    addons: [
      { name: "연장 1손", qty: 2, amount: 20000 },
      { name: "파츠 아트", qty: 1, amount: 4000 },
    ],
    care: [{ name: "하드젤 보강", qty: 1, amount: 5000 }],
    parts: [
      { name: "크롬 스톤", qty: 3, amount: 9000, imageUrl: "data:image/png;base64,AAAA" },
      { name: "빈티지 하트", qty: 1, amount: 3000, image_url: "https://example.com/heart.png" },
    ],
    discounts: [
      { label: "이달아가격할인", amount: 10000 },
      { label: "0원 할인", amount: 0 },
    ],
    total: 71000,
  });

  assert.equal(model.title, RECEIPT_TITLE);
  assert.equal(model.dateNote, "룸나인 예상 영수증");
  assert.equal(model.subtitle, undefined, "영어 부제(NAIL SALON · RECEIPT)는 모델에서도 뺀다");
  assert.equal(model.barcode, undefined, "바코드는 그리지 않는다");
  assert.equal(model.footer, "room9");
  assert.deepEqual(model.sections.map((s) => s.key), ["base", "addons", "care", "parts"]);

  const baseSection = model.sections[0];
  assert.equal(baseSection.rows.length, 1);
  assert.equal(baseSection.rows[0].name, "젤네일");
  assert.equal(baseSection.rows[0].amount, 35000);
  assert.equal(baseSection.rows[0].subRows.length, 2);
  assert.equal(baseSection.rows[0].subRows[0].amount, 5000);

  // ×N은 2개 이상일 때만, 파츠는 1개라도 항상 보여준다.
  const addonRows = model.sections[1].rows;
  assert.equal(addonRows[0].showQty, true);
  assert.equal(addonRows[0].qty, 2);
  assert.equal(addonRows[1].showQty, false);

  const partRows = model.sections[3].rows;
  assert.equal(partRows[0].showQty, true);
  assert.equal(partRows[0].qty, 3);
  assert.equal(partRows[0].imageUrl, "data:image/png;base64,AAAA");
  // image_url(DB 컬럼)도 받아준다
  assert.equal(partRows[1].imageUrl, "https://example.com/heart.png");
  assert.equal(partRows[0].initial, "크스");

  // 0원 할인은 빼고, 부분합 81,000 - 10,000 = 71,000
  assert.equal(model.discounts.length, 1);
  assert.equal(model.discountTotal, 10000);
  assert.equal(model.subtotal, 81000);
  assert.equal(model.total, 71000);
  assert.equal(model.totalText, "71,000");
  assert.equal(model.isEmpty, false);
  assert.equal(model.fileName, "room9-receipt-20261128.png");
  assert.equal(model.code, "R9-20261128-0010");
}

// 6) 할인만 있고 합계를 안 넘기면 자동 계산 + 0원 아래로는 안 내려간다
{
  const model = buildReceiptModel({
    base: { name: "젤네일", price: 30000 },
    discounts: [{ label: "이달아가격할인", amount: 10000 }],
  });
  assert.equal(model.subtotal, 30000);
  assert.equal(model.discountTotal, 10000);
  assert.equal(model.total, 20000);

  const over = buildReceiptModel({
    base: { name: "젤네일", price: 10000 },
    discounts: [{ label: "이달아가격할인", amount: 30000 }],
  });
  assert.equal(over.total, 0);
}

// 7) 아무것도 안 고른 견적은 비어 있다
{
  const model = buildReceiptModel({});
  assert.equal(model.isEmpty, true);
  assert.deepEqual(model.sections, []);
  assert.equal(model.total, 0);
  assert.equal(model.totalText, "0");
}

// 8) 파츠만 고른 견적도 영수증이 된다
{
  const model = buildReceiptModel({
    parts: [{ name: "문스타", qty: 2, amount: 6000 }],
  });
  assert.equal(model.isEmpty, false);
  assert.deepEqual(model.sections.map((s) => s.key), ["parts"]);
  assert.equal(model.total, 6000);
}

// 9) 소수점 할인(10% 등)은 원 단위로 반올림된다
{
  const model = buildReceiptModel({
    base: { name: "젤네일", price: 35000 },
    discounts: [{ label: "VIP 10%", amount: 3500.4 }],
  });
  assert.equal(model.discountTotal, 3500);
  assert.equal(model.total, 31500);
}

// 10) 자유 쿠폰(직접 지은 이름)도 영수증에 이름과 금액이 그대로 찍힌다
{
  const model = buildReceiptModel({
    base: { name: "젤네일", price: 30000 },
    discounts: [{ label: "뒷자리 할인", amount: 230 }],
  });
  assert.deepEqual(model.discounts, [{ label: "뒷자리 할인", amount: 230 }]);
  assert.equal(model.discountTotal, 230);
  assert.equal(model.total, 29770);

  // 이름을 비우고 발급해도 ‘할인 쿠폰’으로 남는다
  const noName = buildReceiptModel({
    base: { name: "젤네일", price: 30000 },
    discounts: [{ label: "  ", amount: 5000 }],
  });
  assert.equal(noName.discounts[0].label, "할인");
  assert.equal(noName.total, 25000);
}

console.log("receipt.test.mjs 통과");