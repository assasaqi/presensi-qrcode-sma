import { renderQrToCanvas } from './qrCodeRender';

export const KTP_DPI = 300;
export const KTP_CARD_WIDTH_PX = 638; // 53.98 mm @ 300 DPI
export const KTP_CARD_HEIGHT_PX = 1011; // 85.60 mm @ 300 DPI

export interface QrCardRenderInput {
  schoolName: string;
  title: string;
  name: string;
  subtitle?: string | null;
  metaLabel: string;
  photoUrl?: string | null;
  logoUrl?: string | null;
  qrToken: string;
  filename: string;
  format?: 'jpeg' | 'png';
}

/**
 * Menyematkan atau memperbarui metadata JFIF APP0 pada byte JPEG agar pembaca dokumen
 * membaca dimensi fisik kanvas sesuai DPI target (default 300 DPI = ukuran KTP ID-1).
 */
export function patchJpegDpi(bytes: Uint8Array, dpi = KTP_DPI): Uint8Array {
  const safeDpi = Math.max(72, Math.min(2400, Math.round(dpi)));
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return new Uint8Array(bytes);
  }

  const hi = (safeDpi >> 8) & 0xff;
  const lo = safeDpi & 0xff;

  // Telusuri marker setelah SOI (0xFFD8) sebelum SOS (0xFFDA) untuk mencari segmen JFIF APP0
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }

    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;

    if (
      marker === 0xe0 &&
      segLen >= 16 &&
      bytes[offset + 4] === 0x4a && // 'J'
      bytes[offset + 5] === 0x46 && // 'F'
      bytes[offset + 6] === 0x49 && // 'I'
      bytes[offset + 7] === 0x46 && // 'F'
      bytes[offset + 8] === 0x00
    ) {
      const out = new Uint8Array(bytes);
      out[offset + 11] = 1; // units = 1 (dots per inch)
      out[offset + 12] = hi;
      out[offset + 13] = lo;
      out[offset + 14] = hi;
      out[offset + 15] = lo;
      return out;
    }

    offset += 2 + segLen;
  }

  // Jika belum ada segmen JFIF APP0 (mis. JPEG hanya memiliki EXIF/DQT), sisipkan APP0 tepat setelah SOI
  const app0 = new Uint8Array([
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x01, // units = 1 (DPI)
    hi,
    lo,
    hi,
    lo,
    0x00,
    0x00,
  ]);
  const out = new Uint8Array(bytes.length + app0.length);
  out.set(bytes.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(bytes.subarray(2), 2 + app0.length);
  return out;
}

/**
 * Mengekspor canvas menjadi Blob JPEG dengan metadata resolusi 300 DPI (standar fisik KTP).
 */
