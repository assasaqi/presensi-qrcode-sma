import type { AuthUser, SchoolSettingRow } from './types';

export function hasConfiguredLocation(setting: SchoolSettingRow): boolean {
  return (
    setting.location_latitude !== null &&
    setting.location_latitude !== undefined &&
    setting.location_longitude !== null &&
    setting.location_longitude !== undefined &&
    Number.isFinite(Number(setting.location_latitude)) &&
    Number.isFinite(Number(setting.location_longitude))
  );
}

export function distanceMetersTo(setting: SchoolSettingRow, latitude: number, longitude: number): number | null {
  if (!hasConfiguredLocation(setting)) return null;
  const earthRadiusMeters = 6371000.0;
  const latFrom = (Number(setting.location_latitude) * Math.PI) / 180;
  const lngFrom = (Number(setting.location_longitude) * Math.PI) / 180;
  const latTo = (latitude * Math.PI) / 180;
  const lngTo = (longitude * Math.PI) / 180;

  const latDelta = latTo - latFrom;
  const lngDelta = lngTo - lngFrom;

  const a =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(latFrom) * Math.cos(latTo) * Math.sin(lngDelta / 2) ** 2;
  const angle = 2 * Math.asin(Math.sqrt(Math.min(1, a)));
  return angle * earthRadiusMeters;
}

export interface LocationError {
  code: 'LOCATION_NOT_CONFIGURED' | 'LOCATION_REQUIRED' | 'LOCATION_OUT_OF_RANGE';
  message: string;
  distanceMeters?: number;
  radiusMeters?: number;
}

export function verifyActorLocation(
  setting: SchoolSettingRow,
  actor: AuthUser | null,
  rawLat: unknown,
  rawLng: unknown,
): LocationError | null {
  const isPiketActor =
    Boolean(actor) &&
    (actor!.role === 'piket' || (actor!.role !== 'admin' && actor!.isStudentPicketToday));
  if (!isPiketActor || !setting.picket_location_enabled) {
    return null;
  }

  if (!hasConfiguredLocation(setting)) {
    return {
      code: 'LOCATION_NOT_CONFIGURED',
      message: 'Lokasi madrasah belum dikonfigurasi. Hubungi Super Admin untuk mengatur koordinat lokasi di Pengaturan.',
    };
  }

  const lat = typeof rawLat === 'number' ? rawLat : typeof rawLat === 'string' && rawLat.trim() !== '' ? Number(rawLat) : NaN;
  const lng = typeof rawLng === 'number' ? rawLng : typeof rawLng === 'string' && rawLng.trim() !== '' ? Number(rawLng) : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return {
      code: 'LOCATION_REQUIRED',
      message: 'Lokasi GPS wajib diaktifkan untuk Petugas Piket sebelum mencatat presensi.',
    };
  }

  const radius = Math.max(10, Number(setting.location_radius_meters) || 100);
  const distance = Math.round(distanceMetersTo(setting, lat, lng) ?? 0);
  if (distance > radius) {
    return {
      code: 'LOCATION_OUT_OF_RANGE',
      message: `Lokasi Anda berada ${distance} m dari titik madrasah (batas radius ${radius} m). Petugas Piket hanya dapat mencatat presensi di area madrasah.`,
      distanceMeters: distance,
      radiusMeters: radius,
    };
  }

  return null;
}
