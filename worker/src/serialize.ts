import { isoToIsoString } from './time';
import type {
  AcademicYearRow,
  AttendanceLogRow,
  AttendanceRow,
  AttendanceRuleRow,
  ClassRow,
  HolidayRow,
  SchoolSettingRow,
  StudentRow,
  TeacherRow,
  UserRow,
} from './types';

export function serializeAcademicYear(year: AcademicYearRow) {
  return {
    id: Number(year.id),
    name: year.name,
    semester: year.semester,
    startDate: year.start_date ?? '',
    endDate: year.end_date ?? '',
    isActive: Boolean(year.is_active),
  };
}

export function serializeClassroom(c: ClassRow, homeroomTeacher?: { name: string; nip: string | null } | null) {
  return {
    id: Number(c.id),
    academicYearId: Number(c.academic_year_id),
    name: c.name,
    level: c.level,
    homeroomTeacherId: c.homeroom_teacher_id ? Number(c.homeroom_teacher_id) : null,
    homeroomTeacherName: homeroomTeacher ? homeroomTeacher.name : null,
    homeroomTeacherNip: homeroomTeacher ? homeroomTeacher.nip || null : null,
  };
}

export function serializeTeacher(t: TeacherRow, includeQrToken = true) {
  return {
    id: Number(t.id),
    nip: t.nip ?? '',
    nuptk: t.nuptk ?? '',
    name: t.name,
    position: t.position,
    phone: t.phone ?? '',
    qrToken: includeQrToken ? t.qr_token : '',
    isActive: Boolean(t.is_active),
  };
}

export function serializeStudent(s: StudentRow, includeQrToken = true) {
  return {
    id: Number(s.id),
    nisn: s.nisn ?? '',
    nis: s.nis ?? '',
    name: s.name,
    gender: s.gender,
    classId: Number(s.class_id),
    parentPhone: s.parent_phone ?? '',
    qrToken: includeQrToken ? s.qr_token : '',
    isActive: Boolean(s.is_active),
  };
}

export function serializeUser(u: UserRow) {
  return {
    id: Number(u.id),
    name: u.name,
    username: u.username,
    role: u.role,
    teacherId: u.teacher_id ? Number(u.teacher_id) : null,
    hasKioskPin: Boolean(u.kiosk_pin_hash),
    isActive: Boolean(u.is_active),
  };
}

export function serializeRule(r: AttendanceRuleRow) {
  return {
    id: Number(r.id),
    targetType: r.target_type,
    dayOfWeek: r.day_of_week !== null && r.day_of_week !== undefined ? Number(r.day_of_week) : null,
    checkInTime: r.check_in_time,
    lateToleranceMinutes: Number(r.late_tolerance_minutes),
    checkInCutoffTime: r.check_in_cutoff_time,
    checkOutStartTime: r.check_out_start_time,
  };
}

export function serializeHoliday(h: HolidayRow) {
  return {
    id: Number(h.id),
    date: h.date ?? '',
    name: h.name,
    description: h.description ?? '',
    isNational: Boolean(h.is_national),
  };
}

export function serializeAttendance(a: AttendanceRow) {
  return {
    id: Number(a.id),
    date: a.date ?? '',
    attendableType: a.attendable_type,
    attendableId: Number(a.attendable_id),
    checkIn: a.check_in,
    checkOut: a.check_out,
    lastScannedAt: isoToIsoString(a.last_scanned_at),
    status: a.status,
    notes: a.notes ?? '',
    recordedBy: a.recorded_by ? Number(a.recorded_by) : null,
    updatedBy: a.updated_by ? Number(a.updated_by) : null,
  };
}

export function serializeLog(log: AttendanceLogRow, actorName?: string | null) {
  return {
    id: Number(log.id),
    attendanceId: Number(log.attendance_id),
    actorId: log.actor_id ? Number(log.actor_id) : null,
    actorName: actorName || 'Sistem Otomatis',
    action: log.action,
    oldValues: log.old_values ?? null,
    newValues: log.new_values ?? null,
    reason: log.reason ?? '',
    createdAt: isoToIsoString(log.created_at) ?? '',
  };
}

export function serializeSchoolSetting(s: SchoolSettingRow) {
  let days: number[] = [1, 2, 3, 4, 5];
  if (Array.isArray(s.operational_days)) {
    days = s.operational_days.map(Number);
  } else if (typeof s.operational_days === 'string') {
    try {
      const parsed = JSON.parse(s.operational_days);
      if (Array.isArray(parsed)) days = parsed.map(Number);
    } catch {
      // keep default
    }
  }
  return {
    id: Number(s.id),
    name: s.name,
    npsn: s.npsn,
    address: s.address,
    logoUrl: s.logo_path ? `/school-logo?v=${Math.floor(new Date(s.updated_at).getTime() / 1000) || 1}` : null,
    principalName: s.principal_name,
    principalNip: s.principal_nip ?? '',
    timezone: s.timezone,
    operationalDays: days,
    scanCooldownMinutes: Number(s.scan_cooldown_minutes),
  };
}
