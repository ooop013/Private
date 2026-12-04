// 견적 설정을 계정(user_metadata)에 올릴 때 쓰는 압축 포장.
//
// 왜 필요한가: Supabase는 user_metadata를 로그인 토큰(JWT)에 넣는다.
// 견적 설정(파츠 대분류·표시 순서·세부 옵션)이 커지면서 토큰이 17KB를 넘었고,
// Storage(사진 업로드) 쪽 게이트웨이는 큰 헤더를 400으로 막는다.
// → 사진 업로드가 통째로 실패했다. 설정 값은 그대로 두고 압축해서 올린다.
//
// 올리는 모양:
//   { v: 2, at, z: "<압축한 JSON(base64)>" }
// 예전 모양({ v: 1, at, keys })도 그대로 읽는다.

import LZString from "lz-string";

export function packPrefsPayload(payload) {
  const raw = JSON.stringify(payload);
  return {
    v: 2,
    at: Number(payload?.at) || Date.now(),
    z: LZString.compressToBase64(raw),
  };
}

export function unpackPrefsPayload(value) {
  if (!value || typeof value !== "object") return null;
  if (typeof value.z === "string" && value.z) {
    try {
      const raw = LZString.decompressFromBase64(value.z);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }
  // 예전(압축 전) 모양
  return value.keys ? value : null;
}
