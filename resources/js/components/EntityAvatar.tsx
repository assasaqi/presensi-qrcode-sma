import { useEffect, useState } from 'react';
import { AttendanceRecord, Classroom, Student, Teacher } from '../types/attendance';

export function getEntityInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

interface EntityAvatarProps {
  photoUrl?: string | null;
  name: string;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Menampilkan foto profil guru/siswa atau fallback inisial bila foto tidak tersedia/gagal dimuat.
 */
export function EntityAvatar({ photoUrl, name, size = 'md', className }: EntityAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedUrl(null);
  }, [photoUrl]);

  const normalizedUrl = photoUrl?.trim() || null;
  const showImage = Boolean(normalizedUrl && failedUrl !== normalizedUrl);
  const sizeClass = size === 'sm' ? 'is-sm' : undefined;

  if (showImage && normalizedUrl) {
    return (
      <img
        src={normalizedUrl}
        alt={`Foto ${name}`}
        className={['entity-photo-thumb', sizeClass, className].filter(Boolean).join(' ')}
        loading="lazy"
        onError={() => setFailedUrl(normalizedUrl)}
      />
    );
  }

  return (
    <span
      className={['entity-photo-empty', sizeClass, className].filter(Boolean).join(' ')}
      aria-hidden="true"
    >
      {getEntityInitials(name)}
    </span>
  );
}

export interface ResolvedRecordDisplay {
  name: string;
  photoUrl: string | null;
  roleLabel: 'Guru' | 'Siswa';
  groupLabel: string;
  className: string | null;
  mobileSubLabel: string;
}

/**
 * Menyatukan data tampilan baris tabel & kartu mobile untuk catatan presensi guru/siswa.
 */
export function resolveRecordDisplay(
  rec: AttendanceRecord,
  teacherMap: Map<number, Teacher>,
  studentMap: Map<number, Student>,
  classMap: Map<number, Classroom>,
): ResolvedRecordDisplay {
  if (rec.attendableType === 'teacher') {
    const teacher = teacherMap.get(rec.attendableId);
    const position = teacher?.position || '-';
    return {
      name: teacher?.name ?? `#${rec.attendableId}`,
      photoUrl: teacher?.photoUrl ?? null,
      roleLabel: 'Guru',
      groupLabel: position,
      className: null,
      mobileSubLabel: teacher?.position || 'Guru',
    };
  }

  const student = studentMap.get(rec.attendableId);
  const className = student ? classMap.get(student.classId)?.name ?? '-' : '-';
  return {
    name: student?.name ?? `#${rec.attendableId}`,
    photoUrl: student?.photoUrl ?? null,
    roleLabel: 'Siswa',
    groupLabel: className,
    className,
    mobileSubLabel: `Siswa \u00b7 ${className}`,
  };
}
