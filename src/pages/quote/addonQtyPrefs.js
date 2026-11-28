// 추가메뉴·추가 옵션의 수량 스테퍼(− 1 +) 표시 설정.
//
// DB 스키마를 바꾸지 않는 원칙이라 이 브라우저의 localStorage에
// { [addon_menus.id]: true|false } 형태로 저장한다.
// 저장된 값이 없으면 이름에 1손·1개·개당이 들어간 항목만 수량 ON으로 본다.

import { markPrefsChanged } from "./quotePrefs.js";

export const ADDON_QTY_KEY = "room9_addon_qty_enabled_v1";

const QTY_NAME_PATTERN = /(1손|1개|개당)/;

export function defaultAddonQtyEnabled(name) {
  return QTY_NAME_PATTERN.test(String(name ?? ""));
}

export function readAddonQtyPrefs() {
  try {
    const raw = localStorage.getItem(ADDON_QTY_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeAddonQtyPrefs(prefs) {
  try {
    localStorage.setItem(ADDON_QTY_KEY, JSON.stringify(prefs));
    markPrefsChanged("addonQtyPrefs");
    return true;
  } catch {
    return false;
  }
}

// 저장된 설정이 있으면 그 값을, 없으면 이름 기준 기본값을 쓴다.
export function isAddonQtyEnabled(id, name, prefs = readAddonQtyPrefs()) {
  const saved = prefs[String(id)];
  return typeof saved === "boolean" ? saved : defaultAddonQtyEnabled(name);
}

export function setAddonQtyEnabled(id, enabled) {
  const prefs = readAddonQtyPrefs();
  prefs[String(id)] = Boolean(enabled);
  return writeAddonQtyPrefs(prefs);
}
