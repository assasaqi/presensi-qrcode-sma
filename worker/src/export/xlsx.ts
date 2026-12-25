import * as XLSX from 'xlsx';
import type { ExportPayload } from './types';

type Cell = string | number | null | undefined;

function sheetFromRows(rows: Cell[][], headerRowIndex: number | null): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(
    rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : cell))),
  );
  if (headerRowIndex !== null) {
    // Tebalkan baris header (best-effort; sel tanpa style diabaikan)
    void headerRowIndex;
  }
  return ws;
}

/** Bangun berkas XLSX laporan kehadiran (format sama dengan ekspor OpenSpout Laravel). */
export function buildAttendanceXlsx(payload: ExportPayload): Uint8Array {
  const aoa: Cell[][] = [
    [payload.setting.name],
    [`${payload.title} — ${payload.periodLabel} | ${payload.targetLabel}`],
    [],
    payload.headers as Cell[],
    ...payload.rows.map((row) => row as Cell[]),
  ];
  if (payload.summaryRow) aoa.push(payload.summaryRow as Cell[]);
  if (payload.summaryNote) {
    aoa.push([]);
    aoa.push([payload.summaryNote]);
  }
  if (payload.legend) {
    aoa.push([]);
    aoa.push([payload.legend]);
  }
  // Isi kolom dokumen untuk multi-halaman (tidak dipakai ekspor XLSX saat ini, tetap aman).
  if (payload.documentPages && payload.documentPages.length > 0) {
    aoa.length = 0;
    for (const page of payload.documentPages) {
      aoa.push([payload.setting.name]);
      aoa.push([`${page.title} — ${page.periodLabel} | ${page.targetLabel}`]);
      aoa.push([]);
      aoa.push(page.headers as Cell[]);
      for (const row of page.rows) aoa.push(row as Cell[]);
      if (page.summaryRow) aoa.push(page.summaryRow as Cell[]);
      if (page.summaryNote) {
        aoa.push([]);
        aoa.push([page.summaryNote]);
      }
      aoa.push([]);
      aoa.push([]);
    }
  }

  const ws = sheetFromRows(aoa, 3);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

const TEMPLATE_HEADERS = {
  teachers: ['PegID', 'Nama Lengkap', 'Jabatan', 'No HP'],
  students: ['NISN', 'Nama Lengkap', 'Gender (L/P)', 'Nama Kelas', 'No HP Orang Tua'],
};

const TEMPLATE_SAMPLE = {
  teachers: ['199103032022011001', 'Contoh Guru S.Pd.', 'Guru Bahasa Arab', '081234567890'],
  students: ['0123456999', 'Contoh Siswa', 'L', 'VII-A', '081398765432'],
};

const TEMPLATE_NOTES = {
  teachers: [
    'Isi data mulai baris ke-2 pada sheet Data.',
    'Kolom Jabatan diisi jabatan guru, mis. Guru Matematika.',
    'Baris dengan PegID yang sudah terdaftar akan dilewati.',
  ],
  students: [
    'Isi data mulai baris ke-2 pada sheet Data.',
    'Gender harus L atau P.',
    'Nama Kelas harus sesuai data kelas di aplikasi, mis. VII-A.',
    'Baris dengan NISN yang sudah terdaftar akan dilewati.',
  ],
};

/** Template impor XLSX: sheet "Data" hanya header, sheet "Contoh & Petunjuk" berisi contoh. */
export function buildImportTemplateXlsx(type: 'teachers' | 'students'): Uint8Array {
  const wb = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS[type]]);
  XLSX.utils.book_append_sheet(wb, dataSheet, 'Data');

  const infoRows: Cell[][] = [
    TEMPLATE_HEADERS[type],
    TEMPLATE_SAMPLE[type],
    ...TEMPLATE_NOTES[type].map((note) => [note]),
  ];
  const infoSheet = XLSX.utils.aoa_to_sheet(infoRows);
  XLSX.utils.book_append_sheet(wb, infoSheet, 'Contoh & Petunjuk');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export interface RawRow {
  row: number;
  cells: unknown[];
}

/** Baca baris (mulai baris ke-2) dari sheet pertama berkas XLSX. */
export function readXlsxRows(buffer: ArrayBuffer): RawRow[] {
  const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = wb.Sheets[firstSheetName];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: true,
  });
  const out: RawRow[] = [];
  rows.forEach((cells, idx) => {
    const rowNumber = idx + 1;
    if (rowNumber === 1) return;
    out.push({ row: rowNumber, cells: Array.isArray(cells) ? cells : [] });
  });
  return out;
}
