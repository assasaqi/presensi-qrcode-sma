import type { AttendanceRuleRow, TeachingScheduleRow } from '../types';
import { timeToMinutes } from '../validate';

export interface GeneratorTeacher {
  id: number;
  name: string;
  position: string;
  isActive: boolean;
}

export interface GeneratorSubject {
  id?: number;
  curriculum: string;
  name: string;
  groupName: string;
  major: string;
  jjm: number;
}

export interface GeneratedScheduleEntry {
  teacher_id: number;
  day_of_week: number;
  mapel: string;
  kelas: string;
  jam_ke: string;
  keterangan: string;
  slots: number[];
}

export interface GenerateScheduleInput {
  curriculum: string;
  mode: 'replace' | 'fill_empty';
  teachers: GeneratorTeacher[];
  classes: string[];
  subjects: GeneratorSubject[];
  operationalDays: number[];
  attendanceRules: Pick<AttendanceRuleRow, 'target_type' | 'day_of_week' | 'check_in_time' | 'check_out_start_time'>[];
  existingSchedules: TeachingScheduleRow[];
}

export interface GenerateScheduleResult {
  entries: GeneratedScheduleEntry[];
  assignedHours: number;
  skippedSubjects: { mapel: string; reason: string }[];
  unfulfilledDetails: { kelas: string; mapel: string; missingHours: number }[];
}

const DEFAULT_DAILY_SLOTS = 8;
const MAX_DAILY_SLOTS = 12;
const MINUTES_PER_SLOT = 45;

const SUBJECT_SYNONYMS: Record<string, string> = {
  pkn: 'pendidikan pancasila',
  ppkn: 'pendidikan pancasila',
  'pendidikan pancasila': 'pendidikan pancasila',
  'pendidikan pancasila dan kewarganegaraan': 'pendidikan pancasila',
  'pendidikan pancasila dan kewarganegaraan ppkn': 'pendidikan pancasila',
  bindo: 'bahasa indonesia',
  'b indonesia': 'bahasa indonesia',
  'bahasa indonesia': 'bahasa indonesia',
  'bahasa indonesia tingkat lanjut': 'bahasa indonesia tingkat lanjut',
  bing: 'bahasa inggris',
  'b inggris': 'bahasa inggris',
  'bahasa inggris': 'bahasa inggris',
  'bahasa inggris tingkat lanjut': 'bahasa inggris tingkat lanjut',
  'bahasa dan sastra inggris': 'bahasa inggris tingkat lanjut',
  barab: 'bahasa arab',
  'b arab': 'bahasa arab',
  'bahasa arab': 'bahasa arab',
  'bahasa dan sastra arab': 'bahasa arab',
  bjepang: 'bahasa jepang',
  'b jepang': 'bahasa jepang',
  'bahasa jepang': 'bahasa jepang',
  mtk: 'matematika',
  matematika: 'matematika',
  'matematika wajib': 'matematika',
  'matematika tingkat lanjut': 'matematika tingkat lanjut',
  'matematika peminatan': 'matematika tingkat lanjut',
  fisika: 'fisika',
  kimia: 'kimia',
  biologi: 'biologi',
  ekonomi: 'ekonomi',
  sosiologi: 'sosiologi',
  geografi: 'geografi',
  antropologi: 'antropologi',
  sejarah: 'sejarah',
  'sejarah indonesia': 'sejarah',
  'sejarah wajib': 'sejarah',
  'sejarah peminatan': 'sejarah tingkat lanjut',
  'sejarah tingkat lanjut': 'sejarah tingkat lanjut',
  ipa: 'ipa',
  'ipa terpadu': 'ipa',
  'ilmu pengetahuan alam': 'ipa',
  'ilmu pengetahuan alam ipa': 'ipa',
  ips: 'ips',
  'ips terpadu': 'ips',
  'ilmu pengetahuan sosial': 'ips',
  'ilmu pengetahuan sosial ips': 'ips',
  pjok: 'pjok',
  penjas: 'pjok',
  penjasorkes: 'pjok',
  'pendidikan jasmani olahraga dan kesehatan': 'pjok',
  'pendidikan jasmani olahraga dan kesehatan pjok': 'pjok',
  tik: 'informatika',
  informatika: 'informatika',
  senbud: 'seni budaya',
  sbk: 'seni budaya',
  'seni budaya': 'seni budaya',
  pkwu: 'prakarya dan kewirausahaan',
  prakarya: 'prakarya dan kewirausahaan',
  'prakarya dan kewirausahaan': 'prakarya dan kewirausahaan',
  koding: 'koding dan kecerdasan artifisial',
  'koding ka': 'koding dan kecerdasan artifisial',
  'koding dan ka': 'koding dan kecerdasan artifisial',
  'koding dan kecerdasan artifisial': 'koding dan kecerdasan artifisial',
  mulok: 'muatan lokal',
  'muatan lokal': 'muatan lokal',
  bk: 'bk',
  'bimbingan konseling': 'bk',
  'bimbingan dan konseling': 'bk',
  'bimbingan dan konseling bk': 'bk',
  pai: 'pendidikan agama dan budi pekerti',
  pabp: 'pendidikan agama dan budi pekerti',
  'pendidikan agama': 'pendidikan agama dan budi pekerti',
  'pendidikan agama islam': 'pendidikan agama dan budi pekerti',
  'pendidikan agama dan budi pekerti': 'pendidikan agama dan budi pekerti',
};

