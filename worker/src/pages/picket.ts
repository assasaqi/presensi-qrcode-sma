import { PICKET_KEGIATAN_OPTIONS } from '../actions/picket';
import { activeAcademicYearId, type Ctx } from '../context';
import { selectAll } from '../db';
import { serializeAcademicYear, serializePicketSchedule, serializeRule, teacherPositionLabel } from '../serialize';
import type { AcademicYearRow, AttendanceRuleRow, TeacherPicketScheduleRow, TeacherRow } from '../types';
import { baseProps } from './shared';

type PicketRowWithTeacher = TeacherPicketScheduleRow & {
  teachers?:
    | { name: string; nip: string | null; is_active: boolean }
    | { name: string; nip: string | null; is_active: boolean }[]
    | null;
};

export async function renderPicketSchedules(ctx: Ctx): Promise<Record<string, unknown>> {
  const activeYearId = await activeAcademicYearId(ctx.db);
  const [schedules, teachers, rulesRes, yearsRes, base] = await Promise.all([
    selectAll<PicketRowWithTeacher>(() => {
      let q = ctx.db
        .from('teacher_picket_schedules')
        .select('*, teachers!teacher_id(name, nip, is_active)')
        .order('day_of_week')
        .order('id');
      if (activeYearId) q = q.eq('academic_year_id', activeYearId);
      return q as never;
    }),
    selectAll<Pick<TeacherRow, 'id' | 'name' | 'nip' | 'position' | 'is_active'>>(() =>
      ctx.db
        .from('teachers')
        .select('id, name, nip, position, is_active')
        .order('is_active', { ascending: false })
        .order('name')
        .order('id') as never,
    ),
    ctx.db.from('attendance_rules').select('*').order('target_type').order('day_of_week').order('id'),
    ctx.db.from('academic_years').select('*').order('is_active', { ascending: false }).order('id', { ascending: false }),
    baseProps(ctx),
  ]);

  return {
    ...base,
    academicYears: ((yearsRes.data ?? []) as AcademicYearRow[]).map(serializeAcademicYear),
    attendanceRules: ((rulesRes.data ?? []) as AttendanceRuleRow[]).map(serializeRule),
    schedules: schedules.map(serializePicketSchedule),
    teachers: teachers.map((t) => ({
      id: Number(t.id),
      name: t.name,
      nip: t.nip ?? null,
      position: teacherPositionLabel(t),
      isActive: Boolean(t.is_active),
    })),
    kegiatanOptions: [...PICKET_KEGIATAN_OPTIONS],
  };
}
