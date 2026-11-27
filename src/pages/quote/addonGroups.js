// 추가메뉴(addon_menus) 안에서 ‘보강·케어’ 성격의 항목을 따로 골라낸다.
// DB 컬럼을 늘리지 않고 분류하므로, 같은 테이블을 그대로 쓰면서
// 견적 화면에서는 ‘추가메뉴’와 ‘추가 옵션’ 두 패널로 나뉜다.
//
// 분류 기준은 세 단계다.
//   1) 관리 화면의 두 표 중 어느 표에서 추가(또는 이동)했는지 —
//      이 브라우저의 localStorage `room9_addon_group_v1`에 { [id]: "addon" | "care" }로 남긴다.
//   2) id를 받지 못한 경우(insert 응답이 비었거나 조회가 막힌 경우)를 위해
//      같은 이름을 `room9_addon_group_name_v1`에 { [name]: "addon" | "care" }로도 남긴다.
//   3) 저장된 값이 없는 기존 항목만 이름 키워드로 판별한다(예전에 등록된 항목 호환).

const CARE_KEYWORDS = ["하드젤", "리페어", "오버레이", "랩핑", "보수", "딥케어", "내성", "각질", "케어"];

export const ADDON_GROUP_KEY = "room9_addon_group_v1";
export const ADDON_GROUP_NAME_KEY = "room9_addon_group_name_v1";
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

let nameCache = null;

export function readAddonGroupNames() {
  if (nameCache) return nameCache;
  try {
    const raw = localStorage.getItem(ADDON_GROUP_NAME_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    nameCache = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    nameCache = {};
  }
  return nameCache;
}

export function writeAddonGroupNames(map) {
  nameCache = map;
  try {
    localStorage.setItem(ADDON_GROUP_NAME_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

// 항목이 어느 표에 속하는지 저장한다. group은 "addon" 또는 "care".
// name을 같이 주면 이름 저장값도 함께 정리해, 나중에 id로 다시 찾을 때 어긋나지 않는다.
export function setAddonGroup(id, group, name) {
  if (id == null || !ADDON_GROUPS.includes(group)) return false;
  const map = { ...readAddonGroups(), [String(id)]: group };
  const ok = writeAddonGroups(map);
  if (ok && name != null) clearAddonGroupByName(name);
  return ok;
}

// id를 받지 못했을 때를 위한 이름 기준 저장.
export function setAddonGroupByName(name, group) {
  const key = String(name ?? "").trim();
  if (!key || !ADDON_GROUPS.includes(group)) return false;
  const map = { ...readAddonGroupNames(), [key]: group };
  return writeAddonGroupNames(map);
}

// 삭제된 항목이 저장소에 남지 않게 정리한다.
export function clearAddonGroup(id, name) {
  let ok = true;
  if (id != null && String(id) in readAddonGroups()) {
    const next = { ...readAddonGroups() };
    delete next[String(id)];
    ok = writeAddonGroups(next);
  }
  if (name != null) ok = clearAddonGroupByName(name) && ok;
  return ok;
}

export function clearAddonGroupByName(name) {
  const key = String(name ?? "").trim();
  if (!key || !(key in readAddonGroupNames())) return true;
  const next = { ...readAddonGroupNames() };
  delete next[key];
  return writeAddonGroupNames(next);
}

export function savedAddonGroup(row) {
  if (row == null || typeof row !== "object") return null;
  const byId = readAddonGroups()[String(row.id)];
  if (ADDON_GROUPS.includes(byId)) return byId;
  const name = String(row.name ?? "").trim();
  if (!name) return null;
  const byName = readAddonGroupNames()[name];
  return ADDON_GROUPS.includes(byName) ? byName : null;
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
