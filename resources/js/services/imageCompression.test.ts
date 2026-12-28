import { describe, expect, it } from 'vitest';
import { computeScaledDimensions, isSupportedImageFile } from './imageCompression';

describe('imageCompression helper', () => {
  it('menskalakan dimensi gambar melebihi batas dengan mempertahankan rasio', () => {
    expect(computeScaledDimensions(1600, 1200, 800)).toEqual({ width: 800, height: 600 });
    expect(computeScaledDimensions(900, 1800, 720)).toEqual({ width: 360, height: 720 });
    expect(computeScaledDimensions(400, 300, 800)).toEqual({ width: 400, height: 300 });
  });

  it('memvalidasi tipe gambar yang diizinkan dan menolak SVG/non-gambar', () => {
    expect(isSupportedImageFile({ type: 'image/webp', name: 'foto.webp' })).toBe(true);
    expect(isSupportedImageFile({ type: 'image/png', name: 'logo.png' })).toBe(true);
    expect(isSupportedImageFile({ type: 'image/jpeg', name: 'foto.jpg' })).toBe(true);
    expect(isSupportedImageFile({ type: 'image/svg+xml', name: 'logo.svg' })).toBe(false);
    expect(isSupportedImageFile({ type: 'application/pdf', name: 'doc.pdf' })).toBe(false);
  });
});
