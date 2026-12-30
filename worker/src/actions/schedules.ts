import { activeAcademicYearId, getSetting, HttpError, requireUser, type Ctx } from '../context';
import { selectAll } from '../db';
import { serializeSchoolSetting, serializeSubject, teacherPositionLabel } from '../serialize';
import { DAY_LABELS } from '../time';
import type { AttendanceRuleRow, SubjectRow, TeacherRow, TeachingScheduleRow } from '../types';
import { arrayValue, failure, intOrNull, readBody, text, type Data } from '../validate';
import { flashSuccess } from './respond';
import { generateTeachingSchedules } from './scheduleGenerator';

const MAX_JAM_SLOTS = 12;
const JAM_KE_OPTIONS = Array.from({ length: MAX_JAM_SLOTS }, (_, idx) => `Jam ke-${idx + 1}`);

interface ScheduleInput {
  teacherId: number;
  dayOfWeek: number;
  mapel: string;
  kelas: string;
  jamKe: string;
  keterangan: string | null;
}

/** Ambil nomor jam pelajaran dari teks "Jam ke-1, Jam ke-2" → [1, 2] (urut & unik). */
export function parseJamSlots(raw: string | null | undefined): number[] {
  const out = new Set<number>();
  const re = /Jam\s*ke-?\s*(\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(raw ?? ''))) !== null) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) out.add(n);
  }
  return Array.from(out).sort((a, b) => a - b);
}

/** Normalisasi nama kelas untuk perbandingan: trim, spasi beruntun → 1, huruf kecil. */
export function normalizeClass(value: string): string {
  return value.trim().replace(/\s+/gu, ' ').toLowerCase();
}

async function validateScheduleInput(ctx: Ctx, data: Data): Promise<ScheduleInput> {
  const errors: Record<string, string> = {};
  const teacherId = intOrNull(data.teacher_id);
  const dayOfWeek = intOrNull(data.day_of_week);
  const mapel = text(data, 'mapel');
  const kelas = text(data, 'kelas');
  const keterangan = text(data, 'keterangan');
  const jamRaw = arrayValue(data, 'jam_ke');

  if (teacherId === null) errors.teacher_id = 'Guru wajib dipilih.';
  if (dayOfWeek === null) errors.day_of_week = 'Hari wajib dipilih.';
  else if (dayOfWeek < 1 || dayOfWeek > 7) errors.day_of_week = 'Hari tidak valid.';
  if (mapel === '') errors.mapel = 'Mata pelajaran wajib diisi.';
  else if (mapel.length > 150) errors.mapel = 'Mata pelajaran maksimal 150 karakter.';
  if (kelas === '') errors.kelas = 'Kelas wajib diisi.';
  else if (kelas.length > 60) errors.kelas = 'Kelas maksimal 60 karakter.';
  if (keterangan.length > 255) errors.keterangan = 'Keterangan maksimal 255 karakter.';

  if (jamRaw === null) {
    errors.jam_ke = 'Pilih minimal 1 jam pelajaran.';
  } else if (jamRaw.length === 0) {
    errors.jam_ke = 'Pilih minimal 1 jam pelajaran.';
  } else if (jamRaw.length > MAX_JAM_SLOTS) {
    errors.jam_ke = `Maksimal ${MAX_JAM_SLOTS} jam pelajaran dapat dipilih.`;
  } else {
    for (const item of jamRaw) {
      if (typeof item !== 'string' || !JAM_KE_OPTIONS.includes(item)) {
        errors.jam_ke = 'Pilihan jam pelajaran tidak valid.';
        break;
      }
    }
  }
  if (Object.keys(errors).length > 0) failure(errors);

  const { data: teacher, error: teacherErr } = await ctx.db
    .from('teachers')
    .select('id')
    .eq('id', teacherId as number)
    .maybeSingle();
  if (teacherErr) throw new Error(teacherErr.message);
  if (!teacher) failure({ teacher_id: 'Guru tidak ditemukan.' });

  const uniqueSorted = Array.from(new Set(jamRaw as string[])).sort(
    (a, b) => JAM_KE_OPTIONS.indexOf(a) - JAM_KE_OPTIONS.indexOf(b),
  );

  return {
    teacherId: teacherId as number,
    dayOfWeek: dayOfWeek as number,
    mapel,
    kelas,
    jamKe: uniqueSorted.join(', '),
    keterangan: keterangan === '' ? null : keterangan,
  };
}

