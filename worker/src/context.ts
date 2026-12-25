import { randomToken, sha256Hex } from './crypto';
import { getDb, unwrap, type Db } from './db';
import type { AuthUser, Env, PageResult, Role, SchoolSettingRow, UserRow } from './types';

export const SESSION_COOKIE = 'pqs_session';
export const CSRF_COOKIE = 'XSRF-TOKEN';
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

export interface Ctx {
  env: Env;
  db: Db;
  req: Request;
  url: URL;
  user: AuthUser | null;
  csrf: string;
  csrfIsNew: boolean;
  secure: boolean;
  wantsInertia: boolean;
  cookies: string[];
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly errors?: Record<string, string>,
  ) {
    super(message);
  }
}

export function getCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  const prefix = `${name}=`;
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return null;
}

function cookieString(name: string, value: string, opts: { httpOnly?: boolean; maxAge?: number; secure: boolean; sameSite?: string }): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', `SameSite=${opts.sameSite ?? 'Lax'}`];
  if (opts.httpOnly) parts.push('HttpOnly');
  if (opts.secure) parts.push('Secure');
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  return parts.join('; ');
}

export function sessionCookie(token: string, secure: boolean, maxAge = SESSION_TTL_SECONDS): string {
  return cookieString(SESSION_COOKIE, token, { httpOnly: true, secure, maxAge });
}

export function clearSessionCookie(secure: boolean): string {
  return cookieString(SESSION_COOKIE, '', { httpOnly: true, secure, maxAge: 0 });
}

export function csrfCookie(value: string, secure: boolean): string {
  return cookieString(CSRF_COOKIE, value, { httpOnly: false, secure, maxAge: 12 * 60 * 60 });
}

export function homePathForRole(role: Role): string {
  if (role === 'piket') return '/kiosk';
  if (role === 'guru') return '/guru';
  return '/dashboard';
}

export async function activeAcademicYearId(db: Db): Promise<number | null> {
  const active = await db.from('academic_years').select('id').eq('is_active', true).order('id', { ascending: false }).limit(1).maybeSingle();
  if (active.data?.id) return Number(active.data.id);
  const latest = await db.from('academic_years').select('id').order('id', { ascending: false }).limit(1).maybeSingle();
  return latest.data?.id ? Number(latest.data.id) : null;
}

export async function activeAcademicYearRow(db: Db) {
  const active = await db.from('academic_years').select('*').eq('is_active', true).order('id', { ascending: false }).limit(1).maybeSingle();
  if (active.data) return active.data;
  const latest = await db.from('academic_years').select('*').order('id', { ascending: false }).limit(1).maybeSingle();
  return latest.data ?? null;
}

export async function homeroomClassIds(db: Db, teacherId: number | null): Promise<number[]> {
  if (!teacherId) return [];
  const yearId = await activeAcademicYearId(db);
  if (!yearId) return [];
  const { data } = await db
    .from('classes')
    .select('id')
    .eq('homeroom_teacher_id', teacherId)
    .eq('academic_year_id', yearId)
    .order('id');
  return (data ?? []).map((r: { id: number }) => Number(r.id));
}

async function resolveUser(ctx: Ctx): Promise<AuthUser | null> {
  const token = getCookie(ctx.req, SESSION_COOKIE);
  if (!token) return null;
  const id = await sha256Hex(token);
  const { data, error } = await ctx.db
    .from('sessions')
    .select('id, expires_at, users(id, name, username, role, teacher_id, kiosk_pin_hash, is_active)')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  const expires = new Date(data.expires_at as string).getTime();
  const now = Date.now();
  if (!Number.isFinite(expires) || expires <= now) {
    await ctx.db.from('sessions').delete().eq('id', id);
    return null;
  }
  const row = Array.isArray(data.users) ? data.users[0] : data.users;
  if (!row || !row.is_active) return null;

  // Perpanjang sesi (sliding) bila sisa masa berlaku kurang dari separuh.
  if (expires - now < (SESSION_TTL_SECONDS * 1000) / 2) {
    const newExpiry = new Date(now + SESSION_TTL_SECONDS * 1000).toISOString();
    await ctx.db.from('sessions').update({ expires_at: newExpiry }).eq('id', id);
    ctx.cookies.push(sessionCookie(token, ctx.secure));
  }

  const userRow = row as Pick<UserRow, 'id' | 'name' | 'username' | 'role' | 'teacher_id' | 'kiosk_pin_hash' | 'is_active'>;
  return {
    id: Number(userRow.id),
    name: userRow.name,
    username: userRow.username,
    role: userRow.role,
    teacher_id: userRow.teacher_id ? Number(userRow.teacher_id) : null,
    kiosk_pin_hash: userRow.kiosk_pin_hash,
    is_active: Boolean(userRow.is_active),
    homeroomClassIds: userRow.role === 'wali_kelas' ? await homeroomClassIds(ctx.db, userRow.teacher_id ? Number(userRow.teacher_id) : null) : [],
  };
}

