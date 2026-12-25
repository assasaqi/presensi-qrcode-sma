import { describe, expect, it } from 'vitest';
import {
  fromBase64,
  hashSecret,
  randomToken,
  sha256Hex,
  toBase64,
  toBase64Url,
  verifySecret,
} from '../src/crypto';

describe('crypto helpers', () => {
  it('base64 roundtrip & base64url tanpa padding', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128]);
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
    const url = toBase64Url(bytes);
    expect(url).not.toMatch(/[+/=]/);
  });

  it('randomToken menghasilkan token unik dengan panjang sesuai', () => {
    const a = randomToken(24);
    const b = randomToken(24);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(30);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('sha256Hex menghasilkan digest hex yang benar', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('hashSecret → format pbkdf2$iterasi$salt$hash dan verifySecret cocok', async () => {
    const hash = await hashSecret('GantiPasswordSegera!123', 1000);
    expect(hash).toMatch(/^pbkdf2\$1000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifySecret('GantiPasswordSegera!123', hash)).toBe(true);
    expect(await verifySecret('salah', hash)).toBe(false);
  });

  it('salt acak → hash berbeda untuk rahasia sama', async () => {
    const a = await hashSecret('482910', 1000);
    const b = await hashSecret('482910', 1000);
    expect(a).not.toBe(b);
    expect(await verifySecret('482910', a)).toBe(true);
    expect(await verifySecret('482910', b)).toBe(true);
  });

  it('verifySecret menolak format tidak dikenal / null', async () => {
    expect(await verifySecret('x', null)).toBe(false);
    expect(await verifySecret('x', '')).toBe(false);
    expect(await verifySecret('x', 'bcrypt$2y$...')).toBe(false);
    expect(await verifySecret('x', 'pbkdf2$100$AAAA$AAAA')).toBe(false);
  });
});
