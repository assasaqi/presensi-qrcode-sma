import type { Env } from './types';

/**
 * Klien database disuntikkan lewat `env.LOCAL_DB` oleh server Node lokal
 * (`server/index.ts` → `server/local-db.ts`) yang terhubung ke PostgreSQL Laragon.
 *
 * Tipe `Db` dibuat longgar agar kode backend tidak bergantung pada
 * `@supabase/supabase-js`; permukaan API yang dipakai tetap gaya query builder
 * Supabase (`from().select().eq()...`).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = any;

export function getDb(env: Env): Db {
  const local = (env as unknown as { LOCAL_DB?: Db }).LOCAL_DB;
  if (local) return local;
  throw new Error('Database lokal belum dikonfigurasi (env.LOCAL_DB tidak tersedia). Jalankan lewat server lokal: npm start');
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