export async function buildCtx(req: Request, env: Env): Promise<Ctx> {
  const url = new URL(req.url);
  const existing = getCookie(req, CSRF_COOKIE);
  const validExisting = existing && /^[A-Za-z0-9_-]{16,128}$/.test(existing) ? existing : null;
  const csrf = validExisting ?? randomToken(24);
  const ctx: Ctx = {
    env,
    db: getDb(env),
    req,
    url,
    user: null,
    csrf,
    csrfIsNew: validExisting === null,
    secure: url.protocol === 'https:',
    wantsInertia: req.headers.get('x-inertia') === 'true',
    cookies: [],
  };
  ctx.user = await resolveUser(ctx);
  return ctx;
}

/** Pastikan cookie XSRF-TOKEN ikut dikirim pada respons. */
export function ensureCsrfCookie(ctx: Ctx): void {
  if (ctx.csrfIsNew) {
    ctx.cookies.push(csrfCookie(ctx.csrf, ctx.secure));
  }
}

export function withCookies(ctx: Ctx, res: Response): Response {
  if (ctx.cookies.length === 0) return res;
  const headers = new Headers(res.headers);
  for (const cookie of ctx.cookies) headers.append('Set-Cookie', cookie);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export function jsonResponse(ctx: Ctx, data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  return withCookies(ctx, new Response(JSON.stringify(data), { status, headers }));
}

export interface FlashMessages {
  success?: string | null;
  warning?: string | null;
  error?: string | null;
}

export interface PageExtras {
  flash?: FlashMessages | null;
  errors?: Record<string, string> | null;
}

/** Kirim halaman Inertia + cookie XSRF (bila baru) dan flash/errors. */
export function pageResponse(ctx: Ctx, page: PageResult, extras: PageExtras = {}): Response {
  ensureCsrfCookie(ctx);
  const existingFlash = (page.props.flash ?? {}) as FlashMessages;
  const flash = extras.flash ?? {};
  page.props.flash = {
    success: flash.success ?? existingFlash.success ?? null,
    warning: flash.warning ?? existingFlash.warning ?? null,
    error: flash.error ?? existingFlash.error ?? null,
  };
  if (extras.errors) page.props.errors = extras.errors;
  if (!page.props.errors) page.props.errors = {};
  return jsonResponse(ctx, page, 200, { Vary: 'X-Inertia' });
}

export function redirectResponse(ctx: Ctx, location: string, status = 303): Response {
  ensureCsrfCookie(ctx);
  return withCookies(
    ctx,
    new Response(null, {
      status,
      headers: { Location: location, 'Cache-Control': 'no-store' },
    }),
  );
}

/**
 * Verifikasi proteksi CSRF (double-submit cookie) untuk request non-GET.
 * Header X-XSRF-TOKEN (dikirim shim / services/http.ts) harus sama dengan cookie XSRF-TOKEN.
 */
export function verifyCsrf(ctx: Ctx): void {
  const method = ctx.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const cookie = getCookie(ctx.req, CSRF_COOKIE);
  const header = ctx.req.headers.get('x-xsrf-token');
  if (!cookie || !header || cookie !== header) {
    throw new HttpError(419, 'Sesi keamanan kedaluwarsa. Muat ulang halaman lalu coba kembali.');
  }
}

export async function requireUser(ctx: Ctx, roles?: Role[]): Promise<AuthUser> {
  if (!ctx.user || !ctx.user.is_active) {
    throw new HttpError(401, 'Tidak terautentikasi atau akun nonaktif.');
  }
  if (roles && roles.length > 0 && !roles.includes(ctx.user.role)) {
    throw new HttpError(403, 'Akses ditolak untuk peran Anda.');
  }
  return ctx.user;
}

export async function getSetting(ctx: Ctx): Promise<SchoolSettingRow> {
  const { data, error } = await ctx.db.from('school_settings').select('*').order('id').limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(500, 'Pengaturan sekolah belum tersedia. Jalankan seeder terlebih dahulu.');
  return data as SchoolSettingRow;
}

export async function createSession(ctx: Ctx, userId: number): Promise<void> {
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const now = Date.now();
  const { error } = await ctx.db.from('sessions').insert({
    id,
    user_id: userId,
    ip_address: ctx.req.headers.get('cf-connecting-ip')?.slice(0, 45) ?? null,
    user_agent: ctx.req.headers.get('user-agent')?.slice(0, 500) ?? null,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + SESSION_TTL_SECONDS * 1000).toISOString(),
  });
  if (error) throw new Error(error.message);
  // Bersihkan sesi kedaluwarsa sekali-sekali (best-effort).
  await ctx.db.from('sessions').delete().lt('expires_at', new Date(now).toISOString());
  ctx.cookies.push(sessionCookie(token, ctx.secure));
}

export async function destroySession(ctx: Ctx): Promise<void> {
  const token = getCookie(ctx.req, SESSION_COOKIE);
  if (token) {
    const id = await sha256Hex(token);
    await ctx.db.from('sessions').delete().eq('id', id);
  }
  ctx.cookies.push(clearSessionCookie(ctx.secure));
}

/** Ambil target "redirect back" dari header X-Current-Url (path + query lokal). */
export function currentPageUrl(ctx: Ctx, fallback = '/dashboard'): string {
  const raw = ctx.req.headers.get('x-current-url');
  if (!raw) return fallback;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  if (!decoded.startsWith('/') || decoded.startsWith('//')) return fallback;
  return decoded;
}

export function unwrapMaybe<T>(result: { data: T | null; error: { message: string } | null }): T | null {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export { unwrap };
