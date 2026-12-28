import { describe, expect, it } from 'vitest';
import type { AttendanceRule } from '../types/attendance';
import {
  buildOperationalSummary,
  buildTeachingSlotRanges,
  computeOperationalSlotCount,
  getOperationalDays,
  resolveAttendanceRule,
  resolvePicketDayHours,
} from './operationalSlots';

const baseStudentRule: AttendanceRule = {
  id: 1,
  targetType: 'student',
  dayOfWeek: null,
  checkInTime: '07:00:00',
  lateToleranceMinutes: 15,
  checkInCutoffTime: '09:00:00',
  checkOutStartTime: '13:00:00',
};

const fridayStudentRule: AttendanceRule = {
  id: 2,
  targetType: 'student',
  dayOfWeek: 5,
  checkInTime: '07:00:00',
  lateToleranceMinutes: 15,
  checkInCutoffTime: '09:00:00',
  checkOutStartTime: '11:30:00',
};

describe('operationalSlots helper', () => {
  it('menghitung hari operasional unik & mempertahankan hari jadwal ekstra bila ada', () => {
    expect(getOperationalDays([5, 1, 3, 2, 4, 1])).toEqual([1, 2, 3, 4, 5]);
    expect(getOperationalDays([1, 2, 3, 4, 5], [7])).toEqual([1, 2, 3, 4, 5, 7]);
    expect(getOperationalDays(undefined)).toEqual([1, 2, 3, 4, 5]);
  });

  it('memilih aturan khusus hari tertentu sebelum fallback ke aturan default', () => {
    const rules = [baseStudentRule, fridayStudentRule];
    expect(resolveAttendanceRule(rules, 5)?.id).toBe(2);
    expect(resolveAttendanceRule(rules, 2)?.id).toBe(1);
  });

  it('menghitung rentang jam mengajar per slot dari attendanceRules', () => {
    const ranges = buildTeachingSlotRanges([baseStudentRule], [1, 2, 3, 4, 5], 8);
    expect(ranges).toHaveLength(8);
    expect(ranges[0]).toBe('07.00–07.45');
    expect(ranges[7]).toBe('12.15–13.00');

    const shiftedRule: AttendanceRule = {
      ...baseStudentRule,
      checkInTime: '07:15',
      checkOutStartTime: '13:55',
    };
    const shifted = buildTeachingSlotRanges([shiftedRule], [1, 2, 3, 4, 5], 8);
    expect(shifted[0]).toBe('07.15–08.05');
    expect(shifted[7]).toBe('13.05–13.55');
  });

  it('membangun ringkasan hari operasional dan pengecualian hari tertentu', () => {
    const summary = buildOperationalSummary([1, 2, 3, 4, 5, 6], [baseStudentRule, fridayStudentRule]);
    expect(summary.dayRangeLabel).toBe('Senin–Sabtu');
    expect(summary.checkInLabel).toBe('07.00');
    expect(summary.checkOutLabel).toBe('13.00');
    expect(summary.summaryText).toBe('Senin–Sabtu · 07.00–13.00 (Jumat 07.00–11.30)');
  });

  it('mengambil jam piket default dari aturan kehadiran guru per hari', () => {
    const teacherRule: AttendanceRule = {
      id: 10,
      targetType: 'teacher',
      dayOfWeek: null,
      checkInTime: '06:45:00',
      lateToleranceMinutes: 15,
      checkInCutoffTime: '09:00:00',
      checkOutStartTime: '14:00:00',
    };
    const fridayTeacherRule: AttendanceRule = {
      ...teacherRule,
      id: 11,
      dayOfWeek: 5,
      checkOutStartTime: '11:30:00',
    };
    expect(resolvePicketDayHours([baseStudentRule, teacherRule, fridayTeacherRule], 2)).toEqual({
      jamMasuk: '06:45',
      jamPulang: '14:00',
    });
    expect(resolvePicketDayHours([baseStudentRule, teacherRule, fridayTeacherRule], 5)).toEqual({
      jamMasuk: '06:45',
      jamPulang: '11:30',
    });
  });

  it('menghitung jumlah slot jam harian dari aturan jam masuk dan mulai pulang', () => {
    expect(computeOperationalSlotCount([baseStudentRule], [1, 2, 3, 4, 5])).toBe(8);
    expect(
      computeOperationalSlotCount(
        [{ ...baseStudentRule, checkInTime: '07:00:00', checkOutStartTime: '14:30:00' }],
        [1, 2, 3, 4, 5],
      ),
    ).toBe(10);
    expect(computeOperationalSlotCount([], [1, 2, 3, 4, 5])).toBe(8);
  });
});
