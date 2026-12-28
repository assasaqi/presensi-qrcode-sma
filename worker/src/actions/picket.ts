import { activeAcademicYearId, HttpError, requireUser, type Ctx } from '../context';
import { DAY_LABELS } from '../time';
import type { TeacherPicketScheduleRow } from '../types';
import { failure, intOrNull, isHHmm, readBody, text, timeToMinutes, type Data } from '../validate';
import { flashSuccess } from './respond';

export const PICKET_KEGIATAN_OPTIONS = [
  'Piket gerbang madrasah',
  'Piket kantor',
  'Piket kelas',
  'Piket halaman madrasah',
  'Piket kebersihan madrasah',
  'Piket kehadiran siswa',
  'Piket perpustakaan',
  'Piket UKS',
  'Piket ibadah',
  'Piket kegiatan madrasah',
] as const;

const PICKET_OPTION_BY_LOWER = new Map<string, string>(
  PICKET_KEGIATAN_OPTIONS.map((opt) => [opt.toLowerCase(), opt]),
);

export function parsePicketKegiatanList(value: unknown): string[] {
  let rawItems: unknown[] = [];
  if (Array.isArray(value)) {
    rawItems = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        rawItems = Array.isArray(parsed) ? parsed : [trimmed];
      } catch {
        rawItems = trimmed.split(',');
      }
    } else {
      rawItems = trimmed.split(',');
    }
  } else {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of rawItems) {
    if (typeof entry !== 'string') continue;
    const item = entry.trim();
    if (!item) continue;
    const canonical = PICKET_OPTION_BY_LOWER.get(item.toLowerCase()) ?? item;
    const key = canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(canonical);
  }
  return result;
}

export function normalizePicketKegiatan(value: unknown): { items: string[]; invalid: string[] } {
  const parsed = parsePicketKegiatanList(value);
  const items: string[] = [];
  const invalid: string[] = [];
  for (const entry of parsed) {
    const match = PICKET_OPTION_BY_LOWER.get(entry.toLowerCase());
    if (match) items.push(match);
    else invalid.push(entry);
  }
  return { items, invalid };
}

interface PicketInput {
  teacherId: number;
  dayOfWeek: number;
  jamMasuk: string | null;
  jamPulang: string | null;
  kegiatan: string | null;
}

interface PicketDayInput {
  teacherIds: number[];
  dayOfWeek: number;
  jamMasuk: string | null;
  jamPulang: string | null;
  kegiatan: string | null;
}

