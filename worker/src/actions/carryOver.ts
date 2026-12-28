import { activeAcademicYearRow, HttpError, jsonResponse, requireUser, type Ctx } from '../context';
import { selectAll } from '../db';
import { serializeAcademicYear } from '../serialize';
import { DAY_LABELS } from '../time';
import type {
  AcademicYearRow,
  ClassRow,
  StudentRow,
  TeacherPicketScheduleRow,
  TeachingScheduleRow,
} from '../types';
import { arrayValue, failure, intOrNull, readBody, text } from '../validate';
import { flashSuccess, flashWarning } from './respond';
import { normalizeClass, parseJamSlots } from './schedules';

export type CarryOverType = 'classes' | 'students' | 'teaching_schedules' | 'picket_schedules';

export interface AcademicYearPeriodLike {
  id?: number;
  name: string;
  semester: 'ganjil' | 'genap' | string;
  start_date?: string;
  startDate?: string;
}

export interface CarryOverPreviewItem {
  id: number;
  label: string;
  sublabel: string;
  alreadyExists: boolean;
}

const VALID_CARRY_TYPES: ReadonlySet<CarryOverType> = new Set([
  'classes',
  'students',
  'teaching_schedules',
  'picket_schedules',
]);

function extractYearStart(row: AcademicYearPeriodLike): number {
  const match = /^(\d{4})/.exec(String(row.name ?? '').trim());
  if (match) return Number(match[1]);
  const rawDate = row.start_date ?? row.startDate ?? '';
  const dateMatch = /^(\d{4})/.exec(String(rawDate).trim());
  if (dateMatch) return Number(dateMatch[1]);
  return 0;
}

function semesterOrder(semester: string): number {
  return String(semester).toLowerCase() === 'genap' ? 1 : 0;
}

/** Urutkan dua periode tahun ajaran secara kronologis (< 0 bila `a` lebih lama dari `b`). */
export function compareAcademicYearRows(a: AcademicYearPeriodLike, b: AcademicYearPeriodLike): number {
  const yearDiff = extractYearStart(a) - extractYearStart(b);
  if (yearDiff !== 0) return yearDiff;

  const semDiff = semesterOrder(a.semester) - semesterOrder(b.semester);
  if (semDiff !== 0) return semDiff;

  const dateA = String(a.start_date ?? a.startDate ?? '');
  const dateB = String(b.start_date ?? b.startDate ?? '');
  const dateDiff = dateA.localeCompare(dateB);
  if (dateDiff !== 0) return dateDiff;

  return Number(a.id ?? 0) - Number(b.id ?? 0);
}

/** Ambil daftar periode sebelum tahun ajaran aktif, urut terbaru lebih dulu. */
export function filterPreviousAcademicYearRows<T extends AcademicYearPeriodLike>(
  years: T[],
  activeYear: T | null | undefined,
): T[] {
  if (!activeYear) return [];
  return years
    .filter((y) => Number(y.id ?? 0) !== Number(activeYear.id ?? 0) && compareAcademicYearRows(y, activeYear) < 0)
    .sort((a, b) => compareAcademicYearRows(b, a));
}

function assertCarryOverType(raw: string): CarryOverType {
  if (!VALID_CARRY_TYPES.has(raw as CarryOverType)) {
    throw new HttpError(422, 'Jenis data tarik tidak valid.');
  }
  return raw as CarryOverType;
}

async function authorizeCarryOver(ctx: Ctx, type: CarryOverType): Promise<void> {
  if (type === 'teaching_schedules' || type === 'picket_schedules') {
    await requireUser(ctx, ['admin'], true);
    return;
  }
  await requireUser(ctx, ['admin']);
}

function teachingScheduleSignature(row: Pick<TeachingScheduleRow, 'teacher_id' | 'day_of_week' | 'kelas' | 'jam_ke' | 'mapel'>): string {
  const slots = parseJamSlots(row.jam_ke).join(',');
  return [
    Number(row.teacher_id),
    Number(row.day_of_week),
    normalizeClass(String(row.kelas ?? '')),
    slots,
    String(row.mapel ?? '').trim().toLowerCase(),
  ].join('|');
}

