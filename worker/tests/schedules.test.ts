import { describe, expect, it } from 'vitest';
import { normalizeClass, parseJamSlots } from '../src/actions/schedules';
import { parseCsv } from '../src/actions/import';

describe('schedules helpers', () => {
  it('parseJamSlots membaca dan mengurutkan jam pelajaran', () => {
    expect(parseJamSlots('Jam ke-1')).toEqual([1]);
    expect(parseJamSlots('Jam ke-3, Jam ke-1')).toEqual([1, 3]);
    expect(parseJamSlots('Jam ke-2, Jam ke-2, Jam ke-5')).toEqual([2, 5]);
    expect(parseJamSlots('jam ke 4, Jam ke-8')).toEqual([4, 8]);
    expect(parseJamSlots(null)).toEqual([]);
    expect(parseJamSlots('')).toEqual([]);
  });

  it('normalizeClass menormalkan spasi & huruf besar', () => {
    expect(normalizeClass('  X   IPA 1 ')).toBe('x ipa 1');
    expect(normalizeClass('X IPA 1')).toBe(normalizeClass('x ipa   1'));
    expect(normalizeClass('XI IPS 2')).not.toBe(normalizeClass('XI IPS 3'));
  });
});

describe('parseCsv', () => {
  it('memecah baris sederhana & CRLF', () => {
    expect(parseCsv('a,b,c\r\n1,2,3\r\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
  });

  it('mendukung tanda kutip, koma di dalam kutip, dan kutip ganda', () => {
    expect(parseCsv('"Budi, S.Pd","X ""IPA"" 1",L\n')).toEqual([['Budi, S.Pd', 'X "IPA" 1', 'L']]);
  });

  it('mengabaikan baris kosong di akhir dan mempertahankan field kosong', () => {
    expect(parseCsv('123,,Nama,,Kelas\n')).toEqual([['123', '', 'Nama', '', 'Kelas']]);
    expect(parseCsv('')).toEqual([]);
  });
});
