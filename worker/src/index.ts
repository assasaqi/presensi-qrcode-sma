import { Hono } from 'hono';
import { generateForDate } from './alpa';
import {
  dailyExportAction,
  guruExportAction,
  importTemplateAction,
  monthlyExportAction,
  cardsPdfAction,
  schoolLogoAction,
} from './actions/exports';
import {
  generateAbsentAction,
  scanAction,
  storeManualAction,
  todayAttendanceAction,
  updateCorrectionAction,
  updateNotesAction,
} from './actions/attendance';
import { loginAction, logoutAction, verifyKioskExitAction } from './actions/auth';
import { importExcelAction } from './actions/import';
import {
  activateAcademicYearAction,
  deleteSchoolLogoAction,
  destroyClassAction,
  destroyHolidayAction,
  destroyRuleAction,
  destroyStudentAction,
  destroyTeacherAction,
  regenerateStudentQrAction,
  regenerateTeacherQrAction,
  storeAcademicYearAction,
  storeClassAction,
  storeHolidayAction,
  storeRuleAction,
  storeStudentAction,
  storeTeacherAction,
  storeUserAction,
  toggleStudentActiveAction,
  toggleTeacherActiveAction,
  toggleUserActiveAction,
  updateClassAction,
  updateSchoolSettingAction,
  updateStudentAction,
  updateTeacherAction,
  updateUserAction,
  uploadSchoolLogoAction,
} from './actions/master';
import {
  destroyScheduleAction,
  storeScheduleAction,
  updateScheduleAction,
} from './actions/schedules';
import {
  buildCtx,
  homePathForRole,
  HttpError,
  pageResponse,
  redirectResponse,
  requireUser,
  verifyCsrf,
  withCookies,
  type Ctx,
} from './context';
import { getDb } from './db';
import type { AppContext, HonoEnv } from './hono-env';
import { renderPath } from './render';
import { nowInTz } from './time';
import type { Env, Role } from './types';

// =====================================================================
// Rate limit in-memory per isolate (best effort, cukup untuk 1 sekolah)
// =====================================================================

interface RateBucket {
  count: number;
  resetAt: number;
}

const loginBuckets = new Map<string, RateBucket>();
const scanBuckets = new Map<string, RateBucket>();

function pruneBuckets(map: Map<string, RateBucket>, now: number): void {
  if (map.size < 2000) return;
  for (const [key, bucket] of map) {
    if (bucket.resetAt <= now) map.delete(key);
  }
}

/** Kembalikan detik tunggu bila melebihi batas, atau null bila masih boleh. */
function hitRateLimit(map: Map<string, RateBucket>, key: string, max: number, windowMs: number): number | null {
  const now = Date.now();
  pruneBuckets(map, now);
  let bucket = map.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    map.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > max) {
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }
  return null;
}

function clientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local'
  );
}

// =====================================================================
// Ctx per request (dibuat sekali, hanya untuk path yang ditangani Worker)
// =====================================================================

const ctxCache = new WeakMap<Request, Promise<Ctx>>();

function ctxFor(c: AppContext): Promise<Ctx> {
  const raw = c.req.raw;
  let pending = ctxCache.get(raw);
  if (!pending) {
    pending = buildCtx(raw, c.env);
    ctxCache.set(raw, pending);
  }
  return pending;
}

const PAGE_GET_PATHS = new Set<string>([
  '/',
  '/login',
  '/dashboard',
  '/guru',
  '/guru/schedule',
  '/kiosk',
  '/reports/daily',
  '/reports/logs',
  '/reports/monthly',
  '/cards',
  '/students',
  '/teachers',
  '/classes',
  '/teaching-schedules',
  '/settings/school',
  '/settings/operational',
  '/settings/users',
  '/holidays',
  '/academic-years',
  '/attendance-rules',
]);

const DYNAMIC_GET_PATHS = new Set<string>([
  '/up',
  '/school-logo',
  '/guru/export',
  '/reports/export',
  '/reports/monthly/export',
  '/cards/export-pdf',
]);

/** Apakah GET/HEAD ke path ini harus ditangani Worker (bukan langsung static assets)? */
function isWorkerGetPath(pathname: string): boolean {
  if (pathname === '/api' || pathname.startsWith('/api/')) return true;
  if (pathname.startsWith('/import-template/')) return true;
  if (PAGE_GET_PATHS.has(pathname)) return true;
  if (DYNAMIC_GET_PATHS.has(pathname)) return true;
  return false;
}

const app = new Hono<HonoEnv>();

// Header keamanan (port SecurityHeadersMiddleware Laravel).
const SECURITY_HEADERS: Record<string, string> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), geolocation=(), microphone=()',
  'Content-Security-Policy':
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; " +
    "script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; " +
    "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; " +
    "worker-src 'self' blob:; object-src 'none'",
};

