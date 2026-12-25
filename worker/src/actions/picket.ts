import { HttpError, requireUser, type Ctx } from '../context';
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

interface PicketInput {
  teacherId: number;
  dayOfWeek: number;
  jamMasuk: string | null;
  jamPulang: string | null;
  kegiatan: string | null;
}

async function validatePicketInput(ctx: Ctx, data: Data, ignoreId: number | null): Promise<PicketInput> {
  const teacherId = intOrNull(data.teacher_id);
  const dayOfWeek = intOrNull(data.day_of_week);
  const jamMasuk = text(data, 'jam_masuk');
  const jamPulang = text(data, 'jam_pulang');
  const kegiatan = text(data, 'kegiatan');

  const errors: Record<string, string> = {};
  if (teacherId === null) errors.teacher_id = 'Guru wajib dipilih.';
  if (dayOfWeek === null) errors.day_of_week = 'Hari wajib dipilih.';
  else if (dayOfWeek < 1 || dayOfWeek > 6) errors.day_of_week = 'Hari tidak valid.';
  if (jamMasuk !== '' && !isHHmm(jamMasuk)) errors.jam_masuk = 'Format jam masuk tidak valid.';
  if (jamPulang !== '' && !isHHmm(jamPulang)) errors.jam_pulang = 'Format jam pulang tidak valid.';
  if (jamMasuk !== '' && jamPulang !== '' && isHHmm(jamMasuk) && isHHmm(jamPulang)) {
    if (timeToMinutes(jamPulang) < timeToMinutes(jamMasuk)) {
      errors.jam_pulang = 'Jam pulang tidak boleh lebih awal dari jam masuk.';
    }
  }
  if (kegiatan !== '' && !PICKET_KEGIATAN_OPTIONS.includes(kegiatan as (typeof PICKET_KEGIATAN_OPTIONS)[number])) {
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

  let dupQuery = ctx.db
    .from('teacher_picket_schedules')
    .select('id')
    .eq('teacher_id', teacherId as number)
    .eq('day_of_week', dayOfWeek as number);
  if (ignoreId !== null) dupQuery = dupQuery.neq('id', ignoreId);
  const { data: dupRows, error: dupErr } = await dupQuery.limit(1);
  if (dupErr) throw new Error(dupErr.message);
  if ((dupRows ?? []).length > 0) {
    const dayLabel = DAY_LABELS[dayOfWeek as number] ?? '-';
    failure({ teacher_id: `Guru ini sudah memiliki jadwal piket pada hari ${dayLabel}.` });
  }

  return {
    teacherId: teacherId as number,
    dayOfWeek: dayOfWeek as number,
    jamMasuk: jamMasuk === '' ? null : jamMasuk,
    jamPulang: jamPulang === '' ? null : jamPulang,
    kegiatan: kegiatan === '' ? null : kegiatan,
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
  const { data } = await readBody(ctx);
  const input = await validatePicketInput(ctx, data, null);
  const nowIso = new Date().toISOString();
  const { error } = await ctx.db.from('teacher_picket_schedules').insert({
    teacher_id: input.teacherId,
    day_of_week: input.dayOfWeek,
    jam_masuk: input.jamMasuk,
    jam_pulang: input.jamPulang,
    kegiatan: input.kegiatan,
    created_at: nowIso,
    updated_at: nowIso,
  });
  if (error) throw new Error(error.message);
  const { data: teacher } = await ctx.db.from('teachers').select('name').eq('id', input.teacherId).maybeSingle();
  const dayLabel = DAY_LABELS[input.dayOfWeek] ?? '-';
  return flashSuccess(ctx, `Jadwal piket ${(teacher as { name?: string } | null)?.name ?? 'Guru'} hari ${dayLabel} berhasil ditambahkan.`);
}

/** PUT /picket-schedules/:id */
export async function updatePicketScheduleAction(ctx: Ctx, id: number): Promise<Response> {
  await requireUser(ctx, ['admin'], true);
  await findPicket(ctx, id);
  const { data } = await readBody(ctx);
  const input = await validatePicketInput(ctx, data, id);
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
  if (error) throw new Error(error.message);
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
