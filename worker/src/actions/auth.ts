import {
  createSession,
  destroySession,
  homePathForRole,
  homeroomClassIds,
  jsonResponse,
  pageResponse,
  redirectResponse,
  type Ctx,
} from '../context';
import { verifySecret } from '../crypto';
import { renderPath } from '../render';
import type { UserRow } from '../types';
import { failure, rawText, readBody, text } from '../validate';

/** POST /login */
export async function loginAction(ctx: Ctx): Promise<Response> {
  const { data } = await readBody(ctx);
  const username = text(data, 'username');
  const password = rawText(data, 'password');

  const errors: Record<string, string> = {};
  if (username === '') errors.username = 'Nama pengguna wajib diisi.';
  else if (username.length > 150) errors.username = 'Nama pengguna maksimal 150 karakter.';
  if (password === '') errors.password = 'Kata sandi wajib diisi.';
  if (Object.keys(errors).length > 0) failure(errors);

  const { data: row, error } = await ctx.db.from('users').select('*').eq('username', username).maybeSingle();
  if (error) throw new Error(error.message);
  const user = row as UserRow | null;

  if (!user || !user.is_active || !(await verifySecret(password, user.password_hash))) {
    failure({ username: 'Nama pengguna atau kata sandi salah, atau akun sedang nonaktif.' });
  }

  const teacherId = user.teacher_id ? Number(user.teacher_id) : null;
  await createSession(ctx, Number(user.id));
  ctx.user = {
    id: Number(user.id),
    name: user.name,
    username: user.username,
    role: user.role,
    teacher_id: teacherId,
    kiosk_pin_hash: user.kiosk_pin_hash,
    is_active: Boolean(user.is_active),
    homeroomClassIds: user.role === 'wali_kelas' ? await homeroomClassIds(ctx.db, teacherId) : [],
  };

  const target = homePathForRole(user.role);
  if (ctx.wantsInertia) {
    const page = await renderPath(ctx, target);
    return pageResponse(ctx, page);
  }
  return redirectResponse(ctx, target, 303);
}

/** POST /logout */
export async function logoutAction(ctx: Ctx): Promise<Response> {
  await destroySession(ctx);
  ctx.user = null;
  let res: Response;
  if (ctx.wantsInertia) {
    const page = await renderPath(ctx, '/login');
    res = pageResponse(ctx, page);
  } else {
    res = redirectResponse(ctx, '/login', 303);
  }
  res.headers.set('Clear-Site-Data', '"cache", "storage"');
  return res;
}

/** POST /kiosk/verify-exit */
export async function verifyKioskExitAction(ctx: Ctx): Promise<Response> {
  const user = ctx.user;
  if (!user) {
    return jsonResponse(ctx, { ok: false, message: 'Sesi tidak ditemukan.' }, 401);
  }

  const { data } = await readBody(ctx);
  const credential = text(data, 'credential');
  const errors: Record<string, string> = {};
  if (credential === '') errors.credential = 'Kredensial wajib diisi.';
  else if (credential.length > 100) errors.credential = 'Kredensial maksimal 100 karakter.';
  if (Object.keys(errors).length > 0) failure(errors);

  const { data: row, error } = await ctx.db
    .from('users')
    .select('password_hash, kiosk_pin_hash')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const hashes = (row ?? {}) as { password_hash?: string | null; kiosk_pin_hash?: string | null };

  const pinHash = hashes.kiosk_pin_hash ?? user.kiosk_pin_hash;
  const matchesPin = pinHash ? await verifySecret(credential, pinHash) : false;
  const matchesPassword = matchesPin ? true : await verifySecret(credential, hashes.password_hash ?? null);

  if (!matchesPin && !matchesPassword) {
    return jsonResponse(ctx, { ok: false, message: 'PIN pemindai atau kata sandi akun tidak sesuai.' }, 422);
  }
  return jsonResponse(ctx, { ok: true }, 200);
}
