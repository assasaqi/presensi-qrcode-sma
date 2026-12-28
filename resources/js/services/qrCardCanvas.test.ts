import { describe, expect, it } from 'vitest';
import {
  canvasToBlobWithKtpDpi,
  KTP_CARD_HEIGHT_PX,
  KTP_CARD_WIDTH_PX,
  KTP_DPI,
  patchJpegDpi,
} from './qrCardCanvas';

describe('qrCardCanvas 300 DPI KTP export', () => {
  it('memakai dimensi piksel standar KTP ID-1 (53,98 x 85,60 mm) pada 300 DPI', () => {
    expect(KTP_DPI).toBe(300);
    expect(KTP_CARD_WIDTH_PX).toBe(638);
    expect(KTP_CARD_HEIGHT_PX).toBe(1011);
  });

  it('memperbarui segmen JFIF APP0 yang sudah ada menjadi 300 DPI (units = 1)', () => {
    const sample = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0xe0, // APP0
      0x00, 0x10, // length = 16
      0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
      0x01, 0x01, // v1.1
      0x00, // units = 0 (aspect ratio)
      0x00, 0x01, // Xdensity = 1
      0x00, 0x01, // Ydensity = 1
      0x00, 0x00, // thumbnail 0x0
      0xff, 0xd9, // EOI
    ]);

    const patched = patchJpegDpi(sample, 300);
    expect(patched.length).toBe(sample.length);
    expect(patched[13]).toBe(1);
    expect((patched[14] << 8) | patched[15]).toBe(300);
    expect((patched[16] << 8) | patched[17]).toBe(300);
    expect(patched[patched.length - 2]).toBe(0xff);
    expect(patched[patched.length - 1]).toBe(0xd9);
  });

  it('menyisipkan segmen JFIF APP0 300 DPI bila JPEG tidak memiliki APP0', () => {
    const rawWithoutApp0 = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0xe1, 0x00, 0x04, 0x12, 0x34, // EXIF APP1
      0xff, 0xd9, // EOI
    ]);

    const patched = patchJpegDpi(rawWithoutApp0, 300);
    expect(patched.length).toBe(rawWithoutApp0.length + 18);
    expect(patched[0]).toBe(0xff);
    expect(patched[1]).toBe(0xd8);
    expect(patched[2]).toBe(0xff);
    expect(patched[3]).toBe(0xe0);
    expect(String.fromCharCode(patched[6], patched[7], patched[8], patched[9])).toBe('JFIF');
    expect(patched[13]).toBe(1);
    expect((patched[14] << 8) | patched[15]).toBe(300);
    expect((patched[16] << 8) | patched[17]).toBe(300);
    // Marker berikutnya (APP1 EXIF) tetap utuh
    expect(patched[20]).toBe(0xff);
    expect(patched[21]).toBe(0xe1);
  });

  it('menghasilkan Blob JPEG ber-metadata 300 DPI dari canvasToBlobWithKtpDpi', async () => {
    const minimalJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10,
      0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
      0x00, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00,
      0xff, 0xd9,
    ]);
    const mockCanvas = {
      toBlob(cb: (blob: Blob | null) => void) {
        cb(new Blob([minimalJpeg], { type: 'image/jpeg' }));
      },
    } as unknown as HTMLCanvasElement;

    const blob = await canvasToBlobWithKtpDpi(mockCanvas, 0.95, 300);
    expect(blob.type).toBe('image/jpeg');
    const outBytes = new Uint8Array(await blob.arrayBuffer());
    expect(outBytes[13]).toBe(1);
    expect((outBytes[14] << 8) | outBytes[15]).toBe(300);
    expect((outBytes[16] << 8) | outBytes[17]).toBe(300);
  });
});
