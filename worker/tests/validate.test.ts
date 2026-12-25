import { describe, expect, it } from 'vitest';
import {
  arrayValue,
  boolOr,
  intOrNull,
  isHHmm,
  numOrNull,
  rawText,
  text,
  timeToMinutes,
} from '../src/validate';

describe('validate helpers', () => {
  it('text & rawText menangani nilai kosong/angka', () => {
    expect(text({ a: '  halo  ' }, 'a')).toBe('halo');
    expect(rawText({ a: '  halo  ' }, 'a')).toBe('  halo  ');
    expect(text({ a: null }, 'a')).toBe('');
    expect(text({ a: undefined }, 'a')).toBe('');
    expect(text({ a: 12 }, 'a')).toBe('12');
    expect(text({ a: true }, 'a')).toBe('true');
    expect(text({ a: {} }, 'a')).toBe('');
    expect(rawText({}, 'missing')).toBe('');
  });

  it('intOrNull menerima angka bulat & string numerik', () => {
    expect(intOrNull(5)).toBe(5);
    expect(intOrNull(' 12 ')).toBe(12);
    expect(intOrNull('-3')).toBe(-3);
    expect(intOrNull('1.5')).toBeNull();
    expect(intOrNull(1.5)).toBeNull();
    expect(intOrNull('')).toBeNull();
    expect(intOrNull(null)).toBeNull();
    expect(intOrNull('abc')).toBeNull();
  });

  it('numOrNull menerima desimal', () => {
    expect(numOrNull('2.5')).toBe(2.5);
    expect(numOrNull(3)).toBe(3);
    expect(numOrNull('')).toBeNull();
    expect(numOrNull('x')).toBeNull();
  });

  it('boolOr memahami nilai boolean/form', () => {
    expect(boolOr(true, false)).toBe(true);
    expect(boolOr(false, true)).toBe(false);
    expect(boolOr('1', false)).toBe(true);
    expect(boolOr('true', false)).toBe(true);
    expect(boolOr('on', false)).toBe(true);
    expect(boolOr('0', true)).toBe(false);
    expect(boolOr('false', true)).toBe(false);
    expect(boolOr('', true)).toBe(false);
    expect(boolOr('lain', true)).toBe(true);
  });

  it('isHHmm & timeToMinutes', () => {
    expect(isHHmm('07:00')).toBe(true);
    expect(isHHmm('23:59')).toBe(true);
    expect(isHHmm('24:00')).toBe(false);
    expect(isHHmm('7:00')).toBe(false);
    expect(isHHmm('07:60')).toBe(false);
    expect(timeToMinutes('07:15')).toBe(435);
    expect(timeToMinutes('13:30')).toBe(810);
  });

  it('arrayValue membaca array JSON dan format form key[] / key[n]', () => {
    expect(arrayValue({ jam_ke: ['Jam ke-1', 'Jam ke-2'] }, 'jam_ke')).toEqual(['Jam ke-1', 'Jam ke-2']);
    expect(arrayValue({ 'jam_ke[]': 'Jam ke-1', 'jam_ke[1]': 'Jam ke-3' }, 'jam_ke')).toEqual(['Jam ke-1', 'Jam ke-3']);
    expect(arrayValue({}, 'jam_ke')).toBeNull();
    expect(arrayValue({ jam_ke: [] }, 'jam_ke')).toEqual([]);
  });
});