app.use('*', async (c, next) => {
  await next();
  const headers = new Headers(c.res.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  c.res = new Response(c.res.body, {
    status: c.res.status,
    statusText: c.res.statusText,
    headers,
  });
});

// Middleware global: fallback static assets untuk GET non-route Worker; siapkan ctx,
// CSRF, dan rate limit untuk request yang ditangani Worker.
app.use('*', async (c, next) => {
  const method = c.req.method.toUpperCase();
  let pathname = c.req.path;
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.replace(/\/+$/, '') || '/';
  }

  const isRead = method === 'GET' || method === 'HEAD';

  // Static assets & SPA fallback (index.html) dilayani langsung tanpa menyentuh DB.
  // Request ber-header X-Inertia (fetch internal SPA) tetap ditangani Worker.
  if (isRead && !isWorkerGetPath(pathname) && c.req.header('x-inertia') !== 'true') {
    return c.env.ASSETS.fetch(c.req.raw);
  }

  // Rapikan trailing slash pada GET halaman.
  if (isRead && pathname !== c.req.path) {
    const search = new URL(c.req.url).search;
    return new Response(null, {
      status: 307,
      headers: { Location: pathname + search, 'Cache-Control': 'no-store' },
    });
  }

  const ctx = await ctxFor(c);
  c.set('ctx', ctx);

  if (!isRead && method !== 'OPTIONS') {
    verifyCsrf(ctx);

    // Throttle login: 15 percobaan / menit / IP (setara throttle:15,1 di Laravel).
    if (pathname === '/login' && method === 'POST') {
      const wait = hitRateLimit(loginBuckets, clientIp(ctx.req), 15, 60_000);
      if (wait !== null) {
        throw new HttpError(429, `Terlalu banyak percobaan masuk. Coba lagi dalam ${wait} detik.`);
      }
    }

    // Throttle scan QR: 60 pemindaian / menit / pengguna (setara throttle:kiosk-scan).
    if (pathname === '/api/attendance/scan' && method === 'POST') {
      const key = ctx.user ? `user:${ctx.user.id}` : `ip:${clientIp(ctx.req)}`;
      const wait = hitRateLimit(scanBuckets, key, 60, 60_000);
      if (wait !== null) {
        throw new HttpError(429, `Terlalu banyak pemindaian QR. Coba lagi dalam ${wait} detik.`);
      }
    }
  }

  await next();
});

// ---------------------------------------------------------------------
// Helper route
// ---------------------------------------------------------------------

function idParam(c: AppContext, name: string, notFoundMessage = 'Data tidak ditemukan.'): number {
  const raw = c.req.param(name) ?? '';
  if (!/^\d+$/.test(raw)) throw new HttpError(404, notFoundMessage);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw new HttpError(404, notFoundMessage);
  return n;
}

/** Guard peran untuk route mutasi (meniru middleware auth + role:...). */
async function guard(ctx: Ctx, roles?: Role[]): Promise<void> {
  await requireUser(ctx, roles);
}

/** GET halaman: Inertia → JSON halaman; browser biasa → index.html SPA. */
async function handlePage(c: AppContext): Promise<Response> {
  const ctx = c.get('ctx');
  if (!ctx.wantsInertia) {
    return c.env.ASSETS.fetch(ctx.req);
  }
  const target = ctx.url.pathname + ctx.url.search;
  const page = await renderPath(ctx, target);
  return pageResponse(ctx, page);
}