function embeddedTeacherName(
  t: { name?: string } | { name?: string }[] | null | undefined,
): string {
  if (!t) return '-';
  return (Array.isArray(t) ? t[0]?.name : t.name) ?? '-';
}

/** GET /api/carry-over/preview?type=...&source_year_id=... */
export async function carryOverPreviewAction(ctx: Ctx): Promise<Response> {
  const type = assertCarryOverType((ctx.url.searchParams.get('type') ?? '').trim());
  await authorizeCarryOver(ctx, type);

  const activeYear = (await activeAcademicYearRow(ctx.db)) as AcademicYearRow | null;
  if (!activeYear) {
    throw new HttpError(422, 'Belum ada tahun ajaran aktif.');
  }

  const allYears = await selectAll<AcademicYearRow>(() =>
    ctx.db.from('academic_years').select('*').order('id', { ascending: false }) as never,
  );
  const previousYears = filterPreviousAcademicYearRows(allYears, activeYear);

  const rawSourceId = ctx.url.searchParams.get('source_year_id');
  const requestedSourceId = rawSourceId !== null && rawSourceId !== '' ? intOrNull(rawSourceId) : null;
  let sourceYear: AcademicYearRow | null = null;
  if (requestedSourceId !== null) {
    sourceYear = previousYears.find((y) => Number(y.id) === requestedSourceId) ?? null;
    if (!sourceYear) {
      throw new HttpError(422, 'Sumber tarik data harus berasal dari periode sebelum tahun ajaran aktif.');
    }
  } else {
    sourceYear = previousYears[0] ?? null;
  }

  if (!sourceYear) {
    return jsonResponse(
      ctx,
      {
        activeYear: serializeAcademicYear(activeYear),
        sourceYears: [],
        sourceYear: null,
        items: [],
      },
      200,
    );
  }

  const sourceYearId = Number(sourceYear.id);
  const targetYearId = Number(activeYear.id);
  let items: CarryOverPreviewItem[] = [];

  if (type === 'classes') {
    const [srcRows, tgtRows] = await Promise.all([
      selectAll<ClassRow & { teachers?: { name?: string } | { name?: string }[] | null }>(() =>
        ctx.db
          .from('classes')
          .select('*, teachers!homeroom_teacher_id(name)')
          .eq('academic_year_id', sourceYearId)
          .order('level')
          .order('name')
          .order('id') as never,
      ),
      selectAll<Pick<ClassRow, 'name'>>(() =>
        ctx.db.from('classes').select('name').eq('academic_year_id', targetYearId) as never,
      ),
    ]);
    const targetNames = new Set(tgtRows.map((c) => normalizeClass(c.name)));
    items = srcRows.map((cls) => {
      const teacherName = embeddedTeacherName(cls.teachers);
      const subParts = [`Tingkat ${cls.level}`];
      if (teacherName && teacherName !== '-') subParts.push(teacherName);
      return {
        id: Number(cls.id),
        label: cls.name,
        sublabel: subParts.join(' · '),
        alreadyExists: targetNames.has(normalizeClass(cls.name)),
      };
    });
  } else if (type === 'students') {
    const [srcRows, srcClasses, tgtRows] = await Promise.all([
      selectAll<StudentRow>(() =>
        ctx.db
          .from('students')
          .select('*')
          .eq('academic_year_id', sourceYearId)
          .order('name')
          .order('id') as never,
      ),
      selectAll<Pick<ClassRow, 'id' | 'name'>>(() =>
        ctx.db.from('classes').select('id, name').eq('academic_year_id', sourceYearId) as never,
      ),
      selectAll<Pick<StudentRow, 'nisn' | 'qr_token'>>(() =>
        ctx.db.from('students').select('nisn, qr_token').eq('academic_year_id', targetYearId) as never,
      ),
    ]);
    const classMap = new Map(srcClasses.map((c) => [Number(c.id), c.name]));
    const targetNisns = new Set(
      tgtRows.map((s) => (s.nisn ?? '').trim()).filter((v) => v !== ''),
    );
    const targetTokens = new Set(tgtRows.map((s) => s.qr_token));
    items = srcRows.map((s) => {
      const nisn = (s.nisn ?? '').trim();
      const clsName = classMap.get(Number(s.class_id)) ?? '-';
      return {
        id: Number(s.id),
        label: s.name,
        sublabel: [clsName, nisn ? `NISN ${nisn}` : ''].filter(Boolean).join(' · '),
        alreadyExists: (nisn !== '' && targetNisns.has(nisn)) || targetTokens.has(s.qr_token),
      };
    });
  } else if (type === 'teaching_schedules') {
    type SchedJoin = TeachingScheduleRow & { teachers?: { name?: string } | { name?: string }[] | null };
    const [srcRows, tgtRows] = await Promise.all([
      selectAll<SchedJoin>(() =>
        ctx.db
          .from('teaching_schedules')
          .select('*, teachers!teacher_id(name)')
          .eq('academic_year_id', sourceYearId)
          .order('day_of_week')
          .order('id') as never,
      ),
      selectAll<TeachingScheduleRow>(() =>
        ctx.db.from('teaching_schedules').select('*').eq('academic_year_id', targetYearId) as never,
      ),
    ]);
    const targetSigs = new Set(tgtRows.map(teachingScheduleSignature));
    items = srcRows.map((row) => {
      const teacherName = embeddedTeacherName(row.teachers);
      const dayLabel = DAY_LABELS[Number(row.day_of_week)] ?? '-';
      return {
        id: Number(row.id),
        label: `${dayLabel} · ${row.kelas || '-'} · ${row.mapel}`,
        sublabel: [teacherName, row.jam_ke ?? ''].filter(Boolean).join(' · '),
        alreadyExists: targetSigs.has(teachingScheduleSignature(row)),
      };
    });
  } else {
    type PicketJoin = TeacherPicketScheduleRow & { teachers?: { name?: string } | { name?: string }[] | null };
    const [srcRows, tgtRows] = await Promise.all([
      selectAll<PicketJoin>(() =>
        ctx.db
          .from('teacher_picket_schedules')
          .select('*, teachers!teacher_id(name)')
          .eq('academic_year_id', sourceYearId)
          .order('day_of_week')
          .order('id') as never,
      ),
      selectAll<Pick<TeacherPicketScheduleRow, 'teacher_id' | 'day_of_week'>>(() =>
        ctx.db
          .from('teacher_picket_schedules')
          .select('teacher_id, day_of_week')
          .eq('academic_year_id', targetYearId) as never,
      ),
    ]);
    const targetKeys = new Set(tgtRows.map((r) => `${Number(r.teacher_id)}|${Number(r.day_of_week)}`));
    items = srcRows.map((row) => {
      const teacherName = embeddedTeacherName(row.teachers);
      const dayLabel = DAY_LABELS[Number(row.day_of_week)] ?? '-';
      const timeLabel = [row.jam_masuk, row.jam_pulang].filter(Boolean).join('–');
      return {
        id: Number(row.id),
        label: `${dayLabel} · ${teacherName}`,
        sublabel: [timeLabel || 'Jam default', row.kegiatan ?? ''].filter(Boolean).join(' · '),
        alreadyExists: targetKeys.has(`${Number(row.teacher_id)}|${Number(row.day_of_week)}`),
      };
    });
  }

  return jsonResponse(
    ctx,
    {
      activeYear: serializeAcademicYear(activeYear),
      sourceYears: previousYears.map(serializeAcademicYear),
      sourceYear: serializeAcademicYear(sourceYear),
      items,
    },
    200,
  );
}

