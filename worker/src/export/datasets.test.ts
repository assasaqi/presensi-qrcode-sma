import { describe, expect, it } from 'vitest';
import type { AttendanceRow, SchoolSettingRow } from '../types';
import { buildMonthlyMatrix, buildMonthlyMatrixBatch, buildMonthlyMatrixTable } from './datasets';
import { drawAttendanceReportPdf } from './pdf';

const setting: SchoolSettingRow = {
  id: 1,
  name: 'SMA Negeri 1 Contoh',
  npsn: '20100123',
  address: 'Jl. Pendidikan No. 1',
  logo_path: null,
  principal_name: 'Drs. Kepala Sekolah',
  principal_nip: '197505102000031001',
  timezone: 'Asia/Jakarta',
  operational_days: [1, 2, 3, 4, 5],
  scan_cooldown_minutes: 5,
  created_at: '',
  updated_at: '',
};

function makeAttendance(attendableType: 'teacher' | 'student', attendableId: number, date: string, status: AttendanceRow['status']): AttendanceRow {
  return {
    id: 1,
    date,
    attendable_type: attendableType,
    attendable_id: attendableId,
    check_in: null,
    check_out: null,
    last_scanned_at: null,
    status,
    notes: null,
    recorded_by: null,
    updated_by: null,
  };
}

describe('monthly matrix PDF dataset & rendering', () => {
  it('membangun matriks multi-baris siswa dan merender PDF valid', () => {
    const recordsByEntity = new Map<number, Map<string, AttendanceRow>>([
      [1, new Map([['2026-12-01', makeAttendance('student', 1, '2026-12-01', 'hadir')]])],
      [2, new Map([['2026-12-01', makeAttendance('student', 2, '2026-12-01', 'alpa')]])],
    ]);

    const table = buildMonthlyMatrixTable({
      setting,
      target: 'student',
      entities: [
        { id: 1, name: 'Ahmad Pratama', nisn: '0081234567' },
        { id: 2, name: 'Nadia Putri Lestari', nisn: '0076543210' },
      ],
      month: '2026-12',
      recordsByEntity,
      holidayDates: new Set(),
    });

    expect(table.rows).toHaveLength(2);
    expect(table.rows[0].slice(0, 4)).toEqual([1, 'Ahmad Pratama', '0081234567', 'H']);
    expect(table.rows[1].slice(0, 4)).toEqual([2, 'Nadia Putri Lestari', '0076543210', 'A']);
    expect(table.summaryRow.slice(-6)).toEqual([1, 0, 0, 0, 1, '50%']);

    const pdfBytes = drawAttendanceReportPdf({
      setting,
      format: 'pdf',
      baseFilename: 'matriks-siswa',
      printedAt: '26/12/2026 19:00',
      signedDate: '26 Desember 2026',
      principalTitle: 'Kepala Sekolah',
      title: 'Matriks Kehadiran Bulanan',
      periodLabel: 'Bulan: Desember 2026',
      targetLabel: 'Siswa (X-A)',
      headers: table.headers,
      rows: table.rows,
      summaryRow: table.summaryRow,
      summaryNote: null,
      centerCols: [],
      rightCols: [table.headers.length - 1],
      matrix: true,
      legend: table.legend,
      offDayCols: table.offDayCols,
    });

    const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
    expect(header).toMatch(/^%PDF-/);
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);
  });

  it('membangun matriks guru tunggal dan merender PDF valid', () => {
    const matrix = buildMonthlyMatrix({
      setting,
      target: 'teacher',
      entity: { id: 2, name: 'Dra. Siti Aminah, S.Pd.' },
      month: '2026-12',
      records: new Map([['2026-12-01', makeAttendance('teacher', 2, '2026-12-01', 'dinas')]]),
      holidayDates: new Set(),
    });

    const pdfBytes = drawAttendanceReportPdf({
      setting,
      format: 'pdf',
      baseFilename: 'matriks-guru',
      printedAt: '26/12/2026 19:00',
      signedDate: '26 Desember 2026',
      principalTitle: 'Kepala Sekolah',
      title: 'Matriks Kehadiran Bulanan',
      periodLabel: 'Bulan: Desember 2026',
      targetLabel: 'Dra. Siti Aminah, S.Pd.',
      headers: matrix.headers,
      rows: [matrix.row],
      summaryRow: matrix.summaryRow,
      summaryNote: null,
      centerCols: [],
      rightCols: [matrix.headers.length - 1],
      matrix: true,
      legend: matrix.legend,
      offDayCols: matrix.offDayCols,
    });

    const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
    expect(header).toMatch(/^%PDF-/);
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);
  });

  it('membangun matriks batch semua guru aktif via buildMonthlyMatrixBatch dan merender PDF valid', () => {
    const recordsByEntity = new Map<number, Map<string, AttendanceRow>>([
      [1, new Map([['2026-12-01', makeAttendance('teacher', 1, '2026-12-01', 'hadir')]])],
      [2, new Map([['2026-12-01', makeAttendance('teacher', 2, '2026-12-01', 'dinas')]])],
    ]);

    const table = buildMonthlyMatrixBatch({
      setting,
      target: 'teacher',
      entities: [
        { id: 1, name: 'Drs. Budi Santoso, M.Pd.' },
        { id: 2, name: 'Dra. Siti Aminah, S.Pd.' },
      ],
      month: '2026-12',
      recordsByEntity,
      holidayDates: new Set(),
    });

    expect(table.headers.slice(0, 2)).toEqual(['No', 'Nama']);
    expect(table.headers.slice(-7)).toEqual(['H', 'T', 'S', 'I', 'D', 'A', '%']);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0].slice(0, 3)).toEqual([1, 'Drs. Budi Santoso, M.Pd.', 'H']);
    expect(table.rows[1].slice(0, 3)).toEqual([2, 'Dra. Siti Aminah, S.Pd.', 'D']);
    expect(table.summaryRow.slice(-7)).toEqual([1, 0, 0, 0, 1, 0, '100%']);

    const pdfBytes = drawAttendanceReportPdf({
      setting,
      format: 'pdf',
      baseFilename: 'matriks-semua-guru',
      printedAt: '27/12/2026 09:00',
      signedDate: '27 Desember 2026',
      principalTitle: 'Kepala Sekolah',
      title: 'Matriks Kehadiran Bulanan',
      periodLabel: 'Bulan: Desember 2026',
      targetLabel: 'Semua Guru',
      headers: table.headers,
      rows: table.rows,
      summaryRow: table.summaryRow,
      summaryNote: null,
      centerCols: [],
      rightCols: [table.headers.length - 1],
      matrix: true,
      legend: table.legend,
      offDayCols: table.offDayCols,
    });

    const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
    expect(header).toMatch(/^%PDF-/);
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);
  });
});
