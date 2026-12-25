import { jsPDF } from 'jspdf';
// Impor langsung inti pembuat QR (tanpa renderer Node/canvas) agar aman di Workers.
import QRCodeCore from 'qrcode/lib/core/qrcode.js';
import type { SchoolSettingRow } from '../types';
import type { DocumentPage, ExportLogo, ExportPayload } from './types';

const PT = 0.352778; // mm per point
type RGB = [number, number, number];

const COLOR = {
  kopBlue: [11, 87, 208] as RGB,
  text: [31, 31, 31] as RGB,
  gray: [68, 71, 70] as RGB,
  border: [196, 199, 197] as RGB,
  headFill: [240, 244, 249] as RGB,
  evenFill: [250, 251, 253] as RGB,
  white: [255, 255, 255] as RGB,
  offHeadFill: [252, 232, 230] as RGB,
  offHeadText: [197, 34, 31] as RGB,
};

const CODE_COLORS: Record<string, { text: RGB; bg: RGB }> = {
  H: { text: [19, 115, 51], bg: [230, 244, 234] },
  T: { text: [176, 96, 0], bg: [254, 247, 224] },
  S: { text: [11, 87, 208], bg: [232, 240, 254] },
  I: { text: [11, 87, 208], bg: [232, 240, 254] },
  D: { text: [11, 87, 208], bg: [232, 240, 254] },
  A: { text: [197, 34, 31], bg: [252, 232, 230] },
  L: { text: [116, 119, 117], bg: [241, 243, 244] },
};

