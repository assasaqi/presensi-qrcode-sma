import { activeAcademicYearId, getSetting, HttpError, requireUser, withCookies, type Ctx } from '../context';
import { chunk, selectAll } from '../db';
import {
  buildDailyExportDataset,
  buildMonthlyMatrix,
  buildMonthlyMatrixBatch,
  holidaysInRange,
  principalTitle,
  teacherMonthlyDataset,
  teacherMonthlyPages,
} from '../export/datasets';
import {
  downloadLogo,
  downloadStoredMedia,
  isExternalHttpUrl,
  removeStoredMedia,
  resolveEntityPhotoDataUri,
  resolveLogoDataUri,
} from '../export/logo';
import {
  drawAttendanceReportPdf,
  drawCalendarYearPdf,
  drawQrCardsPdf,
  type QrCardItem,
} from '../export/pdf';
import type { DocumentPage, ExportPayload } from '../export/types';
import { buildAttendanceXlsx, buildImportTemplateXlsx } from '../export/xlsx';
import { findHolidaysInRange } from '../holiday';
import { resolveGuruTeacher } from '../pages/guru';
import { operationalDays, type ClassWithTeacher } from '../pages/shared';
import { formatDateId, formatMonthId, monthRange, nowInTz, printedAtLabel, sanitizeDate, sanitizeMonth } from '../time';
import type { AttendanceRow, CalendarEventRow, HolidayRow, StudentRow, TeacherRow } from '../types';

type ExportData = Omit<
  ExportPayload,
  'setting' | 'logo' | 'format' | 'baseFilename' | 'printedAt' | 'signedDate' | 'principalTitle'
>;

const PDF_MIME = 'application/pdf';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function localStamp(local: { date: string; time: string }): string {
  return `${local.date.replace(/-/g, '')}_${local.time.replace(/:/g, '')}`;
}

function fileResponse(ctx: Ctx, bytes: Uint8Array, contentType: string, filename: string, cacheControl = 'no-store'): Response {
  const res = new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
  return withCookies(ctx, res);
}

async function sendExport(
  ctx: Ctx,
  format: 'pdf' | 'xlsx',
  baseFilename: string,
  data: ExportData,
): Promise<Response> {
  const setting = await getSetting(ctx);
  const now = new Date();
  const tz = setting.timezone || 'Asia/Jakarta';
  const local = nowInTz(tz, now);
  const payload: ExportPayload = {
    ...data,
    setting,
    format,
    baseFilename,
    printedAt: printedAtLabel(now, tz),
    signedDate: formatDateId(local.date),
    principalTitle: principalTitle(setting),
  };
  if (format === 'pdf') {
    payload.logo = await resolveLogoDataUri(ctx, setting);
    const bytes = drawAttendanceReportPdf(payload);
    return fileResponse(ctx, bytes, PDF_MIME, `${baseFilename}.pdf`);
  }
  const bytes = buildAttendanceXlsx(payload);
  return fileResponse(ctx, bytes, XLSX_MIME, `${baseFilename}.xlsx`);
}

function embeddedTeacher(row: { teachers?: { name: string; nip: string | null } | { name: string; nip: string | null }[] | null }): { name: string; nip: string | null } | null {
  const t = row.teachers;
  if (!t) return null;
  return Array.isArray(t) ? (t[0] ?? null) : t;
}

function embeddedClassName(row: { classes?: { name: string } | { name: string }[] | null }): string | null {
  const c = row.classes;
  if (!c) return null;
  return (Array.isArray(c) ? c[0]?.name : c.name) ?? null;
}