function cleanToken(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
    .replace(/\s*\(\s*nonaktif\s*\)\s*$/iu, '')
    .replace(/[&/.,()'\u2019-]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function normalizeSubjectKey(raw: string | null | undefined): string {
  const cleaned = cleanToken(String(raw ?? ''));
  if (!cleaned) return '';
  return SUBJECT_SYNONYMS[cleaned] ?? cleaned;
}

export function extractTeacherSubjectKeys(position: string | null | undefined): string[] {
  const raw = String(position ?? '')
    .replace(/\s*\(\s*nonaktif\s*\)\s*$/iu, '')
    .trim();
  if (!raw) return [];

  const keys = new Set<string>();
  const stripped = raw
    .replace(/^guru\s+(?:mata\s+pelajaran|mapel)?\s*/iu, '')
    .trim();

  const fullKey = normalizeSubjectKey(stripped);
  if (fullKey) keys.add(fullKey);

  // Also check individual comma/slash/semicolon segments (e.g. "Guru Matematika, IPA")
  for (const segment of stripped.split(/[;/]|,(?!\s*(?:Olahraga|dan))/iu)) {
    const segKey = normalizeSubjectKey(segment.replace(/^guru\s+/iu, ''));
    if (segKey) keys.add(segKey);
  }

  return Array.from(keys);
}

export function teacherMatchesSubject(position: string | null | undefined, subjectName: string): boolean {
  const targetKey = normalizeSubjectKey(subjectName);
  if (!targetKey) return false;
  const teacherKeys = extractTeacherSubjectKeys(position);
  if (teacherKeys.includes(targetKey)) return true;

  const cleanedPos = cleanToken(position ?? '');
  if (!cleanedPos) return false;
  for (const [alias, canonical] of Object.entries(SUBJECT_SYNONYMS)) {
    if (canonical !== targetKey) continue;
    if (alias.length <= 2) {
      if (new RegExp(`(?:^|\\s)${alias}(?:$|\\s)`, 'u').test(cleanedPos)) return true;
    } else if (cleanedPos.includes(alias)) {
      return true;
    }
  }
  return false;
}

function parseSlotsRaw(raw: string | null | undefined): number[] {
  const out = new Set<number>();
  const re = /Jam\s*ke-?\s*(\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(raw ?? ''))) !== null) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 1 && n <= MAX_DAILY_SLOTS) out.add(n);
  }
  return Array.from(out).sort((a, b) => a - b);
}