export function parseTeacherIds(data: Data): number[] {
  const raw = data.teacher_ids !== undefined ? data.teacher_ids : data.teacher_id;
  let items: unknown[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        items = Array.isArray(parsed) ? parsed : [trimmed];
      } catch {
        items = trimmed.split(',');
      }
    } else {
      items = trimmed.split(',');
    }
  } else if (typeof raw === 'number') {
    items = [raw];
  } else {
    return [];
  }

  const seen = new Set<number>();
  const ids: number[] = [];
  for (const item of items) {
    const id = intOrNull(item);
    if (id !== null && id > 0 && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

async function validatePicketDayInput(ctx: Ctx, data: Data, fixedDay?: number): Promise<PicketDayInput> {
  const teacherIds = parseTeacherIds(data);
  const dayOfWeek = fixedDay ?? intOrNull(data.day_of_week);
  const jamMasuk = text(data, 'jam_masuk');
  const jamPulang = text(data, 'jam_pulang');
  const parsedKegiatan = normalizePicketKegiatan(data.kegiatan);

  const errors: Record<string, string> = {};
  if (teacherIds.length === 0) errors.teacher_ids = 'Minimal satu guru wajib dipilih.';
  if (dayOfWeek === null) errors.day_of_week = 'Hari wajib dipilih.';
  else if (dayOfWeek < 1 || dayOfWeek > 7) errors.day_of_week = 'Hari tidak valid.';
  if (jamMasuk !== '' && !isHHmm(jamMasuk)) errors.jam_masuk = 'Format jam masuk tidak valid.';
  if (jamPulang !== '' && !isHHmm(jamPulang)) errors.jam_pulang = 'Format jam pulang tidak valid.';
  if (jamMasuk !== '' && jamPulang !== '' && isHHmm(jamMasuk) && isHHmm(jamPulang)) {
    if (timeToMinutes(jamPulang) < timeToMinutes(jamMasuk)) {
      errors.jam_pulang = 'Jam pulang tidak boleh lebih awal dari jam masuk.';
    }
  }
  if (parsedKegiatan.invalid.length > 0) {
    errors.kegiatan = 'Kegiatan tidak valid.';
  }
  if (Object.keys(errors).length > 0) failure(errors);

  const { data: teachers, error: teacherErr } = await ctx.db
    .from('teachers')
    .select('id, name')
    .in('id', teacherIds);
  if (teacherErr) throw new Error(teacherErr.message);
  const foundIds = new Set(((teachers ?? []) as { id: number }[]).map((row) => Number(row.id)));
  if (teacherIds.some((id) => !foundIds.has(id))) {
    failure({ teacher_ids: 'Sebagian guru tidak ditemukan.' });
  }

  return {
    teacherIds,
    dayOfWeek: dayOfWeek as number,
    jamMasuk: jamMasuk === '' ? null : jamMasuk,
    jamPulang: jamPulang === '' ? null : jamPulang,
    kegiatan: parsedKegiatan.items.length > 0 ? parsedKegiatan.items.join(', ') : null,
  };
}

async function validatePicketInput(ctx: Ctx, data: Data): Promise<PicketInput> {
  const teacherId = intOrNull(data.teacher_id);
  const dayOfWeek = intOrNull(data.day_of_week);
  const jamMasuk = text(data, 'jam_masuk');
  const jamPulang = text(data, 'jam_pulang');
  const parsedKegiatan = normalizePicketKegiatan(data.kegiatan);

  const errors: Record<string, string> = {};
  if (teacherId === null) errors.teacher_id = 'Guru wajib dipilih.';
  if (dayOfWeek === null) errors.day_of_week = 'Hari wajib dipilih.';
  else if (dayOfWeek < 1 || dayOfWeek > 7) errors.day_of_week = 'Hari tidak valid.';
  if (jamMasuk !== '' && !isHHmm(jamMasuk)) errors.jam_masuk = 'Format jam masuk tidak valid.';
  if (jamPulang !== '' && !isHHmm(jamPulang)) errors.jam_pulang = 'Format jam pulang tidak valid.';
  if (jamMasuk !== '' && jamPulang !== '' && isHHmm(jamMasuk) && isHHmm(jamPulang)) {
    if (timeToMinutes(jamPulang) < timeToMinutes(jamMasuk)) {
      errors.jam_pulang = 'Jam pulang tidak boleh lebih awal dari jam masuk.';
    }
  }
  if (parsedKegiatan.invalid.length > 0) {
    errors.kegiatan = 'Kegiatan tidak valid.';
  }
  if (Object.keys(errors).length > 0) failure(errors);

  const { data: teacher, error: teacherErr } = await ctx.db
    .from('teachers')
    .select('id, name')
    .eq('id', teacherId as number)
    .maybeSingle();
  if (teacherErr) throw new Error(teacherErr.message);
  if (!teacher) failure({ teacher_id: 'Guru tidak ditemukan.' });

  return {
    teacherId: teacherId as number,
    dayOfWeek: dayOfWeek as number,
    jamMasuk: jamMasuk === '' ? null : jamMasuk,
    jamPulang: jamPulang === '' ? null : jamPulang,
    kegiatan: parsedKegiatan.items.length > 0 ? parsedKegiatan.items.join(', ') : null,
  };
}

async function findPicket(ctx: Ctx, id: number): Promise<TeacherPicketScheduleRow> {
  const { data, error } = await ctx.db.from('teacher_picket_schedules').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, 'Jadwal piket tidak ditemukan.');
  return data as TeacherPicketScheduleRow;
}

/** POST /picket-schedules */
export async function storePicketScheduleAction(ctx: Ctx): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  const yearId = await activeAcademicYearId(ctx.db);
  if (!yearId) failure({ teacher_ids: 'Belum ada tahun ajaran aktif.' });
  const { data } = await readBody(ctx);
  const input = await validatePicketDayInput(ctx, data);
  const nowIso = new Date().toISOString();
  const rows = input.teacherIds.map((teacherId) => ({
    academic_year_id: yearId,
    teacher_id: teacherId,
    day_of_week: input.dayOfWeek,
    jam_masuk: input.jamMasuk,
    jam_pulang: input.jamPulang,
    kegiatan: input.kegiatan,
    created_at: nowIso,
    updated_at: nowIso,
  }));
  const { error } = await ctx.db.from('teacher_picket_schedules').insert(rows);
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      failure({
        teacher_ids:
          'Constraint unik harian di database masih aktif. Jalankan ALTER TABLE DROP CONSTRAINT teacher_picket_unique_day, atau perbarui jadwal melalui Edit.',
      });
    }
    throw new Error(error.message);
  }
  const dayLabel = DAY_LABELS[input.dayOfWeek] ?? '-';
  return flashSuccess(ctx, `Jadwal piket ${input.teacherIds.length} guru hari ${dayLabel} berhasil ditambahkan.`);
}