function clean(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/** Ganti karakter di luar Latin-1 yang tidak didukung font standar PDF. */
function pdfSafe(value: string): string {
  return value
    .replace(/\u2014/g, '—')
    .replace(/\u2013/g, '–')
    .replace(/\u2026/g, '...')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

function setColor(doc: jsPDF, method: 'setTextColor' | 'setFillColor' | 'setDrawColor', rgb: RGB): void {
  if (method === 'setTextColor') doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  else if (method === 'setFillColor') doc.setFillColor(rgb[0], rgb[1], rgb[2]);
  else doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
}

/** Potong teks agar muat pada lebar tertentu (font aktif harus sudah diset). */
function fitText(doc: jsPDF, text: string, maxWidth: number): string {
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && doc.getTextWidth(`${cut}...`) > maxWidth) cut = cut.slice(0, -1);
  return `${cut}...`;
}

function splitLines(doc: jsPDF, text: string, maxWidth: number): string[] {
  if (!text) return [''];
  const lines = doc.splitTextToSize(pdfSafe(text), Math.max(maxWidth, 2)) as string[];
  return lines.length ? lines : [''];
}

function computeColWidths(
  doc: jsPDF,
  headers: string[],
  rows: (string | number)[][],
  contentW: number,
  fontSize: number,
): { widths: number[]; wrappable: boolean[] } {
  const padX = 1.6;
  const n = headers.length;
  const flexNames = new Set(['Nama', 'Nama Guru', 'Nama Siswa', 'Catatan', 'Jabatan', 'Kelas', 'Mapel', 'Keterangan']);
  const wrappable = headers.map((h) => flexNames.has(h));

  doc.setFontSize(fontSize);
  doc.setFont('helvetica', 'bold');
  const headerW = headers.map((h) => doc.getTextWidth(pdfSafe(h)) + 2 * padX + 0.8);
  doc.setFont('helvetica', 'normal');
  const desired = headerW.slice();
  for (const row of rows) {
    for (let i = 0; i < n && i < row.length; i++) {
      const w = doc.getTextWidth(pdfSafe(clean(row[i])));
      if (w > 0) desired[i] = Math.max(desired[i], w + 2 * padX + 0.6);
    }
  }
  for (let i = 0; i < n; i++) desired[i] = Math.min(desired[i], contentW * 0.45);

  const minW = headers.map((_, i) => (wrappable[i] ? headerW[i] : desired[i]));
  let total = desired.reduce((a, b) => a + b, 0);

  if (total < contentW) {
    const flexIdx = wrappable.map((w, i) => (w ? i : -1)).filter((i) => i >= 0);
    const targets = flexIdx.length ? flexIdx : desired.map((_, i) => i);
    const extra = contentW - total;
    const targetSum = targets.reduce((a, i) => a + desired[i], 0) || 1;
    for (const i of targets) desired[i] += (extra * desired[i]) / targetSum;
    total = contentW;
  } else if (total > contentW) {
    let excess = total - contentW;
    const cap = desired.map((w, i) => Math.max(0, w - minW[i]));
    const totalCap = cap.reduce((a, b) => a + b, 0);
    if (totalCap >= excess) {
      for (let i = 0; i < n; i++) desired[i] -= (excess * cap[i]) / totalCap;
    } else {
      for (let i = 0; i < n; i++) desired[i] = minW[i];
      excess -= totalCap;
      const floor = 5;
      const cap2 = desired.map((w) => Math.max(0, w - floor));
      const sum2 = cap2.reduce((a, b) => a + b, 0);
      if (sum2 > 0) {
        for (let i = 0; i < n; i++) desired[i] -= Math.min(desired[i] - floor, (excess * cap2[i]) / sum2);
      }
    }
  }

  // Normalisasi agar total persis sama dengan lebar konten.
  const sum = desired.reduce((a, b) => a + b, 0);
  const scale = sum > 0 ? contentW / sum : 1;
  const widths = desired.map((w) => Math.round(w * scale * 100) / 100);
  const diff = Math.round((contentW - widths.reduce((a, b) => a + b, 0)) * 100) / 100;
  widths[widths.length - 1] = Math.round((widths[widths.length - 1] + diff) * 100) / 100;
  return { widths, wrappable };
}

interface TableOptions {
  headers: string[];
  rows: (string | number)[][];
  summaryRow: (string | number)[] | null;
  colWidths: number[];
  wrappable: boolean[];
  centerSet: Set<number>;
  rightSet: Set<number>;
  matrix: boolean;
  leadCount: number;
  offDaySet: Set<number>;
  fontSize: number;
  padX: number;
  padY: number;
  left: number;
  contentW: number;
  topY: number;
  bottomY: number;
  orientation: 'portrait' | 'landscape';
  marginTop: number;
  marginLeft: number;
  contTitle: string;
  contSubtitle: string;
  logo: ExportLogo | null | undefined;
}

function renderTable(doc: jsPDF, o: TableOptions): number {
  const lineH = o.fontSize * PT * 1.3;
  let y = o.topY;
  const xs: number[] = [];
  {
    let acc = o.left;
    for (const w of o.colWidths) {
      xs.push(acc);
      acc += w;
    }
  }

  const drawRow = (cells: (string | number)[], kind: 'head' | 'body' | 'foot', rowIndex: number): void => {
    const bold = kind !== 'body';
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(o.fontSize);
    const n = o.headers.length;
    const allLines: string[][] = [];
    let maxLines = 1;
    for (let i = 0; i < n; i++) {
      const raw = pdfSafe(clean(cells[i]));
      const avail = o.colWidths[i] - 2 * o.padX;
      let lines: string[];
      if (o.wrappable[i]) lines = splitLines(doc, raw, avail);
      else lines = [fitText(doc, raw, avail)];
      allLines.push(lines);
      if (lines.length > maxLines) maxLines = lines.length;
    }
    const rowH = maxLines * lineH + 2 * o.padY;
    if (y + rowH > o.bottomY) {
      // Halaman lanjutan
      doc.addPage('a4', o.orientation);
      y = o.marginTop;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      setColor(doc, 'setTextColor', COLOR.kopBlue);
      doc.text(pdfSafe(o.contTitle), o.marginLeft, y, { baseline: 'top' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      setColor(doc, 'setTextColor', COLOR.gray);
      doc.text(pdfSafe(o.contSubtitle), o.marginLeft, y + 4.3, { baseline: 'top' });
      y += 6.4;
      drawRow(o.headers, 'head', 0);
    }

    for (let i = 0; i < n; i++) {
      const x = xs[i];
      const w = o.colWidths[i];
      let fill: RGB | null = null;
      let textColor: RGB = COLOR.text;
      if (kind === 'head') {
        if (o.matrix && o.offDaySet.has(i)) {
          fill = COLOR.offHeadFill;
          textColor = COLOR.offHeadText;
        } else {
          fill = COLOR.headFill;
        }
      } else if (kind === 'foot') {
        fill = COLOR.headFill;
      } else if (o.matrix) {
        if (rowIndex % 2 === 1) fill = COLOR.evenFill;
        const code = clean(cells[i]);
        const codeColor = CODE_COLORS[code];
        if (codeColor && i >= o.leadCount) {
          fill = codeColor.bg;
          textColor = codeColor.text;
        }
      } else if (rowIndex % 2 === 1) {
        fill = COLOR.evenFill;
      }

      if (fill) {
        setColor(doc, 'setFillColor', fill);
        doc.rect(x, y, w, rowH, 'F');
      }
      setColor(doc, 'setDrawColor', COLOR.border);
      doc.setLineWidth(0.4);
      doc.rect(x, y, w, rowH, 'S');

      let align: 'left' | 'center' | 'right' = 'left';
      let cellBold = bold;
      if (o.matrix) {
        if (i < o.leadCount) align = i === 0 ? 'center' : 'left';
        else if (i === n - 1) align = 'right';
        else align = 'center';
        if (kind === 'body' && i >= o.leadCount) cellBold = true;
      } else if (o.centerSet.has(i)) {
        align = 'center';
      } else if (o.rightSet.has(i)) {
        align = 'right';
      }

      doc.setFont('helvetica', cellBold ? 'bold' : 'normal');
      doc.setFontSize(o.fontSize);
      setColor(doc, 'setTextColor', textColor);
      const lines = allLines[i];
      const blockH = lines.length * lineH;
      const startCenter = y + (rowH - blockH) / 2 + lineH / 2;
      const tx = align === 'left' ? x + o.padX : align === 'center' ? x + w / 2 : x + w - o.padX;
      lines.forEach((line, li) => {
        doc.text(line, tx, startCenter + li * lineH, { align, baseline: 'middle' });
      });
    }
    y += rowH;
  };

  drawRow(o.headers, 'head', 0);
  o.rows.forEach((row, idx) => drawRow(row, 'body', idx));
  if (o.rows.length === 0) {
    // Baris kosong "Tidak ada data pada periode yang dipilih."
    const emptyCells = o.headers.map((_, i) => (i === 0 ? 'Tidak ada data pada periode yang dipilih.' : ''));
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(o.fontSize);
    const rowH = lineH + 2 * o.padY;
    if (y + rowH > o.bottomY) {
      doc.addPage('a4', o.orientation);
      y = o.marginTop;
      drawRow(o.headers, 'head', 0);
    }
    setColor(doc, 'setDrawColor', COLOR.border);
    doc.setLineWidth(0.4);
    doc.rect(o.left, y, o.colWidths.reduce((a, b) => a + b, 0), rowH, 'S');
    setColor(doc, 'setTextColor', COLOR.text);
    doc.text(emptyCells[0], o.left + o.contentW / 2, y + rowH / 2, { align: 'center', baseline: 'middle' });
    y += rowH;
  }
  if (o.summaryRow) drawRow(o.summaryRow, 'foot', 0);
  return y;
}

interface PageDrawOpts {
  compact: boolean;
  orientation: 'portrait' | 'landscape';
}

function drawOneReportPage(doc: jsPDF, payload: ExportPayload, page: DocumentPage, opts: PageDrawOpts): void {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const matrix = Boolean(page.isMatrix);
  const margin = matrix ? { t: 10, b: 10, l: 8, r: 8 } : { t: 12, b: 12, l: 12, r: 12 };
  const contentW = pageW - margin.l - margin.r;
  const bottomY = pageH - margin.b;
  const compact = opts.compact;

  let y = margin.t;

  // ---------- Kop sekolah ----------
  const logoSize = compact ? 10.6 : 12.2;
  let textX = margin.l;
  if (payload.logo) {
    try {
      doc.addImage(payload.logo.dataUrl, payload.logo.format, margin.l, y, logoSize, logoSize);
      textX = margin.l + logoSize + 2.8;
    } catch {
      textX = margin.l;
    }
  }
  const kopTitleSize = compact ? 9.8 : 11.3;
  const kopMetaSize = 7.1;
  const maxTextW = pageW - margin.r - textX;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(kopTitleSize);
  setColor(doc, 'setTextColor', COLOR.kopBlue);
  const nameLines = splitLines(doc, payload.setting.name, maxTextW);
  let ty = y;
  for (const line of nameLines) {
    doc.text(line, textX, ty, { baseline: 'top' });
    ty += kopTitleSize * PT * 1.2;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(kopMetaSize);
  setColor(doc, 'setTextColor', COLOR.gray);
  const addressLine = `${payload.setting.address || `NPSN: ${payload.setting.npsn}`} | NPSN: ${payload.setting.npsn}`;
  const addrLines = splitLines(doc, addressLine, maxTextW);
  ty += 0.6;
  for (const line of addrLines) {
    doc.text(line, textX, ty, { baseline: 'top' });
    ty += kopMetaSize * PT * 1.35;
  }
  const kopBottom = Math.max(ty, payload.logo ? y + logoSize : 0);
  y = kopBottom + (compact ? 1.5 : 2.1);
  setColor(doc, 'setDrawColor', COLOR.kopBlue);
  doc.setLineWidth(1.6);
  doc.line(margin.l, y, pageW - margin.r, y);
  y += compact ? 2.1 : 3.2;

  // ---------- Meta laporan ----------
  const titleSize = compact ? 8.3 : 9;
  const metaSize = compact ? 6.75 : 7.5;
  setColor(doc, 'setTextColor', COLOR.text);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titleSize);
  const titleLines = splitLines(doc, page.title, contentW);
  for (const line of titleLines) {
    doc.text(line, margin.l, y, { baseline: 'top' });
    y += titleSize * PT * 1.35;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(metaSize);
  const metaLine = `${page.periodLabel} | Sasaran: ${page.targetLabel} | Dicetak: ${payload.printedAt}`;
  const metaLines = splitLines(doc, metaLine, contentW);
  for (const line of metaLines) {
    doc.text(line, margin.l, y, { baseline: 'top' });
    y += metaSize * PT * 1.4;
  }
  y += compact ? 1.2 : 1.9;

  // ---------- Tabel ----------
  const headers = page.headers.map((h) => clean(h));
  const rows = page.rows;
  let tableBottom: number;
  if (matrix) {
    const dayIdx: number[] = [];
    headers.forEach((h, i) => {
      if (/^\d+$/.test(h)) dayIdx.push(i);
    });
    const leadCount = dayIdx.length ? dayIdx[0] : Math.min(3, headers.length);
    const summaryStart = dayIdx.length ? dayIdx[dayIdx.length - 1] + 1 : headers.length;
    const leadWidths = leadCount >= 3 ? [5.2, 27, 16.5] : [5.2, 27];
    const summaryCount = headers.length - summaryStart;
    const summaryWidths: number[] = [];
    for (let i = 0; i < summaryCount; i++) summaryWidths.push(i === summaryCount - 1 ? 7.6 : 5.2);
    const leadSum = leadWidths.reduce((a, b) => a + b, 0);
    const summarySum = summaryWidths.reduce((a, b) => a + b, 0);
    const dayCount = Math.max(1, summaryStart - leadCount);
    const dayW = (contentW - leadSum - summarySum) / dayCount;
    const colWidths = [...leadWidths.slice(0, leadCount), ...new Array(dayCount).fill(dayW), ...summaryWidths];
    const wrappable = colWidths.map((_, i) => i > 0 && i < leadCount);
    const centerSet = new Set<number>();
    const rightSet = new Set<number>();
    const offDaySet = new Set<number>(page.offDayCols ?? []);
    tableBottom = renderTable(doc, {
      headers,
      rows,
      summaryRow: page.summaryRow ?? null,
      colWidths,
      wrappable,
      centerSet,
      rightSet,
      matrix: true,
      leadCount,
      offDaySet,
      fontSize: 5.25,
      padX: 0.5,
      padY: 0.65,
      left: margin.l,
      contentW,
      topY: y,
      bottomY,
      orientation: opts.orientation,
      marginTop: margin.t,
      marginLeft: margin.l,
      contTitle: payload.setting.name,
      contSubtitle: `${page.title} — ${page.periodLabel} — ${page.targetLabel} (lanjutan)`,
      logo: payload.logo,
    });
  } else {
    const fontSize = compact ? 6.6 : 7.4;
    const { widths, wrappable } = computeColWidths(doc, headers, rows, contentW, fontSize);
    tableBottom = renderTable(doc, {
      headers,
      rows,
      summaryRow: page.summaryRow ?? null,
      colWidths: widths,
      wrappable,
      centerSet: new Set(page.centerCols ?? []),
      rightSet: new Set(page.rightCols ?? []),
      matrix: false,
      leadCount: 0,
      offDaySet: new Set<number>(),
      fontSize,
      padX: 1.5,
      padY: compact ? 0.55 : 0.9,
      left: margin.l,
      contentW,
      topY: y,
      bottomY,
      orientation: opts.orientation,
      marginTop: margin.t,
      marginLeft: margin.l,
      contTitle: payload.setting.name,
      contSubtitle: `${page.title} — ${page.periodLabel} — ${page.targetLabel} (lanjutan)`,
      logo: payload.logo,
    });
  }
  y = tableBottom;

  // ---------- Catatan ringkasan ----------
  if (page.summaryNote) {
    const noteSize = compact ? 6.4 : 6.75;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(noteSize);
    const lines = splitLines(doc, page.summaryNote, contentW - 3.6);
    const lineH = noteSize * PT * 1.35;
    const boxH = lines.length * lineH + 2.4;
    if (y + 1.8 + boxH > bottomY) {
      doc.addPage('a4', opts.orientation);
      y = margin.t;
    } else {
      y += 1.8;
    }
    setColor(doc, 'setFillColor', COLOR.headFill);
    doc.rect(margin.l, y, contentW, boxH, 'F');
    setColor(doc, 'setDrawColor', COLOR.border);
    doc.setLineWidth(0.4);
    doc.rect(margin.l, y, contentW, boxH, 'S');
    setColor(doc, 'setTextColor', COLOR.text);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(noteSize);
    lines.forEach((line, i) => {
      doc.text(line, margin.l + 1.8, y + 1.2 + lineH * (i + 0.5), { baseline: 'middle' });
    });
    y += boxH;
  }

  // ---------- Legenda ----------
  if (page.legend) {
    const legendSize = 6.4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(legendSize);
    const lines = splitLines(doc, page.legend, contentW);
    const lineH = legendSize * PT * 1.4;
    if (y + 1.4 + lines.length * lineH > bottomY) {
      doc.addPage('a4', opts.orientation);
      y = margin.t;
    } else {
      y += 1.4;
    }
    setColor(doc, 'setTextColor', COLOR.gray);
    lines.forEach((line, i) => {
      doc.text(line, margin.l, y + lineH * (i + 0.5), { baseline: 'middle' });
    });
    y += lines.length * lineH;
  }

  // ---------- Tanda tangan ----------
  const sigSize = compact ? 6.7 : 7.3;
  const sigLineH = sigSize * PT * 1.45;
  const gap = compact ? 9 : 12.2;
  const sigBlockH = sigLineH * 2 + gap + sigLineH * 2;
  if (y + gap + sigBlockH > bottomY) {
    doc.addPage('a4', opts.orientation);
    y = margin.t + 1;
  } else {
    y += compact ? 3.4 : 5.8;
  }

  const drawSignBlock = (x: number, lines: { text: string; bold?: boolean }[], withGapAfter: number): void => {
    let sy = y;
    lines.forEach((line, i) => {
      doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
      doc.setFontSize(sigSize);
      setColor(doc, 'setTextColor', COLOR.text);
      doc.text(pdfSafe(line.text), x, sy, { baseline: 'top' });
      sy += i === withGapAfter ? gap : sigLineH;
    });
  };

  if (page.homeroomSignatory) {
    const hs = page.homeroomSignatory;
    const leftLines: { text: string; bold?: boolean }[] = [
      { text: ' ' },
      { text: `Wali Kelas ${hs.className},` },
      { text: ' ' },
      { text: hs.name, bold: true },
    ];
    if (hs.nip) leftLines.push({ text: `PegID. ${hs.nip}` });
    drawSignBlock(margin.l, leftLines, 2);
  }

  // Blok kanan rata kanan pada lebar 60.8mm di sisi kanan konten.
  const boxW = 60.8;
  const boxLeft = pageW - margin.r - boxW;
  const rightLines: { text: string; bold?: boolean }[] = [
    { text: payload.signedDate },
    { text: `Mengetahui, ${payload.principalTitle}` },
    { text: ' ' },
    { text: payload.setting.principal_name ?? '', bold: true },
  ];
  if (payload.setting.principal_nip) rightLines.push({ text: `PegID. ${payload.setting.principal_nip}` });

  // Hitung blok kanan rata kanan: gambar per baris dengan posisi x dihitung dari lebar teks.
  let sy = y;
  doc.setFontSize(sigSize);
  rightLines.forEach((line, i) => {
    doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
    const text = pdfSafe(line.text).trim();
    if (text) {
      const w = doc.getTextWidth(text);
      const tx = boxLeft + boxW - w;
      doc.text(text, Math.max(boxLeft, tx), sy, { baseline: 'top' });
    }
    sy += i === 2 ? gap : sigLineH;
  });
}

/** PDF laporan kehadiran (A4 portrait/landscape, mendukung multi-halaman). */
export function drawAttendanceReportPdf(payload: ExportPayload): Uint8Array {
  const multi = Boolean(payload.documentPages && payload.documentPages.length > 0);
  const matrix = Boolean(payload.matrix) && !multi;
  const orientation: 'portrait' | 'landscape' = matrix ? 'landscape' : 'portrait';
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation });
  const pages: DocumentPage[] = multi
    ? (payload.documentPages as DocumentPage[])
    : [
        {
          title: payload.title,
          periodLabel: payload.periodLabel,
          targetLabel: payload.targetLabel,
          headers: payload.headers,
          rows: payload.rows,
          summaryRow: payload.summaryRow ?? null,
          summaryNote: payload.summaryNote ?? null,
          centerCols: payload.centerCols,
          rightCols: payload.rightCols,
          isMatrix: payload.matrix,
          legend: payload.legend ?? null,
          offDayCols: payload.offDayCols,
          homeroomSignatory: payload.homeroomSignatory ?? null,
        },
      ];

  pages.forEach((pageDef, idx) => {
    if (idx > 0) doc.addPage('a4', orientation);
    drawOneReportPage(doc, payload, pageDef, { compact: multi, orientation });
  });

  return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
}

// =====================================================================
// Kartu QR (CR80) — 2 kolom x 5 baris per halaman A4
// =====================================================================

export interface QrCardItem {
  name: string;
  identifier: string;
  sub: string;
  token: string;
  badge: string;
}

function drawQrVector(doc: jsPDF, text: string, x: number, y: number, size: number): void {
  const qr = QRCodeCore.create(text, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const n = modules.size;
  const quiet = 4;
  const cell = size / (n + quiet * 2);
  setColor(doc, 'setFillColor', COLOR.white);
  doc.rect(x, y, size, size, 'F');
  setColor(doc, 'setFillColor', [0, 0, 0]);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const dark = typeof modules.get === 'function' ? modules.get(r, c) : modules.data[r * n + c];
      if (dark) {
        doc.rect(x + (c + quiet) * cell, y + (r + quiet) * cell, cell * 1.03, cell * 1.03, 'F');
      }
    }
  }
}

function drawQrCard(doc: jsPDF, card: QrCardItem, setting: SchoolSettingRow, x: number, y: number): void {
  const W = 85.6;
  const H = 53.98;
  const bannerH = 6.9;
  const footerH = 4.8;
  const bodyTop = y + bannerH;
  const bodyBottom = y + H - 0.3 - footerH;
  const bodyH = bodyBottom - bodyTop;

  // Latar putih
  setColor(doc, 'setFillColor', COLOR.white);
  doc.rect(x, y, W, H, 'F');

  // QR vektor
  const qrSize = 29;
  const qrX = x + 3;
  const qrY = bodyTop + (bodyH - qrSize) / 2;
  drawQrVector(doc, card.token, qrX, qrY, qrSize);

  // Kolom info
  const infoX = qrX + qrSize + 2.8;
  const infoW = x + W - 3 - infoX;
  const nameSize = 9.75;
  const metaSize = 7.05;
  const nameLH = nameSize * PT * 1.24;
  const metaLH = metaSize * PT * 1.45;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(nameSize);
  let nameLines = splitLines(doc, card.name, infoW);
  if (nameLines.length > 2) nameLines = nameLines.slice(0, 2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(metaSize);
  const idLine = fitText(doc, pdfSafe(card.identifier), infoW);
  const subLine = fitText(doc, pdfSafe(card.sub), infoW);

  const totalH = nameLines.length * nameLH + 1.2 + metaLH * 2;
  let ty = bodyTop + Math.max(0, (bodyH - totalH) / 2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(nameSize);
  doc.setTextColor(20, 32, 15);
  for (const line of nameLines) {
    doc.text(line, infoX, ty, { baseline: 'top' });
    ty += nameLH;
  }
  ty += 1.2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(metaSize);
  doc.setTextColor(43, 54, 39);
  doc.text(idLine, infoX, ty, { baseline: 'top' });
  ty += metaLH;
  doc.text(subLine, infoX, ty, { baseline: 'top' });

  // Banner atas
  setColor(doc, 'setFillColor', [219, 234, 212]);
  doc.rect(x + 0.3, y + 0.3, W - 0.6, bannerH - 0.3, 'F');
  setColor(doc, 'setDrawColor', [185, 205, 176]);
  doc.setLineWidth(0.7);
  doc.line(x + 0.3, y + bannerH, x + W - 0.3, y + bannerH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.7);
  doc.setTextColor(36, 57, 31);
  const badgeW = doc.getTextWidth(card.badge);
  doc.text(pdfSafe(card.badge), x + W - 3, y + 0.3 + (bannerH - 0.3) / 2, { align: 'right', baseline: 'middle' });
  const schoolLine = fitText(doc, pdfSafe(setting.name), W - 6 - badgeW - 3);
  doc.text(schoolLine, x + 3, y + 0.3 + (bannerH - 0.3) / 2, { baseline: 'middle' });

  // Footer token
  const footerY = y + H - 0.3 - footerH;
  setColor(doc, 'setFillColor', [241, 244, 239]);
  doc.rect(x + 0.3, footerY, W - 0.6, footerH, 'F');
  setColor(doc, 'setDrawColor', [201, 212, 196]);
  doc.setLineWidth(0.7);
  doc.line(x + 0.3, footerY, x + W - 0.3, footerY);
  doc.setFont('courier', 'normal');
  doc.setFontSize(5.4);
  doc.setTextColor(58, 69, 54);
  doc.text(fitText(doc, card.token, W - 6), x + 3, footerY + footerH / 2, { baseline: 'middle' });

  // Bingkai kartu (digambar terakhir agar sudut membulat rapi)
  setColor(doc, 'setDrawColor', [63, 85, 56]);
  doc.setLineWidth(0.85);
  doc.roundedRect(x, y, W, H, 2.6, 2.6, 'S');
}

/** PDF kartu QR siswa/guru (CR80, 10 kartu per halaman A4). */
export function drawQrCardsPdf(setting: SchoolSettingRow, _logo: ExportLogo | null, cards: QrCardItem[]): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = 210;
  const left = 8;
  const top = 5;
  const cardW = 85.6;
  const cardH = 53.98;
  const rowGap = 1.6;
  const perPage = 10;

  if (cards.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Tidak ada data kartu QR.', left, top + 5);
    return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
  }

  const pages = Math.ceil(cards.length / perPage);
  const cellW = (pageW - left * 2) / 2;
  for (let p = 0; p < pages; p++) {
    if (p > 0) doc.addPage('a4', 'portrait');
    const slice = cards.slice(p * perPage, p * perPage + perPage);
    slice.forEach((card, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = left + col * cellW + (cellW - cardW) / 2;
      const y = top + row * (cardH + rowGap);
      drawQrCard(doc, card, setting, x, y);
    });
  }
  return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
}
