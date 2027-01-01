import { describe, expect, it } from 'vitest';
import { hasStudentPicketTask } from './context';
import { isDateInHoliday } from './holiday';
import { distanceMetersTo, verifyActorLocation } from './location';
import type { AuthUser, SchoolSettingRow } from './types';

const BASE_SETTING: SchoolSettingRow = {
  id: 1,
  name: 'MTs Uji',
  npsn: '12345678',
  address: 'Jl. Uji',
  logo_path: null,
  principal_name: 'Kepala',
  principal_nip: null,
  timezone: 'Asia/Jakarta',
  operational_days: [1, 2, 3, 4, 5],
  scan_cooldown_minutes: 5,
  picket_location_enabled: true,
  location_latitude: -6.2,
  location_longitude: 106.8,
  location_radius_meters: 100,
  recaptcha_enabled: false,
  recaptcha_site_key: null,
  recaptcha_secret_key: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const PIKET_USER: AuthUser = {
  id: 2,
  name: 'Petugas Piket',
  username: 'piket',
  role: 'piket',
  teacher_id: null,
  kiosk_pin_hash: null,
  is_active: true,
  homeroomClassIds: [],
  additionalTasks: [],
  isWakaKurikulum: false,
  isStudentPicketToday: false,
  mustChangePassword: false,
};

describe('location geofencing', () => {
  it('allows piket inside radius and rejects outside radius or missing GPS', () => {
    expect(distanceMetersTo(BASE_SETTING, -6.2, 106.8)).toBe(0);
    expect(verifyActorLocation(BASE_SETTING, PIKET_USER, -6.2, 106.8)).toBeNull();

    const missing = verifyActorLocation(BASE_SETTING, PIKET_USER, null, null);
    expect(missing?.code).toBe('LOCATION_REQUIRED');

    const far = verifyActorLocation(BASE_SETTING, PIKET_USER, -6.21, 106.8);
    expect(far?.code).toBe('LOCATION_OUT_OF_RANGE');
  });

  it('skips geofencing check for admin even when enabled', () => {
    const admin: AuthUser = { ...PIKET_USER, role: 'admin' };
    expect(verifyActorLocation(BASE_SETTING, admin, null, null)).toBeNull();
  });

  it('enforces geofencing for guru with active student picket duty today', () => {
    const guruPiket: AuthUser = {
      ...PIKET_USER,
      role: 'guru',
      teacher_id: 5,
      isStudentPicketToday: true,
    };
    expect(verifyActorLocation(BASE_SETTING, guruPiket, -6.2, 106.8)).toBeNull();
    expect(verifyActorLocation(BASE_SETTING, guruPiket, null, null)?.code).toBe('LOCATION_REQUIRED');
    expect(verifyActorLocation(BASE_SETTING, guruPiket, -6.21, 106.8)?.code).toBe('LOCATION_OUT_OF_RANGE');

    const regularGuru: AuthUser = { ...guruPiket, isStudentPicketToday: false };
    expect(verifyActorLocation(BASE_SETTING, regularGuru, null, null)).toBeNull();
  });
});

describe('hasStudentPicketTask helper', () => {
  it('matches Piket kehadiran siswa in comma-separated or JSON formats', () => {
    expect(hasStudentPicketTask('Piket kehadiran siswa')).toBe(true);
    expect(hasStudentPicketTask('Piket gerbang madrasah, piket kehadiran siswa')).toBe(true);
    expect(hasStudentPicketTask('["Piket kantor","Piket kehadiran siswa"]')).toBe(true);
    expect(hasStudentPicketTask('Piket gerbang madrasah, Piket kantor')).toBe(false);
    expect(hasStudentPicketTask(null)).toBe(false);
  });
});

describe('holiday range helper', () => {
  it('matches single-day and multi-day holidays inclusively', () => {
    expect(isDateInHoliday({ date: '2026-12-25', end_date: null }, '2026-12-25')).toBe(true);
    expect(isDateInHoliday({ date: '2026-12-25', end_date: null }, '2026-12-26')).toBe(false);
    expect(isDateInHoliday({ date: '2026-12-21', end_date: '2027-01-02' }, '2026-12-28')).toBe(true);
    expect(isDateInHoliday({ date: '2026-12-21', end_date: '2027-01-02' }, '2027-01-03')).toBe(false);
  });
});
