import { describe, expect, it } from 'vitest';
import type { ScanEvaluation } from '../types/attendance';
import { buildScanNotification, buildScanSpeechText, pickIndonesianVoice } from './speech';

describe('speech notification builder', () => {
  it('menyertakan nama siswa tanpa kelas saat scan masuk/pulang berhasil', () => {
    const checkIn: ScanEvaluation = {
      ok: true,
      httpStatus: 200,
      code: 'CHECK_IN_SUCCESS',
      tone: 'ok',
      headline: 'Presensi Masuk Berhasil',
      message: 'Kehadiran berhasil dicatat.',
      actionType: 'check_in',
      entityName: 'Ahmad Pratama',
      entityRoleLabel: 'Siswa · X-A',
      entityType: 'student',
      status: 'hadir',
    };

    expect(buildScanSpeechText(checkIn)).toBe('Presensi masuk berhasil, Ahmad Pratama.');

    const checkOut: ScanEvaluation = {
      ...checkIn,
      code: 'CHECK_OUT_SUCCESS',
      tone: 'info',
      headline: 'Presensi Pulang Berhasil',
      actionType: 'check_out',
    };
    expect(buildScanSpeechText(checkOut)).toBe('Presensi pulang berhasil, Ahmad Pratama.');
  });

  it('menyertakan nama siswa tanpa kelas saat scan ditolak', () => {
    const rejected: ScanEvaluation = {
      ok: false,
      httpStatus: 422,
      code: 'CUTOFF_EXCEEDED',
      tone: 'err',
      headline: 'Melewati Batas Absen Masuk',
      message: 'Absen masuk ditutup pukul 10:30.',
      entityName: 'Siti Aisyah',
      entityRoleLabel: 'Siswa · XI IPA 1',
      entityType: 'student',
    };

    const notif = buildScanNotification(rejected);
    expect(notif.speech).toBe(
      'Maaf, Siti Aisyah, batas waktu absen masuk sudah lewat. Absen masuk ditutup pukul 10:30.',
    );
  });

  it('membaca nama guru tanpa kelas dan menangani QR tidak dikenal', () => {
    const teacherScan: ScanEvaluation = {
      ok: true,
      httpStatus: 200,
      code: 'CHECK_IN_SUCCESS',
      tone: 'warn',
      headline: 'Presensi Masuk Terlambat',
      message: 'Kehadiran berhasil dicatat.',
      entityName: 'Dra. Siti Aminah, S.Pd.',
      entityRoleLabel: 'Guru Matematika',
      entityType: 'teacher',
      status: 'terlambat',
    };
    expect(buildScanSpeechText(teacherScan)).toBe('Presensi masuk terlambat, Dra. Siti Aminah, S.Pd.');

    const invalidQr: ScanEvaluation = {
      ok: false,
      httpStatus: 404,
      code: 'INVALID_TOKEN',
      tone: 'err',
      headline: 'QR Tidak Dikenali',
      message: 'Kartu QR tidak terdaftar di data sekolah.',
    };
    expect(buildScanSpeechText(invalidQr)).toBe('Maaf, QR tidak dikenali. Kartu QR tidak terdaftar di data madrasah.');
  });

  it('memprioritaskan suara perempuan berbahasa Indonesia', () => {
    const voice = (name: string, lang: string) =>
      ({ name, lang, voiceURI: name, localService: true }) as SpeechSynthesisVoice;
    const voices = [
      voice('Google Bahasa Indonesia', 'id-ID'),
      voice('Microsoft Andika', 'id-ID'),
      voice('Samantha', 'en-US'),
    ];
    const picked = pickIndonesianVoice({
      getVoices: () => voices,
    } as unknown as SpeechSynthesis);
    expect(picked?.name).toBe('Google Bahasa Indonesia');
  });

  it('tetap memilih suara Indonesia saat suara pria tersedia lebih dulu', () => {
    const voice = (name: string, lang: string) =>
      ({ name, lang, voiceURI: name, localService: true }) as SpeechSynthesisVoice;
    const picked = pickIndonesianVoice({
      getVoices: () => [voice('Microsoft Ardi', 'id-ID'), voice('Microsoft Gadis', 'id-ID')],
    } as unknown as SpeechSynthesis);
    expect(picked?.name).toBe('Microsoft Gadis');
  });

  it('tidak menyebut jabatan guru saat scan ditolak', () => {
    const rejected: ScanEvaluation = {
      ok: false,
      httpStatus: 422,
      code: 'CUTOFF_EXCEEDED',
      tone: 'err',
      headline: 'Melewati Batas Absen Masuk',
      message: 'Absen masuk ditutup pukul 10:30.',
      entityName: 'Budi Santoso',
      entityRoleLabel: 'Guru Matematika',
      entityType: 'teacher',
    };
    const speech = buildScanSpeechText(rejected);
    expect(speech).toContain('Budi Santoso');
    expect(speech).not.toContain('Matematika');
    expect(speech).not.toContain('Guru');
  });

  it('tidak menyebut kelas siswa pada notifikasi scan gagal', () => {
    const inactive: ScanEvaluation = {
      ok: false,
      httpStatus: 403,
      code: 'INACTIVE_ENTITY',
      tone: 'err',
      headline: 'Akun Nonaktif',
      message: 'Akun ini sedang nonaktif.',
      entityName: 'Ani Lestari',
      entityRoleLabel: 'Siswa · X-A',
      entityType: 'student',
    };
    const notif = buildScanNotification(inactive);
    expect(notif.speech).toContain('Ani Lestari');
    expect(notif.speech).not.toContain('X-A');
    expect(notif.speech).not.toContain('Siswa');
  });

  it('membentuk judul dan detail notifikasi QR tidak dikenal', () => {
    const invalidQr: ScanEvaluation = {
      ok: false,
      httpStatus: 404,
      code: 'INVALID_TOKEN',
      tone: 'err',
      headline: 'QR Tidak Dikenali',
      message: 'Kartu QR tidak terdaftar di data sekolah.',
    };
    const notif = buildScanNotification(invalidQr);
    expect(notif.title).toBe('Maaf, QR tidak dikenali.');
    expect(notif.detail).toBe('Kartu QR tidak terdaftar di data madrasah.');
    expect(notif.speech).toBe('Maaf, QR tidak dikenali. Kartu QR tidak terdaftar di data madrasah.');
  });
});
