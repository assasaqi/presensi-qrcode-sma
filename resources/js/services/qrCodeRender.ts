import QRCode from 'qrcode';

export interface QrRenderOptions {
  size?: number;
  logoUrl?: string | null;
  darkColor?: string;
  lightColor?: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Render QR code ke canvas; gunakan errorCorrectionLevel 'H' + badge logo bila tersedia, fallback 'M'. */
export async function renderQrToCanvas(
  canvas: HTMLCanvasElement,
  value: string,
  opts: QrRenderOptions = {},
): Promise<void> {
  const size = opts.size ?? 240;
  const dark = opts.darkColor ?? '#00041c';
  const light = opts.lightColor ?? '#ffffff';
  const logoImg = opts.logoUrl ? await loadImage(opts.logoUrl) : null;

  await QRCode.toCanvas(canvas, value, {
    width: size,
    margin: 1,
    errorCorrectionLevel: logoImg ? 'H' : 'M',
    color: { dark, light },
  });

  if (!logoImg) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const badgeSize = Math.round(size * 0.24);
  const badgeX = Math.round((size - badgeSize) / 2);
  const badgeY = Math.round((size - badgeSize) / 2);
  const pad = Math.max(3, Math.round(badgeSize * 0.14));

  ctx.save();
  drawRoundedRectPath(ctx, badgeX, badgeY, badgeSize, badgeSize, Math.round(badgeSize * 0.18));
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#d1fae5';
  ctx.lineWidth = Math.max(1, Math.round(size * 0.008));
  ctx.stroke();

  const innerSize = badgeSize - pad * 2;
  const natW = logoImg.naturalWidth || logoImg.width || innerSize;
  const natH = logoImg.naturalHeight || logoImg.height || innerSize;
  const scale = Math.min(innerSize / natW, innerSize / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  ctx.drawImage(
    logoImg,
    badgeX + (badgeSize - drawW) / 2,
    badgeY + (badgeSize - drawH) / 2,
    drawW,
    drawH,
  );
  ctx.restore();
}

export async function renderQrToDataUrl(value: string, opts: QrRenderOptions = {}): Promise<string> {
  if (typeof document === 'undefined') {
    return QRCode.toDataURL(value, { width: opts.size ?? 240, margin: 1, errorCorrectionLevel: 'M' });
  }
  const size = opts.size ?? 240;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  await renderQrToCanvas(canvas, value, opts);
  return canvas.toDataURL('image/png');
}
