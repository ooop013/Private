// 등급형 가격규칙(베이직·스탠다드·프리미엄 …).
//
// 규칙 하나에 등급을 여러 개 붙이고, 등급마다 이름·금액·손님 안내 메모를 담는다.
//   예) ‘엠보’ 규칙 → 베이직 5,000원 ‘단순하게 표현’ / 스탠다드 8,000원 ‘정석대로’ / …
//
// 견적 만들기에서 그 규칙을 쓰는 파츠는 등급별로 수량을 따로 담는다(베이직 1개 + 프리미엄 1개).
// 등급 이름·금액·메모는 손님이 견적 화면에서 보고 고르지만,
// 영수증 이미지·카톡 복사 문구에는 ‘파츠명 (등급명)’만 나가고 메모는 넣지 않는다.
//
// DB 스키마는 건드리지 않는다. localStorage `room9_rule_grades_v1` =
//   { [price_rules.id]: [{ id, label, price, memo }, …] }
// 로 저장하고, 견적 기기 설정(quotePrefs)에 함께 담겨 계정에도 올라간다.
//
// 이 파일은 supabase를 모르는 순수 저장소·계산 계층이라 Node 단위 테스트에서 그대로 쓴다.

import { readPref, writePref } from "./quotePrefs.js";

// 계정 동기화 대상 이름(quotePrefs.js의 PREF_KEYS와 같은 이름이어야 한다)
export const RULE_GRADES_PREF = "ruleGrades";

// ‘베이직 · 스탠다드 · 프리미엄 3종 추가’ 빠른 채우기에 쓰는 기본 이름.
// 금액·메모는 비워 두고, 원장이 그때그때 적는다.
export const DEFAULT_GRADE_LABELS = ["베이직", "스탠다드", "프리미엄"];

let idSeq = 0;

// 등급 하나를 가리키는 id. 계정을 오가도 그대로라 수량을 잃지 않는다.
export function makeGradeId() {
  try {
    if (globalThis.crypto?.randomUUID) return `g_${globalThis.crypto.randomUUID()}`;
  } catch {
    // randomUUID가 없는 환경은 아래 순번 id로 넘어간다.
  }
  idSeq += 1;
  return `g_${Date.now().toString(36)}${idSeq.toString(36)}`;
}

