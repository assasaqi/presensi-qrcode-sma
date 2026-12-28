import { HttpError } from './context';

export type Data = Record<string, unknown>;

/** Ambil nilai sebagai string ter-trim ("" bila kosong). */
export function text(data: Data, key: string): string {
  const value = data[key];
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** Ambil nilai string apa adanya (tanpa trim) — untuk catatan. */
export function rawText(data: Data, key: string): string {
  const value = data[key];
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function has(data: Data, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(data, key);
}

/** Bilangan bulat; null bila kosong / bukan angka. */
export function intOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

export function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function boolOr(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true' || value === 'on') return true;
  if (value === 0 || value === '0' || value === 'false' || value === 'off' || value === '') return false;
  return fallback;
}

export function isHHmm(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isHHmmss(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value);
}

export function timeToMinutes(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function failure(errors: Record<string, string>, message?: string): never {
  const first = Object.values(errors)[0] ?? message ?? 'Data yang dikirim tidak valid.';
  throw new HttpError(422, message ?? first, errors);
}

/** Ambil nilai array dari JSON (array langsung) atau form-urlencoded (key[] / key[n]). */
export function arrayValue(data: Data, key: string): unknown[] | null {
  const direct = data[key];
  if (Array.isArray(direct)) return direct;
  if (typeof direct === 'string' && direct.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(direct);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // fall through
    }
  }
  const collected: unknown[] = [];
  let found = false;
  const indexed = new RegExp(`^${key}\\[(\\d*)\\]$`);
  for (const k of Object.keys(data)) {
    if (k === `${key}[]`) {
      collected.push(data[k]);
      found = true;
    } else {
      const m = indexed.exec(k);
      if (m) {
        collected.push(data[k]);
        found = true;
      }
    }
  }
  return found ? collected : null;
}

export async function readBody(ctx: { req: Request }): Promise<{ data: Data; files: Record<string, File> }> {
  const contentType = ctx.req.headers.get('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    const form = await ctx.req.formData();
    const data: Data = {};
    const files: Record<string, File> = {};
    for (const [key, value] of form.entries()) {
      if (typeof value === 'string') {
        data[key] = value;
      } else {
        files[key] = value as File;
        data[key] = value;
      }
    }
    return { data, files };
  }
  if (contentType.includes('application/json')) {
    try {
      const parsed = await ctx.req.json();
      return { data: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Data) : {}, files: {} };
    } catch {
      return { data: {}, files: {} };
    }
  }
  // form-urlencoded
  try {
    const form = await ctx.req.formData();
    const data: Data = {};
    for (const [key, value] of form.entries()) data[key] = typeof value === 'string' ? value : '';
    return { data, files: {} };
  } catch {
    return { data: {}, files: {} };
  }
}
