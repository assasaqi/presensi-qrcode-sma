export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SECRET_KEY: string;
  ASSETS: Fetcher;
}

export type Role = 'admin' | 'piket' | 'wali_kelas' | 'guru';
export type AttendableType = 'teacher' | 'student';
export type AttendanceStatus = 'hadir' | 'terlambat' | 'sakit' | 'izin' | 'dinas' | 'alpa';

export interface SchoolSettingRow {
  id: number;
  name: string;
  npsn: string;
  address: string;
  logo_path: string | null;
  principal_name: string;
  principal_nip: string | null;
  timezone: string;
  operational_days: number[] | string;
  scan_cooldown_minutes: number;
  created_at: string;
  updated_at: string;
}

export interface AcademicYearRow {
  id: number;
  name: string;
  semester: 'ganjil' | 'genap';
  start_date: string;
  end_date: string;
  is_active: boolean;
}

export interface TeacherRow {
  id: number;
  nip: string | null;
  nuptk: string | null;
  name: string;
  position: string;
  phone: string | null;
  photo_path: string | null;
  qr_token: string;
  is_active: boolean;
}

export interface UserRow {
  id: number;
  name: string;
  username: string;
  password_hash: string;
  role: Role;
  teacher_id: number | null;
  kiosk_pin_hash: string | null;
  is_active: boolean;
}

export interface ClassRow {
  id: number;
  academic_year_id: number;
  name: string;
  level: string;
  homeroom_teacher_id: number | null;
}

export interface StudentRow {
  id: number;
  nisn: string | null;
  nis: string | null;
  name: string;
  gender: 'L' | 'P';
  class_id: number;
  parent_phone: string | null;
  photo_path: string | null;
  qr_token: string;
  is_active: boolean;
}

export interface AttendanceRuleRow {
  id: number;
  target_type: AttendableType;
  day_of_week: number | null;
  check_in_time: string;
  late_tolerance_minutes: number;
  check_in_cutoff_time: string;
  check_out_start_time: string;
}

export interface HolidayRow {
  id: number;
  date: string;
  name: string;
  description: string | null;
  is_national: boolean;
}

export interface AttendanceRow {
  id: number;
  date: string;
  attendable_type: AttendableType;
  attendable_id: number;
  check_in: string | null;
  check_out: string | null;
  last_scanned_at: string | null;
  status: AttendanceStatus;
  notes: string | null;
  recorded_by: number | null;
  updated_by: number | null;
}

export interface AttendanceLogRow {
  id: number;
  attendance_id: number;
  actor_id: number | null;
  action: 'manual_create' | 'admin_correction' | 'alpa_override' | 'auto_alpa';
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown>;
  reason: string | null;
  created_at: string;
}

export interface TeachingScheduleRow {
  id: number;
  teacher_id: number;
  day_of_week: number;
  mapel: string;
  kelas: string | null;
  jam_ke: string | null;
  keterangan: string | null;
}

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  role: Role;
  teacher_id: number | null;
  kiosk_pin_hash: string | null;
  is_active: boolean;
  homeroomClassIds: number[];
}

export interface PageResult {
  component: string;
  props: Record<string, unknown>;
  url: string;
}