async function ensureNoConflicts(
  ctx: Ctx,
  data: ScheduleInput,
  academicYearId: number | null,
  ignoreId: number | null,
): Promise<void> {
  const candidateSlots = parseJamSlots(data.jamKe);
  if (candidateSlots.length === 0) return;

  const candidateClass = normalizeClass(data.kelas);
  const displayClass = data.kelas.trim();
  const dayLabel = DAY_LABELS[data.dayOfWeek] ?? '-';

  const { data: teacherRow, error: teacherErr } = await ctx.db
    .from('teachers')
    .select('name')
    .eq('id', data.teacherId)
    .maybeSingle();
  if (teacherErr) throw new Error(teacherErr.message);
  const teacherName = (teacherRow as { name?: string } | null)?.name ?? 'Guru';

  type ExistingRow = TeachingScheduleRow & { teachers?: { name: string } | { name: string }[] | null };
  let query = ctx.db
    .from('teaching_schedules')
    .select('*, teachers!teacher_id(name)')
    .eq('day_of_week', data.dayOfWeek);
  if (academicYearId) query = query.eq('academic_year_id', academicYearId);
  if (ignoreId !== null) query = query.neq('id', ignoreId);
  const { data: rows, error } = await query.order('id');
  if (error) throw new Error(error.message);

  const messages: string[] = [];
  for (const row of (rows ?? []) as ExistingRow[]) {
    const rowSlots = parseJamSlots(row.jam_ke);
    const overlap = candidateSlots.filter((slot) => rowSlots.includes(slot));
    if (overlap.length === 0) continue;

    const overlapLabel = overlap.map((slot) => `Jam ke-${slot}`).join(', ');
    const rowClass = String(row.kelas ?? '').trim();
    const rowTeacher = Array.isArray(row.teachers) ? row.teachers[0] : row.teachers;

    if (Number(row.teacher_id) === data.teacherId) {
      messages.push(
        `Bentrok Guru: ${teacherName} sudah mengajar ${row.mapel} di kelas ${rowClass !== '' ? rowClass : '-'} pada ${dayLabel} (${overlapLabel}).`,
      );
    }
    if (candidateClass !== '' && normalizeClass(rowClass) === candidateClass) {
      messages.push(
        `Bentrok Kelas: Kelas ${displayClass} sudah terisi ${row.mapel} oleh ${rowTeacher?.name ?? 'Guru'} pada ${dayLabel} (${overlapLabel}).`,
      );
    }
  }

  const unique = Array.from(new Set(messages));
  if (unique.length > 0) failure({ bentrok: unique.join('\n') });
}

async function findSchedule(ctx: Ctx, id: number): Promise<TeachingScheduleRow> {
  const { data, error } = await ctx.db.from('teaching_schedules').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, 'Jadwal mengajar tidak ditemukan.');
  return data as TeachingScheduleRow;
}

/** POST /teaching-schedules */
export async function storeScheduleAction(ctx: Ctx): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  const { data } = await readBody(ctx);
  const input = await validateScheduleInput(ctx, data);
  const yearId = await activeAcademicYearId(ctx.db);
  if (!yearId) failure({ teacher_id: 'Belum ada tahun ajaran aktif.' });
  await ensureNoConflicts(ctx, input, yearId, null);
  const nowIso = new Date().toISOString();
  const { error } = await ctx.db.from('teaching_schedules').insert({
    academic_year_id: yearId,
    teacher_id: input.teacherId,
    day_of_week: input.dayOfWeek,
    mapel: input.mapel,
    kelas: input.kelas,
    jam_ke: input.jamKe,
    keterangan: input.keterangan,
    created_at: nowIso,
    updated_at: nowIso,
  });
  if (error) throw new Error(error.message);
  return flashSuccess(ctx, 'Jadwal mengajar berhasil ditambahkan.');
}