/** GET /reports/export — laporan harian (PDF/XLSX). */
export async function dailyExportAction(ctx: Ctx): Promise<Response> {
  const user = await requireUser(ctx, ['admin', 'piket', 'wali_kelas', 'kepala_madrasah'], {
    allowStudentPicket: true,
  });
  const setting = await getSetting(ctx);
  const local = nowInTz(setting.timezone || 'Asia/Jakarta');
  const sp = ctx.url.searchParams;

  const format: 'pdf' | 'xlsx' = sp.get('format') === 'pdf' ? 'pdf' : 'xlsx';
  const target: 'teacher' | 'student' = sp.get('target') === 'teacher' ? 'teacher' : 'student';
  const date = sanitizeDate(sp.get('date'), local.date);
  const rawClass = sp.get('class_id');
  let classId: number | null = rawClass ? Math.trunc(Number(rawClass)) : null;
  if (classId !== null && !Number.isFinite(classId)) classId = null;
  if (classId === 0) classId = null;

  const isStudentPicketOnly =
    !['admin', 'piket', 'kepala_madrasah'].includes(user.role) && user.isStudentPicketToday;
  if (isStudentPicketOnly) {
    if (target === 'teacher') {
      throw new HttpError(403, 'Guru piket kehadiran siswa hanya dapat mengekspor rekap siswa.');
    }
  } else if (user.role === 'wali_kelas') {
    const allowed = user.homeroomClassIds;
    if (target === 'teacher') throw new HttpError(403, 'Wali kelas tidak dapat mengekspor rekap guru.');
    if (classId && !allowed.includes(classId)) throw new HttpError(403, 'Kelas di luar perwalian Anda.');
    if (!classId) classId = allowed[0] ?? -1;
  }

  let schoolClass: ClassWithTeacher | null = null;
  if (classId) {
    const { data, error } = await ctx.db
      .from('classes')
      .select('*, teachers!homeroom_teacher_id(name, nip)')
      .eq('id', classId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    schoolClass = (data as ClassWithTeacher | null) ?? null;
  }
  const className = schoolClass?.name ?? 'Semua Kelas';
  const teacher = schoolClass ? embeddedTeacher(schoolClass) : null;
  const homeroomSignatory =
    target === 'student' && schoolClass
      ? {
          className: schoolClass.name,
          name: teacher?.name || '........................',
          nip: teacher?.nip || '',
        }
      : null;

  const dataset = await buildDailyExportDataset(ctx, target, date, classId);

  return sendExport(ctx, format, `presensiqr-daily-${target}-${localStamp(local)}`, {
    title: dataset.title,
    periodLabel: dataset.periodLabel,
    targetLabel: target === 'teacher' ? 'Guru' : `Siswa (${className})`,
    headers: dataset.headers,
    rows: dataset.rows,
    summaryRow: null,
    summaryNote: dataset.summaryNote,
    centerCols: dataset.centerCols,
    rightCols: [],
    homeroomSignatory,
  });
}

/** GET /reports/monthly/export — matriks bulanan (PDF/XLSX) atau rekap semua guru (PDF). */
export async function monthlyExportAction(ctx: Ctx): Promise<Response> {
  const user = await requireUser(ctx, ['admin', 'wali_kelas']);
  const setting = await getSetting(ctx);
  const local = nowInTz(setting.timezone || 'Asia/Jakarta');
  const sp = ctx.url.searchParams;

  const format: 'pdf' | 'xlsx' = sp.get('format') === 'pdf' ? 'pdf' : 'xlsx';
  const target: 'teacher' | 'student' = sp.get('target') === 'teacher' ? 'teacher' : 'student';
  const entityId = Number.parseInt(sp.get('entity_id') ?? '0', 10) || 0;
  const matrixMode = sp.get('mode') === 'matrix';
  const month = sanitizeMonth(sp.get('month'), local.date.slice(0, 7));

  if (user.role === 'wali_kelas' && target === 'teacher') {
    throw new HttpError(403, 'Wali kelas tidak dapat mengunduh rekap guru.');
  }

  const periodLabel = `Bulan: ${formatMonthId(month)}`;
  const allTeachersDailyPdf = target === 'teacher' && format === 'pdf' && entityId <= 0 && !matrixMode;
  const allTeachersMatrix = target === 'teacher' && matrixMode && entityId <= 0;

  // Rekap harian bulanan semua guru aktif: satu halaman per guru.
  if (allTeachersDailyPdf) {
    const pages = await teacherMonthlyPages(ctx, month);
    const documentPages: DocumentPage[] =
      pages.length > 0
        ? pages
        : [
            {
              teacherId: 0,
              title: 'Riwayat Kehadiran Harian Guru',
              periodLabel,
              targetLabel: 'Semua Guru',
              headers: ['No', 'Tanggal', 'Masuk', 'Pulang', 'Status', 'Keterangan'],
              rows: [],
              summaryRow: null,
              summaryNote: null,
              centerCols: [0, 2, 3],
              rightCols: [],
            },
          ];
    return sendExport(ctx, 'pdf', `presensiqr-rekap-bulanan-guru-${month}-${localStamp(local)}`, {
      title: 'Riwayat Kehadiran Harian Guru',
      periodLabel,
      targetLabel: 'Semua Guru',
      headers: [],
      rows: [],
      summaryRow: null,
      summaryNote: null,
      centerCols: [],
      rightCols: [],
      documentPages,
    });
  }

  const { start, end } = monthRange(month);
  const holidayDates = await holidaysInRange(ctx, start, end);

  // Matriks multi-baris untuk siswa (per kelas / semua kelas) atau semua guru aktif.
  if (entityId <= 0) {
    const entities: Array<{ id: number; name: string; nisn?: string | null }> = [];
    let targetLabel = 'Semua Guru';
    let homeroomSignatory: ExportData['homeroomSignatory'] = null;

    if (target === 'teacher') {
      const q = (sp.get('q') ?? '').trim().toLowerCase();
      const teacherRows = await selectAll<TeacherRow>(() =>
        ctx.db.from('teachers').select('*').eq('is_active', true).order('name').order('id') as never,
      );
      const matchedTeachers = allTeachersMatrix && q
        ? teacherRows.filter(
            (t) => t.name.toLowerCase().includes(q) || (t.nip ?? '').toLowerCase().includes(q),
          )
        : teacherRows;
      for (const t of matchedTeachers) {
        entities.push({ id: Number(t.id), name: t.name });
      }
      if (allTeachersMatrix && q) {
        targetLabel = `Guru (${entities.length} sesuai filter)`;
      }
    } else {
      const rawClass = sp.get('class_id');
      let classId: number | null = rawClass && rawClass !== 'all' ? Math.trunc(Number(rawClass)) : null;
      if (classId !== null && (!Number.isFinite(classId) || classId <= 0)) classId = null;

      if (user.role === 'wali_kelas') {
        const allowed = user.homeroomClassIds;
        if (classId && !allowed.includes(classId)) throw new HttpError(403, 'Kelas di luar perwalian Anda.');
        if (!classId && allowed.length === 1) classId = allowed[0];
      }

      let schoolClass: ClassWithTeacher | null = null;
      if (classId) {
        const { data, error } = await ctx.db
          .from('classes')
          .select('*, teachers!homeroom_teacher_id(name, nip)')
          .eq('id', classId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        schoolClass = (data as ClassWithTeacher | null) ?? null;
      }

      const activeYearId = await activeAcademicYearId(ctx.db);
      const studentRows = await selectAll<StudentRow>(() => {
        let q = ctx.db.from('students').select('*').eq('is_active', true).order('name').order('id');
        if (activeYearId) q = q.eq('academic_year_id', activeYearId);
        if (classId) q = q.eq('class_id', classId);
        else if (user.role === 'wali_kelas') {
          q = user.homeroomClassIds.length ? q.in('class_id', user.homeroomClassIds) : q.eq('class_id', -1);
        }
        return q as never;
      });
      for (const s of studentRows) {
        entities.push({ id: Number(s.id), name: s.name, nisn: s.nisn ?? null });
      }

      const classLabel = schoolClass?.name ?? 'Semua Kelas';
      targetLabel = `Siswa (${classLabel})`;
      if (schoolClass) {
        const wali = embeddedTeacher(schoolClass);
        homeroomSignatory = {
          className: schoolClass.name,
          name: wali?.name || '........................',
          nip: wali?.nip || '',
        };
      }
    }

    const recordsByEntity = new Map<number, Map<string, AttendanceRow>>();
    for (const part of chunk(entities.map((e) => e.id), 100)) {
      const rows = await selectAll<AttendanceRow>(() =>
        ctx.db
          .from('attendances')
          .select('*')
          .eq('attendable_type', target)
          .in('attendable_id', part)
          .gte('date', start)
          .lte('date', end)
          .order('id') as never,
      );
      for (const rec of rows) {
        const eid = Number(rec.attendable_id);
        let map = recordsByEntity.get(eid);
        if (!map) {
          map = new Map<string, AttendanceRow>();
          recordsByEntity.set(eid, map);
        }
        map.set(String(rec.date).slice(0, 10), rec);
      }
    }

    const table = buildMonthlyMatrixBatch({
      setting,
      target,
      entities,
      month,
      recordsByEntity,
      holidayDates,
    });

    return sendExport(ctx, format, `presensiqr-matriks-${target}-${month}-${localStamp(local)}`, {
      title: 'Matriks Kehadiran Bulanan',
      periodLabel,
      targetLabel,
      headers: table.headers,
      rows: table.rows,
      summaryRow: table.summaryRow,
      summaryNote: null,
      centerCols: [],
      rightCols: [table.headers.length - 1],
      homeroomSignatory,
      matrix: true,
      legend: table.legend,
      offDayCols: table.offDayCols,
    });
  }

  interface EntityInfo {
    id: number;
    name: string;
    nip: string | null;
    nisn: string | null;
    className: string | null;
  }
  let entity: EntityInfo;

  if (target === 'teacher') {
    const { data, error } = await ctx.db.from('teachers').select('*').eq('id', entityId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new HttpError(404, 'Data tidak ditemukan.');
    const t = data as TeacherRow;
    entity = { id: Number(t.id), name: t.name, nip: t.nip ?? null, nisn: null, className: null };
  } else {
    const { data, error } = await ctx.db
      .from('students')
      .select('*, classes!class_id(name)')
      .eq('id', entityId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new HttpError(404, 'Data tidak ditemukan.');
    const row = data as StudentRow & { classes?: { name: string } | { name: string }[] | null };
    if (user.role === 'wali_kelas' && !user.homeroomClassIds.includes(Number(row.class_id))) {
      throw new HttpError(403, 'Siswa di luar perwalian Anda.');
    }
    entity = { id: Number(row.id), name: row.name, nip: null, nisn: row.nisn ?? null, className: embeddedClassName(row) };
  }

  const attendanceRows = await selectAll<AttendanceRow>(() =>
    ctx.db
      .from('attendances')
      .select('*')
      .eq('attendable_type', target)
      .eq('attendable_id', entity.id)
      .gte('date', start)
      .lte('date', end)
      .order('id') as never,
  );
  const records = new Map<string, AttendanceRow>();
  for (const rec of attendanceRows) records.set(String(rec.date).slice(0, 10), rec);

  const matrix = buildMonthlyMatrix({
    setting,
    target,
    entity: { id: entity.id, name: entity.name, nisn: entity.nisn },
    month,
    records,
    holidayDates,
  });

  let targetLabel = entity.name;
  if (target === 'teacher') {
    targetLabel += entity.nip ? ` (NIP ${entity.nip})` : '';
  } else if (entity.className) {
    targetLabel += ` — ${entity.className}`;
  }

  return sendExport(ctx, format, `presensiqr-matriks-${target}-${entity.id}-${localStamp(local)}`, {
    title: 'Matriks Kehadiran Bulanan',
    periodLabel,
    targetLabel,
    headers: matrix.headers,
    rows: [matrix.row],
    summaryRow: matrix.summaryRow,
    summaryNote: null,
    centerCols: [],
    rightCols: [matrix.headers.length - 1],
    homeroomSignatory: null,
    matrix: true,
    legend: matrix.legend,
    offDayCols: matrix.offDayCols,
  });
}

/** GET /guru/export — rekap bulanan pribadi guru. */
export async function guruExportAction(ctx: Ctx): Promise<Response> {
  await requireUser(ctx, ['guru']);
  const teacher = await resolveGuruTeacher(ctx);
  const setting = await getSetting(ctx);
  const local = nowInTz(setting.timezone || 'Asia/Jakarta');
  const format: 'pdf' | 'xlsx' = ctx.url.searchParams.get('format') === 'pdf' ? 'pdf' : 'xlsx';
  const month = sanitizeMonth(ctx.url.searchParams.get('month'), local.date.slice(0, 7));

  const dataset = await teacherMonthlyDataset(ctx, teacher, month);
  return sendExport(ctx, format, `presensi-guru-daily-${localStamp(local)}`, {
    title: dataset.title,
    periodLabel: dataset.periodLabel,
    targetLabel: dataset.targetLabel,
    headers: dataset.headers,
    rows: dataset.rows,
    summaryRow: null,
    summaryNote: dataset.summaryNote ?? null,
    centerCols: dataset.centerCols ?? [],
    rightCols: dataset.rightCols ?? [],
    homeroomSignatory: null,
  });
}

/** GET /cards/export-pdf — kartu QR CR80 (PDF). */
export async function cardsPdfAction(ctx: Ctx): Promise<Response> {
  const user = await requireUser(ctx, ['admin', 'wali_kelas']);
  const sp = ctx.url.searchParams;
  const target: 'teacher' | 'student' = sp.get('target') === 'teacher' ? 'teacher' : 'student';
  const rawClass = sp.get('class_id');
  let classId: number | null = rawClass ? Math.trunc(Number(rawClass)) : null;
  if (classId !== null && !Number.isFinite(classId)) classId = null;
  if (classId === 0) classId = null;

  if (user.role === 'wali_kelas') {
    if (target === 'teacher') throw new HttpError(403, 'Wali kelas hanya dapat mencetak kartu QR siswa perwaliannya.');
    if (classId && !user.homeroomClassIds.includes(classId)) throw new HttpError(403, 'Kelas di luar perwalian Anda.');
  }

  const setting = await getSetting(ctx);
  const cards: QrCardItem[] = [];

  if (target === 'teacher') {
    const teachers = await selectAll<TeacherRow>(() =>
      ctx.db.from('teachers').select('*').eq('is_active', true).order('name').order('id') as never,
    );
    const photos = await Promise.all(teachers.map((t) => resolveEntityPhotoDataUri(ctx, t.photo_path)));
    teachers.forEach((t, idx) => {
      cards.push({
        name: t.name,
        identifier: t.nip ? `PegID ${t.nip}` : 'Guru',
        sub: t.position || 'Guru',
        token: t.qr_token,
        badge: 'KARTU GURU',
        photo: photos[idx] ?? null,
        isTeacher: true,
      });
    });
  } else {
    const activeYearId = await activeAcademicYearId(ctx.db);
    let query = ctx.db.from('students').select('*').eq('is_active', true).order('name').order('id');
    if (activeYearId) query = query.eq('academic_year_id', activeYearId);
    if (user.role === 'wali_kelas') {
      const allowed = user.homeroomClassIds;
      const ids = classId ? [classId] : allowed.length === 0 ? [-1] : allowed;
      query = query.in('class_id', ids);
    } else if (classId) {
      query = query.eq('class_id', classId);
    }
    const students = await selectAll<StudentRow>(() => query as never);
    const photos = await Promise.all(students.map((s) => resolveEntityPhotoDataUri(ctx, s.photo_path)));
    students.forEach((s, idx) => {
      cards.push({
        name: s.name,
        identifier: s.nisn ? `NISN ${s.nisn}` : 'Siswa Aktif',
        sub: '',
        token: s.qr_token,
        badge: 'KARTU PELAJAR',
        photo: photos[idx] ?? null,
        isTeacher: false,
      });
    });
  }

  const logo = await resolveLogoDataUri(ctx, setting);
  const bytes = drawQrCardsPdf(setting, logo, cards);
  return fileResponse(ctx, bytes, PDF_MIME, `kartu-qr-${target}.pdf`);
}

const CALENDAR_CATEGORY_LABELS: Record<string, string> = {
  semester: 'Awal Semester',
  mpls: 'MPLS',
  asesmen: 'ASAS / ASAT',
  ujian: 'Ujian Sekolah',
  rapor: 'Rapor',
  kegiatan: 'Kegiatan Pendidikan',
};

/** GET /calendar/export — unduh PDF kalender tahunan atau daftar agenda & hari libur. */
export async function calendarExportAction(ctx: Ctx): Promise<Response> {
  await requireUser(ctx, ['admin', 'kepala_madrasah', 'guru', 'wali_kelas', 'piket'], {
    allowStudentPicket: false,
  });
  const setting = await getSetting(ctx);
  const now = new Date();
  const tz = setting.timezone || 'Asia/Jakarta';
  const local = nowInTz(tz, now);
  const defaultYear = Number(local.date.slice(0, 4)) || now.getFullYear();

  const rawYear = Number(ctx.url.searchParams.get('year'));
  const year = Number.isInteger(rawYear) && rawYear >= 1970 && rawYear <= 2100 ? rawYear : defaultYear;
  const exportType: 'calendar' | 'agenda' = ctx.url.searchParams.get('type') === 'agenda' ? 'agenda' : 'calendar';

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  const [allHolidays, allEvents, logo] = await Promise.all([
    findHolidaysInRange(ctx.db, yearStart, yearEnd),
    selectAll<CalendarEventRow>(() =>
      ctx.db.from('calendar_events').select('*').lte('start_date', yearEnd).order('start_date').order('id') as never,
    ),
    resolveLogoDataUri(ctx, setting),
  ]);

  const events = allEvents.filter((ev) => {
    const end = ev.end_date && ev.end_date >= ev.start_date ? ev.end_date : ev.start_date;
    return end >= yearStart;
  });

  if (exportType === 'calendar') {
    const bytes = drawCalendarYearPdf({
      year,
      setting,
      logo,
      holidays: allHolidays,
      events,
      operationalDays: operationalDays(setting),
      printedAt: printedAtLabel(now, tz),
    });
    return fileResponse(ctx, bytes, PDF_MIME, `kalender-pendidikan-${year}.pdf`);
  }

  interface AgendaExportItem {
    startDate: string;
    endDate: string;
    kind: string;
    title: string;
    description: string;
  }

  const items: AgendaExportItem[] = [
    ...allHolidays.map((h: HolidayRow) => ({
      startDate: h.date,
      endDate: h.end_date && h.end_date >= h.date ? h.end_date : h.date,
      kind: h.is_national ? 'Libur Nasional' : 'Libur Sekolah',
      title: h.name,
      description: h.description ?? '',
    })),
    ...events.map((ev) => ({
      startDate: ev.start_date,
      endDate: ev.end_date && ev.end_date >= ev.start_date ? ev.end_date : ev.start_date,
      kind: CALENDAR_CATEGORY_LABELS[ev.category] ?? 'Agenda',
      title: ev.title,
      description: ev.description ?? '',
    })),
  ].sort(
    (a, b) =>
      a.startDate.localeCompare(b.startDate) ||
      a.endDate.localeCompare(b.endDate) ||
      a.title.localeCompare(b.title, 'id'),
  );

  const rows: (string | number)[][] = items.map((item, idx) => {
    const dateRange =
      item.endDate && item.endDate !== item.startDate
        ? `${formatDateId(item.startDate, true)} s.d. ${formatDateId(item.endDate, true)}`
        : formatDateId(item.startDate, true);
    return [idx + 1, dateRange, item.kind, item.title, item.description || '-'];
  });

  const payload: ExportPayload = {
    setting,
    logo,
    format: 'pdf',
    baseFilename: `agenda-kalender-${year}`,
    title: 'DAFTAR AGENDA PENDIDIKAN & HARI LIBUR',
    periodLabel: `Tahun ${year}`,
    targetLabel: `Kalender Pendidikan (${allHolidays.length} Hari Libur, ${events.length} Agenda)`,
    printedAt: printedAtLabel(now, tz),
    signedDate: formatDateId(local.date),
    principalTitle: principalTitle(setting),
    headers: ['No', 'Tanggal', 'Kategori', 'Nama Agenda / Libur', 'Keterangan'],
    rows,
    centerCols: [0],
    summaryNote: `Total tahun ${year}: ${items.length} entri (${allHolidays.length} hari libur · ${events.length} agenda kalender pendidikan).`,
  };

  const bytes = drawAttendanceReportPdf(payload);
  return fileResponse(ctx, bytes, PDF_MIME, `agenda-kalender-${year}.pdf`);
}

/** GET /school-logo — layani logo sekolah dari Supabase Storage (publik). */
export async function schoolLogoAction(ctx: Ctx): Promise<Response> {
  const { data, error } = await ctx.db.from('school_settings').select('logo_path').order('id').limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  const path = (data as { logo_path: string | null } | null)?.logo_path;
  if (!path) return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const file = await downloadLogo(ctx, path);
  if (!file) return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(file.bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': file.mime,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** GET /photos/:target/:id — layani foto profil guru/siswa/akun (terautentikasi). */
export async function entityPhotoAction(
  ctx: Ctx,
  target: 'teacher' | 'student' | 'user',
  id: number,
): Promise<Response> {
  const user = await requireUser(ctx);
  if (target === 'user' && user.role !== 'admin' && Number(user.id) !== id) {
    throw new HttpError(403, 'Anda tidak berwenang mengakses foto akun lain.');
  }
  const table = target === 'teacher' ? 'teachers' : target === 'student' ? 'students' : 'users';
  const selectCols = target === 'student' ? 'photo_path, class_id' : 'photo_path';
  const { data, error } = await ctx.db.from(table).select(selectCols).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

  const row = data as { photo_path?: string | null; class_id?: number | null };
  if (
    target === 'student' &&
    user.role === 'wali_kelas' &&
    !user.isStudentPicketToday &&
    !user.homeroomClassIds.includes(Number(row.class_id))
  ) {
    throw new HttpError(403, 'Anda tidak berwenang mengakses foto siswa di luar perwalian.');
  }

  const path = (row.photo_path ?? '').trim();
  if (!path) return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  if (isExternalHttpUrl(path)) {
    return new Response(null, {
      status: 302,
      headers: { Location: path, 'Cache-Control': 'no-store' },
    });
  }

  const file = await downloadStoredMedia(ctx, path);
  if (!file) return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(file.bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': file.mime,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** GET /import-template/:type — unduh template impor XLSX. */
export async function importTemplateAction(ctx: Ctx, type: 'teachers' | 'students'): Promise<Response> {
  await requireUser(ctx, ['admin']);
  const bytes = buildImportTemplateXlsx(type);
  return fileResponse(ctx, bytes, XLSX_MIME, `template-import-${type}.xlsx`);
}

/** Hapus logo lama dari bucket (best effort). */
export async function removeStoredLogo(ctx: Ctx, path: string | null | undefined): Promise<void> {
  await removeStoredMedia(ctx, path);
}

