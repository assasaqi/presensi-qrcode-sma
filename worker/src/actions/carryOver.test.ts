import { describe, expect, it } from 'vitest';
import { compareAcademicYearRows, filterPreviousAcademicYearRows } from './carryOver';

describe('carryOver academic year ordering', () => {
  const y2025Ganjil = { id: 1, name: '2025/2026', semester: 'ganjil', start_date: '2025-07-01' };
  const y2025Genap = { id: 2, name: '2025/2026', semester: 'genap', start_date: '2026-01-01' };
  const y2026Ganjil = { id: 3, name: '2026/2027', semester: 'ganjil', start_date: '2026-07-01' };
  const y2026Genap = { id: 4, name: '2026/2027', semester: 'genap', start_date: '2027-01-01' };
  const y2027Ganjil = { id: 5, name: '2027/2028', semester: 'ganjil', start_date: '2027-07-01' };

  it('mengurutkan periode tahun ajaran dan semester ganjil/genap secara kronologis', () => {
    expect(compareAcademicYearRows(y2025Ganjil, y2025Genap)).toBeLessThan(0);
    expect(compareAcademicYearRows(y2025Genap, y2026Ganjil)).toBeLessThan(0);
    expect(compareAcademicYearRows(y2026Ganjil, y2026Genap)).toBeLessThan(0);
    expect(compareAcademicYearRows(y2027Ganjil, y2026Genap)).toBeGreaterThan(0);
  });

  it('hanya mengembalikan periode sebelum tahun ajaran aktif dan diurutkan dari yang terbaru', () => {
    const all = [y2025Ganjil, y2027Ganjil, y2026Genap, y2025Genap, y2026Ganjil];
    const previous = filterPreviousAcademicYearRows(all, y2026Genap);
    expect(previous.map((y) => y.id)).toEqual([3, 2, 1]);
  });

  it('mengembalikan array kosong bila tahun ajaran aktif adalah periode paling awal', () => {
    const previous = filterPreviousAcademicYearRows([y2025Ganjil, y2026Ganjil], y2025Ganjil);
    expect(previous).toEqual([]);
  });
});