function normalizeClassKey(raw: string | null | undefined): string {
  return String(raw ?? '').trim().replace(/\s+/gu, ' ').toLowerCase();
}

function formatSlotsList(slots: number[]): string {
  return Array.from(new Set(slots))
    .sort((a, b) => a - b)
    .map((s) => `Jam ke-${s}`)
    .join(', ');
}

function resolveDayRule(
  rules: Pick<AttendanceRuleRow, 'target_type' | 'day_of_week' | 'check_in_time' | 'check_out_start_time'>[],
  dayOfWeek: number,
) {
  for (const target of ['student', 'teacher'] as const) {
    const scoped = rules.filter((r) => r.target_type === target);
    if (scoped.length === 0) continue;
    const specific = scoped.find((r) => Number(r.day_of_week) === dayOfWeek);
    if (specific) return specific;
    const fallback = scoped.find((r) => r.day_of_week === null || r.day_of_week === undefined);
    if (fallback) return fallback;
    return scoped[0];
  }
  return null;
}

/** Hitung jumlah slot jam pelajaran per hari dari check_in_time – check_out_start_time. */
export function resolveOperationalSlotCount(
  rules: Pick<AttendanceRuleRow, 'target_type' | 'day_of_week' | 'check_in_time' | 'check_out_start_time'>[],
  operationalDays: number[],
): Record<number, number> {
  const days = operationalDays.length > 0 ? operationalDays : [1, 2, 3, 4, 5];
  const result: Record<number, number> = {};
  for (const day of days) {
    const rule = resolveDayRule(rules, day);
    if (!rule) {
      result[day] = DEFAULT_DAILY_SLOTS;
      continue;
    }
    const startMin = timeToMinutes(rule.check_in_time);
    const endMin = timeToMinutes(rule.check_out_start_time);
    const span = endMin - startMin;
    if (!Number.isFinite(span) || span <= 0) {
      result[day] = DEFAULT_DAILY_SLOTS;
      continue;
    }
    result[day] = Math.max(1, Math.min(MAX_DAILY_SLOTS, Math.floor(span / MINUTES_PER_SLOT) || 1));
  }
  return result;
}

function classMatchesMajor(className: string, major: string): boolean {
  const cleanMajor = major.trim().toLowerCase();
  if (!cleanMajor || cleanMajor === 'semua' || cleanMajor === 'umum') return true;
  return className.toLowerCase().includes(cleanMajor);
}

function splitHoursIntoChunks(hours: number): number[] {
  const chunks: number[] = [];
  let remaining = hours;
  while (remaining >= 2) {
    chunks.push(2);
    remaining -= 2;
  }
  if (remaining === 1) chunks.push(1);
  return chunks;
}

