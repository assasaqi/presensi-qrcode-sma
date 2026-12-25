import { getSetting, type Ctx } from '../context';
import { selectAll } from '../db';
import {
  serializeAttendance,
  serializeHoliday,
  serializeLog,
  serializeStudent,
  serializeTeacher,
} from '../serialize';
import { monthRange, nowInTz, sanitizeDate, sanitizeMonth } from '../time';
import type { AttendanceLogRow, AttendanceRow, HolidayRow, StudentRow, TeacherRow } from '../types';
import { baseProps, loadClasses, loadTeachers, mapClass, type ClassWithTeacher } from './shared';

export async function renderReport(ctx: Ctx, tab: 'daily' | 'logs'): Promise<Record<string, unknown>> {
  const user = ctx.user!;
  const setting = await getSetting(ctx);
  const today = nowInTz(setting.timezone).date;
  const isWali = user.role === 'wali_kelas';
  const homeroomClassIds = user.homeroomClassIds;
  const effectiveTab = tab === 'logs' && user.role !== 'admin' ? 'daily' : tab;

  const sp = ctx.url.searchParams;
  const selectedDate = sanitizeDate(sp.get('date'), today);
  const target = !isWali && sp.get('target') === 'teacher' ? 'teacher' : 'student';

  const classes = await loadClasses(ctx, { homeroomClassIds: isWali ? homeroomClassIds : undefined });

  const rawClassId = sp.get('class_id') ?? '';
  let selectedClassId = rawClassId !== '' ? rawClassId : classes[0]?.id ? String(classes[0].id) : 'all';
  if (isWali && selectedClassId !== 'all' && !homeroomClassIds.includes(Number(selectedClassId))) {
    selectedClassId = classes[0]?.id ? String(classes[0].id) : 'all';
  }

  const students = await selectAll<StudentRow>(() => {
    let q = ctx.db.from('students').select('*').order('name').order('id');
    if (isWali) q = q.in('class_id', homeroomClassIds.length ? homeroomClassIds : [-1]);
    return q as never;
  });

  const teachers: TeacherRow[] = isWali ? [] : await loadTeachers(ctx);

  let attendances: AttendanceRow[] = [];
  if (effectiveTab !== 'logs') {
    attendances = await selectAll<AttendanceRow>(() => {
      let q = ctx.db.from('attendances').select('*').eq('date', selectedDate).order('id');
      if (isWali) {
        const ids = students.map((s) => Number(s.id));
        q = q.eq('attendable_type', 'student').in('attendable_id', ids.length ? ids : [-1]);
      }
      return q as never;
    });
  }

  let logs: AttendanceLogRow[] = [];
  let actorNames = new Map<number, string>();
  if (effectiveTab === 'logs' && user.role === 'admin') {
    const res = await ctx.db
      .from('attendance_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(200);
    logs = (res.data ?? []) as AttendanceLogRow[];
    const actorIds = Array.from(new Set(logs.map((l) => l.actor_id).filter((id): id is number => id != null)));
    if (actorIds.length > 0) {
      const { data: actors } = await ctx.db.from('users').select('id, name').in('id', actorIds);
      actorNames = new Map((actors ?? []).map((a: { id: number; name: string }) => [Number(a.id), a.name]));
    }
  }

  const base = await baseProps(ctx);
  return {
    ...base,
    activeReportTab: effectiveTab,
    today,
    filters: { date: selectedDate, target, classId: selectedClassId },
    classes: classes.map((c) => mapClass(c)),
    teachers: teachers.map((t) => serializeTeacher(t, false)),
    students: students.map((s) => serializeStudent(s, false)),
    attendances: attendances.map(serializeAttendance),
    logs: logs.map((l) => serializeLog(l, l.actor_id ? actorNames.get(Number(l.actor_id)) : null)),
  };
}

export async function renderMonthly(ctx: Ctx): Promise<Record<string, unknown>> {
  const user = ctx.user!;
  const setting = await getSetting(ctx);
  const today = nowInTz(setting.timezone).date;
  const isWali = user.role === 'wali_kelas';
  const homeroomClassIds = user.homeroomClassIds;

  const sp = ctx.url.searchParams;
  const selectedMonth = sanitizeMonth(sp.get('month'), today.slice(0, 7));
  const target = !isWali && sp.get('target') === 'teacher' ? 'teacher' : 'student';

  const classes = await loadClasses(ctx, { homeroomClassIds: isWali ? homeroomClassIds : undefined });

  const rawClassId = sp.get('class_id') ?? '';
  const defaultClassId = isWali && classes[0]?.id ? String(classes[0].id) : 'all';
  let selectedClassId = rawClassId !== '' ? rawClassId : defaultClassId;
  if (isWali && selectedClassId !== 'all' && !homeroomClassIds.includes(Number(selectedClassId))) {
    selectedClassId = defaultClassId;
  }

  const students = await selectAll<StudentRow>(() => {
    let q = ctx.db.from('students').select('*').order('name').order('id');
    if (isWali) q = q.in('class_id', homeroomClassIds.length ? homeroomClassIds : [-1]);
    return q as never;
  });

  const teachers: TeacherRow[] = isWali ? [] : await loadTeachers(ctx);

  const { start, end } = monthRange(selectedMonth);

  const attendances = await selectAll<AttendanceRow>(() => {
    let q = ctx.db
      .from('attendances')
      .select('*')
      .gte('date', start)
      .lte('date', end)
      .eq('attendable_type', target)
      .order('date')
      .order('id');
    if (target === 'student' && isWali) {
      const ids = students.map((s) => Number(s.id));
      q = q.in('attendable_id', ids.length ? ids : [-1]);
    }
    return q as never;
  });

  const { data: holidaysData } = await ctx.db.from('holidays').select('*').gte('date', start).lte('date', end).order('date');
  const holidays = (holidaysData ?? []) as HolidayRow[];

  const base = await baseProps(ctx);
  return {
    ...base,
    today,
    filters: { month: selectedMonth, target, classId: selectedClassId },
    classes: classes.map((c) => mapClass(c)),
    teachers: teachers.map((t) => serializeTeacher(t, false)),
    students: students.map((s) => serializeStudent(s, false)),
    attendances: attendances.map(serializeAttendance),
    holidays: holidays.map(serializeHoliday),
  };
}

export type { ClassWithTeacher };
