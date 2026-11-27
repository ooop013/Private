// 추가메뉴(addon_menus) 안에서 ‘보강·케어’ 성격의 항목을 따로 골라낸다.
// DB 컬럼을 늘리지 않고 분류하므로, 같은 테이블을 그대로 쓰면서
// 견적 화면에서는 ‘추가메뉴’와 ‘추가 옵션’ 두 패널로 나뉜다.
//
// 분류 기준은 두 단계다.
//   1) 관리 화면의 두 표 중 어느 표에서 추가(또는 이동)했는지 —
//      이 브라우저의 localStorage `room9_addon_group_v1`에 { [id]: "addon" | "care" }로 남긴다.
//   2) 저장된 값이 없는 기존 항목만 이름 키워드로 판별한다(예전에 등록된 항목 호환).

const CARE_KEYWORDS = ["하드젤", "리페어", "오버레이", "랩핑", "보수", "딥케어", "내성", "각질", "케어"];

export const ADDON_GROUP_KEY = "room9_addon_group_v1";
export const ADDON_GROUPS = ["addon", "care"];

// 화면을 그릴 때마다 localStorage를 읽지 않도록 한 번 읽은 값을 들고 있는다.
// 저장할 때 캐시도 같이 고쳐서, 저장 직후 다시 그려도 바로 반영된다.
let groupCache = null;

export function readAddonGroups() {
  if (groupCache) return groupCache;
  try {
    const raw = localStorage.getItem(ADDON_GROUP_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    groupCache = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    groupCache = {};
  }
  return groupCache;
}

export function writeAddonGroups(map) {
  groupCache = map;
  try {
    localStorage.setItem(ADDON_GROUP_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

// 항목이 어느 표에 속하는지 저장한다. group은 "addon" 또는 "care".
export function setAddonGroup(id, group) {
  if (id == null || !ADDON_GROUPS.includes(group)) return false;
  const map = { ...readAddonGroups(), [String(id)]: group };
  return writeAddonGroups(map);
}

// 삭제된 항목이 저장소에 남지 않게 정리한다.
export function clearAddonGroup(id) {
  const map = readAddonGroups();
  if (id == null || !(String(id) in map)) return true;
  const next = { ...map };
  delete next[String(id)];
  return writeAddonGroups(next);
}

export function savedAddonGroup(row) {
  if (row == null || typeof row !== "object") return null;
  const saved = readAddonGroups()[String(row.id)];
  return ADDON_GROUPS.includes(saved) ? saved : null;
}

// row는 addon_menus 행({ id, name }) 또는 이름 문자열(예전 호출 방식)을 받는다.
export function isCareAddon(row) {
  const saved = savedAddonGroup(row);
  if (saved) return saved === "care";
  const name = row != null && typeof row === "object" ? row.name : row;
  const n = String(name ?? "");
  return CARE_KEYWORDS.some((k) => n.includes(k));
}

export function splitAddons(list) {
  const addon = [];
  const care = [];
  for (const item of list ?? []) {
    (isCareAddon(item) ? care : addon).push(item);
  }
  return { addon, care };
}
