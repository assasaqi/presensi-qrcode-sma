import { describe, expect, it } from 'vitest';
import {
  formatDateId,
  formatMonthId,
  isoDayFromDate,
  monthRange,
  nowInTz,
  parseIsoDate,
  printedAtLabel,
  sanitizeDate,
  sanitizeMonth,
} from '../src/time';

describe('time helpers', () => {
  it('nowInTz mengonversi UTC ke zona sekolah (Asia/Jakarta UTC+7)', () => {
    const now = new Date('2026-12-18T02:05:09Z');
    const local = nowInTz('Asia/Jakarta', now);
    expect(local.date).toBe('2026-12-18');
    expect(local.time).toBe('09:05:09');
    expect(local.hour).toBe(9);
    expect(local.isoDay).toBe(5); // Jumat
  });

  it('nowInTz memakai tengah malam dengan benar (rollover tanggal)', () => {
    const now = new Date('2026-12-18T18:30:00Z');
    const local = nowInTz('Asia/Jakarta', now);
    expect(local.date).toBe('2026-12-19');
    expect(local.time).toBe('01:30:00');
    expect(local.isoDay).toBe(6); // Sabtu
  });

  it('nowInTz fallback ke Asia/Jakarta untuk zona tidak valid', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    expect(nowInTz('Zona/Ngawur', now).time).toBe('07:00:00');
  });

  it('isoDayFromDate: Senin=1 .. Minggu=7', () => {
    expect(isoDayFromDate('2026-12-14')).toBe(1);
    expect(isoDayFromDate('2026-12-18')).toBe(5);
    expect(isoDayFromDate('2026-12-20')).toBe(7);
  });

  it('parseIsoDate menolak tanggal tidak valid', () => {
    expect(parseIsoDate('2026-02-28')).toEqual({ year: 2026, month: 2, day: 28 });
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('2026-13-01')).toBeNull();
    expect(parseIsoDate('18-12-2026')).toBeNull();
  });

  it('sanitizeDate & sanitizeMonth memakai fallback bila tidak valid', () => {
    expect(sanitizeDate('2026-05-01', '2026-01-01')).toBe('2026-05-01');
    expect(sanitizeDate('2026-02-31', '2026-01-01')).toBe('2026-01-01');
    expect(sanitizeDate(null, '2026-01-01')).toBe('2026-01-01');
    expect(sanitizeMonth('2026-12', '2026-01')).toBe('2026-12');
    expect(sanitizeMonth('2026-13', '2026-01')).toBe('2026-01');
  });

  it('monthRange menghitung jumlah hari termasuk tahun kabisat', () => {
    expect(monthRange('2024-02')).toMatchObject({ start: '2024-02-01', end: '2024-02-29', days: 29 });
    expect(monthRange('2026-02')).toMatchObject({ start: '2026-02-01', end: '2026-02-28', days: 28 });
    expect(monthRange('2026-12')).toMatchObject({ start: '2026-12-01', end: '2026-12-31', days: 31 });
  });

  it('format tanggal & bulan dalam bahasa Indonesia', () => {
    expect(formatDateId('2026-08-17')).toBe('17 Agustus 2026');
    expect(formatDateId('2026-12-18', true)).toBe('18 Des 2026');
    expect(formatMonthId('2026-08')).toBe('Agustus 2026');
    expect(printedAtLabel(new Date('2026-12-18T02:05:09Z'), 'Asia/Jakarta')).toBe('18 Des 2026 09:05');
  });
});