/** PUT /picket-schedules/day/:day */
export async function syncPicketDayAction(ctx: Ctx, day: number): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  if (!Number.isInteger(day) || day < 1 || day > 7) {
    throw new HttpError(404, 'Hari jadwal piket tidak valid.');
  }
  const yearId = await activeAcademicYearId(ctx.db);
  if (!yearId) failure({ teacher_ids: 'Belum ada tahun ajaran aktif.' });
  const { data } = await readBody(ctx);
  const input = await validatePicketDayInput(ctx, data, day);
  const { error: deleteErr } = await ctx.db
    .from('teacher_picket_schedules')
    .delete()
    .eq('day_of_week', day)
    .eq('academic_year_id', yearId);
  if (deleteErr) throw new Error(deleteErr.message);

  const nowIso = new Date().toISOString();
  const rows = input.teacherIds.map((teacherId) => ({
    academic_year_id: yearId,
    teacher_id: teacherId,
    day_of_week: day,
    jam_masuk: input.jamMasuk,
    jam_pulang: input.jamPulang,
    kegiatan: input.kegiatan,
    created_at: nowIso,
    updated_at: nowIso,
  }));
  const { error: insertErr } = await ctx.db.from('teacher_picket_schedules').insert(rows);
  if (insertErr) {
    if ((insertErr as { code?: string }).code === '23505') {
      failure({
        teacher_ids:
          'Constraint unik harian di database masih aktif. Jalankan ALTER TABLE DROP CONSTRAINT teacher_picket_unique_day terlebih dahulu.',
      });
    }
    throw new Error(insertErr.message);
  }
  const dayLabel = DAY_LABELS[day] ?? '-';
  return flashSuccess(ctx, `Jadwal piket ${input.teacherIds.length} guru hari ${dayLabel} berhasil disimpan.`);
}

/** DELETE /picket-schedules/day/:day */
export async function destroyPicketDayAction(ctx: Ctx, day: number): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  if (!Number.isInteger(day) || day < 1 || day > 7) {
    throw new HttpError(404, 'Hari jadwal piket tidak valid.');
  }
  const yearId = await activeAcademicYearId(ctx.db);
  if (!yearId) throw new HttpError(422, 'Belum ada tahun ajaran aktif.');
  const { error } = await ctx.db
    .from('teacher_picket_schedules')
    .delete()
    .eq('day_of_week', day)
    .eq('academic_year_id', yearId);
  if (error) throw new Error(error.message);
  const dayLabel = DAY_LABELS[day] ?? '-';
  return flashSuccess(ctx, `Jadwal piket hari ${dayLabel} berhasil dihapus.`);
}

/** PUT /picket-schedules/:id */
export async function updatePicketScheduleAction(ctx: Ctx, id: number): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  await findPicket(ctx, id);
  const { data } = await readBody(ctx);
  const input = await validatePicketInput(ctx, data);
  const { error } = await ctx.db
    .from('teacher_picket_schedules')
    .update({
      teacher_id: input.teacherId,
      day_of_week: input.dayOfWeek,
      jam_masuk: input.jamMasuk,
      jam_pulang: input.jamPulang,
      kegiatan: input.kegiatan,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      failure({
        teacher_id:
          'Constraint unik harian di database masih aktif. Jalankan ALTER TABLE DROP CONSTRAINT teacher_picket_unique_day terlebih dahulu.',
      });
    }
    throw new Error(error.message);
  }
  const { data: teacher } = await ctx.db.from('teachers').select('name').eq('id', input.teacherId).maybeSingle();
  const dayLabel = DAY_LABELS[input.dayOfWeek] ?? '-';
  return flashSuccess(ctx, `Jadwal piket ${(teacher as { name?: string } | null)?.name ?? 'Guru'} hari ${dayLabel} berhasil diperbarui.`);
}

/** DELETE /picket-schedules/:id */
export async function destroyPicketScheduleAction(ctx: Ctx, id: number): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  await findPicket(ctx, id);
  const { error } = await ctx.db.from('teacher_picket_schedules').delete().eq('id', id);
  if (error) throw new Error(error.message);
  return flashSuccess(ctx, 'Jadwal piket berhasil dihapus.');
}
