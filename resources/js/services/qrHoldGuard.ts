export interface QrHoldGuardOptions {
  awayResetMs?: number;
  cooldownMs?: number;
}

export interface QrHoldGuard {
  shouldScan: (rawToken: string, now?: number) => boolean;
  reset: () => void;
}

/**
 * Mencegah pemindai QR kamera memicu scan berulang selama kartu QR yang sama masih terus
 * berada di depan kamera. Kartu yang sama baru dapat dipindai lagi setelah dijauhkan
 * minimal `awayResetMs` (default 2,5 detik) DAN melewati jeda `cooldownMs` (default 5 detik).
 */
export function createQrHoldGuard(options: QrHoldGuardOptions = {}): QrHoldGuard {
  const awayResetMs = options.awayResetMs ?? 2500;
  const cooldownMs = options.cooldownMs ?? 5000;

  let activeToken = '';
  let lastSeenAt = 0;
  let lastSubmittedAt = 0;

  return {
    shouldScan(rawToken: string, now = Date.now()): boolean {
      const token = rawToken.trim();
      if (!token) return false;

      if (token !== activeToken) {
        activeToken = token;
        lastSeenAt = now;
        lastSubmittedAt = now;
        return true;
      }

      const awayDuration = now - lastSeenAt;
      const sinceSubmit = now - lastSubmittedAt;
      lastSeenAt = now;

      if (awayDuration >= awayResetMs && sinceSubmit >= cooldownMs) {
        lastSubmittedAt = now;
        return true;
      }

      return false;
    },
    reset(): void {
      activeToken = '';
      lastSeenAt = 0;
      lastSubmittedAt = 0;
    },
  };
}
