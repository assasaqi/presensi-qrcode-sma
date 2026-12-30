export interface MapelGroup {
  label: string;
  options: readonly string[];
}

export const MAPEL_GROUPS: readonly MapelGroup[] = [
  {
    label: 'Mata Pelajaran Wajib (SMA)',
    options: [
      'Pendidikan Agama dan Budi Pekerti',
      'Pendidikan Pancasila',
      'Bahasa Indonesia',
      'Matematika',
      'Bahasa Inggris',
      'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
      'Sejarah',
      'Seni Budaya',
      'Prakarya dan Kewirausahaan',
      'Informatika',
      'Muatan Lokal',
    ],
  },
  {
    label: 'Mata Pelajaran Pilihan & Peminatan (SMA)',
    options: [
      'Matematika Tingkat Lanjut',
      'Fisika',
      'Kimia',
      'Biologi',
      'Ekonomi',
      'Sosiologi',
      'Geografi',
      'Antropologi',
      'Bahasa Indonesia Tingkat Lanjut',
      'Bahasa Inggris Tingkat Lanjut',
      'Bahasa Arab',
      'Bahasa Jepang',
      'Koding dan Kecerdasan Artifisial',
    ],
  },
  {
    label: 'Layanan Bimbingan',
    options: ['Bimbingan dan Konseling (BK)'],
  },
];

export const MAPEL_OPTIONS: readonly string[] = MAPEL_GROUPS.flatMap((group) => group.options);

export const MAPEL_SET = new Set<string>(MAPEL_OPTIONS);

const MAPEL_ALIASES: Record<string, string> = {
  pai: 'Pendidikan Agama dan Budi Pekerti',
  pabp: 'Pendidikan Agama dan Budi Pekerti',
  pkn: 'Pendidikan Pancasila',
  ppkn: 'Pendidikan Pancasila',
  mtk: 'Matematika',
  pjok: 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)',
  pkwu: 'Prakarya dan Kewirausahaan',
  bk: 'Bimbingan dan Konseling (BK)',
};

export function resolveMapelFromTeacherPosition(position: string | null | undefined): string {
  const normalized = (position ?? '')
    .replace(/\s*\(\s*nonaktif\s*\)\s*$/i, '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^guru\s+/i, '')
    .trim()
    .toLowerCase();

  if (!normalized) return '';
  const direct = MAPEL_OPTIONS.find((mapel) => mapel.toLowerCase() === normalized);
  if (direct) return direct;
  return MAPEL_ALIASES[normalized] ?? '';
}

const MAPEL_ABBREVIATIONS: Record<string, string> = {
  'pendidikan agama dan budi pekerti': 'PABP',
  'pendidikan agama islam dan budi pekerti': 'PABP',
  'pendidikan pancasila': 'P. Pancasila',
  'pendidikan pancasila dan kewarganegaraan': 'PPKn',
  'pendidikan pancasila dan kewarganegaraan ppkn': 'PPKn',
  'bahasa indonesia': 'B. Indo',
  'bahasa indonesia tingkat lanjut': 'B. Indo Lanjut',
  'bahasa inggris': 'B. Ing',
  'bahasa inggris tingkat lanjut': 'B. Ing Lanjut',
  'bahasa dan sastra inggris': 'B. Ing Sastra',
  'bahasa arab': 'B. Arab',
  'bahasa dan sastra arab': 'B. Arab Sastra',
  'bahasa jepang': 'B. Jepang',
  matematika: 'MTK',
  'matematika wajib': 'MTK',
  'matematika tingkat lanjut': 'MTK Lanjut',
  'matematika peminatan': 'MTK Minat',
  'pendidikan jasmani olahraga dan kesehatan': 'PJOK',
  'pendidikan jasmani olahraga dan kesehatan pjok': 'PJOK',
  'prakarya dan kewirausahaan': 'PKWU',
  'seni budaya': 'SenBud',
  informatika: 'Informatika',
  'muatan lokal': 'Mulok',
  sejarah: 'Sejarah',
  'sejarah indonesia': 'Sej. Indo',
  'sejarah tingkat lanjut': 'Sej. Lanjut',
  'sejarah peminatan': 'Sej. Minat',
  fisika: 'Fisika',
  kimia: 'Kimia',
  biologi: 'Biologi',
  ekonomi: 'Ekonomi',
  sosiologi: 'Sosiologi',
  geografi: 'Geografi',
  antropologi: 'Antropologi',
  'ilmu pengetahuan alam': 'IPA',
  'ilmu pengetahuan alam ipa': 'IPA',
  'ilmu pengetahuan sosial': 'IPS',
  'ilmu pengetahuan sosial ips': 'IPS',
  'koding dan kecerdasan artifisial': 'Koding & KA',
  'bimbingan dan konseling': 'BK',
  'bimbingan dan konseling bk': 'BK',
};

function normalizeAbbrKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Singkatan ringkas mata pelajaran SMA untuk tampilan kartu & rekap tabel. */
export function abbreviateMapel(mapel: string | null | undefined): string {
  const raw = (mapel ?? '').trim();
  if (!raw) return '-';
  const mapped = MAPEL_ABBREVIATIONS[normalizeAbbrKey(raw)];
  if (mapped) return mapped;
  return raw;
}

/** Singkatan jabatan guru SMA agar tetap ringkas tanpa kehilangan makna. */
export function abbreviateTeacherPosition(position: string | null | undefined): string {
  const raw = (position ?? '').trim();
  if (!raw) return 'Guru';
  const isInactive = /\(\s*nonaktif\s*\)$/i.test(raw);
  const clean = raw.replace(/\s*\(\s*nonaktif\s*\)$/i, '').trim();

  let shortLabel = clean;
  if (/^guru\s+mata\s+pelajaran$/i.test(clean)) {
    shortLabel = 'Guru Mapel';
  } else if (/^guru\s+bimbingan\s+dan\s+konseling(?:\s*\(bk\))?$/i.test(clean)) {
    shortLabel = 'Guru BK';
  } else if (/^kepala\s+sekolah$/i.test(clean)) {
    shortLabel = 'Kepsek';
  } else if (/^wakil\s+kepala\s+sekolah$/i.test(clean)) {
    shortLabel = 'Wakasek';
  } else if (/^guru\s+/i.test(clean)) {
    const subjectPart = clean.replace(/^guru\s+/i, '').trim();
    const mapped = MAPEL_ABBREVIATIONS[normalizeAbbrKey(subjectPart)];
    shortLabel = mapped ? `Guru ${mapped}` : clean;
  }

  return isInactive ? `${shortLabel} (Nonaktif)` : shortLabel;
}
