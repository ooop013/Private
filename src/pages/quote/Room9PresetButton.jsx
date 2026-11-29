import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { ROOM9_PRESET, ROOM9_PRESET_COUNT } from "./room9Preset";
import { setAddonGroupByName } from "./addonGroups";

// 이미 등록된 이름은 건너뛰고, 없는 항목만 채운다.
// 원장이 직접 고친 금액·이름은 그대로 두는 것이 목적이다.
async function applyRoom9Preset(user) {
  const [b, a, r, t, p, d] = await Promise.all([
    supabase.from("base_menus").select("id, name"),
    supabase.from("addon_menus").select("id, name"),
    supabase.from("price_rules").select("id, name"),
    supabase.from("price_rule_tiers").select("id, rule_id, qty"),
    supabase.from("parts").select("id, name"),
    supabase.from("discount_options").select("id, label"),
  ]);
  const firstError = [b, a, r, t, p, d].find((x) => x.error);
  if (firstError) throw new Error("기존 가격표를 읽지 못했습니다: " + firstError.error.message);

  const stats = { base: 0, addon: 0, rules: 0, tiers: 0, parts: 0, discounts: 0, skipped: 0 };

  const baseNames = new Set((b.data ?? []).map((x) => x.name));
  const addonNames = new Set((a.data ?? []).map((x) => x.name));
  const partNames = new Set((p.data ?? []).map((x) => x.name));
  const discountLabels = new Set((d.data ?? []).map((x) => x.label));
  const ruleIdByName = new Map((r.data ?? []).map((x) => [x.name, x.id]));
  const tiersByRule = new Map();
  for (const row of t.data ?? []) {
    if (!tiersByRule.has(row.rule_id)) tiersByRule.set(row.rule_id, new Set());
    tiersByRule.get(row.rule_id).add(Number(row.qty));
  }

  // 1) 기본메뉴
  const newBase = ROOM9_PRESET.baseMenus.filter((m) => !baseNames.has(m.name));
  stats.skipped += ROOM9_PRESET.baseMenus.length - newBase.length;
  if (newBase.length) {
    const { error } = await supabase.from("base_menus").insert(
      newBase.map((m) => ({ user_id: user.id, name: m.name, price: m.price }))
    );
    if (error) throw new Error("기본메뉴 저장 실패: " + error.message);
    stats.base = newBase.length;
  }

  // 2) 추가 옵션 (예전 ‘추가메뉴’ 칸은 없앴으므로, 새로 넣는 항목은 추가 옵션 칸에 나오게 저장한다)
  const newAddon = ROOM9_PRESET.addonMenus.filter((m) => !addonNames.has(m.name));
  stats.skipped += ROOM9_PRESET.addonMenus.length - newAddon.length;
  if (newAddon.length) {
    const { error } = await supabase.from("addon_menus").insert(
      newAddon.map((m) => ({ user_id: user.id, name: m.name, price: m.price }))
    );
    if (error) throw new Error("추가 옵션 저장 실패: " + error.message);
    // 견적 작성 화면의 ‘추가 옵션’ 칸에 그대로 뜨도록 분류를 저장한다.
    for (const m of newAddon) setAddonGroupByName(m.name, "care");
    stats.addon = newAddon.length;
  }

  // 3) 가격규칙 + 수량-금액 티어
  for (const rule of ROOM9_PRESET.rules) {
    let ruleId = ruleIdByName.get(rule.name);
    if (ruleId) {
      stats.skipped += 1;
    } else {
      const { data, error } = await supabase
        .from("price_rules")
        .insert({ user_id: user.id, name: rule.name })
        .select("id")
        .single();
      if (error) throw new Error(`'${rule.name}' 규칙 저장 실패: ` + error.message);
      ruleId = data.id;
      ruleIdByName.set(rule.name, ruleId);
      stats.rules += 1;
    }
    const have = tiersByRule.get(ruleId) ?? new Set();
    const newTiers = rule.tiers.filter((x) => !have.has(x.qty));
    if (newTiers.length) {
      const { error } = await supabase.from("price_rule_tiers").insert(
        newTiers.map((x) => ({ user_id: user.id, rule_id: ruleId, qty: x.qty, price: x.price }))
      );
      if (error) throw new Error(`'${rule.name}' 수량별 금액 저장 실패: ` + error.message);
      stats.tiers += newTiers.length;
      newTiers.forEach((x) => have.add(x.qty));
      tiersByRule.set(ruleId, have);
    }
  }

  // 4) 파츠 (규칙에 연결)
  const newParts = ROOM9_PRESET.parts.filter((x) => !partNames.has(x.name));
  stats.skipped += ROOM9_PRESET.parts.length - newParts.length;
  if (newParts.length) {
    const { error } = await supabase.from("parts").insert(
      newParts.map((x) => ({
        user_id: user.id,
        name: x.name,
        rule_id: ruleIdByName.get(x.rule) ?? null,
        image_url: null,
      }))
    );
    if (error) throw new Error("파츠 저장 실패: " + error.message);
    stats.parts = newParts.length;
  }

  // 5) 할인율
  const newDiscounts = ROOM9_PRESET.discounts.filter((x) => !discountLabels.has(x.label));
  stats.skipped += ROOM9_PRESET.discounts.length - newDiscounts.length;
  if (newDiscounts.length) {
    const { error } = await supabase.from("discount_options").insert(
      newDiscounts.map((x) => ({ user_id: user.id, label: x.label, percent: x.percent }))
    );
    if (error) throw new Error("할인율 저장 실패: " + error.message);
    stats.discounts = newDiscounts.length;
  }

  return stats;
}

export default function Room9PresetButton({ user, onDone }) {
  const [busy, setBusy] = useState(false);

  async function run() {
    const ok = confirm(
      `Room9 기본 가격표(${ROOM9_PRESET_COUNT.base}개 기본메뉴 · ${ROOM9_PRESET_COUNT.addon}개 추가 옵션 · ${ROOM9_PRESET_COUNT.rules}개 가격규칙 · ${ROOM9_PRESET_COUNT.parts}개 파츠 · ${ROOM9_PRESET_COUNT.discounts}개 할인율)를 불러올까요?\n\n` +
        "이미 같은 이름으로 등록된 항목과 금액은 건드리지 않고, 없는 항목만 채웁니다."
    );
    if (!ok) return;
    setBusy(true);
    try {
      const s = await applyRoom9Preset(user);
      alert(
        "Room9 기본 가격표를 채웠습니다.\n\n" +
          `기본메뉴 +${s.base} · 추가 옵션 +${s.addon} · 가격규칙 +${s.rules} · 수량별 금액 +${s.tiers} · 파츠 +${s.parts} · 할인율 +${s.discounts}\n` +
          `이미 있어서 건너뜀: ${s.skipped}건`
      );
      // 지금 열려 있는 관리 탭 목록도 새로 읽게 한다.
      onDone?.();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="btn primary" onClick={run} disabled={busy}>
      {busy ? "불러오는 중…" : "✦ Room9 기본 가격표 불러오기"}
    </button>
  );
}
