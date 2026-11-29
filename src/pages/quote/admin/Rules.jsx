import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { onEnter } from "../../../lib/utils";
import { useQuotePrefsSync } from "../useQuotePrefsSync";
import { flushQuotePrefs } from "../quotePrefsRemote";
import {
  DEFAULT_GRADE_LABELS,
  addRuleGrade,
  fillDefaultGrades,
  forgetRuleGrades,
  getRuleGrades,
  moveRuleGrade,
  readRuleGrades,
  removeRuleGrade,
  updateRuleGrade,
} from "../ruleGrades";

// 등급 설정을 바꾼 직후 계정에도 바로 올린다(디바운스 500ms를 기다리다 화면을 떠나도 빠지지 않게).
function pushPrefsNow() {
  flushQuotePrefs().catch(() => {});
}

export default function Rules({ user }) {
  const [rules, setRules] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [newRuleName, setNewRuleName] = useState("");
  const [newTier, setNewTier] = useState({}); // { [ruleId]: { qty, price } }
  // 규칙별 등급(베이직·스탠다드·프리미엄 …)은 DB가 아니라 견적 기기 설정에 담는다.
  const prefsVersion = useQuotePrefsSync();
  const [gradeMap, setGradeMap] = useState(readRuleGrades);
  const [newGrade, setNewGrade] = useState({}); // { [ruleId]: { label, price, memo } }

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from("price_rules").select("*").order("created_at"),
      supabase.from("price_rule_tiers").select("*").order("qty"),
    ]);
    setRules(r.data ?? []);
    setTiers(t.data ?? []);
  }, []);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // 계정에서 받은 등급 설정을 화면에도 반영한다(폰에서 여는 경우 등).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGradeMap(readRuleGrades());
  }, [prefsVersion]);

  async function addRule() {
    const name = newRuleName.trim();
    if (!name) return;
    const { error } = await supabase.from("price_rules").insert({ user_id: user.id, name });
    if (error) return alert("추가 실패: " + error.message);
    setNewRuleName("");
    load();
  }
  async function renameRule(r) {
    const name = prompt("규칙 이름 수정", r.name)?.trim();
    if (!name || name === r.name) return;
    await supabase.from("price_rules").update({ name }).eq("id", r.id);
    load();
  }
  async function removeRule(r) {
    if (!confirm(`'${r.name}' 규칙을 삭제할까요?\n연결된 수량-금액 티어와 등급 설정도 함께 삭제되고, 이 규칙을 쓰던 파츠는 규칙 미지정 상태가 됩니다.`)) return;
    await supabase.from("price_rules").delete().eq("id", r.id);
    // 규칙이 사라지면 그 규칙의 등급 설정도 계정에서 함께 지운다.
    setGradeMap(forgetRuleGrades(r.id));
    pushPrefsNow();
    load();
  }

  async function addTier(ruleId) {
    const t = newTier[ruleId] ?? {};
    if (!t.qty || !t.price) return alert("수량과 금액을 입력하세요.");
    const { error } = await supabase.from("price_rule_tiers").insert({
      user_id: user.id, rule_id: ruleId, qty: Number(t.qty), price: Number(t.price),
    });
    if (error) return alert("이미 등록된 수량이거나 저장에 실패했습니다: " + error.message);
    setNewTier((s) => ({ ...s, [ruleId]: { qty: "", price: "" } }));
    load();
  }
  async function updateTierPrice(t, value) {
    const price = Number(value);
    if (Number.isNaN(price) || price === Number(t.price)) return;
    await supabase.from("price_rule_tiers").update({ price }).eq("id", t.id);
    load();
  }
  async function removeTier(t) {
    if (!confirm(`${t.qty}개 티어를 삭제할까요?`)) return;
    await supabase.from("price_rule_tiers").delete().eq("id", t.id);
    load();
  }

  // ── 등급 설정 ─────────────────────────────────────────────
  // 저장은 견적 기기 설정(quotePrefs)에 한다. 입력 중에는 이 기기에 바로 저장되고,
  // 칸을 벗어나거나 줄을 추가·삭제하면 계정에도 바로 올린다.
  function editGrade(ruleId, grade, patch) {
    setGradeMap(updateRuleGrade(ruleId, grade.id, patch));
  }

  function addGrade(ruleId) {
    const draft = newGrade[ruleId] ?? { label: "", price: "", memo: "" };
    const label = String(draft.label ?? "").trim();
    if (!label) return alert("등급명을 입력하세요. (예: 베이직)");
    setGradeMap(addRuleGrade(ruleId, { label, price: draft.price, memo: draft.memo }));
    setNewGrade((s) => ({ ...s, [ruleId]: { label: "", price: "", memo: "" } }));
    pushPrefsNow();
  }

  function removeGrade(ruleId, grade) {
    if (!confirm(`'${grade.label || "이름 없는"}' 등급을 삭제할까요?`)) return;
    setGradeMap(removeRuleGrade(ruleId, grade.id));
    pushPrefsNow();
  }

  function moveGrade(ruleId, grade, delta) {
    setGradeMap(moveRuleGrade(ruleId, grade.id, delta));
    pushPrefsNow();
  }

  function fillThree(ruleId) {
    setGradeMap(fillDefaultGrades(ruleId));
    pushPrefsNow();
  }

  return (
    <div>
      <div className="page-head">
        <h1 className="page-title">가격규칙 관리</h1>
        <div className="spacer" />
        <div className="filters">
          <input className="input" placeholder="새 규칙 이름 (예: 대형파츠)"
            value={newRuleName}
            onChange={(e) => setNewRuleName(e.target.value)}
            onKeyDown={(e) => onEnter(e, addRule)} />
          <button className="btn primary" onClick={addRule}>규칙 추가</button>
        </div>
      </div>

      {rules.length === 0 && (
        <div className="panel"><span className="chip-empty">등록된 가격규칙이 없습니다. 위에서 추가하세요.</span></div>
      )}

      {rules.map((r) => {
        const ruleTiers = tiers.filter((t) => t.rule_id === r.id);
        const nt = newTier[r.id] ?? { qty: "", price: "" };
        const grades = getRuleGrades(r.id, gradeMap);
        const ng = newGrade[r.id] ?? { label: "", price: "", memo: "" };
        const blankLabel = grades.some((g) => !g.label);
        return (
          <div className="panel" key={r.id}>
            <div className="panel-head">
              <h3>
                {r.name}
                {grades.length > 0 && (
                  <span className="muted" style={{ fontWeight: 400, fontSize: 11.5 }}> · 등급 {grades.length}개</span>
                )}
              </h3>
              <div>
                <button className="btn sm" onClick={() => renameRule(r)}>이름수정</button>{" "}
                <button className="btn sm danger" onClick={() => removeRule(r)}>삭제</button>
              </div>
            </div>
            <table className="table stack">
              <thead>
                <tr><th>수량</th><th className="r">금액</th><th></th></tr>
              </thead>
              <tbody>
                {ruleTiers.length === 0 && (
                  <tr><td colSpan={3} className="empty">등록된 티어가 없습니다.</td></tr>
                )}
                {ruleTiers.map((t) => (
                  <tr key={t.id}>
                    <td className="cell-name">{t.qty}개</td>
                    <td className="r cell-amount">
                      <input
                        key={t.price}
                        className="input sm r"
                        type="number"
                        defaultValue={t.price}
                        onBlur={(e) => updateTierPrice(t, e.target.value)}
                        onKeyDown={(e) => onEnter(e, () => e.currentTarget.blur())}
                      />
                    </td>
                    <td className="r cell-actions"><button className="btn sm danger" onClick={() => removeTier(t)}>삭제</button></td>
                  </tr>
                ))}
                <tr>
                  <td className="cell-name">
                    <input className="input sm" type="number" placeholder="수량"
                      value={nt.qty}
                      onChange={(e) => setNewTier((s) => ({ ...s, [r.id]: { ...nt, qty: e.target.value } }))} />
                  </td>
                  <td className="r">
                    <input className="input sm r" type="number" placeholder="금액"
                      value={nt.price}
                      onChange={(e) => setNewTier((s) => ({ ...s, [r.id]: { ...nt, price: e.target.value } }))} />
                  </td>
                  <td className="r cell-actions"><button className="btn sm" onClick={() => addTier(r.id)}>추가</button></td>
                </tr>
              </tbody>
            </table>

            <div className="rule-grades">
              <div className="subhead" style={{ marginTop: 14 }}>
                등급 단가 · 옵션
                <span className="muted" style={{ fontWeight: 400 }}>
                  {" "}견적 만들기에서 손님이 등급별로 수량을 담아요. 메모는 손님 화면에만 보이고
                  영수증·복사 문구에는 ‘파츠명 (등급명)’만 나가요.
                </span>
              </div>

              {grades.length === 0 ? (
                <div className="hint">
                  등급을 쓰지 않는 규칙이면 그대로 두세요. 아래에서 등급을 더하면 이 규칙을 쓰는 파츠가
                  등급 선택형으로 바뀝니다. (파츠 탭에서 이 규칙을 골라 두어야 해요)
                </div>
              ) : (
                <table className="table stack grade-table">
                  <thead>
                    <tr>
                      <th>등급명</th>
                      <th className="r">금액</th>
                      <th>손님 안내 메모</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {grades.map((g, i) => (
                      <tr key={g.id}>
                        <td className="cell-name">
                          <input className="input sm" type="text" placeholder="등급명 (예: 베이직)"
                            value={g.label}
                            maxLength={20}
                            onChange={(e) => editGrade(r.id, g, { label: e.target.value })}
                            onBlur={pushPrefsNow} />
                        </td>
                        <td className="r cell-amount">
                          <input className="input sm r" type="number" inputMode="numeric" placeholder="금액"
                            value={g.price || ""}
                            onChange={(e) => editGrade(r.id, g, { price: e.target.value })}
                            onBlur={pushPrefsNow} />
                        </td>
                        <td className="cell-memo">
                          <input className="input sm" type="text" placeholder="예: 단순하게 표현"
                            value={g.memo}
                            maxLength={40}
                            onChange={(e) => editGrade(r.id, g, { memo: e.target.value })}
                            onBlur={pushPrefsNow} />
                        </td>
                        <td className="r cell-actions">
                          <button className="btn sm" onClick={() => moveGrade(r.id, g, -1)}
                            disabled={i === 0} aria-label={`${g.label || "등급"} 위로`}>▲</button>{" "}
                          <button className="btn sm" onClick={() => moveGrade(r.id, g, 1)}
                            disabled={i === grades.length - 1} aria-label={`${g.label || "등급"} 아래로`}>▼</button>{" "}
                          <button className="btn sm danger" onClick={() => removeGrade(r.id, g)}>삭제</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {blankLabel && (
                <div className="hint" style={{ color: "var(--danger)" }}>
                  등급명이 빈 줄은 견적에 나오지 않아요. 이름을 적거나 삭제해 주세요.
                </div>
              )}

              <div className="grade-add">
                <input className="input sm" type="text" placeholder="등급명"
                  value={ng.label}
                  maxLength={20}
                  onChange={(e) => setNewGrade((s) => ({ ...s, [r.id]: { ...ng, label: e.target.value } }))}
                  onKeyDown={(e) => onEnter(e, () => addGrade(r.id))} />
                <input className="input sm r" type="number" inputMode="numeric" placeholder="금액"
                  value={ng.price}
                  onChange={(e) => setNewGrade((s) => ({ ...s, [r.id]: { ...ng, price: e.target.value } }))}
                  onKeyDown={(e) => onEnter(e, () => addGrade(r.id))} />
                <input className="input sm grow" type="text" placeholder="손님 안내 메모 (선택)"
                  value={ng.memo}
                  maxLength={40}
                  onChange={(e) => setNewGrade((s) => ({ ...s, [r.id]: { ...ng, memo: e.target.value } }))}
                  onKeyDown={(e) => onEnter(e, () => addGrade(r.id))} />
                <button className="btn sm" onClick={() => addGrade(r.id)}>등급 추가</button>
                {grades.length === 0 && (
                  <button className="btn sm" onClick={() => fillThree(r.id)}>
                    {DEFAULT_GRADE_LABELS.join(" · ")} 3종 추가
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