export async function canvasToBlobWithKtpDpi(
  canvas: HTMLCanvasElement,
  quality = 0.95,
  dpi = KTP_DPI,
): Promise<Blob> {
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
            return;
          }
          reject(new Error('Gagal menghasilkan berkas JPEG kartu QR.'));
        },
        'image/jpeg',
        quality,
      );
      return;
    }

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] ?? '';
    const binary = atob(base64);
    const arr = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) arr[i] = binary.charCodeAt(i);
    resolve(new Blob([arr], { type: 'image/jpeg' }));
  });

  const buffer = await rawBlob.arrayBuffer();
  const patched = patchJpegDpi(new Uint8Array(buffer), dpi);
  const copy = new Uint8Array(patched.byteLength);
  copy.set(patched);
  return new Blob([copy.buffer], { type: 'image/jpeg' });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const test = `${line} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

function loadPhotoImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function fitBannerGradient(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#0b5d3b');
  grad.addColorStop(0.55, '#15803d');
  grad.addColorStop(1, '#1ea355');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
}

function drawScaledCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  maxWidth: number,
  basePx: number,
  minPx: number,
  weight = 'bold',
  color = '#ffffff',
): void {
  let size = basePx;
  ctx.font = `${weight} ${size}px system-ui, -apple-system, sans-serif`;
  while (size > minPx && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = `${weight} ${size}px system-ui, -apple-system, sans-serif`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, y, maxWidth);
}

function drawCardFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#bbf7d0';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
}

/**
 * Render kartu QR 2 sisi KTP vertikal (Depan & Belakang berdampingan, masing-masing 53.98 x 85.60 mm @ 300 DPI = 638 x 1011 px)
 * ke Canvas dan picu unduhan JPG (300 DPI JFIF APP0) / PNG langsung di browser.
 */
export async function downloadQrCardImage(input: QrCardRenderInput): Promise<void> {
  const format = input.format === 'png' ? 'png' : 'jpeg';
  // Ukuran presisi KTP ID-1 portrait @ 300 DPI (53.98 x 85.60 mm = 638 x 1011 px per sisi)
  const cardW = KTP_CARD_WIDTH_PX;
  const cardH = KTP_CARD_HEIGHT_PX;
  const gap = 24;
  const outerPad = 0;
  const totalW = outerPad * 2 + cardW * 2 + gap;
  const totalH = outerPad * 2 + cardH;

  const canvas = document.createElement('canvas');
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak didukung browser.');

  // Latar kanvas lembut (celah pemisah depan & belakang)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, totalW, totalH);

  const frontX = outerPad;
  const backX = outerPad + cardW + gap;
  const cardY = outerPad;
  const bannerH = 136;

  // ==================== SISI DEPAN ====================
  drawCardFrame(ctx, frontX, cardY, cardW, cardH);
  fitBannerGradient(ctx, frontX, cardY, cardW, bannerH);
  drawScaledCenteredText(
    ctx,
    input.schoolName || 'PresensiQR',
    frontX + cardW / 2,
    cardY + 78,
    cardW - 56,
    26,
    18,
    '700',
    '#ffffff',
  );

  // Foto 3x4 besar terpusat
  const photoW = 282;
  const photoH = 376; // 3:4 exact
  const photoX = frontX + (cardW - photoW) / 2;
  const photoY = cardY + 188;
  ctx.fillStyle = '#f0fdf4';
  ctx.fillRect(photoX, photoY, photoW, photoH);

  const photoImg = input.photoUrl ? await loadPhotoImage(input.photoUrl) : null;
  if (photoImg) {
    const iw = photoImg.naturalWidth || photoImg.width;
    const ih = photoImg.naturalHeight || photoImg.height;
    const scale = Math.max(photoW / iw, photoH / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(photoX, photoY, photoW, photoH);
    ctx.clip();
    ctx.drawImage(photoImg, photoX + (photoW - dw) / 2, photoY + (photoH - dh) / 2, dw, dh);
    ctx.restore();
  } else {
    const initials = input.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'QR';
    ctx.fillStyle = '#15803d';
    ctx.font = '700 84px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(initials, photoX + photoW / 2, photoY + photoH / 2 + 28);
  }
  ctx.strokeStyle = '#86efac';
  ctx.lineWidth = 3;
  ctx.strokeRect(photoX, photoY, photoW, photoH);

  // Identitas sisi depan
  const infoMaxW = cardW - 76;
  const cleanSub = (input.subtitle ?? '').trim();
  const isLongName = input.name.trim().length > 24;
  const isVeryLongName = input.name.trim().length > 34;
  const nameFontPx = isVeryLongName ? 22 : isLongName ? 25 : 30;
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${nameFontPx}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  const nameLines = wrapText(ctx, input.name, infoMaxW).slice(0, 3);
  let ty = photoY + photoH + 74;
  for (const line of nameLines) {
    ctx.fillText(line, frontX + cardW / 2, ty);
    ty += Math.round(nameFontPx * 1.28);
  }

  if (cleanSub) {
    const subPx = cleanSub.length > 26 ? 18 : 21;
    drawScaledCenteredText(
      ctx,
      cleanSub,
      frontX + cardW / 2,
      ty + 14,
      infoMaxW,
      subPx,
      15,
      '600',
      '#15803d',
    );
    ty += Math.round(subPx * 1.45);
  }

  ctx.fillStyle = '#475569';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(input.metaLabel, frontX + cardW / 2, ty + 18, infoMaxW);

  // ==================== SISI BELAKANG ====================
  drawCardFrame(ctx, backX, cardY, cardW, cardH);
  fitBannerGradient(ctx, backX, cardY, cardW, bannerH);
  drawScaledCenteredText(
    ctx,
    input.title,
    backX + cardW / 2,
    cardY + 78,
    cardW - 56,
    25,
    18,
    '700',
    '#ffffff',
  );

  const qrSize = 376;
  const qrX = backX + (cardW - qrSize) / 2;
  const qrY = cardY + 194;
  ctx.strokeStyle = '#bbf7d0';
  ctx.lineWidth = 3;
  ctx.strokeRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);

  const qrCanvas = document.createElement('canvas');
  qrCanvas.width = qrSize;
  qrCanvas.height = qrSize;
  await renderQrToCanvas(qrCanvas, input.qrToken, {
    size: qrSize,
    logoUrl: input.logoUrl,
    darkColor: '#00041c',
    lightColor: '#ffffff',
  });
  ctx.drawImage(qrCanvas, qrX, qrY);

  const backNamePx = isVeryLongName ? 21 : isLongName ? 24 : 28;
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${backNamePx}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  const backLines = wrapText(ctx, input.name, infoMaxW).slice(0, 2);
  let by = qrY + qrSize + 84;
  for (const line of backLines) {
    ctx.fillText(line, backX + cardW / 2, by);
    by += Math.round(backNamePx * 1.28);
  }

  ctx.fillStyle = '#475569';
  ctx.font = '600 19px system-ui, -apple-system, sans-serif';
  ctx.fillText(input.metaLabel, backX + cardW / 2, by + 12, infoMaxW);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('Pindai kartu ini di perangkat PresensiQR', backX + cardW / 2, cardY + cardH - 36);

  const link = document.createElement('a');
  if (format === 'png') {
    link.href = canvas.toDataURL('image/png');
    link.download = `${input.filename}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  const blob = await canvasToBlobWithKtpDpi(canvas, 0.95, KTP_DPI);
  const blobUrl = URL.createObjectURL(blob);
  link.href = blobUrl;
  link.download = `${input.filename}.jpg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}
