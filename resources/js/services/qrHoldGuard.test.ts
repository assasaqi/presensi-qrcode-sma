import { describe, expect, it } from 'vitest';
import { createQrHoldGuard } from './qrHoldGuard';

describe('createQrHoldGuard', () => {
  it('menerima scan pertama dan menahan kartu yang sama selama terus berada di depan kamera', () => {
    const guard = createQrHoldGuard({ awayResetMs: 2500, cooldownMs: 5000 });

    expect(guard.shouldScan('QR-SISWA-1', 0)).toBe(true);
    // Simulasi kartu tetap ditahan di depan kamera (callback tiap ~100ms-1000ms)
    expect(guard.shouldScan('QR-SISWA-1', 200)).toBe(false);
    expect(guard.shouldScan('QR-SISWA-1', 1500)).toBe(false);
    expect(guard.shouldScan('QR-SISWA-1', 3500)).toBe(false);
    // Bahkan melewati cooldown 5 detik, tetap ditahan karena kartu belum dijauhkan >= 2,5 detik
    expect(guard.shouldScan('QR-SISWA-1', 5500)).toBe(false);
    expect(guard.shouldScan('QR-SISWA-1', 7500)).toBe(false);
  });

  it('mengizinkan scan ulang setelah kartu dijauhkan >= 2,5 detik dan melewati jeda 5 detik', () => {
    const guard = createQrHoldGuard({ awayResetMs: 2500, cooldownMs: 5000 });

    expect(guard.shouldScan('QR-SISWA-1', 1000)).toBe(true);
    // Dijauhkan 3 detik tetapi belum lewat 5 detik sejak scan pertama
    expect(guard.shouldScan('QR-SISWA-1', 4200)).toBe(false);
    // Dijauhkan >= 2,5 detik lagi dan sudah melewati jeda 5 detik sejak scan pertama
    expect(guard.shouldScan('QR-SISWA-1', 7000)).toBe(true);
  });

  it('langsung mengizinkan scan kartu QR yang berbeda dan reset membersihkan status', () => {
    const guard = createQrHoldGuard({ awayResetMs: 2500, cooldownMs: 5000 });

    expect(guard.shouldScan('QR-SISWA-1', 1000)).toBe(true);
    expect(guard.shouldScan('QR-SISWA-2', 1200)).toBe(true);

    guard.reset();
    expect(guard.shouldScan('QR-SISWA-2', 1300)).toBe(true);
  });
});
