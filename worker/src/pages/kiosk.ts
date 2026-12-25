import { getSetting, type Ctx } from '../context';
import { selectAll } from '../db';
import {
  serializeAttendance,
  serializeHoliday,
  serializeRule,
  serializeStudent,
  serializeTeacher,
} from '../serialize';
import { nowInTz } from '../time';
import type { AttendanceRow, AttendanceRuleRow, HolidayRow, StudentRow, UserRow } from '../types';
import { baseProps, loadClasses, loadTeachers, mapClass } from './shared';

interface LocalUser {
  id: number;
  role: string;
  homeroomClassIds: number[];
}

/** Absensi hari ini (diskop sesuai perwalian untuk wali kelas). */
export async function getTodayAttendances(ctx: Ctx, today: string, user: LocalUser | null): Promise<AttendanceRow[]> {
  let allowedStudentIds: number[] | null = null;
  if (user && user.role === 'wali_kelas') {
    const classIds = user.homeroomClassIds;
    if (classIds.length === 0) return [];
    const { data } = await ctx.db.from('students').select('id').in('class_id', classIds).order('id');
    allowedStudentIds = ((data ?? []) as { id: number }[]).map((r) => Number(r.id));
    if (allowedStudentIds.length === 0) return [];
  }
  return selectAll<AttendanceRow>(() => {
    let q = ctx.db
      .from('attendances')
      .select('*')
      .eq('date', today)
      .order('last_scanned_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false });
    if (allowedStudentIds) q = q.eq('attendable_type', 'student').in('attendable_id', allowedStudentIds);
    return q as never;
  });
}

export async function renderKiosk(ctx: Ctx): Promise<Record<string, unknown>> {
  const user = ctx.user!;
  const setting = await getSetting(ctx);
  const today = nowInTz(setting.timezone).date;

  const [teachers, classes, students, attendances, rulesRes, holidaysRes] = await Promise.all([
    loadTeachers(ctx),
    loadClasses(ctx, { withTeacher: false }),
    selectAll<StudentRow>(() => ctx.db.from('students').select('*').order('name').order('id') as never),
    getTodayAttendances(ctx, today, user),
    ctx.db.from('attendance_rules').select('*').order('id'),
    ctx.db.from('holidays').select('*').eq('date', today).order('id'),
  ]);

  const base = await baseProps(ctx);
  return {
    ...base,
    today,
    teachers: teachers.map((t) => serializeTeacher(t, false)),
    classes: classes.map((c) => mapClass(c, false)),
    students: students.map((s) => serializeStudent(s, false)),
    todayAttendances: attendances.map(serializeAttendance),
    rules: ((rulesRes.data ?? []) as AttendanceRuleRow[]).map(serializeRule),
    holidays: ((holidaysRes.data ?? []) as HolidayRow[]).map(serializeHoliday),
  };
}

export type { UserRow };
