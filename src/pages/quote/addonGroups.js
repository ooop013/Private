// 추가메뉴(addon_menus) 안에서 ‘보강·케어’ 성격의 항목을 따로 골라낸다.
// DB 컬럼을 늘리지 않고 이름으로 분류하므로, 같은 테이블을 그대로 쓰면서
// 견적 화면에서는 ‘추가메뉴’와 ‘추가 옵션’ 두 패널로 나뉜다.

const CARE_KEYWORDS = ["하드젤", "리페어", "오버레이", "랩핑", "보수", "딥케어", "내성", "각질", "케어"];

export function isCareAddon(name) {
  const n = String(name ?? "");
  return CARE_KEYWORDS.some((k) => n.includes(k));
}

export function splitAddons(list) {
  const addon = [];
  const care = [];
  for (const item of list ?? []) {
    (isCareAddon(item.name) ? care : addon).push(item);
  }
  return { addon, care };
}
