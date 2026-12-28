import { jsPDF } from 'jspdf';
// Impor langsung inti pembuat QR (tanpa renderer Node/canvas) agar aman di Workers.
import QRCodeCore from 'qrcode/lib/core/qrcode.js';
import { dateStr, daysInMonth, isoDayFromDate, MONTHS_LONG } from '../time';
import type { CalendarEventRow, HolidayRow, SchoolSettingRow } from '../types';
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
  const flexNames = new Set([
    'Nama',
    'Nama Guru',
    'Nama Siswa',
    'Nama Agenda / Libur',
    'Catatan',
    'Jabatan',
    'Kelas',
    'Mapel',
    'Keterangan',
  ]);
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

function drawKopSurat(
  doc: jsPDF,
  setting: SchoolSettingRow,
  logo: ExportLogo | null | undefined,
  marginL: number,
  marginR: number,
  topY: number,
  compact: boolean,
): number {
  const pageW = doc.internal.pageSize.getWidth();
  let y = topY;
  const logoSize = compact ? 10.6 : 12.2;
  let textX = marginL;
  if (logo) {
    try {
      doc.addImage(logo.dataUrl, logo.format, marginL, y, logoSize, logoSize);
      textX = marginL + logoSize + 2.8;
    } catch {
      textX = marginL;
    }
  }
  const kopTitleSize = compact ? 9.8 : 11.3;
  const kopMetaSize = 7.1;
  const maxTextW = pageW - marginR - textX;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(kopTitleSize);
  setColor(doc, 'setTextColor', COLOR.kopBlue);
  const nameLines = splitLines(doc, setting.name, maxTextW);
  let ty = y;
  for (const line of nameLines) {
    doc.text(line, textX, ty, { baseline: 'top' });
    ty += kopTitleSize * PT * 1.2;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(kopMetaSize);
  setColor(doc, 'setTextColor', COLOR.gray);
  const addressLine = `${setting.address || `NPSN: ${setting.npsn}`} | NPSN: ${setting.npsn}`;
  const addrLines = splitLines(doc, addressLine, maxTextW);
  ty += 0.6;
  for (const line of addrLines) {
    doc.text(line, textX, ty, { baseline: 'top' });
    ty += kopMetaSize * PT * 1.35;
  }
  const kopBottom = Math.max(ty, logo ? y + logoSize : 0);
  y = kopBottom + (compact ? 1.5 : 2.1);
  setColor(doc, 'setDrawColor', COLOR.kopBlue);
  doc.setLineWidth(1.6);
  doc.line(marginL, y, pageW - marginR, y);
  return y + (compact ? 2.1 : 3.2);
}

function drawOneReportPage(doc: jsPDF, payload: ExportPayload, page: DocumentPage, opts: PageDrawOpts): void {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const matrix = Boolean(page.isMatrix);
  const margin = matrix ? { t: 10, b: 10, l: 8, r: 8 } : { t: 12, b: 12, l: 12, r: 12 };
  const contentW = pageW - margin.l - margin.r;
  const bottomY = pageH - margin.b;
  const compact = opts.compact;

  // ---------- Kop sekolah ----------
  let y = drawKopSurat(doc, payload.setting, payload.logo, margin.l, margin.r, margin.t, compact);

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
  photo?: ExportLogo | null;
  isTeacher?: boolean;
}

function drawGreenBannerGradient(doc: jsPDF, x: number, y: number, w: number, h: number): void {
  const steps = 18;
  const startRgb: RGB = [11, 93, 59];
  const endRgb: RGB = [30, 163, 85];
  const sliceW = w / steps;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const r = Math.round(startRgb[0] + (endRgb[0] - startRgb[0]) * t);
    const g = Math.round(startRgb[1] + (endRgb[1] - startRgb[1]) * t);
    const b = Math.round(startRgb[2] + (endRgb[2] - startRgb[2]) * t);
    doc.setFillColor(r, g, b);
    doc.rect(x + i * sliceW, y, sliceW + 0.15, h, 'F');
  }
}

