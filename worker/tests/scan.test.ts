import { describe, expect, it } from 'vitest';
import { addMinutesToTime, normalizeHis } from '../src/scan';

describe('scan helpers', () => {
  it('normalizeHis melengkapi jam:menit:detik', () => {
    expect(normalizeHis('7:5')).toBe('07:05:00');
    expect(normalizeHis('07:05:09')).toBe('07:05:09');
    expect(normalizeHis(' 13:30 ')).toBe('13:30:00');
  });

  it('addMinutesToTime menambahkan menit dan menghasilkan detik :59', () => {
    expect(addMinutesToTime('07:00', 15)).toBe('07:15:59');
    expect(addMinutesToTime('07:50', 15)).toBe('08:05:59');
    expect(addMinutesToTime('23:50', 15)).toBe('24:05:59');
    expect(addMinutesToTime('06:45', 0)).toBe('06:45:59');
  });
});
