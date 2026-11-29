// 파츠 박스별 견적 표시 ON/OFF.
//
// 가격표 관리 > 파츠 카드 오른쪽 위의 ON/OFF 버튼으로 끄고 켠다.
// 끈 파츠는 지우지 않고 관리 화면 목록에 흐리게 남아 언제든 다시 켤 수 있고,
// 견적 만들기 화면의 검색·대분류/중분류 목록에서만 숨는다(이미 담아 둔 파츠는 그대로 둔다).
//
// DB 스키마는 건드리지 않는다. 이 브라우저의 localStorage에
//   `room9_part_visibility_v1` = { [parts.id]: false }
// 로 ‘꺼 둔 파츠만’ 남기고, 견적 기기 설정(quotePrefs)과 함께 계정에도 올린다.
// 저장값이 없는 파츠는 ON(기본값)이라, 새로 등록한 파츠도 그대로 보인다.
//
// 이 파일은 supabase를 모르는 순수 저장소 계층이라 Node 단위 테스트에서도 그대로 쓴다.

import { readPref, writePref } from "./quotePrefs.js";

// 계정 동기화 대상 이름(quotePrefs.js의 PREF_KEYS와 같은 이름이어야 한다)
export const PART_VISIBILITY_PREF = "partVisibility";

// 꺼 둔 파츠만 담아 돌려준다. { [id]: false }
export function readPartVisibility() {
  const saved = readPref(PART_VISIBILITY_PREF);
  const off = {};
  if (!saved) return off;
  for (const [id, value] of Object.entries(saved)) {
    if (value === false) off[String(id)] = false;
  }
  return off;
}

function writePartVisibility(map) {
  const off = {};
  for (const [id, value] of Object.entries(map ?? {})) {
    if (value === false) off[String(id)] = false;
  }
  // 모두 켜면 빈 값({})을 저장한다. 그래야 다른 기기에도 ‘다 켰다’가 올라간다.
  return writePref(PART_VISIBILITY_PREF, off);
}

// 저장된 값이 없으면 ON. 끈 파츠만 false로 남는다.
export function isPartOn(id, off = readPartVisibility()) {
  if (id == null) return true;
  return off?.[String(id)] !== false;
}

export function setPartOn(id, on) {
  if (id == null) return false;
  const key = String(id);
  const off = readPartVisibility();
  if (on) {
    if (!(key in off)) return true; // 이미 켜져 있다
    delete off[key];
  } else {
    if (off[key] === false) return true; // 이미 꺼져 있다
    off[key] = false;
  }
  return writePartVisibility(off);
}

export function togglePartOn(id) {
  return setPartOn(id, !isPartOn(id));
}

// 파츠를 지울 때 그 파츠의 OFF 표시도 함께 없앤다.
export function forgetPartVisibility(id) {
  if (id == null) return false;
  const key = String(id);
  const off = readPartVisibility();
  if (!(key in off)) return true;
  delete off[key];
  return writePartVisibility(off);
}

// 견적 만들기 화면에 보일 파츠만 남긴다(순서는 들어온 그대로 지킨다).
export function visibleParts(parts, off = readPartVisibility()) {
  return (parts ?? []).filter((p) => isPartOn(p?.id, off));
}

export function countOffParts(parts, off = readPartVisibility()) {
  return (parts ?? []).filter((p) => !isPartOn(p?.id, off)).length;
}