/** PUT /teaching-schedules/:id */
export async function updateScheduleAction(ctx: Ctx, scheduleId: number): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  const existing = await findSchedule(ctx, scheduleId);
  const { data } = await readBody(ctx);
  const input = await validateScheduleInput(ctx, data);
  const yearId = existing.academic_year_id ?? (await activeAcademicYearId(ctx.db));
  await ensureNoConflicts(ctx, input, yearId, scheduleId);
  const { error } = await ctx.db
    .from('teaching_schedules')
    .update({
      teacher_id: input.teacherId,
      day_of_week: input.dayOfWeek,
      mapel: input.mapel,
      kelas: input.kelas,
      jam_ke: input.jamKe,
      keterangan: input.keterangan,
      updated_at: new Date().toISOString(),
    })
    .eq('id', scheduleId);
  if (error) throw new Error(error.message);
  return flashSuccess(ctx, 'Jadwal mengajar berhasil diperbarui.');
}

/** DELETE /teaching-schedules/:id */
export async function destroyScheduleAction(ctx: Ctx, scheduleId: number): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  await findSchedule(ctx, scheduleId);
  const { error } = await ctx.db.from('teaching_schedules').delete().eq('id', scheduleId);
  if (error) throw new Error(error.message);
  return flashSuccess(ctx, 'Jadwal mengajar berhasil dihapus.');
}

/** POST /teaching-schedules/generate */
export async function generateScheduleAction(ctx: Ctx): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  const { data } = await readBody(ctx);
  const setting = await getSetting(ctx);
  const activeCurriculum = serializeSchoolSetting(setting).activeCurriculum;
  const rawCurriculum = text(data, 'curriculum');
  const curriculum = rawCurriculum !== '' ? rawCurriculum : activeCurriculum;
  const rawMode = text(data, 'mode');
  const mode: 'replace' | 'fill_empty' = rawMode === 'fill_empty' ? 'fill_empty' : 'replace';

  const errors: Record<string, string> = {};
  if (curriculum === '') errors.curriculum = 'Kurikulum wajib dipilih.';
  if (rawMode !== '' && rawMode !== 'replace' && rawMode !== 'fill_empty') {
    errors.mode = 'Metode penyusunan jadwal tidak valid.';
  }
  if (Object.keys(errors).length > 0) failure(errors);

  const yearId = await activeAcademicYearId(ctx.db);
  if (!yearId) failure({ curriculum: 'Belum ada tahun ajaran aktif.' });

  const [teachers, classRes, subjectRows, rulesRes, existingSchedules] = await Promise.all([
    selectAll<Pick<TeacherRow, 'id' | 'name' | 'position' | 'is_active'>>(() =>
      ctx.db.from('teachers').select('id, name, position, is_active').order('id') as never,
    ),
    ctx.db.from('classes').select('name').eq('academic_year_id', yearId).order('name').order('id'),
    selectAll<SubjectRow>(() =>
      ctx.db.from('subjects').select('*').eq('curriculum', curriculum).order('id') as never,
    ),
    ctx.db.from('attendance_rules').select('*').order('id'),
    selectAll<TeachingScheduleRow>(() =>
      ctx.db.from('teaching_schedules').select('*').eq('academic_year_id', yearId).order('id') as never,
    ),
  ]);

  if (subjectRows.length === 0) {
    failure({ curriculum: `Belum ada mata pelajaran untuk kurikulum "${curriculum}".` });
  }

  const classNames = Array.from(
    new Set(((classRes.data ?? []) as { name: string }[]).map((c) => c.name.trim()).filter(Boolean)),
  );
  if (classNames.length === 0) {
    failure({ curriculum: 'Belum ada data kelas pada tahun ajaran aktif.' });
  }

  const result = generateTeachingSchedules({
    curriculum,
    mode,
    teachers: teachers.map((t) => ({
      id: Number(t.id),
      name: t.name,
      position: teacherPositionLabel({ position: t.position, is_active: t.is_active }),
      isActive: Boolean(t.is_active),
    })),
    classes: classNames,
    subjects: subjectRows.map(serializeSubject),
    operationalDays: serializeSchoolSetting(setting).operationalDays,
    attendanceRules: (rulesRes.data ?? []) as AttendanceRuleRow[],
    existingSchedules,
  });

  if (result.entries.length === 0 && mode === 'replace') {
    failure({
      curriculum:
        'Tidak ada jadwal yang dapat disusun otomatis. Pastikan ada guru aktif yang sesuai dengan mata pelajaran kurikulum.',
    });
  }

  if (mode === 'replace') {
    const { error: delErr } = await ctx.db
      .from('teaching_schedules')
      .delete()
      .eq('academic_year_id', yearId);
    if (delErr) throw new Error(delErr.message);
  }

  if (result.entries.length > 0) {
    const nowIso = new Date().toISOString();
    const rowsToInsert = result.entries.map((entry) => ({
      academic_year_id: yearId,
      teacher_id: entry.teacher_id,
      day_of_week: entry.day_of_week,
      mapel: entry.mapel,
      kelas: entry.kelas,
      jam_ke: entry.jam_ke,
      keterangan: entry.keterangan,
      created_at: nowIso,
      updated_at: nowIso,
    }));
    const { error: insErr } = await ctx.db.from('teaching_schedules').insert(rowsToInsert);
    if (insErr) throw new Error(insErr.message);
  }

  const baseMsg =
    result.entries.length > 0
      ? `Berhasil menyusun ${result.assignedHours} jam pelajaran (${result.entries.length} entri jadwal) untuk ${curriculum}.`
      : 'Semua slot JJM kurikulum sudah terpenuhi pada jadwal saat ini.';
  const skippedNote =
    result.skippedSubjects.length > 0
      ? ` Mapel dilewati (belum ada guru aktif): ${result.skippedSubjects.map((s) => s.mapel).join(', ')}.`
      : '';
  return flashSuccess(ctx, `${baseMsg}${skippedNote}`);
}

