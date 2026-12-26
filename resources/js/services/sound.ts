let audioCtx: AudioContext | null = null;
let audioUnlocked = false;

function configureAudioSession(): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (!nav.audioSession) return;
  try {
    // Allow Web Audio feedback even when iPhone hardware Silent switch is enabled
    // or while camera stream is active.
    if (nav.audioSession.type !== 'playback') {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // Ignore on browsers without writable AudioSession
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  return audioCtx;
}

/**
 * Unlock and resume Web Audio API synchronously inside a user gesture
 * (required on iOS Safari / WebKit before async scan callbacks fire).
 */
export function unlockScanAudio(): void {
  configureAudioSession();
  const ctx = getAudioContext();
  if (!ctx) return;
  if (audioUnlocked && ctx.state === 'running') return;

  try {
    if (ctx.state !== 'running') {
      void ctx.resume();
    }
    if (!audioUnlocked) {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      audioUnlocked = true;
    }
  } catch {
    // Ignore audio context restrictions if gesture token is missing.
  }
}

function scheduleTone(ctx: AudioContext, kind: 'ok' | 'warn' | 'err'): void {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  if (kind === 'ok') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1174.66, now + 0.08);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.start(now);
    osc.stop(now + 0.23);
  } else if (kind === 'warn') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.start(now);
    osc.stop(now + 0.26);
  } else {
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.setValueAtTime(180, now + 0.14);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.start(now);
    osc.stop(now + 0.35);
  }
}

/** Play offline-safe Web Audio API feedback tones (no external assets required). */
export function playScanSound(kind: 'ok' | 'warn' | 'err', muted: boolean): void {
  if (muted) return;
  try {
    configureAudioSession();
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      scheduleTone(ctx, kind);
      return;
    }

    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') {
          scheduleTone(ctx, kind);
        }
      })
      .catch(() => undefined);
  } catch {
    // Ignore audio context restrictions if browser blocks playback before gesture.
  }
}
