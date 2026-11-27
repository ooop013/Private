// Room9(룸나인) 실제 메뉴판 — 2026-11-27 원장 확정본.
// 블로그 `✶RoOm9 PRICE GUIDE✶` + 네이버 예약(bizes/1440489) 기준이며,
// 원장이 "네이버 예약이 다 맞아"라고 확인한 금액을 쓴다.
// 이 파일은 값만 들고 있고, 실제 DB 반영은 PriceAdmin의 ‘Room9 기본 가격표 불러오기’가 한다.

const unit = (price) => ({
  name: `${price.toLocaleString("ko-KR")}원 단위`,
  tiers: [{ qty: 1, price }],
});

export const ROOM9_UNIT_PRICES = [1000, 2000, 3000, 3500, 4000, 5000, 6000, 7000, 8000, 10000, 11000, 15000, 17000, 20000];

export const ROOM9_PRESET = {
  baseMenus: [
    // 손 기본 / 전체 아트
    { name: "손케어+영양", price: 20000 },
    { name: "원컬러(시럽·솔리드)", price: 40000 },
    { name: "글리터", price: 50000 },
    { name: "자석젤", price: 60000 },
    { name: "씬프렌치 전체", price: 60000 },
    { name: "그라데이션 전체", price: 65000 },
    { name: "치크 전체", price: 65000 },
    { name: "파우더 전체", price: 70000 },
    { name: "조각필름 전체", price: 75000 },
    { name: "마블 전체", price: 75000 },
    { name: "베이직 프렌치 전체", price: 80000 },
    { name: "MIX DUO 전체", price: 80000 },
    { name: "우루우루 전체", price: 130000 },
    // 발 / 연장 / 세트 / 제거
    { name: "발케어+영양", price: 20000 },
    { name: "페디 원컬러", price: 47000 },
    { name: "페디 자석젤", price: 67000 },
    { name: "키즈네일", price: 30000 },
    { name: "연장 10손", price: 77000 },
    { name: "연장리페어+원컬러", price: 70000 },
    { name: "전체연장+원컬러", price: 105000 },
    { name: "연장+자석젤", price: 120000 },
    { name: "네일+페디 원컬러", price: 82000 },
    { name: "손발 자석", price: 112000 },
    // 아트
    { name: "내추럴 무제한아트", price: 99000 },
    { name: "내추럴 프리미엄아트", price: 119000 },
    { name: "연장 무제한아트", price: 149000 },
    { name: "연장 프리미엄아트", price: 169000 },
    // 제거
    { name: "자샵 제거+케어", price: 30000 },
    { name: "타샵 제거+케어", price: 40000 },
    { name: "자샵 제거만", price: 12000 },
    { name: "타샵 제거만", price: 22000 },
  ],

  addonMenus: [
    { name: "타샵 제거(시술 시)", price: 8000 },
    { name: "타샵 제거(6만↑ 아트 할인)", price: 5000 },
    { name: "제거 시 파츠·연장 추가(1개)", price: 1000 },
    { name: "자샵 연장 제거(제거만 시)", price: 10000 },
    { name: "연장 1손", price: 10000 },
    { name: "리페어 1손", price: 3500 },
    { name: "하드젤", price: 6000 },
    { name: "추가 오버레이", price: 5000 },
    { name: "랩핑", price: 5000 },
    { name: "길이보수+탑젤", price: 12000 },
    { name: "페디 딥케어/내성/각질", price: 6000 },
    { name: "롱네일 기장추가(2.5~3cm↑)", price: 20000 },
    { name: "야간시술(20시 이후)", price: 17000 },
  ],

  rules: [
    ...ROOM9_UNIT_PRICES.map(unit),
    // 묶음 할인 규칙
    { name: "스탬핑", tiers: [{ qty: 1, price: 4000 }, { qty: 4, price: 15000 }] },
    { name: "크롬", tiers: [{ qty: 1, price: 7000 }, { qty: 2, price: 12000 }, { qty: 4, price: 20000 }] },
  ],

  parts: [
    // 파츠
    { name: "스티커 S", rule: "1,000원 단위" },
    { name: "스티커 M", rule: "2,000원 단위" },
    { name: "스톤·진주 S", rule: "1,000원 단위" },
    { name: "스톤·진주 M", rule: "2,000원 단위" },
    { name: "스톤·진주 L", rule: "3,000원 단위" },
    { name: "스톤 풀", rule: "10,000원 단위" },
    { name: "스와 S", rule: "3,000원 단위" },
    { name: "스와 M", rule: "5,000원 단위" },
    { name: "스와 L", rule: "8,000원 단위" },
    { name: "스와 풀", rule: "17,000원 단위" },
    { name: "메탈참 S", rule: "4,000원 단위" },
    { name: "메탈참 M", rule: "7,000원 단위" },
    { name: "메탈참 L", rule: "11,000원 단위" },
    { name: "리본 파츠 S", rule: "1,000원 단위" },
    { name: "리본 파츠 M", rule: "4,000원 단위" },
    { name: "리본 파츠 L", rule: "7,000원 단위" },
    { name: "캐릭터 파츠 S", rule: "4,000원 단위" },
    { name: "캐릭터 파츠 M", rule: "7,000원 단위" },
    { name: "스탬핑", rule: "스탬핑" },
    { name: "크롬", rule: "크롬" },
    // 개당 텍스처 / 드로잉 (1손)
    { name: "씬프렌치 1손", rule: "2,000원 단위" },
    { name: "그라/치크 1손", rule: "3,000원 단위" },
    { name: "파우더 1손", rule: "3,500원 단위" },
    { name: "베이직프렌치/필름 1손", rule: "4,000원 단위" },
    { name: "우루우루 1손", rule: "11,000원 단위" },
    { name: "마블/체크 B", rule: "4,000원 단위" },
    { name: "마블/체크 S", rule: "5,000원 단위" },
    { name: "마블/체크 P", rule: "6,000원 단위" },
    { name: "호피 S", rule: "4,000원 단위" },
    { name: "호피 P", rule: "6,000원 단위" },
    { name: "트위드 S", rule: "5,000원 단위" },
    { name: "트위드 P", rule: "7,000원 단위" },
    { name: "잉크 S", rule: "2,000원 단위" },
    { name: "잉크 P", rule: "3,000원 단위" },
    { name: "엠보 B", rule: "2,000원 단위" },
    { name: "엠보 S", rule: "4,000원 단위" },
    { name: "엠보 P", rule: "10,000원 단위" },
    { name: "캐릭터 엠보", rule: "20,000원 단위" },
    { name: "도트", rule: "3,000원 단위" },
    { name: "플라워/하트 S", rule: "4,000원 단위" },
    { name: "플라워/하트 P", rule: "6,000원 단위" },
    { name: "리본 드로잉 S", rule: "4,000원 단위" },
    { name: "리본 드로잉 P", rule: "5,000원 단위" },
    { name: "별 S", rule: "4,000원 단위" },
    { name: "별 P", rule: "7,000원 단위" },
    { name: "라인", rule: "5,000원 단위" },
    { name: "캐릭터/레터링 B", rule: "6,000원 단위" },
    { name: "캐릭터/레터링 S", rule: "8,000원 단위" },
    { name: "캐릭터/레터링 P", rule: "10,000원 단위" },
    { name: "<3 sst", rule: "15,000원 단위" },
  ],

  discounts: [
    { label: "첫방문/이벤트 10%", percent: 10 },
    { label: "회원 5%", percent: 5 },
  ],
};

export const ROOM9_PRESET_COUNT = {
  base: ROOM9_PRESET.baseMenus.length,
  addon: ROOM9_PRESET.addonMenus.length,
  rules: ROOM9_PRESET.rules.length,
  parts: ROOM9_PRESET.parts.length,
  discounts: ROOM9_PRESET.discounts.length,
};