function fitBannerFontSize(doc: jsPDF, text: string, maxWidth: number, startPt: number, minPt: number): number {
  let size = startPt;
  doc.setFontSize(size);
  while (size > minPt && doc.getTextWidth(text) > maxWidth) {
    size -= 0.25;
    doc.setFontSize(size);
  }
  return size;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'QR';
  return parts.slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
}

function drawQrVector(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  size: number,
  logo?: ExportLogo | null,
): void {
  const hasLogo = Boolean(logo?.dataUrl);
  const qr = QRCodeCore.create(text, { errorCorrectionLevel: hasLogo ? 'H' : 'M' });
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

  if (logo?.dataUrl) {
    const badgeSize = size * 0.24;
    const bx = x + (size - badgeSize) / 2;
    const by = y + (size - badgeSize) / 2;
    const pad = badgeSize * 0.14;
    try {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(209, 250, 229);
      doc.setLineWidth(0.25);
      doc.roundedRect(bx, by, badgeSize, badgeSize, 1.2, 1.2, 'FD');
      doc.addImage(
        logo.dataUrl,
        logo.format,
        bx + pad,
        by + pad,
        badgeSize - pad * 2,
        badgeSize - pad * 2,
      );
    } catch {
      // Fallback: jika gambar logo tidak valid, biarkan QR polos
    }
  }
}

function drawQrCardFront(doc: jsPDF, card: QrCardItem, setting: SchoolSettingRow, x: number, y: number): void {
  const W = 53.98;
  const H = 85.6;
  const bannerH = 11.5;

  setColor(doc, 'setFillColor', COLOR.white);
  doc.rect(x, y, W, H, 'F');
  drawGreenBannerGradient(doc, x, y, W, bannerH);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  const schoolTitle = pdfSafe(setting.name || 'PresensiQR');
  fitBannerFontSize(doc, schoolTitle, W - 5, 7.2, 5.2);
  doc.text(fitText(doc, schoolTitle, W - 5), x + W / 2, y + bannerH / 2, {
    align: 'center',
    baseline: 'middle',
  });

  // Foto rasio 3x4 lebih besar di tengah
  const photoW = 24;
  const photoH = 32;
  const photoX = x + (W - photoW) / 2;
  const photoY = y + bannerH + 4.8;
  doc.setFillColor(240, 253, 244);
  doc.rect(photoX, photoY, photoW, photoH, 'F');

  let drawnPhoto = false;
  if (card.photo?.dataUrl) {
    try {
      doc.addImage(card.photo.dataUrl, card.photo.format, photoX, photoY, photoW, photoH);
      drawnPhoto = true;
    } catch {
      drawnPhoto = false;
    }
  }
  if (!drawnPhoto) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(21, 128, 61);
    doc.text(initialsOf(card.name), photoX + photoW / 2, photoY + photoH / 2, {
      align: 'center',
      baseline: 'middle',
    });
  }
  doc.setDrawColor(134, 239, 172);
  doc.setLineWidth(0.3);
  doc.rect(photoX, photoY, photoW, photoH, 'S');

  // Identitas terpusat di bawah foto
  const infoMaxW = W - 6;
  const trimmedName = card.name.trim();
  const nameSize = trimmedName.length > 34 ? 6.0 : trimmedName.length > 24 ? 6.7 : 7.6;
  const nameLH = nameSize * PT * 1.24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(nameSize);
  let nameLines = splitLines(doc, trimmedName, infoMaxW);
  if (nameLines.length > 3) nameLines = nameLines.slice(0, 3);

  let ty = photoY + photoH + 5.2;
  doc.setTextColor(15, 23, 42);
  for (const line of nameLines) {
    doc.text(pdfSafe(line), x + W / 2, ty, { align: 'center', baseline: 'top' });
    ty += nameLH;
  }

  const subText = card.isTeacher ? card.sub.trim() : '';
  if (subText) {
    doc.setFont('helvetica', 'bold');
    const subSize = fitBannerFontSize(doc, pdfSafe(subText), infoMaxW, 5.4, 4.4);
    doc.setTextColor(21, 128, 61);
    doc.text(fitText(doc, pdfSafe(subText), infoMaxW), x + W / 2, ty + 1.1, {
      align: 'center',
      baseline: 'top',
    });
    ty += subSize * PT * 1.35 + 1.1;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.2);
  doc.setTextColor(71, 85, 105);
  doc.text(fitText(doc, pdfSafe(card.identifier), infoMaxW), x + W / 2, ty + 1.2, {
    align: 'center',
    baseline: 'top',
  });

  doc.setDrawColor(187, 247, 208);
  doc.setLineWidth(0.25);
  doc.rect(x, y, W, H, 'S');
}

