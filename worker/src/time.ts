export const MONTHS_LONG = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const DAY_LABELS: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
  7: 'Minggu',
};

export interface LocalNow {
  date: string;
  time: string;
  hour: number;
  isoDay: number;
  utcIso: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** Waktu sekarang pada zona waktu sekolah (fallback Asia/Jakarta). */
export function nowInTz(timezone: string | null | undefined, now: Date = new Date()): LocalNow {
  const tz = timezone && isValidTimeZone(timezone) ? timezone : 'Asia/Jakarta';
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = Number(get('hour'));
  const date = `${year}-${month}-${day}`;
  const time = `${pad2(hour)}:${get('minute')}:${get('second')}`;
  return { date, time, hour, isoDay: isoDayFromDate(date), utcIso: now.toISOString() };
}

/** Hari ISO (1 = Senin .. 7 = Minggu) untuk tanggal YYYY-MM-DD. */
export function isoDayFromDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}

export function sanitizeDate(value: string | null | undefined, fallback: string): string {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseIsoDate(value) ? value : fallback;
}

export function sanitizeMonth(value: string | null | undefined, fallback: string): string {
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : fallback;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function dateStr(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function monthRange(month: string): { year: number; month: number; start: string; end: string; days: number } {
  const [y, m] = month.split('-').map(Number);
  const days = daysInMonth(y, m);
  return { year: y, month: m, start: dateStr(y, m, 1), end: dateStr(y, m, days), days };
}

export function formatDateId(isoDate: string, shortMonth = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  const month = Number(m[2]);
  const names = shortMonth ? MONTHS_SHORT : MONTHS_LONG;
  return `${Number(m[3])} ${names[month - 1] ?? m[2]} ${m[1]}`;
}

export function formatMonthId(isoMonth: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(isoMonth);
  if (!m) return isoMonth;
  const month = Number(m[2]);
  return `${MONTHS_LONG[month - 1] ?? m[2]} ${m[1]}`;
}

/** Format jam sekarang di zona sekolah untuk cap waktu cetak: "18 Des 2026 09:05". */
export function printedAtLabel(now: Date, timezone: string): string {
  const local = nowInTz(timezone, now);
  return `${formatDateId(local.date, true)} ${local.time.slice(0, 5)}`;
}

/** Ubah timestamp DB menjadi label tanggal+jam lokal (untuk audit log dsb). */
export function isoToIsoString(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString();
}
