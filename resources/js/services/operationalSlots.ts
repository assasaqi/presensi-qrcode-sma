import type { AttendanceRule, AttendableType } from '../types/attendance';

export const DAY_LABELS: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
  7: 'Minggu',
};

export const DEFAULT_SLOT_COUNT = 8;
export const MAX_SLOT_COUNT = 12;
const MINUTES_PER_TEACHING_SLOT = 45;

/** Hitung jumlah jam pelajaran per hari berdasarkan checkInTime dan checkOutStartTime pada attendanceRules. */
export function computeOperationalSlotCount(
  rules: AttendanceRule[] | undefined,
  operationalDays?: number[] | null,
  fallback = DEFAULT_SLOT_COUNT,
): number {
  const days = getOperationalDays(operationalDays);
  let maxSlots = 0;
  for (const day of days) {
    const rule =
      resolveAttendanceRule(rules, day, 'student') ??
      resolveAttendanceRule(rules, null, 'student');
    if (!rule) continue;
    const startMin = parseTimeToMinutes(rule.checkInTime);
    const endMin = parseTimeToMinutes(rule.checkOutStartTime);
    if (startMin === null || endMin === null || endMin <= startMin) continue;
    const count = Math.max(1, Math.min(MAX_SLOT_COUNT, Math.floor((endMin - startMin) / MINUTES_PER_TEACHING_SLOT) || 1));
    if (count > maxSlots) maxSlots = count;
  }
  return maxSlots > 0 ? maxSlots : fallback;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Ubah string jam "HH:MM" / "HH:MM:SS" menjadi menit sejak 00:00. */
export function parseTimeToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

/** Format menit sejak 00:00 menjadi "HH.MM". */
export function formatMinutesDot(totalMinutes: number): string {
  const safe = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${pad2(h)}.${pad2(m)}`;
}

/** Normalisasi hari operasional (1..7, urut unik) plus hari tambahan dari data jadwal aktif. */
export function getOperationalDays(
  operationalDays?: number[] | null,
  extraDays: number[] = [],
): number[] {
  const base = Array.isArray(operationalDays)
    ? operationalDays.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    : [];
  const merged = new Set<number>(base.length > 0 ? base : [1, 2, 3, 4, 5]);
  for (const extra of extraDays) {
    if (Number.isInteger(extra) && extra >= 1 && extra <= 7) merged.add(extra);
  }
  return Array.from(merged).sort((a, b) => a - b);
}

/** Pilih aturan presensi paling relevan (prioritas targetType student -> teacher, hari spesifik -> default). */
export function resolveAttendanceRule(
  rules: AttendanceRule[] | undefined,
  dayOfWeek: number | null = null,
  preferredTarget: AttendableType = 'student',
): AttendanceRule | null {
  if (!rules || rules.length === 0) return null;
  const fallbackTarget: AttendableType = preferredTarget === 'student' ? 'teacher' : 'student';

  for (const target of [preferredTarget, fallbackTarget]) {
    const scoped = rules.filter((r) => r.targetType === target);
    if (scoped.length === 0) continue;
    if (dayOfWeek !== null) {
      const specific = scoped.find((r) => r.dayOfWeek === dayOfWeek);
      if (specific) return specific;
    }
    const baseRule = scoped.find((r) => r.dayOfWeek === null);
    if (baseRule) return baseRule;
    return scoped[0];
  }
  return null;
}

/** Bangun rentang jam pelajaran per slot berdasarkan jam masuk dan jam pulang pada attendanceRules. */
export function buildTeachingSlotRanges(
  rules: AttendanceRule[] | undefined,
  operationalDays?: number[] | null,
  slotCount = DEFAULT_SLOT_COUNT,
): string[] {
  const safeCount = Math.max(1, slotCount);
  const days = getOperationalDays(operationalDays);
  const baseRule =
    resolveAttendanceRule(rules, null, 'student') ??
    resolveAttendanceRule(rules, days[0] ?? 1, 'student');

  const startMin = parseTimeToMinutes(baseRule?.checkInTime) ?? 7 * 60;
  const rawEndMin = parseTimeToMinutes(baseRule?.checkOutStartTime) ?? 13 * 60;
  const spanMin = rawEndMin > startMin ? rawEndMin - startMin : safeCount * 45;
  const rawPerSlot = Math.floor(spanMin / safeCount);
  const perSlot = Math.max(25, Math.min(60, rawPerSlot));

  return Array.from({ length: safeCount }, (_, idx) => {
    const slotStart = startMin + idx * perSlot;
    const slotEnd = slotStart + perSlot;
    return `${formatMinutesDot(slotStart)}–${formatMinutesDot(slotEnd)}`;
  });
}

/** Format menit sejak 00:00 menjadi "HH:MM". */
export function formatMinutesColon(totalMinutes: number): string {
  const safe = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

/** Ambil jam masuk & pulang default piket dari aturan presensi guru (fallback ke default harian). */
export function resolvePicketDayHours(
  rules: AttendanceRule[] | undefined,
  dayOfWeek: number,
): { jamMasuk: string; jamPulang: string } {
  const rule = resolveAttendanceRule(rules, dayOfWeek, 'teacher');
  const startMin = parseTimeToMinutes(rule?.checkInTime) ?? 7 * 60;
  const endMin = parseTimeToMinutes(rule?.checkOutStartTime) ?? 13 * 60 + 30;
  return {
    jamMasuk: formatMinutesColon(startMin),
    jamPulang: formatMinutesColon(endMin > startMin ? endMin : 13 * 60 + 30),
  };
}

function formatDayGroupLabel(days: number[]): string {
  if (days.length === 0) return '-';
  const isConsecutive = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (days.length >= 3 && isConsecutive) {
    return `${DAY_LABELS[days[0]]}–${DAY_LABELS[days[days.length - 1]]}`;
  }
  return days.map((d) => DAY_LABELS[d] ?? String(d)).join(', ');
}

/** Bangun ringkasan hari operasional & jam masuk-pulang untuk tampilan jadwal mengajar. */
export function buildOperationalSummary(
  operationalDays?: number[] | null,
  rules?: AttendanceRule[],
): {
  days: number[];
  dayRangeLabel: string;
  checkInLabel: string;
  checkOutLabel: string;
  summaryText: string;
} {
  const days = getOperationalDays(operationalDays);
  const dayRangeLabel = formatDayGroupLabel(days);
  const baseRule =
    resolveAttendanceRule(rules, null, 'student') ??
    resolveAttendanceRule(rules, days[0] ?? 1, 'student');

  const startMin = parseTimeToMinutes(baseRule?.checkInTime) ?? 7 * 60;
  const endMin = parseTimeToMinutes(baseRule?.checkOutStartTime) ?? 13 * 60;
  const checkInLabel = formatMinutesDot(startMin);
  const checkOutLabel = formatMinutesDot(endMin > startMin ? endMin : startMin + DEFAULT_SLOT_COUNT * 45);

  const preferredType = baseRule?.targetType ?? 'student';
  const overrides = (rules ?? [])
    .filter((r) => r.targetType === preferredType && r.dayOfWeek !== null && days.includes(r.dayOfWeek))
    .sort((a, b) => (a.dayOfWeek ?? 0) - (b.dayOfWeek ?? 0))
    .map((r) => {
      const s = formatMinutesDot(parseTimeToMinutes(r.checkInTime) ?? startMin);
      const e = formatMinutesDot(parseTimeToMinutes(r.checkOutStartTime) ?? endMin);
      return `${DAY_LABELS[r.dayOfWeek ?? 0]} ${s}–${e}`;
    });

  const baseText = `${dayRangeLabel} · ${checkInLabel}–${checkOutLabel}`;
  const summaryText = overrides.length > 0 ? `${baseText} (${overrides.join(', ')})` : baseText;

  return {
    days,
    dayRangeLabel,
    checkInLabel,
    checkOutLabel,
    summaryText,
  };
}
