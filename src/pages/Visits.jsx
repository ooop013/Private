import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { Modal } from "../components/Ui";
import { today } from "../lib/utils";

const EMPTY = {
  visit_date: "",
  visit_time: "",
  customer_name: "",
  phone: "",
  request_details: "",
  memo: "",
  file: null,
};

export default function Visits({ user }) {
  const [rows, setRows] = useState([]);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    const { data, error: loadError } = await supabase
      .from("scheduled_visits")
      .select("*")
      .order("visit_date", { ascending: true })
      .order("visit_time", { ascending: true, nullsFirst: false });
    if (loadError) {
      setError("방문예정 목록을 불러오지 못했습니다. Supabase 스키마 적용 여부를 확인하세요.");
      return;
    }
    setRows(data ?? []);
  }, []);

  useEffect(() => {
    // Supabase의 외부 데이터를 화면 최초 진입 시 동기화한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const upcomingCount = useMemo(
    () => rows.filter((row) => row.visit_date >= today()).length,
    [rows],
  );
  const setForm = (patch) => setModal((current) => ({
    ...current,
    form: { ...current.form, ...patch },
  }));

  function openNew() {
    setModal({ mode: "new", art_path: null, form: { ...EMPTY, visit_date: today() } });
  }

  function openEdit(row) {
    setModal({
      mode: "edit",
      id: row.id,
      art_path: row.art_path,
      form: {
        visit_date: row.visit_date,
        visit_time: row.visit_time?.slice(0, 5) ?? "",
        customer_name: row.customer_name,
        phone: row.phone ?? "",
        request_details: row.request_details,
        memo: row.memo ?? "",
        file: null,
      },
    });
  }

  async function uploadArt(file) {
    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from("visit-art")
      .upload(path, file, { contentType: file.type || undefined });
    if (uploadError) throw new Error("아트 이미지 업로드 실패: " + uploadError.message);
    return path;
  }

  async function viewArt(path) {
    const { data, error: signedUrlError } = await supabase.storage
      .from("visit-art")
      .createSignedUrl(path, 600);
    if (signedUrlError || !data?.signedUrl) return alert("아트 이미지를 불러오지 못했습니다.");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function save() {
    const form = modal.form;
    if (!form.visit_date || !form.customer_name.trim() || !form.request_details.trim()) {
      return alert("방문일, 고객명, 요청 아트를 입력하세요.");
    }

    setBusy(true);
    let uploadedPath = null;
    try {
      if (form.file) uploadedPath = await uploadArt(form.file);
      const artPath = uploadedPath ?? modal.art_path ?? null;
      const payload = {
        visit_date: form.visit_date,
        visit_time: form.visit_time || null,
        customer_name: form.customer_name.trim(),
        phone: form.phone.trim() || null,
        request_details: form.request_details.trim(),
        memo: form.memo.trim() || null,
        art_path: artPath,
      };
      const query = modal.mode === "new"
        ? supabase.from("scheduled_visits").insert({ ...payload, user_id: user.id })
        : supabase.from("scheduled_visits").update(payload).eq("id", modal.id);
      const { error: saveError } = await query;
      if (saveError) throw new Error("저장 실패: " + saveError.message);

      if (uploadedPath && modal.art_path) {
        await supabase.storage.from("visit-art").remove([modal.art_path]);
      }
      setModal(null);
      await load();
    } catch (saveFailure) {
      if (uploadedPath) await supabase.storage.from("visit-art").remove([uploadedPath]);
      alert(saveFailure.message);
    } finally {
      setBusy(false);
    }
  }

  async function completeVisit(row) {
    if (!confirm(`${row.customer_name} 고객의 방문이 완료되었나요?\n목록과 저장된 아트가 삭제됩니다.`)) return;
    const { error: deleteError } = await supabase
      .from("scheduled_visits")
      .delete()
      .eq("id", row.id);
    if (deleteError) return alert("삭제 실패: " + deleteError.message);
    if (row.art_path) {
      const { error: storageError } = await supabase.storage.from("visit-art").remove([row.art_path]);
      if (storageError) alert("방문 정보는 삭제됐지만 아트 이미지 정리에 실패했습니다.");
    }
    load();
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">방문예정 고객</h1>
        <span className="badge pending">방문예정 {upcomingCount}명</span>
        <div className="spacer" />
        <button className="btn primary" onClick={openNew}>+ 고객 등록</button>
      </div>

      {error && <div className="visit-error">{error}</div>}

      <div className="visit-grid">
        {rows.length === 0 && !error && (
          <div className="panel empty">등록된 방문예정 고객이 없습니다.</div>
        )}
        {rows.map((row) => {
          const isPast = row.visit_date < today();
          return (
            <article className={`visit-card ${isPast ? "past" : ""}`} key={row.id}>
              <div className="visit-art" onClick={() => row.art_path && viewArt(row.art_path)}>
                {row.art_path ? <span>아트 이미지 보기</span> : <span className="muted">이미지 없음</span>}
              </div>
              <div className="visit-body">
                <div className="visit-date">
                  <span>{row.visit_date}{row.visit_time ? ` · ${row.visit_time.slice(0, 5)}` : ""}</span>
                  {isPast && <span className="badge expense">날짜 지남</span>}
                </div>
                <h3>{row.customer_name}</h3>
                {row.phone && <div className="visit-phone">{row.phone}</div>}
                <div className="visit-request">{row.request_details}</div>
                {row.memo && <div className="visit-memo">메모: {row.memo}</div>}
                <div className="visit-actions">
                  <button className="btn sm" onClick={() => openEdit(row)}>수정</button>
                  <button className="btn sm primary" onClick={() => completeVisit(row)}>방문완료</button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {modal && (
        <Modal title={modal.mode === "new" ? "방문예정 고객 등록" : "방문예정 고객 수정"} wide>
          <div className="visit-form-row">
            <div className="field">
              <label>방문일 *</label>
              <input className="input" type="date" value={modal.form.visit_date}
                onChange={(event) => setForm({ visit_date: event.target.value })} />
            </div>
            <div className="field">
              <label>방문시간 (선택)</label>
              <input className="input" type="time" value={modal.form.visit_time}
                onChange={(event) => setForm({ visit_time: event.target.value })} />
            </div>
          </div>
          <div className="visit-form-row">
            <div className="field">
              <label>고객명 *</label>
              <input className="input" value={modal.form.customer_name}
                onChange={(event) => setForm({ customer_name: event.target.value })} />
            </div>
            <div className="field">
              <label>연락처 (선택)</label>
              <input className="input" type="tel" placeholder="010-0000-0000" value={modal.form.phone}
                onChange={(event) => setForm({ phone: event.target.value })} />
            </div>
          </div>
          <div className="field">
            <label>요청 아트 *</label>
            <textarea className="input" rows={4} placeholder="색상, 디자인, 사이즈 등 고객 요청사항"
              value={modal.form.request_details}
              onChange={(event) => setForm({ request_details: event.target.value })} />
          </div>
          <div className="field">
            <label>참고 아트 이미지 (선택)</label>
            <input className="input" type="file" accept="image/*"
              onChange={(event) => setForm({ file: event.target.files?.[0] ?? null })} />
            {modal.art_path && !modal.form.file && (
              <div className="hint">기존 이미지가 있습니다. 새 파일을 선택하면 교체됩니다.</div>
            )}
          </div>
          <div className="field">
            <label>메모 (선택)</label>
            <input className="input" value={modal.form.memo}
              onChange={(event) => setForm({ memo: event.target.value })} />
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={() => setModal(null)} disabled={busy}>취소</button>
            <button className="btn primary" onClick={save} disabled={busy}>
              {busy ? "저장 중…" : "저장"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