/** POST /teaching-schedules/clear */
export async function clearScheduleAction(ctx: Ctx): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  const { data } = await readBody(ctx);
  const scope = text(data, 'scope') === 'class' ? 'class' : 'all';
  const kelas = text(data, 'kelas');

  if (scope === 'class' && kelas === '') {
    failure({ kelas: 'Pilih kelas terlebih dahulu untuk mengosongkan jadwal kelas tersebut.' });
  }

  const yearId = await activeAcademicYearId(ctx.db);
  if (!yearId) failure({ scope: 'Belum ada tahun ajaran aktif.' });

  const existing = await selectAll<TeachingScheduleRow>(() =>
    ctx.db.from('teaching_schedules').select('id, kelas').eq('academic_year_id', yearId).order('id') as never,
  );

  const targetNorm = normalizeClass(kelas);
  const targetIds = existing
    .filter((row) => (scope === 'all' ? true : normalizeClass(row.kelas ?? '') === targetNorm))
    .map((row) => Number(row.id));

  if (targetIds.length === 0) {
    return flashSuccess(
      ctx,
      scope === 'all'
        ? 'Tidak ada jadwal mengajar yang perlu dikosongkan.'
        : `Tidak ada jadwal mengajar untuk kelas ${kelas}.`,
    );
  }

  const { error } = await ctx.db
    .from('teaching_schedules')
    .delete()
    .eq('academic_year_id', yearId)
    .in('id', targetIds);
  if (error) throw new Error(error.message);

  return flashSuccess(
    ctx,
    scope === 'all'
      ? `Seluruh jadwal mengajar (${targetIds.length} entri) pada tahun ajaran aktif berhasil dikosongkan.`
      : `Jadwal mengajar kelas ${kelas} (${targetIds.length} entri) berhasil dikosongkan.`,
  );
}
