import { supabase } from "./supabase";

// 초대 명단(app_invites)은 앱에서 직접 읽지 않고 SECURITY DEFINER 함수로만 확인한다.
// 함수가 아직 만들어지지 않았거나 네트워크 오류면 잠그지 않는다(기존 로그인 보호).
export async function checkAccess() {
  const { data, error } = await supabase.rpc("app_invite_check");
  if (error) return { state: "open", reason: "unavailable", detail: error.message };

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return { state: "open", reason: "unavailable" };

  return {
    state: row.invited || row.setup ? "granted" : "denied",
    role: row.role ?? null,
    email: row.email ?? "",
    setup: Boolean(row.setup),
  };
}

export async function listInvites() {
  const { data, error } = await supabase.rpc("app_invite_list");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function addInvite(email, note) {
  const { error } = await supabase.rpc("app_invite_add", {
    p_email: email,
    p_note: note || null,
  });
  if (error) throw new Error(error.message);
}

export async function removeInvite(email) {
  const { error } = await supabase.rpc("app_invite_remove", { p_email: email });
  if (error) throw new Error(error.message);
}
