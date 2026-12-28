export interface CompressImageOptions {
  maxDimension: number;
  mode: 'photo' | 'logo';
  quality?: number;
}

const SUPPORTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const SUPPORTED_EXT_RE = /\.(png|jpe?g|webp)$/i;

export function isSupportedImageFile(file: Pick<File, 'type' | 'name'>): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/svg+xml' || /\.svg$/i.test(file.name)) return false;
  if (mime && mime !== 'application/octet-stream') {
    return SUPPORTED_IMAGE_TYPES.has(mime);
  }
  return SUPPORTED_EXT_RE.test(file.name);
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (w <= maxDimension && h <= maxDimension) return { width: w, height: h };
  const ratio = Math.min(maxDimension / w, maxDimension / h);
  return {
    width: Math.max(1, Math.round(w * ratio)),
    height: Math.max(1, Math.round(h * ratio)),
  };
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Berkas gambar tidak dapat dibaca.'));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function replaceExtension(filename: string, ext: string): string {
  const clean = filename.trim() || 'image';
  const base = clean.replace(/\.[^.]+$/, '') || 'image';
  return `${base}.${ext}`;
}

/**
 * Kompres & ubah ukuran gambar langsung di browser sebelum diunggah.
 * - Foto profil (`photo`): WebP (fallback JPEG), sisi terpanjang maks 800 px.
 * - Logo kop surat (`logo`): PNG/JPEG (jsPDF-safe), sisi terpanjang maks 720 px.
 */
export async function compressImageFile(file: File, opts: CompressImageOptions): Promise<File> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Format gambar hanya mendukung PNG, JPG, atau WebP.');
  }

  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const target = computeScaledDimensions(srcW, srcH, opts.maxDimension);

    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    const quality = opts.quality ?? 0.84;
    const inputMime = (file.type || '').toLowerCase();

    if (opts.mode === 'logo') {
      const preferJpeg = inputMime === 'image/jpeg' || inputMime === 'image/jpg';
      if (preferJpeg) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(img, 0, 0, target.width, target.height);
        const blob = await canvasToBlob(canvas, 'image/jpeg', 0.88);
        if (blob) {
          return new File([blob], replaceExtension(file.name, 'jpg'), { type: 'image/jpeg' });
        }
      }
      ctx.drawImage(img, 0, 0, target.width, target.height);
      const pngBlob = await canvasToBlob(canvas, 'image/png');
      if (pngBlob) {
        return new File([pngBlob], replaceExtension(file.name, 'png'), { type: 'image/png' });
      }
      return file;
    }

    ctx.drawImage(img, 0, 0, target.width, target.height);
    const webpBlob = await canvasToBlob(canvas, 'image/webp', quality);
    if (webpBlob && webpBlob.type === 'image/webp') {
      return new File([webpBlob], replaceExtension(file.name, 'webp'), { type: 'image/webp' });
    }
    const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (jpegBlob) {
      return new File([jpegBlob], replaceExtension(file.name, 'jpg'), { type: 'image/jpeg' });
    }
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function compressEntityPhoto(file: File): Promise<File> {
  return compressImageFile(file, { maxDimension: 800, mode: 'photo', quality: 0.84 });
}

export function compressSchoolLogo(file: File): Promise<File> {
  return compressImageFile(file, { maxDimension: 720, mode: 'logo' });
}
