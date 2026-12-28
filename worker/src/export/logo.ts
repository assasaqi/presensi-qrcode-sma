import type { Ctx } from '../context';
import {
  decryptCredentialSecret,
  encryptCredentialSecret,
  fromUtf8,
  resolveCredentialEncryptionKey,
  toBase64,
  utf8,
} from '../crypto';
import type { SchoolSettingRow } from '../types';
import { failure } from '../validate';
import type { ExportLogo } from './types';

export const LOGO_BUCKET = 'school-logos';
const CREDENTIALS_PREFIX = 'credentials';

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

export function isExternalHttpUrl(value: string | null | undefined): boolean {
  return Boolean(value && /^https:\/\//i.test(value.trim()));
}

function sniffImageFormat(bytes: Uint8Array): { ext: string; contentType: string } | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

/** Validasi berkas gambar unggahan (ukuran, MIME, dan magic bytes). */
export async function validateUploadedImage(
  file: File,
  opts: { maxBytes?: number; allowWebp?: boolean; field?: string } = {},
): Promise<{ bytes: Uint8Array; ext: string; contentType: string }> {
  const field = opts.field ?? 'photo';
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const allowWebp = opts.allowWebp !== false;

  if (file.size <= 0) failure({ [field]: 'Berkas gambar kosong.' });
  if (file.size > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    failure({ [field]: `Ukuran gambar maksimal ${maxMb} MB.` });
  }

  const mime = (file.type || '').toLowerCase();
  const extFromName = (file.name.split('.').pop() ?? '').toLowerCase();
  const allowedExt = allowWebp ? ['png', 'jpg', 'jpeg', 'webp'] : ['png', 'jpg', 'jpeg'];

  if (mime === 'image/svg+xml' || extFromName === 'svg') {
    failure({ [field]: 'Format SVG tidak didukung. Gunakan PNG, JPG, atau WebP.' });
  }
  if (mime && mime !== 'application/octet-stream' && !mime.startsWith('image/')) {
    failure({ [field]: 'Berkas harus berupa gambar yang valid.' });
  }
  if (extFromName && !allowedExt.includes(extFromName)) {
    failure({
      [field]: allowWebp
        ? 'Format gambar hanya mendukung PNG, JPG, atau WebP.'
        : 'Format gambar hanya mendukung PNG atau JPG.',
    });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = sniffImageFormat(bytes);
  if (!detected || (!allowWebp && detected.ext === 'webp')) {
    failure({
      [field]: allowWebp
        ? 'Isi berkas bukan gambar PNG, JPG, atau WebP yang valid.'
        : 'Isi berkas bukan gambar PNG atau JPG yang valid.',
    });
  }

  return { bytes, ext: detected.ext, contentType: detected.contentType };
}

/** Unggah media atau file privat ke Supabase Storage / storage lokal. */
export async function uploadStoredMedia(
  ctx: Ctx,
  path: string,
  bytes: Uint8Array,
  contentType: string,
  upsert = false,
): Promise<void> {
  const { error } = await ctx.db.storage.from(LOGO_BUCKET).upload(path, bytes, {
    contentType,
    upsert,
  });
  if (error) throw new Error(error.message);
}

/** Unduh media dari Supabase Storage / storage lokal. */
export async function downloadStoredMedia(
  ctx: Ctx,
  path: string,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!path || isExternalHttpUrl(path)) return null;
  const { data, error } = await ctx.db.storage.from(LOGO_BUCKET).download(path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  return { bytes, mime: logoMimeType(path, data.type) };
}

/** Hapus file lama dari storage privat (best effort, abaikan URL eksternal). */
export async function removeStoredMedia(ctx: Ctx, path: string | null | undefined): Promise<void> {
  if (!path || isExternalHttpUrl(path)) return;
  try {
    await ctx.db.storage.from(LOGO_BUCKET).remove([path]);
  } catch {
    // abaikan kegagalan penghapusan berkas lama
  }
}

/** Unduh berkas logo dari Supabase Storage (bucket privat). */
export async function downloadLogo(ctx: Ctx, path: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  return downloadStoredMedia(ctx, path);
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

export async function resolveEntityPhotoDataUri(
  ctx: Ctx,
  photoPath: string | null | undefined,
): Promise<ExportLogo | null> {
  const cleaned = (photoPath ?? '').trim();
  if (!cleaned) return null;

  let bytes: Uint8Array | null = null;
  if (isExternalHttpUrl(cleaned)) {
    try {
      const res = await fetch(cleaned, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return null;
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch {
      return null;
    }
  } else {
    const media = await downloadStoredMedia(ctx, cleaned);
    if (!media) return null;
    bytes = media.bytes;
  }

  const detected = sniffImageFormat(bytes);
  if (!detected || (detected.ext !== 'png' && detected.ext !== 'jpg')) {
    return null;
  }
  return {
    dataUrl: `data:${detected.contentType};base64,${toBase64(bytes)}`,
    format: detected.ext === 'png' ? 'PNG' : 'JPEG',
  };
}

export function teacherCredentialPath(teacherId: number): string {
  return `${CREDENTIALS_PREFIX}/teacher-${teacherId}.json`;
}

export async function saveTeacherEncryptedPassword(
  ctx: Ctx,
  teacherId: number,
  plaintextPassword: string,
): Promise<void> {
  const secret = resolveCredentialEncryptionKey(ctx.env);
  const encrypted = await encryptCredentialSecret(plaintextPassword, secret);
  const body = JSON.stringify({
    teacherId,
    encrypted,
    updatedAt: new Date().toISOString(),
  });
  await uploadStoredMedia(ctx, teacherCredentialPath(teacherId), utf8(body), 'application/json', true);
}

export async function readTeacherDecryptedPassword(ctx: Ctx, teacherId: number): Promise<string | null> {
  const media = await downloadStoredMedia(ctx, teacherCredentialPath(teacherId));
  if (!media) return null;
  try {
    const parsed = JSON.parse(fromUtf8(media.bytes)) as { encrypted?: unknown };
    if (typeof parsed.encrypted !== 'string' || !parsed.encrypted) return null;
    return await decryptCredentialSecret(parsed.encrypted, resolveCredentialEncryptionKey(ctx.env));
  } catch {
    return null;
  }
}

export async function listTeacherCredentialIds(ctx: Ctx): Promise<number[]> {
  try {
    const { data, error } = await ctx.db.storage.from(LOGO_BUCKET).list(CREDENTIALS_PREFIX, { limit: 1000 });
    if (error || !Array.isArray(data)) return [];
    const ids: number[] = [];
    for (const item of data as { name?: string }[]) {
      const m = /^teacher-(\d+)\.json$/.exec(item.name ?? '');
      if (m) ids.push(Number(m[1]));
    }
    return ids;
  } catch {
    return [];
  }
}

export async function removeTeacherCredential(ctx: Ctx, teacherId: number): Promise<void> {
  await removeStoredMedia(ctx, teacherCredentialPath(teacherId));
}
