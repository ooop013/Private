import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { Modal } from "../../../components/Ui";
import { applyOrder, moveToIndex, moveVisibleToIndex } from "../quoteOrder";
import { compressPartImage } from "../partImage";
import { resolveTargetIndex, useLongPressSort } from "../useLongPressSort";
import { useQuotePrefsSync } from "../useQuotePrefsSync";
import { flushQuotePrefs } from "../quotePrefsRemote";
import {
  forgetPartVisibility,
  isPartOn,
  readPartVisibility,
  setPartOn,
} from "../partToggles";
import {
  FALLBACK_MAJOR,
  PART_MAJOR_ORDER_CATEGORY,
  addPartMajor,
  clearPartCategory,
  collectCategories,
  defaultPartCategory,
  getPartCategory,
  knownMajors,
  removePartMajor,
  renamePartMajor,
  setPartCategory,
} from "../partCategories";

const EMPTY = { name: "", rule_id: "", file: null, major: "", minor: "" };

// 분류·순서를 저장한 직후 계정에도 바로 올린다(디바운스 500ms를 기다리다 화면을 떠나도 빠지지 않게).
function pushPrefsNow() {
  flushQuotePrefs().catch(() => {});
}

export default function Parts({ user }) {
  const [parts, setParts] = useState([]);
  const [rules, setRules] = useState([]);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [orderTick, setOrderTick] = useState(0);
  // 계정에서 받은 파츠 분류·순서를 화면에 반영하기 위한 버전 숫자
  const prefsVersion = useQuotePrefsSync();
  // 파츠 박스 ON/OFF: 끈 파츠만 담긴 목록(없으면 모두 ON).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const partVisibility = useMemo(() => readPartVisibility(), [prefsVersion]);
  const [majorFilter, setMajorFilter] = useState("");
  // 대분류 삭제 확인 모달: { name, count, target }
  const [delMajor, setDelMajor] = useState(null);

  const load = useCallback(async () => {
    const [p, r] = await Promise.all([
      supabase.from("parts").select("*").order("created_at", { ascending: false }),
      supabase.from("price_rules").select("*").order("created_at"),
    ]);
    setParts(p.data ?? []);
    setRules(r.data ?? []);
  }, []);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 진입 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  void orderTick;
  const orderedParts = applyOrder(parts, "parts");
  // 대분류 순서(orderTick)·계정에서 받은 값(prefsVersion)이 바뀌면 칩 순서를 다시 읽는다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const categories = useMemo(() => collectCategories(orderedParts), [orderedParts, orderTick, prefsVersion]);
  // 필터·선택지에 쓸 대분류 목록. 파츠가 없는 빈 대분류도 함께 나온다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const majors = useMemo(() => knownMajors(orderedParts), [orderedParts, orderTick, prefsVersion]);
  const majorCounts = useMemo(() => {
    const map = new Map();
    for (const p of orderedParts) {
      const { major } = getPartCategory(p);
      map.set(major, (map.get(major) ?? 0) + 1);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedParts, prefsVersion]);

  const shownParts = useMemo(
    () => (majorFilter ? orderedParts.filter((p) => getPartCategory(p).major === majorFilter) : orderedParts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orderedParts, majorFilter, prefsVersion]
  );
  const shownRef = useRef(shownParts);
  useEffect(() => {
    shownRef.current = shownParts;
  }, [shownParts]);

  const orderedRef = useRef(orderedParts);
  useEffect(() => {
    orderedRef.current = orderedParts;
  }, [orderedParts]);

  // 파츠 카드 꾹 눌러 끌기 (그리드: 위아래·좌우)
  // 대분류로 걸러 보는 중에도 같은 방식으로 동작하고, 보이는 목록 안의 자리를
  // 전체 순서 자리로 바꿔 저장한다(안 보이는 파츠는 제자리를 지킨다).
  const cardSort = useLongPressSort({
    axis: "grid",
    onMove: (fromId, hoverId, after) => {
      const current = shownRef.current ?? [];
      const ids = current.map((p) => String(p.id));
      const from = ids.indexOf(String(fromId));
      const hover = ids.indexOf(String(hoverId));
      if (from < 0 || hover < 0) return;
      const target = resolveTargetIndex(from, hover, after);
      if (target === from) return;
      if (majorFilter) {
        moveVisibleToIndex(
          orderedRef.current,
          "parts",
          fromId,
          target,
          (p) => getPartCategory(p).major === majorFilter
        );
      } else {
        moveToIndex(orderedRef.current, "parts", fromId, target);
      }
      setOrderTick((n) => n + 1);
    },
    // 드래그가 끝나면 바뀐 순서를 계정에 바로 올린다.
    onEnd: pushPrefsNow,
  });

  // 대분류 칩 자체도 꾹 눌러 끌어 순서를 바꾼다 (가로).
  const majorRef = useRef(majors);
  useEffect(() => {
    majorRef.current = majors;
  }, [majors]);
  const majorSort = useLongPressSort({
    axis: "x",
    onMove: (fromId, hoverId, after) => {
      const current = majorRef.current ?? [];
      const from = current.indexOf(fromId);
      const hover = current.indexOf(hoverId);
      if (from < 0 || hover < 0) return;
      const target = resolveTargetIndex(from, hover, after);
      if (target === from) return;
      const items = current.map((m) => ({ id: m }));
      moveToIndex(items, PART_MAJOR_ORDER_CATEGORY, fromId, target);
      setOrderTick((n) => n + 1);
    },
    // 대분류 순서도 끌기를 마치면 계정에 바로 올린다.
    onEnd: pushPrefsNow,
  });

  const setForm = (patch) => setModal((m) => ({ ...m, form: { ...m.form, ...patch } }));

  // 카드 오른쪽 위 ON/OFF: 끈 파츠도 목록에 그대로 두고, 견적 만들기 화면에서만 숨긴다.
  // 상태는 견적 기기 설정에 저장돼 계정으로 바로 올라간다(pushPrefsNow).
  function togglePart(p) {
    setPartOn(p.id, !isPartOn(p.id, partVisibility));
    pushPrefsNow();
  }

  // 고른 대분류의 이름을 한 번에 바꾸고, 그 분류 파츠 전부를 새 이름으로 옮긴다.
  function renameMajor() {
    const current = majorFilter;
    if (!current) return;
    const input = prompt("대분류 이름 수정", current);
    if (input == null) return;
    const next = input.trim();
    if (!next) return alert("대분류 이름을 입력하세요.");
    if (next === current) return;
    if (majors.includes(next)) return alert(`‘${next}’ 대분류가 이미 있어요. 다른 이름을 써 주세요.`);
    const ok = renamePartMajor(current, next, parts);
    if (!ok) return alert("대분류 이름을 바꾸지 못했어요. 다시 시도해 주세요.");
    setMajorFilter(next);
    load();
    setOrderTick((n) => n + 1);
    pushPrefsNow();
  }

  // 파츠가 없어도 바로 쓸 수 있는 새 대분류를 목록에 넣는다.
  function addMajor() {
    const input = prompt("새 대분류 이름", "");
    if (input == null) return;
    const name = input.trim();
    if (!name) return alert("대분류 이름을 입력하세요.");
    if (majors.includes(name)) {
      setMajorFilter(name);
      return alert(`‘${name}’ 대분류는 이미 있어요. 그 대분류를 골라 두었습니다.`);
    }
    if (!addPartMajor(name)) return alert("대분류를 추가하지 못했어요. 다시 시도해 주세요.");
    setMajorFilter(name);
    setOrderTick((n) => n + 1);
    pushPrefsNow();
  }

  const majorIndex = majorFilter ? majors.indexOf(majorFilter) : -1;

  // 대분류 순서를 한 칸 앞/뒤로 옮긴다(칩을 꾹 눌러 끌어도 같은 결과).
  function moveMajor(delta) {
    if (majorIndex < 0) return;
    const to = majorIndex + delta;
    if (to < 0 || to >= majors.length) return;
    const items = majors.map((m) => ({ id: m }));
    moveToIndex(items, PART_MAJOR_ORDER_CATEGORY, majorFilter, to);
    setOrderTick((n) => n + 1);
    pushPrefsNow();
  }

  // 대분류 삭제: 파츠가 있으면 옮길 대분류를 골라 안전하게 옮긴 뒤 지운다.
  function openDeleteMajor() {
    if (!majorFilter) return;
    const others = majors.filter((m) => m !== majorFilter);
    // 기본은 ‘기타’로, 없으면 첫 다른 대분류로 옮긴다.
    const target = others.includes(FALLBACK_MAJOR) ? FALLBACK_MAJOR : others[0] ?? FALLBACK_MAJOR;
    const count = majorCounts.get(majorFilter) ?? 0;
    if (count === 0) {
      if (!confirm(`‘${majorFilter}’ 빈 대분류를 삭제할까요?`)) return;
      removePartMajor(majorFilter, parts, target);
      setMajorFilter("");
      setOrderTick((n) => n + 1);
      pushPrefsNow();
      return;
    }
    setDelMajor({ name: majorFilter, count, target });
  }

  function confirmDeleteMajor() {
    const d = delMajor;
    if (!d) return;
    if (d.name === d.target) return alert("파츠를 옮길 대분류를 골라 주세요.");
    removePartMajor(d.name, parts, d.target);
    setDelMajor(null);
    setMajorFilter("");
    setOrderTick((n) => n + 1);
    pushPrefsNow();
  }

  function openNew() {
    setModal({ mode: "new", form: { ...EMPTY } });
  }
  function openEdit(p) {
    const cat = getPartCategory(p);
    setModal({
      mode: "edit",
      id: p.id,
      image_url: p.image_url,
      form: { name: p.name, rule_id: p.rule_id ?? "", major: cat.major, minor: cat.minor, file: null },
    });
  }

  async function uploadImage(file) {
    // 'parts' 버킷에 INSERT(업로드) RLS 정책이 없거나 권한이 막히면 업로드가 실패한다.
    // 그때는 실패 알림을 띄우지 않고, 사진을 128px 이하 Data URL로 줄여
    // parts.image_url(text)에 바로 저장한다.
    try {
      const ext = file.name.split(".").pop() || "jpg";
      const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await supabase.storage.from("parts").upload(path, file);
      if (!error) return supabase.storage.from("parts").getPublicUrl(path).data.publicUrl;
      console.warn("[parts] 스토리지 업로드 실패 → 사진을 줄여서 저장합니다:", error.message, data);
    } catch (e) {
      console.warn("[parts] 스토리지 업로드 예외 → 사진을 줄여서 저장합니다:", e?.message ?? e);
    }
    return compressPartImage(file);
  }

  // 방금 등록한 파츠의 id를 이름으로 찾는다(insert 응답에 id가 없어도 분류를 저장하려고).
  async function findPartId(name) {
    const { data, error } = await supabase.from("parts")
      .select("id, name, created_at")
      .eq("user_id", user.id)
      .eq("name", name)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) return null;
    const row = Array.isArray(data) ? data[0] : data;
    return row?.id ?? null;
  }

  async function save() {
    const f = modal.form;
    const name = f.name.trim();
    if (!name) return alert("파츠 이름을 입력하세요.");
    setBusy(true);
    try {
      let image_url = modal.image_url ?? null;
      if (f.file) image_url = await uploadImage(f.file);
      const payload = { name, rule_id: f.rule_id || null, image_url };
      let id = modal.id ?? null;
      if (modal.mode === "new") {
        const { error } = await supabase.from("parts").insert({ ...payload, user_id: user.id });
        if (error) throw new Error("저장 실패: " + error.message);
        id = await findPartId(name);
      } else {
        const { error } = await supabase.from("parts").update(payload).eq("id", modal.id);
        if (error) throw new Error("저장 실패: " + error.message);
      }
      // 대분류·중분류는 DB가 아니라 이 브라우저에 저장한다(비우면 이름 기반 기본 분류).
      const major = String(f.major ?? "").trim();
      const minor = String(f.minor ?? "").trim();
      if (id != null) {
        if (major) setPartCategory(id, major, minor);
        else clearPartCategory(id);
      } else if (major) {
        alert("파츠는 저장됐지만 분류를 저장할 id를 찾지 못했어요. 목록에서 ‘수정’을 눌러 분류만 다시 저장해 주세요.");
      }
      setModal(null);
      load();
      setOrderTick((n) => n + 1);
      pushPrefsNow();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(p) {
    if (!confirm(`'${p.name}' 파츠를 삭제할까요?`)) return;
    await supabase.from("parts").delete().eq("id", p.id);
    clearPartCategory(p.id);
    forgetPartVisibility(p.id);
    load();
    setOrderTick((n) => n + 1);
    pushPrefsNow();
  }

  async function changeRule(p, ruleId) {
    await supabase.from("parts").update({ rule_id: ruleId || null }).eq("id", p.id);
    load();
  }

  // 모달의 중분류 추천: 고른 대분류에 이미 쓰인 중분류
  const minorOptions = useMemo(() => {
    const found = categories.find((c) => c.major === modal?.form?.major?.trim());
    return found ? found.minors : [];
  }, [categories, modal]);

  return (
    <div>
      <div className="page-head">
        <h1 className="page-title">파츠 관리</h1>
        <div className="spacer" />
        <button className="btn primary" onClick={openNew}>+ 파츠 등록</button>
      </div>

      <div className="panel">
        {rules.length === 0 && (
          <div className="hint" style={{ marginBottom: 14 }}>
            아직 등록된 가격규칙이 없습니다. ‘가격규칙 관리’에서 먼저 규칙을 만드세요.
          </div>
        )}

        <div className="part-filter">
          <span
            className={`chip ${majorFilter === "" ? "on" : ""}`}
            onClick={() => setMajorFilter("")}
          >
            전체 {orderedParts.length}
          </span>
          <div className="chip-row part-major-sort" {...majorSort.containerProps}>
            {majors.map((m) => (
              <span
                key={m}
                data-sort-id={m}
                className={`chip sortable-chip ${majorFilter === m ? "on" : ""} ${majorSort.dragId === m ? "is-dragging" : ""}`}
                onClick={() => setMajorFilter(majorFilter === m ? "" : m)}
              >
                {m} <b className="chip-count">{majorCounts.get(m) ?? 0}</b>
              </span>
            ))}
          </div>
          <button className="btn sm" onClick={addMajor}>+ 대분류</button>
        </div>

        {majorFilter && (
          <div className="major-tools">
            <span className="major-name">‘{majorFilter}’ 대분류</span>
            <button
              className="btn sm order-btn"
              onClick={() => moveMajor(-1)}
              disabled={majorIndex <= 0}
              aria-label="대분류 순서 앞으로"
            >
              ◀
            </button>
            <button
              className="btn sm order-btn"
              onClick={() => moveMajor(1)}
              disabled={majorIndex < 0 || majorIndex >= majors.length - 1}
              aria-label="대분류 순서 뒤로"
            >
              ▶
            </button>
            <button className="btn sm" onClick={renameMajor}>이름 수정</button>
            <button className="btn sm danger" onClick={openDeleteMajor}>대분류 삭제</button>
          </div>
        )}

        <div className="hint" style={{ marginBottom: 12 }}>
          대분류 칩을 <b>꾹 눌러</b> 좌우로 끌면 대분류 순서가 바뀌고, 카드를 <b>꾹 눌러</b> 끌면
          파츠 순서가 바뀝니다. 대분류를 골라 둔 채로 끌어도 그 안에서 순서가 바뀌어 전체 순서에
          그대로 저장돼요. 카드 <b>오른쪽 위 ON/OFF</b>로 견적 만들기 화면에 보일 파츠를 끄고 켤 수
          있어요(끈 파츠는 여기 목록에 흐리게 남고, 지워지지 않아요).
        </div>

        <div className="part-grid" {...cardSort.containerProps}>
          {parts.length === 0 && <span className="chip-empty">등록된 파츠가 없습니다.</span>}
          {parts.length > 0 && shownParts.length === 0 && (
            <span className="chip-empty">이 대분류에 파츠가 없습니다.</span>
          )}
          {shownParts.map((p) => {
            const cat = getPartCategory(p);
            const on = isPartOn(p.id, partVisibility);
            return (
              <div
                className={`part-admin-card ${on ? "" : "is-off"} ${cardSort.dragId === String(p.id) ? "is-dragging" : ""}`}
                key={p.id}
                data-sort-id={p.id}
              >
                <div className="drag-handle card-handle" aria-hidden="true">⠿</div>
                <button
                  type="button"
                  className={`part-toggle ${on ? "on" : "off"}`}
                  aria-pressed={on}
                  aria-label={`${p.name} 견적 표시 ${on ? "끄기" : "켜기"}`}
                  title={on ? "견적 만들기 화면에 보이는 중 · 누르면 끕니다" : "견적 만들기 화면에서 숨긴 중 · 누르면 켭니다"}
                  onClick={(e) => {
                    // 카드의 꾹 눌러 끌기·수정/삭제 클릭으로 번지지 않게 한다.
                    e.stopPropagation();
                    togglePart(p);
                  }}
                >
                  {on ? "ON" : "OFF"}
                </button>
                {p.image_url
                  ? <img src={p.image_url} alt={p.name} />
                  : <div className="part-noimg">사진 없음</div>}
                <div className="name">{p.name}</div>
                <div className="part-cat-tag">{cat.major} · {cat.minor}</div>
                <select
                  className="input sm"
                  value={p.rule_id ?? ""}
                  onChange={(e) => changeRule(p, e.target.value)}
                >
                  <option value="">규칙 미지정</option>
                  {rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <button className="btn sm" onClick={() => openEdit(p)}>수정</button>
                  <button className="btn sm danger" onClick={() => remove(p)}>삭제</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {modal && (
        <Modal title={modal.mode === "new" ? "파츠 등록" : "파츠 수정"} onClose={() => setModal(null)}>
          <div className="field">
            <label>파츠 이름</label>
            <input className="input" value={modal.form.name}
              onChange={(e) => setForm({ name: e.target.value })} placeholder="예: 리본A" />
          </div>
          <div className="field">
            <label>적용 규칙</label>
            <select className="input" value={modal.form.rule_id}
              onChange={(e) => setForm({ rule_id: e.target.value })}>
              <option value="">규칙 미지정</option>
              {rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>

          <div className="field">
            <label>대분류</label>
            <input
              className="input"
              list="part-major-options"
              value={modal.form.major}
              placeholder={defaultPartCategory(modal.form.name).major}
              onChange={(e) => setForm({ major: e.target.value, minor: "" })}
            />
            <datalist id="part-major-options">
              {(majors.length ? majors : [...new Set([defaultPartCategory(modal.form.name).major])]).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <div className="chip-row" style={{ marginTop: 6 }}>
              {majors.map((m) => (
                <span
                  key={m}
                  className={`chip ${modal.form.major.trim() === m ? "on" : ""}`}
                  onClick={() => setForm({ major: m, minor: "" })}
                >
                  {m}
                </span>
              ))}
            </div>
            <div className="hint">비워 두면 이름으로 자동 분류해요(기본: {defaultPartCategory(modal.form.name).major}).</div>
          </div>

          <div className="field">
            <label>중분류</label>
            <input
              className="input"
              list="part-minor-options"
              value={modal.form.minor}
              placeholder={defaultPartCategory(modal.form.name).minor}
              onChange={(e) => setForm({ minor: e.target.value })}
            />
            <datalist id="part-minor-options">
              {minorOptions.map((m) => <option key={m} value={m} />)}
            </datalist>
            {minorOptions.length > 0 && (
              <div className="chip-row" style={{ marginTop: 6 }}>
                {minorOptions.map((m) => (
                  <span
                    key={m}
                    className={`chip ${modal.form.minor.trim() === m ? "on" : ""}`}
                    onClick={() => setForm({ minor: m })}
                  >
                    {m}
                  </span>
                ))}
              </div>
            )}
            <div className="hint">새 중분류 이름을 직접 입력해도 됩니다.</div>
          </div>

          <div className="field">
            <label>사진</label>
            <input className="input" type="file" accept="image/*"
              onChange={(e) => setForm({ file: e.target.files?.[0] ?? null })} />
            {modal.image_url && !modal.form.file && (
              <div className="hint">기존 사진 있음 — 새 파일을 선택하면 교체됩니다.</div>
            )}
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={() => setModal(null)}>취소</button>
            <button className="btn primary" onClick={save} disabled={busy}>
              {busy ? "저장 중…" : modal.mode === "new" ? "등록" : "저장"}
            </button>
          </div>
        </Modal>
      )}

      {delMajor && (
        <Modal title="대분류 삭제" onClose={() => setDelMajor(null)}>
          <div className="hint" style={{ lineHeight: 1.8 }}>
            ‘{delMajor.name}’ 대분류를 삭제합니다.{" "}
            {delMajor.count > 0
              ? `이 대분류의 파츠 ${delMajor.count}개는 지우지 않고, 고른 대분류로 옮깁니다.`
              : "파츠가 없는 빈 대분류라 바로 없어집니다."}
          </div>
          {delMajor.count > 0 && (
            <div className="field" style={{ marginTop: 12 }}>
              <label>파츠를 옮길 대분류</label>
              <select
                className="input"
                value={delMajor.target}
                onChange={(e) => setDelMajor((d) => ({ ...d, target: e.target.value }))}
              >
                {[...new Set([FALLBACK_MAJOR, ...majors])]
                  .filter((m) => m !== delMajor.name)
                  .map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
              </select>
              <div className="hint">파츠에 저장된 중분류는 그대로 남습니다.</div>
            </div>
          )}
          <div className="modal-actions">
            <button className="btn" onClick={() => setDelMajor(null)}>취소</button>
            <button className="btn primary" onClick={confirmDeleteMajor}>삭제</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