function notFoundJson(c: AppContext): Response {
  let ctx: Ctx | undefined;
  try {
    ctx = c.get('ctx');
  } catch {
    ctx = undefined;
  }
  const res = new Response(JSON.stringify({ message: 'Endpoint tidak ditemukan.' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  return ctx ? withCookies(ctx, res) : res;
}

type ImportType = 'teachers' | 'students';

function importTypeParam(c: AppContext): ImportType {
  const t = c.req.param('type');
  if (t !== 'teachers' && t !== 'students') throw new HttpError(404, 'Jenis impor tidak ditemukan.');
  return t;
}

// =====================================================================
// Publik & health
// =====================================================================

app.get('/up', (c) => {
  const ctx = c.get('ctx');
  return withCookies(
    ctx,
    new Response(JSON.stringify({ status: 'ok', time: new Date().toISOString() }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    }),
  );
});

app.get('/', (c) => {
  const ctx = c.get('ctx');
  const target = ctx.user ? homePathForRole(ctx.user.role) : '/login';
  return redirectResponse(ctx, target, 302);
});

app.get('/school-logo', (c) => schoolLogoAction(c.get('ctx')));

app.get('/login', (c) => handlePage(c));
app.post('/login', (c) => loginAction(c.get('ctx')));

app.post('/logout', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx);
  return logoutAction(ctx);
});

// Verifikasi keluar kiosk: mengembalikan JSON 401 sendiri bila sesi tidak ada.
app.post('/kiosk/verify-exit', (c) => verifyKioskExitAction(c.get('ctx')));

app.get('/api/attendance/today', (c) => todayAttendanceAction(c.get('ctx')));
app.post('/api/attendance/scan', (c) => scanAction(c.get('ctx')));
app.all('/api/*', (c) => notFoundJson(c));

// =====================================================================
// Halaman (GET) — guard peran dilakukan renderPath
// =====================================================================

app.get('/dashboard', (c) => handlePage(c));
app.get('/guru', (c) => handlePage(c));
app.get('/guru/schedule', (c) => handlePage(c));
app.get('/guru/export', (c) => guruExportAction(c.get('ctx')));
app.get('/kiosk', (c) => handlePage(c));

app.get('/reports/daily', (c) => handlePage(c));
app.get('/reports/logs', (c) => handlePage(c));
app.get('/reports/monthly', (c) => handlePage(c));
app.get('/reports/export', (c) => dailyExportAction(c.get('ctx')));
app.get('/reports/monthly/export', (c) => monthlyExportAction(c.get('ctx')));
app.get('/cards', (c) => handlePage(c));
app.get('/cards/export-pdf', (c) => cardsPdfAction(c.get('ctx')));

app.get('/students', (c) => handlePage(c));
app.get('/teachers', (c) => handlePage(c));
app.get('/classes', (c) => handlePage(c));
app.get('/teaching-schedules', (c) => handlePage(c));
app.get('/settings/school', (c) => handlePage(c));
app.get('/settings/operational', (c) => handlePage(c));
app.get('/settings/users', (c) => handlePage(c));
app.get('/holidays', (c) => handlePage(c));
app.get('/academic-years', (c) => handlePage(c));
app.get('/attendance-rules', (c) => handlePage(c));

// =====================================================================
// Absensi
// =====================================================================

app.post('/attendances/manual', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin', 'piket', 'wali_kelas']);
  return storeManualAction(ctx);
});

app.post('/attendances/generate-absent', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin', 'piket']);
  return generateAbsentAction(ctx);
});

app.put('/attendances/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateCorrectionAction(ctx, idParam(c, 'id', 'Catatan kehadiran tidak ditemukan.'));
});

app.patch('/attendances/:id/notes', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateNotesAction(ctx, idParam(c, 'id', 'Catatan kehadiran tidak ditemukan.'));
});

// =====================================================================
// Data Master — Siswa
// =====================================================================

app.post('/students', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeStudentAction(ctx);
});

app.put('/students/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateStudentAction(ctx, idParam(c, 'id', 'Siswa tidak ditemukan.'));
});

app.post('/students/:id/toggle-active', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return toggleStudentActiveAction(ctx, idParam(c, 'id', 'Siswa tidak ditemukan.'));
});

app.post('/students/:id/regenerate-qr', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return regenerateStudentQrAction(ctx, idParam(c, 'id', 'Siswa tidak ditemukan.'));
});

app.delete('/students/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return destroyStudentAction(ctx, idParam(c, 'id', 'Siswa tidak ditemukan.'));
});

// =====================================================================
// Data Master — Guru
// =====================================================================

app.post('/teachers', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeTeacherAction(ctx);
});

app.put('/teachers/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateTeacherAction(ctx, idParam(c, 'id', 'Guru tidak ditemukan.'));
});

app.post('/teachers/:id/toggle-active', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return toggleTeacherActiveAction(ctx, idParam(c, 'id', 'Guru tidak ditemukan.'));
});

app.post('/teachers/:id/regenerate-qr', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return regenerateTeacherQrAction(ctx, idParam(c, 'id', 'Guru tidak ditemukan.'));
});

app.delete('/teachers/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return destroyTeacherAction(ctx, idParam(c, 'id', 'Guru tidak ditemukan.'));
});

// =====================================================================
// Data Master — Kelas
// =====================================================================

app.post('/classes', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeClassAction(ctx);
});

app.put('/classes/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateClassAction(ctx, idParam(c, 'id', 'Kelas tidak ditemukan.'));
});

app.delete('/classes/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return destroyClassAction(ctx, idParam(c, 'id', 'Kelas tidak ditemukan.'));
});

// =====================================================================
// Jadwal mengajar
// =====================================================================

app.post('/teaching-schedules', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeScheduleAction(ctx);
});

