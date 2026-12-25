import { activeAcademicYearRow, type Ctx } from '../context';
import { selectAll } from '../db';
import type { TeachingScheduleRow } from '../types';
import { baseProps } from './shared';

interface ScheduleWithTeacher extends TeachingScheduleRow {
  teachers?: { name: string; nip: string | null; is_active: boolean } | { name: string; nip: string | null; is_active: boolean }[] | null;
}

function teacherOf(row: ScheduleWithTeacher) {
  const t = row.teachers;
  if (!t) return null;
  return Array.isArray(t) ? (t[0] ?? null) : t;
}

export function serializeScheduleWithTeacher(row: ScheduleWithTeacher) {
  const teacher = teacherOf(row);
  return {
    id: Number(row.id),
    teacherId: Number(row.teacher_id),
    teacherName: teacher?.name ?? '-',
    teacherNip: teacher?.nip ?? null,
    teacherActive: teacher ? Boolean(teacher.is_active) : null,
    dayOfWeek: Number(row.day_of_week),
    mapel: row.mapel,
    kelas: row.kelas ?? '',
    jamKe: row.jam_ke ?? '',
    keterangan: row.keterangan ?? '',
  };
}

export async function renderTeachingSchedules(ctx: Ctx): Promise<Record<string, unknown>> {
  const schedules = await selectAll<ScheduleWithTeacher>(() =>
    ctx.db
      .from('teaching_schedules')
      .select('*, teachers!teacher_id(name, nip, is_active)')
      .order('day_of_week')
      .order('id') as never,
  );

  const teachers = await selectAll<{ id: number; name: string; nip: string | null; is_active: boolean }>(() =>
    ctx.db.from('teachers').select('id, name, nip, is_active').order('is_active', { ascending: false }).order('name').order('id') as never,
  );

  const activeYear = await activeAcademicYearRow(ctx.db);
  let classQuery = ctx.db.from('classes').select('name, id').order('name').order('id');
  if (activeYear) classQuery = classQuery.eq('academic_year_id', activeYear.id);
  const { data: classRows } = await classQuery;
  const seen = new Set<string>();
  const classes: string[] = [];
  for (const row of (classRows ?? []) as { name: string }[]) {
    if (!seen.has(row.name)) {
      seen.add(row.name);
      classes.push(row.name);
    }
  }

  const base = await baseProps(ctx);
  return {
    ...base,
    schedules: schedules.map(serializeScheduleWithTeacher),
    teachers: teachers.map((t) => ({
      id: Number(t.id),
      name: t.name,
      nip: t.nip ?? null,
      isActive: Boolean(t.is_active),
    })),
    classes,
  };
}
