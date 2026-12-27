import QRCode from 'qrcode';

export interface QrCardRenderInput {
  schoolName: string;
  title: string;
  name: string;
  subtitle: string;
  metaLabel: string;
  qrToken: string;
  filename: string;
  format?: 'jpeg' | 'png';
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

/**
 * Render kartu QR ke Canvas dan picu unduhan JPG/PNG langsung di browser
 * (pengganti PHP GD QrCardImageService di runtime Cloudflare Workers).
 */
export async function downloadQrCardImage(input: QrCardRenderInput): Promise<void> {
  const format = input.format === 'png' ? 'png' : 'jpeg';
  // Rasio KTP ID-1 portrait (53.98 x 85.60 mm)
  const width = 640;
  const height = 1015;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak didukung browser.');

  // Background kartu putih bersih
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Header Royal Deep Blue (#001b7f) selaras tema web app
  ctx.fillStyle = '#001b7f';
  ctx.fillRect(0, 0, width, 140);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(input.schoolName || 'PresensiQR', width / 2, 58);
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#9dd5fa';
  ctx.fillText(input.title, width / 2, 98);

  // Frame QR di tengah kartu
  const qrSize = 376;
  const qrX = (width - qrSize) / 2;
  const qrY = 204;
  ctx.strokeStyle = '#c2dff9';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, input.qrToken, {
    width: qrSize,
    margin: 1,
    color: { dark: '#00041c', light: '#ffffff' },
  });
  ctx.drawImage(qrCanvas, qrX, qrY);

  // Identitas
  ctx.fillStyle = '#00041c';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  const nameLines = wrapText(ctx, input.name, width - 80).slice(0, 2);
  let y = 668;
  for (const line of nameLines) {
    ctx.fillText(line, width / 2, y);
    y += 38;
  }

  ctx.fillStyle = '#001b7f';
  ctx.font = '500 20px system-ui, -apple-system, sans-serif';
  ctx.fillText(input.subtitle, width / 2, y + 14);

  ctx.fillStyle = '#334e8c';
  ctx.font = '18px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(input.metaLabel, width / 2, y + 52);

  // Footer
  ctx.fillStyle = '#6b84b8';
  ctx.font = '15px system-ui, -apple-system, sans-serif';
  ctx.fillText('Pindai kartu ini di perangkat PresensiQR', width / 2, height - 34);

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const dataUrl = canvas.toDataURL(mime, 0.95);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${input.filename}.${format === 'png' ? 'png' : 'jpg'}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
