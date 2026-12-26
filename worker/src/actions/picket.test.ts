import { describe, expect, it } from 'vitest';
import { normalizePicketKegiatan, parsePicketKegiatanList } from './picket';

describe('picket kegiatan helpers', () => {
  it('parsePicketKegiatanList mendukung string tunggal, dipisah koma, dan array dengan deduplikasi', () => {
    expect(parsePicketKegiatanList('')).toEqual([]);
    expect(parsePicketKegiatanList(null)).toEqual([]);
    expect(parsePicketKegiatanList('Piket kehadiran siswa')).toEqual(['Piket kehadiran siswa']);
    expect(
      parsePicketKegiatanList('piket gerbang madrasah, Piket kantor, Piket gerbang madrasah'),
    ).toEqual(['Piket gerbang madrasah', 'Piket kantor']);
    expect(parsePicketKegiatanList(['Piket UKS', 'Piket ibadah'])).toEqual([
      'Piket UKS',
      'Piket ibadah',
    ]);
  });

  it('normalizePicketKegiatan memisahkan opsi valid dan tidak valid', () => {
    expect(normalizePicketKegiatan(['Piket kantor', 'Piket kebersihan madrasah'])).toEqual({
      items: ['Piket kantor', 'Piket kebersihan madrasah'],
      invalid: [],
    });
    expect(normalizePicketKegiatan(['Piket kantor', 'Tugas liar'])).toEqual({
      items: ['Piket kantor'],
      invalid: ['Tugas liar'],
    });
  });
});
