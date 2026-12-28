import { useEffect, useState } from 'react';
import { renderQrToDataUrl } from '../services/qrCodeRender';

export function QrCodeImage({
  value,
  size = 120,
  label,
  logoUrl,
}: {
  value: string;
  size?: number;
  label: string;
  logoUrl?: string | null;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    renderQrToDataUrl(value, { size: Math.max(size, 220), logoUrl })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value, size, logoUrl]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size, background: 'var(--bg-subtle)' }}
        aria-label={`Memuat QR ${label}`}
      />
    );
  }

  return <img src={dataUrl} alt={`QR Code ${label}`} width={size} height={size} />;
}
