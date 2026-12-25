import {
  ensureCsrfCookie,
  homePathForRole,
  jsonResponse,
  pageResponse,
  redirectResponse,
  type Ctx,
  type FlashMessages,
} from '../context';
import { renderPath } from '../render';

export interface RespondOptions {
  /** Target redirect; default: header X-Current-Url (halaman asal) / beranda peran. */
  target?: string;
  flash?: FlashMessages;
}

/**
 * Mengembalikan respons mutasi sesuai klien:
 *  - request TanStack / JSON API (`wantsJson`) → 200 JSON { ok, tone, message, flash, redirectTo }
 *  - request Inertia legacy (`wantsInertia`)   → 200 JSON halaman tujuan + flash
 *  - request form browser biasa              → 303 redirect ke halaman tujuan
 */
export async function respondBack(ctx: Ctx, opts: RespondOptions = {}): Promise<Response> {
  const fallback = ctx.user ? homePathForRole(ctx.user.role) : '/login';
  const target = opts.target ?? currentPageUrlSafe(ctx, fallback);
  const flash = opts.flash ?? null;

  if (ctx.wantsInertia) {
    const page = await renderPath(ctx, target, { flash });
    return pageResponse(ctx, page, { flash });
  }

  if (ctx.wantsJson) {
    ensureCsrfCookie(ctx);
    const tone = flash?.error ? 'err' : flash?.warning ? 'warn' : 'ok';
    const message = flash?.error ?? flash?.warning ?? flash?.success ?? null;
    return jsonResponse(
      ctx,
      {
        ok: tone !== 'err',
        tone,
        message,
        flash: {
          success: flash?.success ?? null,
          warning: flash?.warning ?? null,
          error: flash?.error ?? null,
        },
        redirectTo: opts.target ?? null,
      },
      tone === 'err' ? 422 : 200,
    );
  }

  return redirectResponse(ctx, target, 303);
}

export function flashSuccess(ctx: Ctx, message: string, target?: string): Promise<Response> {
  return respondBack(ctx, { target, flash: { success: message } });
}

export function flashWarning(ctx: Ctx, message: string, target?: string): Promise<Response> {
  return respondBack(ctx, { target, flash: { warning: message } });
}

export function flashError(ctx: Ctx, message: string, target?: string): Promise<Response> {
  return respondBack(ctx, { target, flash: { error: message } });
}

function currentPageUrlSafe(ctx: Ctx, fallback: string): string {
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
