import { activeAcademicYearRow, getSetting, type Ctx } from '../context';
import { selectAll } from '../db';
import { buildReleasePayload } from '../release';
import { serializeAcademicYear, serializeClassroom, serializeSchoolSetting } from '../serialize';
import type { AcademicYearRow, ClassRow, SchoolSettingRow, TeacherRow } from '../types';

export interface ClassWithTeacher extends ClassRow {
  teachers?: { name: string; nip: string | null } | { name: string; nip: string | null }[] | null;
}

export async function baseProps(ctx: Ctx): Promise<Record<string, unknown>> {
  const setting = await getSetting(ctx);
  const activeYear = await activeAcademicYearRow(ctx.db);
  const u = ctx.user;
  return {
    auth: {
      user: u
        ? {
            id: u.id,
            name: u.name,
            username: u.username,
            role: u.role,
            teacherId: u.teacher_id,
            photoUrl: u.photoUrl ?? null,
            isActive: u.is_active,
            mustChangePassword: u.mustChangePassword,
            homeroomClassIds: u.homeroomClassIds,
            additionalTasks: u.additionalTasks,
            isWakaKurikulum: u.isWakaKurikulum,
            isStudentPicketToday: u.isStudentPicketToday,
          }
        : null,
    },
    schoolSetting: serializeSchoolSetting(setting),
    activeAcademicYear: activeYear ? serializeAcademicYear(activeYear as AcademicYearRow) : null,
    appRelease: buildReleasePayload(ctx.req, u),
    flash: { success: null, warning: null, error: null },
    errors: {} as Record<string, string>,
  };
}

function embeddedTeacher(row: ClassWithTeacher): { name: string; nip: string | null } | null {
  const t = row.teachers;
  if (!t) return null;
  return Array.isArray(t) ? (t[0] ?? null) : t;
}

export function mapClass(c: ClassWithTeacher, withTeacher = true) {
  return serializeClassroom(c, withTeacher ? embeddedTeacher(c) : null);
}

export async function loadClasses(
  ctx: Ctx,
  opts: { withTeacher?: boolean; activeYearOnly?: boolean; homeroomClassIds?: number[] } = {},
): Promise<ClassWithTeacher[]> {
  const withTeacher = opts.withTeacher !== false;
  const activeYear = opts.activeYearOnly ? await activeAcademicYearRow(ctx.db) : null;
  return selectAll<ClassWithTeacher>(() => {
    let q = ctx.db
      .from('classes')
      .select(withTeacher ? '*, teachers!homeroom_teacher_id(name, nip)' : '*')
      .order('level')
      .order('name')
      .order('id');
    if (opts.activeYearOnly && activeYear) q = q.eq('academic_year_id', activeYear.id);
    if (opts.homeroomClassIds) {
      q = q.in('id', opts.homeroomClassIds.length ? opts.homeroomClassIds : [-1]);
    }
    return q as never;
  });
}

/** Semua guru urut nama (dipakai Kiosk, Dashboard, Laporan). */
export async function loadTeachers(ctx: Ctx): Promise<TeacherRow[]> {
  return selectAll<TeacherRow>(() => ctx.db.from('teachers').select('*').order('name').order('id') as never);
}

/** Semua guru urut status aktif lalu nama (dipakai Data Master & Pengaturan). */
export async function loadTeachersForMaster(ctx: Ctx): Promise<TeacherRow[]> {
  return selectAll<TeacherRow>(() =>
    ctx.db.from('teachers').select('*').order('is_active', { ascending: false }).order('name').order('id') as never,
  );
}

export function operationalDays(setting: SchoolSettingRow): number[] {
  let raw: unknown = setting.operational_days;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = [1, 2, 3, 4, 5];
    }
  }
  if (!Array.isArray(raw)) return [1, 2, 3, 4, 5];
  return raw.map(Number).filter((n) => Number.isInteger(n));
}
