import { getSetting, type Ctx } from '../context';
import { selectAll } from '../db';
import { serializeAcademicYear, serializeCalendarEvent, serializeHoliday } from '../serialize';
import { nowInTz } from '../time';
import type { AcademicYearRow, CalendarEventRow, HolidayRow } from '../types';
import { baseProps } from './shared';

export async function renderCalendar(ctx: Ctx, initialAgendaOpen = false): Promise<Record<string, unknown>> {
  const setting = await getSetting(ctx);
  const today = nowInTz(setting.timezone).date;

  const [holidays, events, academicYears] = await Promise.all([
    selectAll<HolidayRow>(() => ctx.db.from('holidays').select('*').order('date').order('id') as never),
    selectAll<CalendarEventRow>(() =>
      ctx.db.from('calendar_events').select('*').order('start_date').order('id') as never,
    ),
    selectAll<AcademicYearRow>(() =>
      ctx.db
        .from('academic_years')
        .select('*')
        .order('is_active', { ascending: false })
        .order('start_date', { ascending: false })
        .order('id', { ascending: false }) as never,
    ),
  ]);

  const base = await baseProps(ctx);
  return {
    ...base,
    today,
    initialAgendaOpen: initialAgendaOpen || ctx.url.searchParams.get('agenda') === '1',
    holidays: holidays.map(serializeHoliday),
    events: events.map(serializeCalendarEvent),
    academicYears: academicYears.map(serializeAcademicYear),
  };
}
