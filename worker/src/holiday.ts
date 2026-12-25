import type { Db } from './db';
import type { HolidayRow } from './types';

export function holidayEndDate(h: Pick<HolidayRow, 'date' | 'end_date'>): string {
  return h.end_date && h.end_date >= h.date ? h.end_date : h.date;
}

export function isDateInHoliday(h: Pick<HolidayRow, 'date' | 'end_date'>, dateStr: string): boolean {
  const end = holidayEndDate(h);
  return dateStr >= h.date && dateStr <= end;
}

export async function findHolidayOnDate(db: Db, dateStr: string): Promise<HolidayRow | null> {
  const { data, error } = await db
    .from('holidays')
    .select('*')
    .lte('date', dateStr)
    .order('date', { ascending: false })
    .order('id', { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as HolidayRow[];
  return rows.find((h) => isDateInHoliday(h, dateStr)) ?? null;
}

export async function findHolidaysInRange(db: Db, start: string, end: string): Promise<HolidayRow[]> {
  const { data, error } = await db.from('holidays').select('*').lte('date', end).order('date').order('id');
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as HolidayRow[];
  return rows.filter((h) => holidayEndDate(h) >= start);
}