/** POST /carry-over & POST /api/carry-over */
export async function carryOverStoreAction(ctx: Ctx): Promise<Response> {
  const { data } = await readBody(ctx);
  const rawType = text(data, 'type');
  if (!VALID_CARRY_TYPES.has(rawType as CarryOverType)) {
    failure({ type: 'Jenis data tarik tidak valid.' });
  }
  const type = rawType as CarryOverType;
  await authorizeCarryOver(ctx, type);

  const activeYear = (await activeAcademicYearRow(ctx.db)) as AcademicYearRow | null;
  if (!activeYear) failure({ source_year_id: 'Belum ada tahun ajaran aktif.' });

  const sourceYearId = intOrNull(data.source_year_id);
  if (sourceYearId === null) failure({ source_year_id: 'Pilih periode sumber terlebih dahulu.' });

  const allYears = await selectAll<AcademicYearRow>(() =>
    ctx.db.from('academic_years').select('*') as never,
  );
  const previousYears = filterPreviousAcademicYearRows(allYears, activeYear);
  const sourceYear = previousYears.find((y) => Number(y.id) === sourceYearId);
  if (!sourceYear) {
    failure({ source_year_id: 'Sumber tarik data harus berasal dari periode sebelum tahun ajaran aktif.' });
  }

  const rawIds = arrayValue(data, 'item_ids') ?? [];
  const selectedIds = Array.from(
    new Set(
      rawIds
        .map((v) => intOrNull(v))
        .filter((n): n is number => n !== null && n > 0),
    ),
  );
  if (selectedIds.length === 0) {
    failure({ item_ids: 'Pilih minimal satu data yang akan ditarik.' });
  }

  const targetYearId = Number(activeYear!.id);
  const nowIso = new Date().toISOString();
  let insertedCount = 0;
  let skippedCount = 0;

  if (type === 'classes') {
    const [srcClasses, tgtClasses, validTeachers] = await Promise.all([
      selectAll<ClassRow>(() =>
        ctx.db
          .from('classes')
          .select('*')
          .eq('academic_year_id', sourceYearId)
          .in('id', selectedIds)
          .order('id') as never,
      ),
      selectAll<Pick<ClassRow, 'name'>>(() =>
        ctx.db.from('classes').select('name').eq('academic_year_id', targetYearId) as never,
      ),
      selectAll<{ id: number }>(() => ctx.db.from('teachers').select('id') as never),
    ]);
    const targetNames = new Set(tgtClasses.map((c) => normalizeClass(c.name)));
    const teacherIds = new Set(validTeachers.map((t) => Number(t.id)));
    const toInsert: Record<string, unknown>[] = [];
    for (const cls of srcClasses) {
      const key = normalizeClass(cls.name);
      if (targetNames.has(key)) {
        skippedCount++;
        continue;
      }
      targetNames.add(key);
      const homeroomId =
        cls.homeroom_teacher_id && teacherIds.has(Number(cls.homeroom_teacher_id))
          ? Number(cls.homeroom_teacher_id)
          : null;
      toInsert.push({
        academic_year_id: targetYearId,
        name: cls.name,
        level: cls.level,
        homeroom_teacher_id: homeroomId,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    if (toInsert.length > 0) {
      const { error } = await ctx.db.from('classes').insert(toInsert);
      if (error) throw new Error(error.message);
      insertedCount = toInsert.length;
    }
  } else if (type === 'students') {
    const [srcStudents, srcClasses, tgtClasses, tgtStudents] = await Promise.all([
      selectAll<StudentRow>(() =>
        ctx.db
          .from('students')
          .select('*')
          .eq('academic_year_id', sourceYearId)
          .in('id', selectedIds)
          .order('id') as never,
      ),
      selectAll<ClassRow>(() =>
        ctx.db.from('classes').select('*').eq('academic_year_id', sourceYearId) as never,
      ),
      selectAll<ClassRow>(() =>
        ctx.db.from('classes').select('*').eq('academic_year_id', targetYearId) as never,
      ),
      selectAll<Pick<StudentRow, 'nisn' | 'qr_token'>>(() =>
        ctx.db.from('students').select('nisn, qr_token').eq('academic_year_id', targetYearId) as never,
      ),
    ]);

    const srcClassById = new Map(srcClasses.map((c) => [Number(c.id), c]));
    const tgtClassByName = new Map(tgtClasses.map((c) => [normalizeClass(c.name), Number(c.id)]));
    const targetNisns = new Set(
      tgtStudents.map((s) => (s.nisn ?? '').trim()).filter((v) => v !== ''),
    );
    const targetTokens = new Set(tgtStudents.map((s) => s.qr_token));

    const toInsert: Record<string, unknown>[] = [];
    for (const s of srcStudents) {
      const nisn = (s.nisn ?? '').trim();
      if ((nisn !== '' && targetNisns.has(nisn)) || targetTokens.has(s.qr_token)) {
        skippedCount++;
        continue;
      }
      const srcCls = srcClassById.get(Number(s.class_id));
      if (!srcCls) {
        skippedCount++;
        continue;
      }
      const clsKey = normalizeClass(srcCls.name);
      let targetClassId = tgtClassByName.get(clsKey);
      if (!targetClassId) {
        const { data: createdCls, error: clsErr } = await ctx.db
          .from('classes')
          .insert({
            academic_year_id: targetYearId,
            name: srcCls.name,
            level: srcCls.level,
            homeroom_teacher_id: srcCls.homeroom_teacher_id ?? null,
            created_at: nowIso,
            updated_at: nowIso,
          })
          .select('id')
          .single();
        if (clsErr) throw new Error(clsErr.message);
        targetClassId = Number((createdCls as { id: number }).id);
        tgtClassByName.set(clsKey, targetClassId);
      }

      if (nisn !== '') targetNisns.add(nisn);
      targetTokens.add(s.qr_token);
      toInsert.push({
        academic_year_id: targetYearId,
        nisn: s.nisn,
        nis: s.nis,
        name: s.name,
        gender: s.gender,
        class_id: targetClassId,
        parent_phone: s.parent_phone,
        photo_path: s.photo_path,
        qr_token: s.qr_token,
        is_active: true,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    if (toInsert.length > 0) {
      const { error } = await ctx.db.from('students').insert(toInsert);
      if (error) throw new Error(error.message);
      insertedCount = toInsert.length;
    }
  } else if (type === 'teaching_schedules') {
    const [srcRows, tgtRows, validTeachers] = await Promise.all([
      selectAll<TeachingScheduleRow>(() =>
        ctx.db
          .from('teaching_schedules')
          .select('*')
          .eq('academic_year_id', sourceYearId)
          .in('id', selectedIds)
          .order('id') as never,
      ),
      selectAll<TeachingScheduleRow>(() =>
        ctx.db.from('teaching_schedules').select('*').eq('academic_year_id', targetYearId) as never,
      ),
      selectAll<{ id: number }>(() => ctx.db.from('teachers').select('id') as never),
    ]);
    const targetSigs = new Set(tgtRows.map(teachingScheduleSignature));
    const teacherIds = new Set(validTeachers.map((t) => Number(t.id)));
    const occupiedTeacherSlots = new Set<string>();
    const occupiedClassSlots = new Set<string>();
    for (const r of tgtRows) {
      const clsKey = normalizeClass(String(r.kelas ?? ''));
      for (const slot of parseJamSlots(r.jam_ke)) {
        occupiedTeacherSlots.add(`${Number(r.teacher_id)}|${Number(r.day_of_week)}|${slot}`);
        if (clsKey) occupiedClassSlots.add(`${clsKey}|${Number(r.day_of_week)}|${slot}`);
      }
    }

    const toInsert: Record<string, unknown>[] = [];
    for (const row of srcRows) {
      const sig = teachingScheduleSignature(row);
      const slots = parseJamSlots(row.jam_ke);
      const clsKey = normalizeClass(String(row.kelas ?? ''));
      const teacherExists = teacherIds.has(Number(row.teacher_id));
      const hasConflict = slots.some(
        (slot) =>
          occupiedTeacherSlots.has(`${Number(row.teacher_id)}|${Number(row.day_of_week)}|${slot}`) ||
          (clsKey !== '' && occupiedClassSlots.has(`${clsKey}|${Number(row.day_of_week)}|${slot}`)),
      );
      if (!teacherExists || targetSigs.has(sig) || hasConflict) {
        skippedCount++;
        continue;
      }
      targetSigs.add(sig);
      for (const slot of slots) {
        occupiedTeacherSlots.add(`${Number(row.teacher_id)}|${Number(row.day_of_week)}|${slot}`);
        if (clsKey) occupiedClassSlots.add(`${clsKey}|${Number(row.day_of_week)}|${slot}`);
      }
      toInsert.push({
        academic_year_id: targetYearId,
        teacher_id: Number(row.teacher_id),
        day_of_week: Number(row.day_of_week),
        mapel: row.mapel,
        kelas: row.kelas,
        jam_ke: row.jam_ke,
        keterangan: row.keterangan,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    if (toInsert.length > 0) {
      const { error } = await ctx.db.from('teaching_schedules').insert(toInsert);
      if (error) throw new Error(error.message);
      insertedCount = toInsert.length;
    }
  } else {
    const [srcRows, tgtRows, validTeachers] = await Promise.all([
      selectAll<TeacherPicketScheduleRow>(() =>
        ctx.db
          .from('teacher_picket_schedules')
          .select('*')
          .eq('academic_year_id', sourceYearId)
          .in('id', selectedIds)
          .order('id') as never,
      ),
      selectAll<Pick<TeacherPicketScheduleRow, 'teacher_id' | 'day_of_week'>>(() =>
        ctx.db
          .from('teacher_picket_schedules')
          .select('teacher_id, day_of_week')
          .eq('academic_year_id', targetYearId) as never,
      ),
      selectAll<{ id: number }>(() => ctx.db.from('teachers').select('id') as never),
    ]);
    const targetKeys = new Set(tgtRows.map((r) => `${Number(r.teacher_id)}|${Number(r.day_of_week)}`));
    const teacherIds = new Set(validTeachers.map((t) => Number(t.id)));
    const toInsert: Record<string, unknown>[] = [];
    for (const row of srcRows) {
      const key = `${Number(row.teacher_id)}|${Number(row.day_of_week)}`;
      if (!teacherIds.has(Number(row.teacher_id)) || targetKeys.has(key)) {
        skippedCount++;
        continue;
      }
      targetKeys.add(key);
      toInsert.push({
        academic_year_id: targetYearId,
        teacher_id: Number(row.teacher_id),
        day_of_week: Number(row.day_of_week),
        jam_masuk: row.jam_masuk,
        jam_pulang: row.jam_pulang,
        kegiatan: row.kegiatan,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    if (toInsert.length > 0) {
      const { error } = await ctx.db.from('teacher_picket_schedules').insert(toInsert);
      if (error) throw new Error(error.message);
      insertedCount = toInsert.length;
    }
  }

  const labelMap: Record<CarryOverType, string> = {
    classes: 'kelas',
    students: 'siswa',
    teaching_schedules: 'jadwal mengajar',
    picket_schedules: 'jadwal piket',
  };
  const label = labelMap[type];
  if (insertedCount === 0) {
    return flashWarning(
      ctx,
      `Tidak ada ${label} baru yang ditarik (${skippedCount} data sudah ada atau bentrok).`,
    );
  }
  const extra = skippedCount > 0 ? ` (${skippedCount} dilewati)` : '';
  return flashSuccess(
    ctx,
    `Berhasil menarik ${insertedCount} data ${label} dari TA ${sourceYear.name} (${sourceYear.semester})${extra}.`,
  );
}
