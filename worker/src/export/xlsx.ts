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
  teachers: ['NIP', 'Nama Lengkap', 'Jabatan', 'No HP', 'NUPTK'],
  students: ['NISN', 'Nama Lengkap', 'Jenis Kelamin (L/P)', 'Nama Kelas', 'No HP Orang Tua'],
} as const;

const TEMPLATE_COL_WIDTHS = {
  teachers: [{ wch: 24 }, { wch: 34 }, { wch: 28 }, { wch: 18 }, { wch: 22 }],
  students: [{ wch: 18 }, { wch: 34 }, { wch: 22 }, { wch: 18 }, { wch: 20 }],
};

/** Kolom berbasis angka yang wajib disimpan sebagai Teks (`@`) agar nol di depan tidak hilang. */
const TEMPLATE_TEXT_COLS = {
  teachers: [0, 3, 4],
  students: [0, 4],
} as const;

const TEMPLATE_PREFORMAT_ROWS = 200;

const TEMPLATE_TITLE = {
  teachers: 'TEMPLATE IMPOR DATA GURU (SMA)',
  students: 'TEMPLATE IMPOR DATA SISWA (SMA)',
} as const;

const TEMPLATE_SUBTITLE = {
  teachers: 'Isi data guru pada sheet "Data" mulai baris ke-2. Jangan mengubah urutan atau judul kolom baris ke-1.',
  students: 'Isi data siswa pada sheet "Data" mulai baris ke-2. Jangan mengubah urutan atau judul kolom baris ke-1.',
} as const;

const TEMPLATE_SAMPLES: Record<'teachers' | 'students', Cell[][]> = {
  teachers: [
    ['198001012005011001', 'Drs. Budi Santoso, M.Pd.', 'Guru Matematika', '081234567890', '1234567890123456'],
    ['198507142010012004', 'Dra. Siti Aminah, S.Pd.', 'Guru Bahasa Indonesia', '081398765432', '2345678901234567'],
    ['', 'Rizky Ramadhan, S.Pd.', 'Guru Informatika', '085211223344', ''],
  ],
  students: [
    ['0081234567', 'Ahmad Pratama', 'L', 'X-A', '081234567890'],
    ['0076543210', 'Nadia Putri Lestari', 'P', 'XI IPA 1', '081398765432'],
    ['0069876543', 'Dimas Saputra', 'L', 'XII IPS 2', '085211223344'],
  ],
};

const TEMPLATE_NOTES = {
  teachers: [
    '1. Isi data guru mulai baris ke-2 pada sheet "Data" (jangan mengisi data pada sheet "Contoh & Petunjuk").',
    '2. Kolom NIP (18 digit) dan NUPTK (16 digit) bersifat opsional — kosongkan jika belum memiliki.',
    '3. Kolom Nama Lengkap wajib diisi (boleh disertai gelar akademik).',
    '4. Kolom Jabatan diisi jabatan/mapel SMA, mis. Guru Matematika, Guru Bahasa Inggris, atau Guru BK (default: Guru).',
    '5. Kolom NIP, No HP, dan NUPTK sudah diformat Teks (@) agar angka nol di depan dan 18 digit NIP tetap utuh.',
    '6. Baris dengan NIP yang sudah terdaftar di sistem akan otomatis dilewati saat impor.',
  ],
  students: [
    '1. Isi data siswa mulai baris ke-2 pada sheet "Data" (jangan mengisi data pada sheet "Contoh & Petunjuk").',
    '2. Kolom NISN (10 digit) bersifat opsional, namun disarankan diisi sebagai identitas unik siswa.',
    '3. Kolom Nama Lengkap wajib diisi sesuai data resmi sekolah.',
    '4. Kolom Jenis Kelamin (L/P) wajib diisi huruf L (Laki-laki) atau P (Perempuan).',
    '5. Kolom Nama Kelas wajib sama persis dengan nama kelas di menu Data Master → Kelas (mis. X-A, XI IPA 1).',
    '6. Kolom NISN dan No HP Orang Tua sudah diformat Teks (@) agar angka nol di depan tetap utuh; NISN duplikat dilewati.',
  ],
};

function applyTextColumnFormat(
  sheet: XLSX.WorkSheet,
  cols: readonly number[],
  startRow: number,
  endRow: number,
  totalCols: number,
): void {
  for (let r = startRow; r <= endRow; r += 1) {
    for (const c of cols) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const existing = sheet[addr] as XLSX.CellObject | undefined;
      if (existing) {
        existing.t = 's';
        existing.v = existing.v === undefined || existing.v === null ? '' : String(existing.v);
        existing.z = '@';
      } else {
        sheet[addr] = { t: 's', v: '', z: '@' };
      }
    }
  }
  sheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: endRow, c: totalCols - 1 },
  });
}

/** Template impor XLSX standar SMA: sheet "Data" rapi & berformat teks, sheet "Contoh & Petunjuk" terstruktur. */
export function buildImportTemplateXlsx(type: 'teachers' | 'students'): Uint8Array {
  const wb = XLSX.utils.book_new();
  const headers = [...TEMPLATE_HEADERS[type]];
  const totalCols = headers.length;
  const textCols = TEMPLATE_TEXT_COLS[type];

  const dataSheet = XLSX.utils.aoa_to_sheet([headers]);
  dataSheet['!cols'] = TEMPLATE_COL_WIDTHS[type];
  dataSheet['!rows'] = [{ hpt: 24 }];
  dataSheet['!autofilter'] = {
    ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } }),
  };
  applyTextColumnFormat(dataSheet, textCols, 1, TEMPLATE_PREFORMAT_ROWS, totalCols);
  XLSX.utils.book_append_sheet(wb, dataSheet, 'Data');

  const samples = TEMPLATE_SAMPLES[type];
  const notes = TEMPLATE_NOTES[type];
  const infoRows: Cell[][] = [
    [TEMPLATE_TITLE[type]],
    [TEMPLATE_SUBTITLE[type]],
    [],
    headers,
    ...samples,
    [],
    ['PETUNJUK PENGISIAN'],
    ...notes.map((note) => [note]),
  ];
  const infoSheet = XLSX.utils.aoa_to_sheet(infoRows);
  infoSheet['!cols'] = TEMPLATE_COL_WIDTHS[type];
  infoSheet['!rows'] = [
    { hpt: 26 },
    { hpt: 20 },
    { hpt: 10 },
    { hpt: 24 },
    ...samples.map(() => ({ hpt: 20 })),
    { hpt: 10 },
    { hpt: 22 },
    ...notes.map(() => ({ hpt: 20 })),
  ];

  const lastCol = totalCols - 1;
  const notesHeaderRow = 4 + samples.length + 1;
  infoSheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
    { s: { r: notesHeaderRow, c: 0 }, e: { r: notesHeaderRow, c: lastCol } },
    ...notes.map((_, idx) => ({
      s: { r: notesHeaderRow + 1 + idx, c: 0 },
      e: { r: notesHeaderRow + 1 + idx, c: lastCol },
    })),
  ];

  for (let r = 4; r < 4 + samples.length; r += 1) {
    for (const c of textCols) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = infoSheet[addr] as XLSX.CellObject | undefined;
      if (cell) {
        cell.t = 's';
        cell.z = '@';
      }
    }
  }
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
