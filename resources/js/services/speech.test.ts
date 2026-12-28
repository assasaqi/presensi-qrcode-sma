import { describe, expect, it } from 'vitest';
import type { ScanEvaluation } from '../types/attendance';
import { buildScanNotification, buildScanSpeechText } from './speech';

describe('speech notification builder', () => {
  it('menyertakan nama dan kelas siswa saat scan masuk/pulang berhasil', () => {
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

    expect(buildScanSpeechText(checkIn)).toBe('Presensi masuk berhasil, Ahmad Pratama, kelas X-A.');

    const checkOut: ScanEvaluation = {
      ...checkIn,
      code: 'CHECK_OUT_SUCCESS',
      tone: 'info',
      headline: 'Presensi Pulang Berhasil',
      actionType: 'check_out',
    };
    expect(buildScanSpeechText(checkOut)).toBe('Presensi pulang berhasil, Ahmad Pratama, kelas X-A.');
  });

  it('menyertakan nama dan kelas siswa saat scan ditolak', () => {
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
      'Maaf, Siti Aisyah, kelas XI IPA 1, batas waktu absen masuk sudah lewat. Absen masuk ditutup pukul 10:30.',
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
});
