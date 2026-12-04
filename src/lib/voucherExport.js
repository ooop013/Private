// 세무 확인·감사 대비 일괄 내보내기.
// 기간(시작월~종료월)을 고르면 하나의 ZIP으로 만든다.
//   ① 재료비·경비 내역 CSV (UTF-8 BOM, 엑셀에서 한글 안 깨지게)
//   ② 증빙 캡처 이미지 (증빙사진/YYYY-MM-DD_제목.jpg)
//   ③ 인쇄·PDF 저장용 증빙모음_목차.html
//
// 사진은 브라우저에서 Supabase 스토리지로부터 직접 받아 ZIP에 담는다.
// (서버 함수 없이 동작해야 무료 플랜·정적 호스팅에서도 쓸 수 있다.)

import JSZip from "jszip";
import { supabase } from "./supabase";
import { VOUCHER_BUCKET } from "./vouchers";

const pad = (n) => String(n).padStart(2, "0");

// 'YYYY-MM' → 'YYYY-MM-01'
export function monthStart(ym) {
  return /^\d{4}-\d{2}$/.test(String(ym || "")) ? `${ym}-01` : "";
}

// 'YYYY-MM' → 그 달 마지막 날
export function monthEnd(ym) {
  if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return "";
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${y}-${pad(m)}-${pad(last)}`;
}

export function validateRange(fromYm, toYm) {
  if (!monthStart(fromYm) || !monthStart(toYm)) return "시작월과 종료월을 모두 선택하세요.";
  if (fromYm > toYm) return "시작월이 종료월보다 늦을 수 없습니다.";
  return "";
}

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const won = (n) => new Intl.NumberFormat("ko-KR").format(Math.round(Number(n) || 0));

function extOf(name, type) {
  const fromName = String(name || "").includes(".") ? String(name).split(".").pop().toLowerCase() : "";
  if (fromName) return fromName;
  if (type === "application/pdf") return "pdf";
  return "jpg";
}

// 파일명에 쓸 수 없는 글자만 지운다.
const safeName = (s) =>
  String(s || "")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "_")
    .slice(0, 60);

export function imageName(voucher, file, index = 0) {
  const suffix = voucher.files.length > 1 ? `-${index + 1}` : "";
  return `증빙사진/${voucher.date}_${safeName(voucher.title || "증빙")}${suffix}.${extOf(file.name, file.type)}`;
}

export function legacyReceiptName(expense) {
  return `증빙사진/${expense.expense_date}_${safeName(expense.category || "재료비")}_영수증.${extOf(
    expense.receipt_path
  )}`;
}

// ── CSV ───────────────────────────────────────────────────────
// 재료비(expenses) 한 줄마다, 연결된 증빙 파일명을 함께 적는다.
export function buildExpenseCsv(expenses, vouchers, from, to) {
  const byExpense = {};
  const standalone = [];
  vouchers.forEach((v) => {
    if (v.expenseId) {
      byExpense[v.expenseId] = byExpense[v.expenseId] || [];
      byExpense[v.expenseId].push(v);
    } else {
      standalone.push(v);
    }
  });

  const head = ["날짜", "구분", "품목", "메모", "금액", "증빙 파일명", "증빙 제목", "비고"];
  const lines = [head.map(csvCell).join(",")];

  [...expenses]
    .sort((a, b) => String(a.expense_date).localeCompare(String(b.expense_date)))
    .forEach((r) => {
      const linked = byExpense[r.id] ?? [];
      const names = [];
      if (r.receipt_path) names.push(legacyReceiptName(r));
      linked.forEach((v) => v.files.forEach((f, i) => names.push(imageName(v, f, i))));
      lines.push(
        [
          r.expense_date,
          r.kind === "material" ? "재료비" : "경비",
          r.category ?? "",
          r.memo ?? "",
          Number(r.amount) || 0,
          names.join(" / "),
          linked.map((v) => v.title).join(" / "),
          r.receipt_path ? "영수증 사진 등록됨" : "",
        ]
          .map(csvCell)
          .join(",")
      );
    });

  // 재료비 항목에 연결하지 않은 단독 증빙도 내역에 남긴다(금액 미상 가능).
  standalone.forEach((v) => {
    lines.push(
      [
        v.date,
        "단독 증빙",
        "",
        v.memo ?? "",
        v.amount == null ? "" : Number(v.amount),
        v.files.map((f, i) => imageName(v, f, i)).join(" / "),
        v.title,
        "재료비 항목 미연결",
      ]
        .map(csvCell)
        .join(",")
    );
  });

  const total = expenses.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  lines.push("");
  lines.push([`합계`, "", "", "", total, "", "", `${from} ~ ${to}`].map(csvCell).join(","));

  // 엑셀에서 한글이 깨지지 않게 UTF-8 BOM을 붙인다.
  return "\uFEFF" + lines.join("\r\n");
}

// ── 목차 HTML (인쇄·PDF용) ──────────────────────────────────
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function buildIndexHtml({ from, to, expenses, entries }) {
  const total = expenses.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const rows = entries
    .map((e) => {
      const v = e.voucher;
      return `<tr>
      <td class="num">${esc(v.date)}</td>
      <td>${esc(v.title)}</td>
      <td>${esc(v.memo || "")}</td>
      <td class="num r">${v.amount == null ? "-" : esc(won(v.amount))}</td>
      <td>${esc(e.expenseLabel || "단독 증빙")}</td>
      <td class="num">${e.files.length}장</td>
    </tr>`;
    })
    .join("\n");

  const expenseRows = [...expenses]
    .sort((a, b) => String(a.expense_date).localeCompare(String(b.expense_date)))
    .map(
      (r) => `<tr>
      <td class="num">${esc(r.expense_date)}</td>
      <td>${esc(r.category || "")}</td>
      <td>${esc(r.memo || "")}</td>
      <td class="num r">${esc(won(r.amount))}</td>
      <td>${r.receipt_path || (entries.some((e) => e.voucher.expenseId === r.id)) ? "있음" : "없음"}</td>
    </tr>`
    )
    .join("\n");

  const sections = entries
    .map((e, i) => {
      const v = e.voucher;
      const imgs = e.files
        .map(
          (f) =>
            `<figure><img src="${esc(f.zipPath)}" alt="${esc(v.title)}" /><figcaption>${esc(
              f.zipPath.split("/").pop()
            )}</figcaption></figure>`
        )
        .join("\n");
      return `<section class="voucher">
        <h2>${i + 1}. ${esc(v.title)}</h2>
        <table class="meta">
          <tr><th>날짜</th><td>${esc(v.date)}</td><th>금액</th><td>${v.amount == null ? "미상" : esc(won(v.amount))}</td></tr>
          <tr><th>연결 재료비</th><td colspan="3">${esc(e.expenseLabel || "단독 증빙")}</td></tr>
          <tr><th>메모</th><td colspan="3">${esc(v.memo || "-")}</td></tr>
        </table>
        ${imgs}
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>증빙모음 ${esc(from)} ~ ${esc(to)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; color: #111; margin: 0; padding: 24px; font-size: 12px; line-height: 1.6; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .sub { color: #555; margin-bottom: 18px; }
  h2 { font-size: 14px; margin: 26px 0 8px; border-bottom: 2px solid #111; padding-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #eee; font-weight: 700; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .r { text-align: right; }
  .summary { background: #f6f6f6; padding: 8px 10px; border: 1px solid #ccc; margin-bottom: 14px; }
  .voucher { page-break-before: always; }
  figure { margin: 10px 0; page-break-inside: avoid; text-align: center; }
  figure img { max-width: 100%; max-height: 200mm; border: 1px solid #bbb; }
  figcaption { color: #666; font-size: 10px; margin-top: 3px; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <h1>증빙모음 (감사자료)</h1>
  <div class="sub">기간 ${esc(from)} ~ ${esc(to)} · Room9</div>
  <div class="summary">
    재료비·경비 ${expenses.length}건 / ${esc(won(total))}<br />
    증빙 ${entries.length}건 · 사진 ${entries.reduce((a, e) => a + e.files.length, 0)}장<br />
    작성일 ${esc(new Date().toISOString().slice(0, 10))}
  </div>
  <p class="no-print">이 파일은 그대로 인쇄하거나 PDF로 저장하면 됩니다. 사진은 같은 ZIP 안의 <b>증빙사진</b> 폴더를 참조합니다.</p>

  <h2>1. 재료비·경비 내역</h2>
  <table>
    <thead><tr><th>날짜</th><th>품목</th><th>메모</th><th class="r">금액</th><th>증빙</th></tr></thead>
    <tbody>
${expenseRows || '<tr><td colspan="5">해당 기간에 재료비 내역이 없습니다.</td></tr>'}
    </tbody>
  </table>

  <h2>2. 증빙 목록</h2>
  <table>
    <thead><tr><th>날짜</th><th>제목</th><th>메모</th><th class="r">금액</th><th>연결 재료비</th><th>장수</th></tr></thead>
    <tbody>
${rows || '<tr><td colspan="6">해당 기간에 증빙이 없습니다.</td></tr>'}
    </tbody>
  </table>

  <h2>3. 증빙 원본</h2>
${sections || "<p>해당 기간에 증빙이 없습니다.</p>"}
</body>
</html>`;
}

// ── ZIP 만들기 ───────────────────────────────────────────────
async function downloadBlob(bucket, path) {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) throw new Error(error?.message || "사진을 받지 못했습니다.");
  return data;
}

// limit: 컬렉션을 다 합치지 않고 주어진 개수만 처리(테스트용).
export async function buildAuditZip({ from, to, expenses, vouchers, onProgress }) {
  const zip = new JSZip();
  const entries = vouchers.map((v) => ({
    voucher: v,
    expenseLabel: "",
    files: v.files.map((f, i) => ({ file: f, zipPath: imageName(v, f, i) })),
  }));

  const byId = {};
  expenses.forEach((r) => {
    byId[r.id] = r;
  });
  entries.forEach((e) => {
    const r = e.voucher.expenseId ? byId[e.voucher.expenseId] : null;
    e.expenseLabel = r ? `${r.expense_date} · ${r.category || "재료비"} · ${won(r.amount)}` : "";
  });

  // 기존 재료비 영수증(증빙보관함 이전에 등록한 사진)도 함께 넣는다.
  const legacy = expenses.filter((r) => r.receipt_path);
  const jobs = [];
  entries.forEach((e) => e.files.forEach((f) => jobs.push({ path: f.file.path, zipPath: f.zipPath })));
  legacy.forEach((r) => jobs.push({ path: r.receipt_path, zipPath: legacyReceiptName(r) }));

  let done = 0;
  const failed = [];
  for (const job of jobs) {
    try {
      const blob = await downloadBlob(VOUCHER_BUCKET, job.path);
      zip.file(job.zipPath, blob);
    } catch (e) {
      failed.push(`${job.zipPath} (${e.message})`);
    }
    done += 1;
    onProgress?.({ done, total: jobs.length });
  }

  zip.file(
    `재료비내역_${from}_${to}.csv`,
    buildExpenseCsv(expenses, vouchers, from, to)
  );
  zip.file(
    "증빙모음_목차.html",
    buildIndexHtml({ from, to, expenses, entries })
  );
  zip.file(
    "읽어주세요.txt",
    [
      "Room9 증빙모음(감사자료)",
      `기간: ${from} ~ ${to}`,
      `만든 날: ${new Date().toLocaleString("ko-KR")}`,
      "",
      "· 재료비내역_*.csv — 엑셀에서 바로 열립니다(UTF-8). '증빙 파일명' 열에 사진 파일 이름이 적혀 있습니다.",
      "· 증빙사진/ — 증빙 캡처·영수증 원본입니다.",
      "· 증빙모음_목차.html — 브라우저로 열어 인쇄하거나 PDF로 저장하면 목차+사진이 한 문서가 됩니다.",
      failed.length ? `\n받지 못한 사진 ${failed.length}장:\n- ${failed.join("\n- ")}` : "",
    ].join("\n")
  );

  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { blob, failed, fileCount: jobs.length - failed.length };
}

export function downloadZip(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