export function generateTeachingSchedules(input: GenerateScheduleInput): GenerateScheduleResult {
  const days = Array.from(
    new Set((input.operationalDays.length > 0 ? input.operationalDays : [1, 2, 3, 4, 5]).filter((d) => d >= 1 && d <= 7)),
  ).sort((a, b) => a - b);
  const slotLimits = resolveOperationalSlotCount(input.attendanceRules, days);

  const activeTeachers = input.teachers.filter((t) => t.isActive);
  const classes = Array.from(new Set(input.classes.map((c) => c.trim()).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true }),
  );
  const curriculumSubjects = input.subjects.filter(
    (s) => s.curriculum.trim().toLowerCase() === input.curriculum.trim().toLowerCase() && s.jjm > 0,
  );

  // State tracking: occupiedTeacher[teacherId][day] = Set<slot>
  const occupiedTeacher = new Map<number, Map<number, Set<number>>>();
  // State tracking: occupiedClass[classKey][day] = Set<slot>
  const occupiedClass = new Map<string, Map<number, Set<number>>>();
  // Teacher total assigned hours for load balancing
  const teacherHours = new Map<number, number>();
  // Existing hours per (classKey, subjectKey) & preferred teacher in fill_empty mode
  const existingPairHours = new Map<string, number>();
  const existingPairTeacher = new Map<string, number>();
  const existingPairDays = new Map<string, Set<number>>();

  const markBusy = (teacherId: number, classKey: string, day: number, slots: number[]) => {
    if (!occupiedTeacher.has(teacherId)) occupiedTeacher.set(teacherId, new Map());
    const tDays = occupiedTeacher.get(teacherId)!;
    if (!tDays.has(day)) tDays.set(day, new Set());
    const tSlots = tDays.get(day)!;

    if (!occupiedClass.has(classKey)) occupiedClass.set(classKey, new Map());
    const cDays = occupiedClass.get(classKey)!;
    if (!cDays.has(day)) cDays.set(day, new Set());
    const cSlots = cDays.get(day)!;

    for (const s of slots) {
      tSlots.add(s);
      cSlots.add(s);
    }
    teacherHours.set(teacherId, (teacherHours.get(teacherId) ?? 0) + slots.length);
  };

  if (input.mode === 'fill_empty') {
    for (const row of input.existingSchedules) {
      const slots = parseSlotsRaw(row.jam_ke);
      if (slots.length === 0) continue;
      const day = Number(row.day_of_week);
      const tid = Number(row.teacher_id);
      const cKey = normalizeClassKey(row.kelas);
      markBusy(tid, cKey, day, slots);

      const sKey = normalizeSubjectKey(row.mapel);
      const pairKey = `${cKey}::${sKey}`;
      existingPairHours.set(pairKey, (existingPairHours.get(pairKey) ?? 0) + slots.length);
      if (!existingPairTeacher.has(pairKey)) existingPairTeacher.set(pairKey, tid);
      if (!existingPairDays.has(pairKey)) existingPairDays.set(pairKey, new Set());
      existingPairDays.get(pairKey)!.add(day);
    }
  }

  const isFree = (teacherId: number, classKey: string, day: number, candidateSlots: number[]): boolean => {
    const tSlots = occupiedTeacher.get(teacherId)?.get(day);
    const cSlots = occupiedClass.get(classKey)?.get(day);
    for (const s of candidateSlots) {
      if (tSlots?.has(s)) return false;
      if (cSlots?.has(s)) return false;
    }
    return true;
  };

  const skippedSubjects: { mapel: string; reason: string }[] = [];
  const unfulfilledDetails: { kelas: string; mapel: string; missingHours: number }[] = [];
  // Accumulator per (teacherId, day, className, mapel) so single-day blocks merge cleanly
  const createdMap = new Map<string, GeneratedScheduleEntry>();

  const eligibleMap = new Map<string, GeneratorTeacher[]>();
  for (const subj of curriculumSubjects) {
    const matched = activeTeachers.filter((t) => teacherMatchesSubject(t.position, subj.name));
    const sKey = normalizeSubjectKey(subj.name);
    if (matched.length === 0) {
      if (!skippedSubjects.some((item) => normalizeSubjectKey(item.mapel) === sKey)) {
        skippedSubjects.push({
          mapel: subj.name,
          reason: `Belum ada guru aktif untuk mapel ${subj.name}.`,
        });
      }
      continue;
    }
    eligibleMap.set(sKey, matched);
  }

  // Sort classes cleanly and prioritize higher-JJM subjects first so larger blocks fit cleanly
  const orderedSubjects = [...curriculumSubjects].sort(
    (a, b) => b.jjm - a.jjm || a.name.localeCompare(b.name, 'id'),
  );

  for (const subj of orderedSubjects) {
    const sKey = normalizeSubjectKey(subj.name);
    const candidates = eligibleMap.get(sKey);
    if (!candidates || candidates.length === 0) continue;

    for (let classIdx = 0; classIdx < classes.length; classIdx += 1) {
      const kelas = classes[classIdx];
      if (!classMatchesMajor(kelas, subj.major)) continue;

      const cKey = normalizeClassKey(kelas);
      const pairKey = `${cKey}::${sKey}`;
      const existingHours = existingPairHours.get(pairKey) ?? 0;
      // Strict JJM ceiling: never exceed target jjm from curriculum
      const needed = Math.max(0, subj.jjm - existingHours);
      if (needed === 0) continue;

      const preferredTeacherId = existingPairTeacher.get(pairKey);
      const orderedTeachers = [...candidates].sort((a, b) => {
        if (preferredTeacherId !== undefined) {
          if (a.id === preferredTeacherId && b.id !== preferredTeacherId) return -1;
          if (b.id === preferredTeacherId && a.id !== preferredTeacherId) return 1;
        }
        return (teacherHours.get(a.id) ?? 0) - (teacherHours.get(b.id) ?? 0) || a.id - b.id;
      });

      const chosenTeacher = orderedTeachers[0];
      const usedDays = new Set<number>(existingPairDays.get(pairKey) ?? []);
      const chunks = splitHoursIntoChunks(needed);
      let placedTotal = 0;

      const tryPlaceChunk = (teacherId: number, size: number, avoidSameDay: boolean): number[] | null => {
        // Rotate starting day by classIdx + placedTotal for balanced weekly distribution
        const startDayOffset = (classIdx + usedDays.size) % days.length;
        const rotatedDays = [...days.slice(startDayOffset), ...days.slice(0, startDayOffset)];
        const passDays = avoidSameDay ? rotatedDays.filter((d) => !usedDays.has(d)) : rotatedDays;

        for (const day of passDays) {
          const limit = slotLimits[day] ?? DEFAULT_DAILY_SLOTS;
          for (let start = 1; start <= limit - size + 1; start += 1) {
            const candidateSlots = Array.from({ length: size }, (_, i) => start + i);
            if (!isFree(teacherId, cKey, day, candidateSlots)) continue;
            markBusy(teacherId, cKey, day, candidateSlots);
            usedDays.add(day);
            const accKey = `${teacherId}::${day}::${cKey}::${sKey}`;
            const existingAcc = createdMap.get(accKey);
            if (existingAcc) {
              existingAcc.slots = Array.from(new Set([...existingAcc.slots, ...candidateSlots])).sort((a, b) => a - b);
              existingAcc.jam_ke = formatSlotsList(existingAcc.slots);
            } else {
              createdMap.set(accKey, {
                teacher_id: teacherId,
                day_of_week: day,
                mapel: subj.name,
                kelas,
                jam_ke: formatSlotsList(candidateSlots),
                keterangan: `Jadwal otomatis (${input.curriculum})`,
                slots: candidateSlots,
              });
            }
            return candidateSlots;
          }
        }
        return null;
      };

      for (const chunk of chunks) {
        let placed = tryPlaceChunk(chosenTeacher.id, chunk, true) ?? tryPlaceChunk(chosenTeacher.id, chunk, false);
        if (!placed && chunk > 1) {
          // Fallback: split multi-slot block into single-slot placements on free positions
          let subPlaced = 0;
          for (let k = 0; k < chunk; k += 1) {
            const single =
              tryPlaceChunk(chosenTeacher.id, 1, true) ?? tryPlaceChunk(chosenTeacher.id, 1, false);
            if (single) subPlaced += 1;
          }
          placedTotal += subPlaced;
        } else if (placed) {
          placedTotal += placed.length;
        }
      }

      if (placedTotal < needed) {
        unfulfilledDetails.push({
          kelas,
          mapel: subj.name,
          missingHours: needed - placedTotal,
        });
      }
    }
  }

  const entries = Array.from(createdMap.values()).sort(
    (a, b) =>
      a.day_of_week - b.day_of_week ||
      (a.slots[0] ?? 0) - (b.slots[0] ?? 0) ||
      a.kelas.localeCompare(b.kelas, 'id', { numeric: true }),
  );
  const assignedHours = entries.reduce((sum, entry) => sum + entry.slots.length, 0);

  return {
    entries,
    assignedHours,
    skippedSubjects,
    unfulfilledDetails,
  };
}
