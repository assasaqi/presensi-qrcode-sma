import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildImportTemplateXlsx, readXlsxRows } from './xlsx';

describe('buildImportTemplateXlsx', () => {
  it('membangun template guru standar SMA dengan format kolom dan petunjuk lengkap', () => {
    const bytes = buildImportTemplateXlsx('teachers');
    const wb = XLSX.read(bytes, { type: 'array', cellStyles: true, cellNF: true });

    expect(wb.SheetNames).toEqual(['Data', 'Contoh & Petunjuk']);

    const dataSheet = wb.Sheets.Data;
    expect(dataSheet['!cols']?.map((col) => col.wch)).toEqual([24, 34, 28, 18, 22]);
    expect(dataSheet['!autofilter']?.ref).toBe('A1:E201');
    expect(XLSX.utils.sheet_to_json(dataSheet, { header: 1 })[0]).toEqual([
      'NIP',
      'Nama Lengkap',
      'Jabatan',
      'No HP',
      'NUPTK',
    ]);

    // Kolom teks numerik (NIP, No HP, NUPTK) pada baris data memakai format Teks (@)
    expect(dataSheet.A2?.z).toBe('@');
    expect(dataSheet.D2?.z).toBe('@');
    expect(dataSheet.E2?.z).toBe('@');

    // Sheet Data kosong pada baris isian sehingga aman langsung dipakai impor
    const rows = readXlsxRows(new Uint8Array(bytes).buffer);
    const nonEmpty = rows.filter((r) => r.cells.some((c) => String(c ?? '').trim() !== ''));
    expect(nonEmpty).toEqual([]);

    const infoSheet = wb.Sheets['Contoh & Petunjuk'];
    const infoRows = XLSX.utils.sheet_to_json<string[]>(infoSheet, { header: 1, defval: '' });
    expect(infoRows[0]?.[0]).toBe('TEMPLATE IMPOR DATA GURU (SMA)');
    expect(infoRows[3]).toEqual(['NIP', 'Nama Lengkap', 'Jabatan', 'No HP', 'NUPTK']);
    expect(infoRows[4]?.[0]).toBe('198001012005011001');
    expect(infoRows[4]?.[2]).toBe('Guru Matematika');
    expect((infoSheet['!merges'] ?? []).length).toBeGreaterThanOrEqual(8);
  });

  it('membangun template siswa standar SMA dengan kolom jenis kelamin dan contoh kelas X/XI/XII', () => {
    const bytes = buildImportTemplateXlsx('students');
    const wb = XLSX.read(bytes, { type: 'array', cellStyles: true, cellNF: true });

    expect(wb.SheetNames).toEqual(['Data', 'Contoh & Petunjuk']);

    const dataSheet = wb.Sheets.Data;
    expect(dataSheet['!cols']?.map((col) => col.wch)).toEqual([18, 34, 22, 18, 20]);
    expect(dataSheet['!autofilter']?.ref).toBe('A1:E201');
    expect(XLSX.utils.sheet_to_json(dataSheet, { header: 1 })[0]).toEqual([
      'NISN',
      'Nama Lengkap',
      'Jenis Kelamin (L/P)',
      'Nama Kelas',
      'No HP Orang Tua',
    ]);

    expect(dataSheet.A2?.z).toBe('@');
    expect(dataSheet.E2?.z).toBe('@');

    const infoSheet = wb.Sheets['Contoh & Petunjuk'];
    const infoRows = XLSX.utils.sheet_to_json<string[]>(infoSheet, { header: 1, defval: '' });
    expect(infoRows[0]?.[0]).toBe('TEMPLATE IMPOR DATA SISWA (SMA)');
    expect(infoRows[4]).toEqual(['0081234567', 'Ahmad Pratama', 'L', 'X-A', '081234567890']);
    expect(infoRows[5]?.[3]).toBe('XI IPA 1');
    expect(infoRows[6]?.[3]).toBe('XII IPS 2');
  });
});