app.put('/teaching-schedules/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateScheduleAction(ctx, idParam(c, 'id', 'Jadwal mengajar tidak ditemukan.'));
});

app.delete('/teaching-schedules/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return destroyScheduleAction(ctx, idParam(c, 'id', 'Jadwal mengajar tidak ditemukan.'));
});

// =====================================================================
// Impor Excel/CSV & template
// =====================================================================

app.get('/import-template/:type', (c) => importTemplateAction(c.get('ctx'), importTypeParam(c)));

app.post('/import-excel/:type', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return importExcelAction(ctx, importTypeParam(c));
});

// =====================================================================
// Pengaturan sekolah, pengguna, tahun ajaran, aturan jam, hari libur
// =====================================================================

app.put('/settings/school', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateSchoolSettingAction(ctx);
});

app.post('/settings/school/logo', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return uploadSchoolLogoAction(ctx);
});

app.delete('/settings/school/logo', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return deleteSchoolLogoAction(ctx);
});

app.post('/users', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeUserAction(ctx);
});

app.put('/users/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return updateUserAction(ctx, idParam(c, 'id', 'Akun tidak ditemukan.'));
});

app.post('/users/:id/toggle-active', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return toggleUserActiveAction(ctx, idParam(c, 'id', 'Akun tidak ditemukan.'));
});

app.post('/academic-years', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeAcademicYearAction(ctx);
});

app.post('/academic-years/:id/activate', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return activateAcademicYearAction(ctx, idParam(c, 'id', 'Tahun ajaran tidak ditemukan.'));
});

app.post('/attendance-rules', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeRuleAction(ctx);
});

app.delete('/attendance-rules/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return destroyRuleAction(ctx, idParam(c, 'id', 'Aturan jam tidak ditemukan.'));
});

app.post('/holidays', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return storeHolidayAction(ctx);
});

app.delete('/holidays/:id', async (c) => {
  const ctx = c.get('ctx');
  await guard(ctx, ['admin']);
  return destroyHolidayAction(ctx, idParam(c, 'id', 'Hari libur tidak ditemukan.'));
});

// =====================================================================
// Not found & error handler
// =====================================================================

app.notFound(async (c) => {
  const method = c.req.method.toUpperCase();
  let ctx: Ctx | undefined;
  try {
    ctx = c.get('ctx');
  } catch {
    ctx = undefined;
  }
  // GET halaman tak dikenal via Inertia → arahkan ke beranda peran / login (seperti fallback renderPath).
  if (ctx && (method === 'GET' || method === 'HEAD') && ctx.wantsInertia && !ctx.url.pathname.startsWith('/api/')) {
    const page = await renderPath(ctx, ctx.url.pathname + ctx.url.search);
    return pageResponse(ctx, page);
  }
  return notFoundJson(c);
});

app.onError((err, c) => {
  let ctx: Ctx | undefined;
  try {
    ctx = c.get('ctx');
  } catch {
    ctx = undefined;
  }

  if (err instanceof HttpError) {
    const status = err.status;

    // 401 non-Inertia non-API (navigasi browser biasa) → arahkan ke halaman login.
    if (status === 401 && ctx && !ctx.wantsInertia && !ctx.url.pathname.startsWith('/api/')) {
      return redirectResponse(ctx, '/login', 303);
    }

    const errors = err.errors ?? (status === 422 ? { error: err.message } : undefined);
    const body: Record<string, unknown> = { message: err.message };
    if (errors) body.errors = errors;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    };
    if (status === 429) headers['Retry-After'] = '60';
    const res = new Response(JSON.stringify(body), { status, headers });
    return ctx ? withCookies(ctx, res) : res;
  }

  console.error('Unhandled worker error:', err);
  const res = new Response(
    JSON.stringify({ message: 'Terjadi kesalahan pada server. Silakan coba beberapa saat lagi.' }),
    {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    },
  );
  return ctx ? withCookies(ctx, res) : res;
});

// =====================================================================
// Scheduled (cron tiap jam): generate Alpa saat pukul 17:00 waktu sekolah
// =====================================================================

async function runScheduled(env: Env): Promise<void> {
  try {
    const db = getDb(env);
    const { data, error } = await db.from('school_settings').select('timezone').order('id').limit(1).maybeSingle();
    if (error) throw new Error(error.message);
    const tz = (data as { timezone?: string | null } | null)?.timezone || 'Asia/Jakarta';
    const local = nowInTz(tz);
    if (local.hour !== 17) return;
    await generateForDate(env, local.date, null);
  } catch (err) {
    console.error('Scheduled generate Alpa gagal:', err);
  }
}

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;

export { app };
