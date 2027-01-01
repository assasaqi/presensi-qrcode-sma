import { activeAcademicYearId, type Ctx } from '../context';
import { selectAll } from '../db';
import { listTeacherCredentialIds } from '../export/logo';
import {
  serializeAcademicYear,
  serializeHoliday,
  serializeRule,
  serializeStudent,
  serializeSubject,
  serializeTeacher,
  serializeUser,
} from '../serialize';
import type {
  AcademicYearRow,
  AttendanceRuleRow,
  HolidayRow,
  StudentRow,
  SubjectRow,
  UserRow,
} from '../types';
import { baseProps, loadClasses, loadTeachersForMaster, mapClass } from './shared';

export type MasterTab = 'students' | 'teachers' | 'classes' | 'cards';
export type SettingsTab = 'school' | 'operational' | 'subjects' | 'users' | 'security' | 'notifications' | 'holidays' | 'rules' | 'academic-years';

async function loadAcademicYears(ctx: Ctx, activeOnly = false): Promise<AcademicYearRow[]> {
  return selectAll<AcademicYearRow>(() => {
    let q = ctx.db.from('academic_years').select('*');
    if (activeOnly) {
      q = q.eq('is_active', true).order('id');
    } else {
      q = q.order('is_active', { ascending: false }).order('id', { ascending: false });
    }
    return q as never;
  });
}

export async function renderMaster(ctx: Ctx, tab: MasterTab): Promise<Record<string, unknown>> {
  const user = ctx.user!;
  const isWali = user.role === 'wali_kelas';
  const base = await baseProps(ctx);

  if (isWali && tab === 'cards') {
    const allowed = user.homeroomClassIds;
    const classes = await loadClasses(ctx, { withTeacher: false, homeroomClassIds: allowed });
    const students = await selectAll<StudentRow>(() =>
      ctx.db
        .from('students')
        .select('*')
        .in('class_id', allowed.length ? allowed : [-1])
        .eq('is_active', true)
        .order('name')
        .order('id') as never,
    );
    return {
      ...base,
      initialTab: 'cards',
      academicYears: (await loadAcademicYears(ctx, true)).map(serializeAcademicYear),
      classes: classes.map((c) => mapClass(c, false)),
      teachers: [],
      students: students.map((s) => serializeStudent(s)),
      teacherAccountIds: [],
    };
  }

  // Waka Kurikulum (non-admin) pada tab Guru hanya mengelola jabatan & tugas tambahan.
  if (user.role !== 'admin' && user.isWakaKurikulum && tab === 'teachers') {
    const teachers = await loadTeachersForMaster(ctx);
    return {
      ...base,
      initialTab: 'teachers',
      academicYears: [],
      classes: [],
      teachers: teachers.map((t) => serializeTeacher(t, false)),
      students: [],
      teacherAccountIds: [],
    };
  }

  const [academicYears, activeYearId, teachers] = await Promise.all([
    loadAcademicYears(ctx),
    activeAcademicYearId(ctx.db),
    loadTeachersForMaster(ctx),
  ]);

  const [classes, students, userAccounts, credentialIds] = await Promise.all([
    loadClasses(ctx, { withTeacher: false, activeYearOnly: true }),
    selectAll<StudentRow>(() => {
      let q = ctx.db.from('students').select('*').order('is_active', { ascending: false }).order('name').order('id');
      if (activeYearId) q = q.eq('academic_year_id', activeYearId);
      else q = q.eq('academic_year_id', -1);
      return q as never;
    }),
    selectAll<{ teacher_id: number | null }>(() =>
      ctx.db.from('users').select('teacher_id').not('teacher_id', 'is', null).order('id') as never,
    ),
    tab === 'teachers' && user.role === 'admin' ? listTeacherCredentialIds(ctx) : Promise.resolve([]),
  ]);

  return {
    ...base,
    initialTab: tab,
    academicYears: academicYears.map(serializeAcademicYear),
    classes: classes.map((c) => mapClass(c, false)),
    teachers: teachers.map((t) => serializeTeacher(t)),
    students: students.map((s) => serializeStudent(s)),
    teacherAccountIds: userAccounts.map((u) => Number(u.teacher_id)).filter((id) => Number.isFinite(id)),
    teacherCredentialIds: credentialIds,
  };
}

export async function renderSettings(ctx: Ctx, tab: SettingsTab): Promise<Record<string, unknown>> {
  const [academicYears, rulesRes, holidaysRes, usersRes, teachers, subjects] = await Promise.all([
    loadAcademicYears(ctx),
    ctx.db.from('attendance_rules').select('*').order('target_type').order('day_of_week').order('id'),
    selectAll<HolidayRow>(() => ctx.db.from('holidays').select('*').order('date').order('id') as never),
    selectAll<UserRow>(() => ctx.db.from('users').select('*').order('role').order('name').order('id') as never),
    loadTeachersForMaster(ctx),
    selectAll<SubjectRow>(() =>
      ctx.db.from('subjects').select('*').order('curriculum').order('group_name').order('name').order('id') as never,
    ),
  ]);

  const base = await baseProps(ctx);
  return {
    ...base,
    initialTab: tab,
    academicYears: academicYears.map(serializeAcademicYear),
    rules: ((rulesRes.data ?? []) as AttendanceRuleRow[]).map(serializeRule),
    holidays: holidaysRes.map(serializeHoliday),
    users: usersRes.map(serializeUser),
    teachers: teachers.map((t) => serializeTeacher(t, false)),
    subjects: subjects.map(serializeSubject),
  };
}

export async function renderSubjects(ctx: Ctx): Promise<Record<string, unknown>> {
  const subjects = await selectAll<SubjectRow>(() =>
    ctx.db.from('subjects').select('*').order('curriculum').order('group_name').order('name').order('id') as never,
  );
  const base = await baseProps(ctx);
  return {
    ...base,
    subjects: subjects.map(serializeSubject),
  };
}
