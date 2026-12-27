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