function drawQrCardBack(doc: jsPDF, card: QrCardItem, logo: ExportLogo | null, x: number, y: number): void {
  const W = 53.98;
  const H = 85.6;
  const bannerH = 11.5;

  setColor(doc, 'setFillColor', COLOR.white);
  doc.rect(x, y, W, H, 'F');
  drawGreenBannerGradient(doc, x, y, W, bannerH);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.text(pdfSafe(card.badge), x + W / 2, y + bannerH / 2, {
    align: 'center',
    baseline: 'middle',
  });

  // Frame QR di tengah kartu
  const qrSize = 31.5;
  const framePad = 1.5;
  const frameSize = qrSize + framePad * 2;
  const frameX = x + (W - frameSize) / 2;
  const frameY = y + 16.5;
  doc.setDrawColor(187, 247, 208);
  doc.setLineWidth(0.25);
  doc.rect(frameX, frameY, frameSize, frameSize, 'S');

  drawQrVector(doc, card.token, frameX + framePad, frameY + framePad, qrSize, logo);

  const infoMaxW = W - 6;
  const trimmedName = card.name.trim();
  const nameSize = trimmedName.length > 34 ? 5.8 : trimmedName.length > 24 ? 6.5 : 7.3;
  const nameLH = nameSize * PT * 1.24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(nameSize);
  let nameLines = splitLines(doc, trimmedName, infoMaxW);
  if (nameLines.length > 2) nameLines = nameLines.slice(0, 2);

  let ty = frameY + frameSize + 5;
  doc.setTextColor(15, 23, 42);
  for (const line of nameLines) {
    doc.text(pdfSafe(line), x + W / 2, ty, { align: 'center', baseline: 'top' });
    ty += nameLH;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.0);
  doc.setTextColor(71, 85, 105);
  doc.text(fitText(doc, pdfSafe(card.identifier), infoMaxW), x + W / 2, ty + 1.2, {
    align: 'center',
    baseline: 'top',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(4.2);
  doc.setTextColor(100, 116, 139);
  doc.text('Pindai kartu ini di perangkat PresensiQR', x + W / 2, y + H - 2.6, {
    align: 'center',
    baseline: 'bottom',
  });

  doc.setDrawColor(187, 247, 208);
  doc.setLineWidth(0.25);
  doc.rect(x, y, W, H, 'S');
}

/** PDF kartu QR 2 sisi (Depan & Belakang) ukuran KTP ID-1 portrait (53,98 x 85,60 mm, 3 pasang per halaman A4). */
export function drawQrCardsPdf(setting: SchoolSettingRow, logo: ExportLogo | null, cards: QrCardItem[]): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = 210;
  const perPage = 3;
  const cardW = 53.98;
  const cardH = 85.6;
  const sideGap = 6;
  const rowGap = 6;
  const pairW = cardW * 2 + sideGap;
  const left = (pageW - pairW) / 2;
  const top = 14;

  if (cards.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Tidak ada data kartu QR.', left, top + 5);
    return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
  }

  const pages = Math.ceil(cards.length / perPage);
  for (let p = 0; p < pages; p++) {
    if (p > 0) doc.addPage('a4', 'portrait');
    const slice = cards.slice(p * perPage, p * perPage + perPage);
    slice.forEach((card, rowIdx) => {
      const y = top + rowIdx * (cardH + rowGap);
      drawQrCardFront(doc, card, setting, left, y);
      drawQrCardBack(doc, card, logo, left + cardW + sideGap, y);
    });
  }
  return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
}

// =====================================================================
// Kalender Pendidikan Tahunan (A4 Portrait 3x4)
// =====================================================================

export interface CalendarYearPdfInput {
  year: number;
  setting: SchoolSettingRow;
  logo: ExportLogo | null;
  holidays: HolidayRow[];
  events: CalendarEventRow[];
  operationalDays: number[];
  printedAt: string;
}

const CAL_CATEGORY_COLORS: Record<string, { bg: RGB; text: RGB; label: string }> = {
  national: { bg: [255, 234, 234], text: [179, 0, 0], label: 'Libur Nasional' },
  school: { bg: [219, 234, 254], text: [0, 69, 213], label: 'Libur Sekolah' },
  semester: { bg: [224, 242, 254], text: [3, 105, 161], label: 'Awal Semester' },
  mpls: { bg: [220, 252, 231], text: [21, 128, 61], label: 'MPLS' },
  asesmen: { bg: [254, 243, 199], text: [180, 83, 9], label: 'ASAS / ASAT' },
  ujian: { bg: [252, 231, 243], text: [190, 24, 93], label: 'Ujian Sekolah' },
  rapor: { bg: [237, 233, 254], text: [109, 40, 217], label: 'Rapor' },
  kegiatan: { bg: [232, 240, 254], text: [29, 78, 216], label: 'Kegiatan Pendidikan' },
  off: { bg: [241, 245, 249], text: [100, 116, 139], label: 'Bukan hari operasional' },
};

/** PDF kalender tahunan 12 bulan (3 kolom x 4 baris) dengan highlight libur & agenda. */
export function drawCalendarYearPdf(input: CalendarYearPdfInput): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = 210;
  const margin = { t: 10, l: 10, r: 10, b: 10 };
  const contentW = pageW - margin.l - margin.r;

  let y = drawKopSurat(doc, input.setting, input.logo, margin.l, margin.r, margin.t, true);

  setColor(doc, 'setTextColor', COLOR.text);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text(`KALENDER PENDIDIKAN TAHUN ${input.year}`, margin.l, y, { baseline: 'top' });
  y += 4.3;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  setColor(doc, 'setTextColor', COLOR.gray);
  doc.text(
    pdfSafe(
      `Tahun ${input.year} | ${input.holidays.length} Hari Libur & ${input.events.length} Agenda Pendidikan | Dicetak: ${input.printedAt}`,
    ),
    margin.l,
    y,
    { baseline: 'top' },
  );
  y += 4.6;

  const cols = 3;
  const colGap = 5;
  const rowGap = 3.5;
  const cardW = (contentW - colGap * (cols - 1)) / cols;
  const cardH = 51;
  const weekLabels = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  const cellW = cardW / 7;
  const opSet = new Set(input.operationalDays);

  for (let month = 1; month <= 12; month++) {
    const col = (month - 1) % cols;
    const row = Math.floor((month - 1) / cols);
    const x = margin.l + col * (cardW + colGap);
    const cy = y + row * (cardH + rowGap);

    // Bingkai kartu bulan
    setColor(doc, 'setFillColor', COLOR.white);
    doc.rect(x, cy, cardW, cardH, 'F');
    doc.setFillColor(240, 244, 249);
    doc.rect(x, cy, cardW, 6.8, 'F');
    setColor(doc, 'setDrawColor', COLOR.border);
    doc.setLineWidth(0.25);
    doc.rect(x, cy, cardW, cardH, 'S');
    doc.line(x, cy + 6.8, x + cardW, cy + 6.8);

    const totalDays = daysInMonth(input.year, month);
    const monthStart = dateStr(input.year, month, 1);
    const monthEnd = dateStr(input.year, month, totalDays);
    const monthHols = input.holidays.filter((h) => {
      const end = h.end_date && h.end_date >= h.date ? h.end_date : h.date;
      return h.date <= monthEnd && end >= monthStart;
    });
    const monthEvents = input.events.filter((ev) => {
      const end = ev.end_date && ev.end_date >= ev.start_date ? ev.end_date : ev.start_date;
      return ev.start_date <= monthEnd && end >= monthStart;
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(0, 27, 127);
    doc.text(MONTHS_LONG[month - 1] ?? String(month), x + 2.2, cy + 3.4, { baseline: 'middle' });

    const counts: string[] = [];
    if (monthHols.length > 0) counts.push(`${monthHols.length}L`);
    if (monthEvents.length > 0) counts.push(`${monthEvents.length}A`);
    if (counts.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      setColor(doc, 'setTextColor', COLOR.gray);
      doc.text(counts.join(' · '), x + cardW - 2, cy + 3.4, { align: 'right', baseline: 'middle' });
    }

    // Header nama hari
    const whY = cy + 6.8;
    const whH = 4.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.2);
    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const wx = x + dIdx * cellW + cellW / 2;
      const isOffWeekday = opSet.size > 0 && !opSet.has(dIdx + 1);
      if (isOffWeekday) doc.setTextColor(179, 0, 0);
      else setColor(doc, 'setTextColor', COLOR.gray);
      doc.text(weekLabels[dIdx], wx, whY + whH / 2, { align: 'center', baseline: 'middle' });
    }

    // 6 baris tanggal
    const firstDow = isoDayFromDate(monthStart); // 1..7
    const leading = firstDow - 1;
    const gridTop = whY + whH;
    const rowStep = (cardH - 6.8 - whH - 1.1) / 6;

    for (let idx = 0; idx < 42; idx++) {
      const dayNum = idx - leading + 1;
      if (dayNum < 1 || dayNum > totalDays) continue;
      const rIdx = Math.floor(idx / 7);
      const cIdx = idx % 7;
      const cx = x + cIdx * cellW + 0.35;
      const ry = gridTop + rIdx * rowStep + 0.25;
      const cw = cellW - 0.7;
      const ch = rowStep - 0.5;
      const iso = dateStr(input.year, month, dayNum);
      const dow = cIdx + 1;
      const isOff = opSet.size > 0 && !opSet.has(dow);

      const dayHols = monthHols.filter((h) => {
        const end = h.end_date && h.end_date >= h.date ? h.end_date : h.date;
        return iso >= h.date && iso <= end;
      });
      const dayEvs = monthEvents.filter((ev) => {
        const end = ev.end_date && ev.end_date >= ev.start_date ? ev.end_date : ev.start_date;
        return iso >= ev.start_date && iso <= end;
      });

      let palette: { bg: RGB; text: RGB } | null = null;
      let bold = false;
      if (dayHols.length > 0) {
        palette = dayHols.some((h) => h.is_national) ? CAL_CATEGORY_COLORS.national : CAL_CATEGORY_COLORS.school;
        bold = true;
      } else if (dayEvs.length > 0) {
        palette = CAL_CATEGORY_COLORS[dayEvs[0].category] ?? CAL_CATEGORY_COLORS.kegiatan;
        bold = true;
      } else if (isOff) {
        palette = CAL_CATEGORY_COLORS.off;
      }

      if (palette) {
        setColor(doc, 'setFillColor', palette.bg);
        doc.rect(cx, ry, cw, ch, 'F');
        setColor(doc, 'setTextColor', palette.text);
      } else {
        setColor(doc, 'setTextColor', COLOR.text);
      }

      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(6.2);
      doc.text(String(dayNum), cx + cw / 2, ry + ch / 2, { align: 'center', baseline: 'middle' });
    }
  }

  // Legenda warna di bawah grid
  const legendTop = y + 4 * cardH + 3 * rowGap + 2.5;
  const legendKeys = ['national', 'school', 'semester', 'mpls', 'asesmen', 'ujian', 'rapor', 'kegiatan', 'off'];
  let lx = margin.l;
  let ly = legendTop;
  doc.setFontSize(6);
  for (const key of legendKeys) {
    const item = CAL_CATEGORY_COLORS[key];
    doc.setFont('helvetica', 'normal');
    const tw = doc.getTextWidth(item.label);
    const pillW = 3.2 + 1.4 + tw + 4;
    if (lx + pillW > pageW - margin.r) {
      lx = margin.l;
      ly += 4.6;
    }
    setColor(doc, 'setFillColor', item.bg);
    doc.rect(lx, ly + 0.3, 3.2, 3.2, 'F');
    setColor(doc, 'setDrawColor', COLOR.border);
    doc.setLineWidth(0.2);
    doc.rect(lx, ly + 0.3, 3.2, 3.2, 'S');
    setColor(doc, 'setTextColor', COLOR.text);
    doc.text(item.label, lx + 4.5, ly + 1.9, { baseline: 'middle' });
    lx += pillW;
  }

  return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
}