// 금액은 0 이상 정수로 맞춘다. 비었거나 깨진 값은 0원.
export function gradePrice(price) {
  const n = Math.round(Number(price) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// 저장된 모양을 정리한다. 이름이 비어도 남겨 두어(관리 화면에서 지우는 중일 수 있다)
// 입력하던 글자가 사라지지 않게 하고, 견적 화면에서는 이름 있는 등급만 쓴다.
export function normalizeGrades(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const used = new Set();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    let id = String(raw.id ?? "").trim();
    if (!id || used.has(id)) id = makeGradeId();
    used.add(id);
    out.push({
      id,
      label: String(raw.label ?? "").trim(),
      price: gradePrice(raw.price),
      memo: String(raw.memo ?? "").trim(),
    });
  }
  return out;
}

// 규칙 id → 등급 목록. 저장된 값이 없거나 깨졌으면 빈 객체.
export function readRuleGrades() {
  const saved = readPref(RULE_GRADES_PREF);
  const out = {};
  if (!saved) return out;
  for (const [ruleId, list] of Object.entries(saved)) {
    const grades = normalizeGrades(list);
    if (grades.length) out[String(ruleId)] = grades;
  }
  return out;
}

function writeRuleGrades(map) {
  const out = {};
  for (const [ruleId, list] of Object.entries(map ?? {})) {
    const grades = normalizeGrades(list);
    if (grades.length) out[String(ruleId)] = grades;
  }
  return writePref(RULE_GRADES_PREF, out);
}

// 한 규칙의 등급 목록. 없는 규칙이면 빈 배열(그 규칙을 쓰는 파츠는 예전처럼 수량-금액 티어로 동작).
export function getRuleGrades(ruleId, map = readRuleGrades()) {
  if (ruleId == null) return [];
  return normalizeGrades(map?.[String(ruleId)]);
}

// 이 규칙을 쓰는 파츠가 등급 선택형인지.
export function hasRuleGrades(ruleId, map = readRuleGrades()) {
  return getRuleGrades(ruleId, map).some((g) => g.label);
}

// 견적 화면에서 실제로 고를 수 있는 등급(이름이 있는 등급만).
export function selectableGrades(ruleId, map = readRuleGrades()) {
  return getRuleGrades(ruleId, map).filter((g) => g.label);
}

// 한 규칙의 등급 목록을 통째로 저장한다. 빈 목록이면 그 규칙의 등급을 지운다.
// 저장한 뒤의 지도(전체)를 돌려주므로 화면은 그대로 다시 그리면 된다.
export function setRuleGrades(ruleId, list) {
  if (ruleId == null) return readRuleGrades();
  const map = readRuleGrades();
  const grades = normalizeGrades(list);
  if (grades.length) map[String(ruleId)] = grades;
  else delete map[String(ruleId)];
  writeRuleGrades(map);
  return readRuleGrades();
}

export function addRuleGrade(ruleId, { label = "", price = 0, memo = "" } = {}) {
  const list = getRuleGrades(ruleId);
  return setRuleGrades(ruleId, [...list, { id: makeGradeId(), label, price, memo }]);
}

export function updateRuleGrade(ruleId, gradeId, patch = {}) {
  const list = getRuleGrades(ruleId).map((g) => (g.id === gradeId ? { ...g, ...patch } : g));
  return setRuleGrades(ruleId, list);
}

export function removeRuleGrade(ruleId, gradeId) {
  return setRuleGrades(
    ruleId,
    getRuleGrades(ruleId).filter((g) => g.id !== gradeId)
  );
}

// 등급 순서를 한 칸 올리거나(delta -1) 내린다(delta +1).
export function moveRuleGrade(ruleId, gradeId, delta) {
  const list = getRuleGrades(ruleId);
  const from = list.findIndex((g) => g.id === gradeId);
  const to = from + Math.sign(Number(delta) || 0);
  if (from < 0 || to < 0 || to >= list.length || from === to) return readRuleGrades();
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return setRuleGrades(ruleId, next);
}

// ‘베이직 · 스탠다드 · 프리미엄 3종 추가’: 아직 없는 이름만 빈 틀(금액 0·메모 없음)로 채운다.
// 이미 있는 등급은 이름도 금액도 건드리지 않고, 이름 없이 남아 있던 빈 줄부터 채워 넣는다.
export function fillDefaultGrades(ruleId, labels = DEFAULT_GRADE_LABELS) {
  const list = getRuleGrades(ruleId);
  const taken = new Set(list.map((g) => g.label).filter(Boolean));
  for (const label of labels) {
    const name = String(label ?? "").trim();
    if (!name || taken.has(name)) continue;
    const blank = list.find((g) => !g.label);
    if (blank) blank.label = name;
    else list.push({ id: makeGradeId(), label: name, price: 0, memo: "" });
    taken.add(name);
  }
  return setRuleGrades(ruleId, list);
}

// 규칙을 지울 때 그 규칙의 등급 설정도 함께 없앤다.
export function forgetRuleGrades(ruleId) {
  if (ruleId == null) return readRuleGrades();
  const map = readRuleGrades();
  const key = String(ruleId);
  if (!(key in map)) return map;
  delete map[key];
  writeRuleGrades(map);
  return readRuleGrades();
}

// ── 견적 합산·표기 ───────────────────────────────────────────
// 영수증·복사 문구에 나가는 이름: ‘엠보 (베이직)’. 메모는 여기에 넣지 않는다.
export function gradeLineName(partName, gradeLabel) {
  const name = String(partName ?? "").trim();
  const label = String(gradeLabel ?? "").trim();
  return label ? `${name} (${label})` : name;
}

// 등급별 수량 지도({ [gradeId]: 수량 })의 합계 수량.
export function gradeQtyTotal(qtyByGrade) {
  let total = 0;
  for (const value of Object.values(qtyByGrade ?? {})) {
    total += Math.max(0, Math.round(Number(value) || 0));
  }
  return total;
}

// 등급별 수량 지도로 계산한 합계 금액.
export function gradeAmountTotal(grades, qtyByGrade) {
  let total = 0;
  for (const grade of grades ?? []) {
    const qty = Math.max(0, Math.round(Number(qtyByGrade?.[grade.id]) || 0));
    if (qty > 0) total += gradePrice(grade.price) * qty;
  }
  return total;
}

// 견적의 파츠 줄 목록.
//   등급이 있는 파츠 → 등급마다 한 줄(이름은 ‘파츠명 (등급명)’, 금액은 등급 단가 × 수량)
//   등급이 없는 파츠 → 예전처럼 파츠 하나가 한 줄(금액은 priceFor가 정한 수량-티어 금액)
// priceFor(part, qty)를 넘기지 않으면 등급 단가 × 수량으로 계산한다.
export function partLines(
  parts,
  { gradesByRule = {}, partQty = {}, gradeQty = {}, priceFor = null } = {}
) {
  const lines = [];
  for (const part of parts ?? []) {
    if (part?.id == null) continue;
    const grades = selectableGrades(part.rule_id, gradesByRule);
    if (grades.length === 0) {
      const qty = Math.max(0, Math.round(Number(partQty?.[part.id]) || 0));
      if (qty <= 0) continue;
      const price = priceFor ? priceFor(part, qty) : null;
      lines.push({
        ...part,
        baseName: part.name,
        gradeId: null,
        gradeLabel: "",
        gradeMemo: "",
        name: part.name,
        qty,
        unitPrice: null,
        price,
      });
      continue;
    }
    const picked = gradeQty?.[part.id] ?? {};
    for (const grade of grades) {
      const qty = Math.max(0, Math.round(Number(picked[grade.id]) || 0));
      if (qty <= 0) continue;
      const unitPrice = gradePrice(grade.price);
      lines.push({
        ...part,
        baseName: part.name,
        gradeId: grade.id,
        gradeLabel: grade.label,
        gradeMemo: grade.memo,
        name: gradeLineName(part.name, grade.label),
        qty,
        unitPrice,
        price: unitPrice * qty,
      });
    }
  }
  return lines;
}
