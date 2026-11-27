import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { Modal } from "../../../components/Ui";
import { applyOrder, moveToIndex } from "../quoteOrder";
import { compressPartImage } from "../partImage";
import { resolveTargetIndex, useLongPressSort } from "../useLongPressSort";
import {
  PART_MAJOR_ORDER_CATEGORY,
  clearPartCategory,
  collectCategories,
  defaultPartCategory,
  getPartCategory,
  renamePartMajor,
  setPartCategory,
} from "../partCategories";

const EMPTY = { name: "", rule_id: "", file: null, major: "", minor: "" };

export default function Parts({ user }) {
  const [parts, setParts] = useState([]);
  const [rules, setRules] = useState([]);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [orderTick, setOrderTick] = useState(0);
  const [majorFilter, setMajorFilter] = useState("");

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
  // 대분류 순서(orderTick)가 바뀌면 칩 순서를 다시 읽는다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const categories = useMemo(() => collectCategories(orderedParts), [orderedParts, orderTick]);
  const majors = useMemo(() => categories.map((c) => c.major), [categories]);
  const majorCounts = useMemo(() => {
    const map = new Map();
    for (const p of orderedParts) {
      const { major } = getPartCategory(p);
      map.set(major, (map.get(major) ?? 0) + 1);
    }
    return map;
  }, [orderedParts]);

  const shownParts = useMemo(
    () => (majorFilter ? orderedParts.filter((p) => getPartCategory(p).major === majorFilter) : orderedParts),
    [orderedParts, majorFilter]
  );
  const shownRef = useRef(shownParts);
  useEffect(() => {
    shownRef.current = shownParts;
  }, [shownParts]);

  // 파츠 카드 꾹 눌러 끌기 (그리드: 위아래·좌우)
  const cardSort = useLongPressSort({
    axis: "grid",
    disabled: Boolean(majorFilter), // 대분류로 걸러 보는 중에는 전체 순서가 헷갈리니 끈다
    onMove: (fromId, hoverId, after) => {
      const current = shownRef.current ?? [];
      const ids = current.map((p) => String(p.id));
      const from = ids.indexOf(String(fromId));
      const hover = ids.indexOf(String(hoverId));
      if (from < 0 || hover < 0) return;
      const target = resolveTargetIndex(from, hover, after);
      if (target === from) return;
      moveToIndex(orderedParts, "parts", fromId, target);
      setOrderTick((n) => n + 1);
    },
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
  });

  const setForm = (patch) => setModal((m) => ({ ...m, form: { ...m.form, ...patch } }));

  // 고른 대분류의 이름을 한 번에 바꾸고, 그 분류 파츠 전부를 새 이름으로 옮긴다.
  function renameMajor() {
    const current = majorFilter;
    if (!current) return;
    const input = prompt("대분류 이름 수정", current);
    if (input == null) return;
    const next = input.trim();
    if (!next) return alert("대분류 이름을 입력하세요.");
    if (next === current) return;
    const ok = renamePartMajor(current, next, parts);
    if (!ok) return alert("대분류 이름을 바꾸지 못했어요. 다시 시도해 주세요.");
    setMajorFilter(next);
    load();
    setOrderTick((n) => n + 1);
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
    load();
    setOrderTick((n) => n + 1);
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
            {categories.map((c) => (
              <span
                key={c.major}
                data-sort-id={c.major}
                className={`chip sortable-chip ${majorFilter === c.major ? "on" : ""} ${majorSort.dragId === c.major ? "is-dragging" : ""}`}
                onClick={() => setMajorFilter(majorFilter === c.major ? "" : c.major)}
              >
                {c.major} <b className="chip-count">{majorCounts.get(c.major) ?? 0}</b>
              </span>
            ))}
          </div>
          {majorFilter && (
            <button className="btn sm" onClick={renameMajor}>
              대분류 이름 수정
            </button>
          )}
        </div>
        <div className="hint" style={{ marginBottom: 12 }}>
          대분류 칩을 <b>꾹 눌러</b> 좌우로 끌면 대분류 순서가 바뀌고,
          {majorFilter ? " 전체 보기에서" : ""} 카드를 <b>꾹 눌러</b> 끌면 파츠 순서가 바뀝니다.
        </div>

        <div className="part-grid" {...cardSort.containerProps}>
          {parts.length === 0 && <span className="chip-empty">등록된 파츠가 없습니다.</span>}
          {parts.length > 0 && shownParts.length === 0 && (
            <span className="chip-empty">이 대분류에 파츠가 없습니다.</span>
          )}
          {shownParts.map((p) => {
            const cat = getPartCategory(p);
            return (
              <div
                className={`part-admin-card ${cardSort.dragId === String(p.id) ? "is-dragging" : ""}`}
                key={p.id}
                data-sort-id={p.id}
              >
                <div className="drag-handle card-handle" aria-hidden="true">⠿</div>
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
    </div>
  );
}
