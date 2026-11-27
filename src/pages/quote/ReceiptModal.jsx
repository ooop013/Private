import { useEffect, useMemo, useState } from "react";
import { Modal } from "../../components/Ui";

// dataURL → File. 동기 함수라서 공유 버튼 클릭 안에서 곧바로 navigator.share를
// 부를 수 있다(아이폰 사파리는 사용자 동작 안에서 공유를 열어야 한다).
function dataUrlToFile(dataUrl, fileName) {
  const comma = dataUrl.indexOf(",");
  const meta = comma >= 0 ? dataUrl.slice(0, comma) : "";
  const body = comma >= 0 ? dataUrl.slice(comma + 1) : "";
  const mime = /data:([^;]+)/.exec(meta)?.[1] || "image/png";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], fileName, { type: mime });
}

// 영수증 이미지 미리보기 + 저장/공유
export default function ReceiptModal({ dataUrl, fileName, onClose }) {
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);

  const file = useMemo(() => {
    try {
      return dataUrl ? dataUrlToFile(dataUrl, fileName) : null;
    } catch {
      return null;
    }
  }, [dataUrl, fileName]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose?.();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function download() {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function shareOrSave() {
    setBusy(true);
    setHint("");
    const canShareFile =
      file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
    if (canShareFile) {
      try {
        await navigator.share({ files: [file], title: "room9 견적 영수증" });
        setHint("공유 창에서 ‘이미지 저장’이나 카카오톡을 고르면 돼요.");
        setBusy(false);
        return;
      } catch (err) {
        // 사용자가 공유 창을 닫은 경우는 안내 없이 끝낸다.
        if (err?.name === "AbortError") {
          setBusy(false);
          return;
        }
      }
    }
    download();
    setHint("이미지 파일을 내려받았어요. 아이폰은 아래 이미지를 길게 눌러 ‘사진에 저장’을 눌러도 돼요.");
    setBusy(false);
  }

  async function copyImage() {
    setHint("");
    if (!file || !window.ClipboardItem || !navigator.clipboard?.write) {
      setHint("이 브라우저에서는 이미지 복사가 안 돼요. 이미지를 길게 눌러 복사하거나 공유 / 저장을 눌러 주세요.");
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ [file.type || "image/png"]: file })]);
      setHint("복사됐어요! 카톡·메모에 그대로 붙여넣으세요.");
    } catch {
      setHint("복사가 막혔어요. 이미지를 길게 눌러 ‘복사’를 골라 주세요.");
    }
  }

  return (
    <Modal title="🧾 영수증 이미지" wide onClose={onClose}>
      <div className="receipt-preview">
        {dataUrl ? (
          <img src={dataUrl} alt="room9 견적 영수증" />
        ) : (
          <div className="empty">이미지를 만들지 못했어요.</div>
        )}
      </div>
      <div className="hint" style={{ marginTop: 10 }}>
        아이폰에서는 이미지를 <b>길게 눌러</b> ‘사진에 저장’·‘복사’를 고를 수 있어요.
      </div>
      {hint && <div className="receipt-hint">{hint}</div>}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={copyImage}>🖼 복사</button>
        <button type="button" className="btn" onClick={download}>⬇ 저장</button>
        <button type="button" className="btn primary" onClick={shareOrSave} disabled={busy}>
          {busy ? "여는 중…" : "공유 / 저장"}
        </button>
        <button type="button" className="btn" onClick={onClose}>닫기</button>
      </div>
    </Modal>
  );
}
