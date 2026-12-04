import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
// Supabase 대시보드는 같은 키를 "anon public" / "publishable" 두 이름으로 부른다.
const key =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY;

// 환경변수가 없으면 흰 화면 대신 안내 화면을 보여준다.
export const supabaseReady = Boolean(url && key);

export const SUPABASE_URL = url;

export const supabase = createClient(
  supabaseReady ? url : "https://placeholder.supabase.co",
  supabaseReady ? key : "placeholder-anon-key"
);
