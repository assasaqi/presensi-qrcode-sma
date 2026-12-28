import { DownloadSimple } from '@phosphor-icons/react';
import { QrCodeImage } from '../components/QrCodeImage';
import { TopbarPageActions } from '../components/TopbarPageActions';
import { Head, usePage } from '../lib/navigation';
import { downloadQrCardImage } from '../services/qrCardCanvas';
import { SharedPageProps, Teacher } from '../types/attendance';

interface GuruCardPageProps extends SharedPageProps {
  teacher: Teacher;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'QR';
  return parts.slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
}

function compactLevel(text: string, threshold1: number, threshold2: number): string {
  const len = text.trim().length;
  if (len > threshold2) return ' is-compact-xl';
  if (len > threshold1) return ' is-compact';
  return '';
}

export default function GuruCardPage() {
  const { props } = usePage<GuruCardPageProps>();
  const { teacher, schoolSetting } = props;
  const pegLabel = teacher.nip
    ? `PegID ${teacher.nip}`
    : teacher.nuptk
      ? `NUPTK ${teacher.nuptk}`
      : 'Guru Aktif';

  const handleDownloadJpg = () => {
    void downloadQrCardImage({
      schoolName: schoolSetting?.name ?? 'PresensiQR',
      title: 'KARTU GURU',
      name: teacher.name,
      subtitle: teacher.position,
      metaLabel: pegLabel,
      photoUrl: teacher.photoUrl,
      logoUrl: schoolSetting?.logoUrl,
      qrToken: teacher.qrToken,
      filename: `kartu-qr-${teacher.id}`,
      format: 'jpeg',
    });
  };

  const nameCompact = compactLevel(teacher.name, 22, 32);
  const subCompact = compactLevel(teacher.position, 24, 34);

  return (
    <>
      <Head title="Kartu QR Saya" />

      <div className="report-page guru-card-page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Kartu QR Saya</h1>
            <p className="page-subtitle">Unduh atau pindai kartu QR pribadi Anda di perangkat pemindai</p>
          </div>
          <TopbarPageActions ariaLabel="Aksi kartu QR saya">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleDownloadJpg}
              aria-label="Unduh kartu QR format JPG"
              title="Unduh kartu QR format JPG"
            >
              <DownloadSimple size={16} aria-hidden="true" />
              <span>Unduh JPG</span>
            </button>
          </TopbarPageActions>
        </div>

        <section className="panel-table" aria-label="Kartu QR Saya">
          <div className="panel-table-card-body guru-card-preview">
            <div className="qr-card-pair">
              <article className="qr-id-card qr-id-card-front" aria-label="Sisi depan kartu QR">
                <div className="qr-id-card-banner">
                  <span>{schoolSetting?.name ?? 'PresensiQR'}</span>
                </div>
                <div className="qr-id-card-body qr-id-card-front-body">
                  <div className="qr-id-card-photo">
                    {teacher.photoUrl ? (
                      <img src={teacher.photoUrl} alt={`Foto ${teacher.name}`} />
                    ) : (
                      <span className="qr-id-card-photo-fallback" aria-hidden="true">
                        {initialsOf(teacher.name)}
                      </span>
                    )}
                  </div>
                  <div className="qr-id-card-meta">
                    <div className={`qr-id-card-name${nameCompact}`}>{teacher.name}</div>
                    <div className={`qr-id-card-sub${subCompact}`}>{teacher.position}</div>
                    <div className="qr-id-card-id mono">{pegLabel}</div>
                  </div>
                </div>
              </article>

              <article className="qr-id-card qr-id-card-back" aria-label="Sisi belakang kartu QR">
                <div className="qr-id-card-banner">
                  <span>KARTU GURU</span>
                </div>
                <div className="qr-id-card-body">
                  <div className="qr-id-card-qr">
                    <QrCodeImage
                      value={teacher.qrToken}
                      size={128}
                      label={`QR ${teacher.name}`}
                      logoUrl={schoolSetting?.logoUrl}
                    />
                  </div>
                  <div className="qr-id-card-meta">
                    <div className={`qr-id-card-name${nameCompact}`}>{teacher.name}</div>
                    <div className="qr-id-card-id mono">{pegLabel}</div>
                  </div>
                </div>
                <div className="qr-id-card-foot">Pindai kartu ini di perangkat PresensiQR</div>
              </article>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
