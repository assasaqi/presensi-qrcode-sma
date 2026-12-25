import { createClient } from '@supabase/supabase-js';
import type { Env } from './types';

/**
 * Klien database abstrak (kompatibel `@supabase/supabase-js` & `server/local-db.ts`).
 * - Di Cloudflare Workers / Supabase: menggunakan `createClient(SUPABASE_URL, SUPABASE_SECRET_KEY)`
 *   dengan cache per pasangan (url, key) per isolate.
 * - Di mode lokal Node/Laragon (`npm start`): menggunakan `env.LOCAL_DB`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = any;

const clientCache = new Map<string, Db>();

function cleanSecret(raw: string | undefined): string {
  return (raw || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

export function getDb(env: Env): Db {
  const local = env.LOCAL_DB;
  if (local) return local;

  const url = cleanSecret(env.SUPABASE_URL);
  const key = cleanSecret(env.SUPABASE_SECRET_KEY) || cleanSecret(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !key) {
    throw new Error(
      'Konfigurasi database belum tersedia. Set SUPABASE_URL dan SUPABASE_SECRET_KEY (atau jalankan mode lokal via npm start).',
    );
  }

  const cacheKey = `${url}::${key}`;
  let client = clientCache.get(cacheKey);
  if (!client) {
    client = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    clientCache.set(cacheKey, client);
  }
  return client;
}

export class DbError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
  }
}

export function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new DbError(result.error.message, result.error);
  return result.data as T;
}

interface Rangeable<T> {
  range(from: number, to: number): PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
}

/**
 * Ambil semua baris melewati batas 1000 baris per respons.
 * `build` harus mengembalikan query dengan urutan (order) yang stabil.
 */
export async function selectAll<T>(build: () => Rangeable<T>): Promise<T[]> {
  const PAGE = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new DbError(error.message, error);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
