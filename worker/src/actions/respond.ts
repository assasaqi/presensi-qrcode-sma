import {
  homePathForRole,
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
 * Tiru `back()->with(...)` Laravel:
 *  - request Inertia → 200 JSON halaman tujuan + flash (shim tidak me-remount bila komponen sama)
 *  - request biasa    → 303 redirect ke halaman tujuan
 */
export async function respondBack(ctx: Ctx, opts: RespondOptions = {}): Promise<Response> {
  const fallback = ctx.user ? homePathForRole(ctx.user.role) : '/login';
  const target = opts.target ?? currentPageUrlSafe(ctx, fallback);
  const flash = opts.flash ?? null;
  if (ctx.wantsInertia) {
    const page = await renderPath(ctx, target, { flash });
    return pageResponse(ctx, page, { flash });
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
