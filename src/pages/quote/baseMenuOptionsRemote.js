// 기본메뉴 세부 옵션을 계정(Supabase user metadata)에 올려 폰·웹이 같은 목록을 쓰게 한다.
//
// 배경: 옵션은 원래 이 브라우저의 localStorage에만 있어서,
//       다른 기기(예: 폰과 PC)나 저장소가 지워진 브라우저에서는 세부 옵션이 하나도 뜨지 않았다.
//       DB 스키마는 건드리지 않고, 이미 로그인에 딸린 user_metadata를 저장 칸으로 쓴다.
//       localStorage는 계속 1차 저장소(오프라인·즉시 읽기)로 남는다.

import { supabase } from "../../lib/supabase";
import {
  BASE_MENU_OPTIONS_META_KEY,
  mergeOptionStores,
  readOptionsStore,
  replaceOptionsStore,
} from "./baseMenuOptions";

async function currentUser() {
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.user ?? null;
  } catch {
    return null;
  }
}

// 지금 이 브라우저의 옵션 목록을 계정에 올린다.
export async function pushBaseMenuOptions() {
  const user = await currentUser();
  if (!user) return false;
  const store = readOptionsStore();
  try {
    const { error } = await supabase.auth.updateUser({
      data: { [BASE_MENU_OPTIONS_META_KEY]: store },
    });
    return !error;
  } catch {
    return false;
  }
}

// 앱을 열 때 한 번: 계정에 올라온 옵션을 이 브라우저로 가져오고,
// 계정에 없으면 지금 브라우저의 것을 올린다.
// changed=true면 화면을 다시 그려야 한다(세부 옵션이 새로 생겼다는 뜻).
export async function syncBaseMenuOptions() {
  const user = await currentUser();
  if (!user) return { synced: false, changed: false };

  const remote = user.user_metadata?.[BASE_MENU_OPTIONS_META_KEY];
  const local = readOptionsStore();

  if (remote && typeof remote === "object" && !Array.isArray(remote)) {
    const merged = mergeOptionStores(local, remote);
    const changed = JSON.stringify(merged) !== JSON.stringify(local);
    if (changed) replaceOptionsStore(merged);
    // 이 기기에서만 만든 옵션이 있으면 계정 쪽에도 합쳐 둔다.
    if (JSON.stringify(merged) !== JSON.stringify(remote)) await pushBaseMenuOptions();
    return { synced: true, changed };
  }

  const hasLocal = Object.keys(local).length > 0;
  if (hasLocal) await pushBaseMenuOptions();
  return { synced: true, changed: false, pushed: hasLocal };
}
