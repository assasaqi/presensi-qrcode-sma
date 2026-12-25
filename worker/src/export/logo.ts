import type { Ctx } from '../context';
import { toBase64 } from '../crypto';
import type { SchoolSettingRow } from '../types';
import type { ExportLogo } from './types';

export const LOGO_BUCKET = 'school-logos';

function mimeFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

export function logoMimeType(path: string, blobType?: string | null): string {
  if (blobType && blobType !== 'application/octet-stream') return blobType;
  return mimeFromPath(path);
}

/** Unduh berkas logo dari Supabase Storage (bucket privat). */
export async function downloadLogo(ctx: Ctx, path: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const { data, error } = await ctx.db.storage.from(LOGO_BUCKET).download(path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  return { bytes, mime: logoMimeType(path, data.type) };
}

/** Data URI logo untuk kop PDF (hanya PNG/JPEG yang didukung jsPDF). */
export async function resolveLogoDataUri(
  ctx: Ctx,
  setting: SchoolSettingRow | null | undefined,
): Promise<ExportLogo | null> {
  if (!setting?.logo_path) return null;
  const file = await downloadLogo(ctx, setting.logo_path);
  if (!file) return null;
  const isPng = file.mime === 'image/png';
  const isJpeg = file.mime === 'image/jpeg' || file.mime === 'image/jpg';
  if (!isPng && !isJpeg) return null;
  return {
    dataUrl: `data:${isJpeg ? 'image/jpeg' : 'image/png'};base64,${toBase64(file.bytes)}`,
    format: isPng ? 'PNG' : 'JPEG',
  };
}
