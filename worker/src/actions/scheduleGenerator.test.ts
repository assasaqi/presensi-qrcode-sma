import { describe, expect, it } from 'vitest';
import {
  generateTeachingSchedules,
  normalizeSubjectKey,
  resolveOperationalSlotCount,
  teacherMatchesSubject,
} from './scheduleGenerator';

describe('scheduleGenerator', () => {
  it('mencocokkan sinonim ejaan mapel dan jabatan guru SMA', () => {
    expect(normalizeSubjectKey('Fikih')).toBe('fiqih');
    expect(normalizeSubjectKey('Ilmu Pengetahuan Alam (IPA)')).toBe('ipa');
    expect(normalizeSubjectKey('Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)')).toBe('pjok');
    expect(normalizeSubjectKey('PPKn')).toBe('pendidikan pancasila');

    expect(teacherMatchesSubject('Guru Fikih', 'Fiqih')).toBe(true);
    expect(teacherMatchesSubject('Guru Ilmu Pengetahuan Alam (IPA)', 'IPA')).toBe(true);
    expect(teacherMatchesSubject('Guru Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)', 'PJOK')).toBe(true);
    expect(teacherMatchesSubject('Guru PPKn', 'Pendidikan Pancasila')).toBe(true);
    expect(teacherMatchesSubject('Guru Matematika', 'Bahasa Indonesia')).toBe(false);
  });

  it('menyelaraskan jumlah jam harian dari check_in_time dan check_out_start_time', () => {
    const counts = resolveOperationalSlotCount(
      [
        { target_type: 'student', day_of_week: null, check_in_time: '07:00', check_out_start_time: '13:00' },
        { target_type: 'student', day_of_week: 5, check_in_time: '07:00', check_out_start_time: '11:30' },
      ],
      [1, 2, 3, 4, 5],
    );
    expect(counts[1]).toBe(8);
    expect(counts[5]).toBe(6);
  });

  it('menyusun jadwal tepat sesuai JJM tanpa melebihi JJM dan bebas bentrok', () => {
    const result = generateTeachingSchedules({
      curriculum: 'Kurikulum Merdeka',
      mode: 'replace',
      teachers: [
        { id: 1, name: 'Budi', position: 'Guru Bahasa Indonesia', isActive: true },
        { id: 2, name: 'Sari', position: 'Guru IPA', isActive: true },
        { id: 3, name: 'Nonaktif', position: 'Guru Matematika', isActive: false },
      ],
      classes: ['X-A', 'X-B'],
      subjects: [
        { curriculum: 'Kurikulum Merdeka', name: 'Bahasa Indonesia', groupName: 'Umum', major: 'Semua', jjm: 5 },
        { curriculum: 'Kurikulum Merdeka', name: 'IPA', groupName: 'Umum', major: 'Semua', jjm: 4 },
        { curriculum: 'Kurikulum Merdeka', name: 'Matematika', groupName: 'Umum', major: 'Semua', jjm: 4 },
      ],
      operationalDays: [1, 2, 3, 4, 5],
      attendanceRules: [
        { target_type: 'student', day_of_week: null, check_in_time: '07:00', check_out_start_time: '13:00' },
      ],
      existingSchedules: [],
    });

    // Bahasa Indonesia: 5 * 2 kelas = 10 JP, IPA: 4 * 2 kelas = 8 JP, Matematika skipped (teacher inactive)
    expect(result.assignedHours).toBe(18);
    expect(result.skippedSubjects.map((s) => s.mapel)).toEqual(['Matematika']);

    const perClassSubject = new Map<string, number>();
    const teacherSlotSet = new Set<string>();
    const classSlotSet = new Set<string>();
    for (const entry of result.entries) {
      const key = `${entry.kelas}::${entry.mapel}`;
      perClassSubject.set(key, (perClassSubject.get(key) ?? 0) + entry.slots.length);
      for (const s of entry.slots) {
        expect(s).toBeGreaterThanOrEqual(1);
        expect(s).toBeLessThanOrEqual(8);
        const tk = `${entry.teacher_id}-${entry.day_of_week}-${s}`;
        const ck = `${entry.kelas}-${entry.day_of_week}-${s}`;
        expect(teacherSlotSet.has(tk)).toBe(false);
        expect(classSlotSet.has(ck)).toBe(false);
        teacherSlotSet.add(tk);
        classSlotSet.add(ck);
      }
    }
    expect(perClassSubject.get('X-A::Bahasa Indonesia')).toBe(5);
    expect(perClassSubject.get('X-B::Bahasa Indonesia')).toBe(5);
    expect(perClassSubject.get('X-A::IPA')).toBe(4);
    expect(perClassSubject.get('X-B::IPA')).toBe(4);
  });

  it('mode fill_empty menghormati JJM yang sudah terisi termasuk sinonim ejaan mapel', () => {
    const result = generateTeachingSchedules({
      curriculum: 'Kurikulum Berbasis Cinta (KBC)',
      mode: 'fill_empty',
      teachers: [{ id: 10, name: 'Hana', position: 'Guru Fiqih', isActive: true }],
      classes: ['X-A'],
      subjects: [
        { curriculum: 'Kurikulum Berbasis Cinta (KBC)', name: 'Fiqih', groupName: 'PAI', major: 'Semua', jjm: 2 },
      ],
      operationalDays: [1, 2, 3, 4, 5],
      attendanceRules: [],
      existingSchedules: [
        {
          id: 99,
          teacher_id: 10,
          day_of_week: 1,
          mapel: 'Fikih',
          kelas: 'X-A',
          jam_ke: 'Jam ke-1, Jam ke-2',
          keterangan: null,
        },
      ],
    });

    expect(result.entries).toHaveLength(0);
    expect(result.assignedHours).toBe(0);
  });
});
