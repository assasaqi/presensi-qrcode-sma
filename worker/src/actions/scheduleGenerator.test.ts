import { describe, expect, it } from 'vitest';
import {
  generateTeachingSchedules,
  normalizeSubjectKey,
  resolveOperationalSlotCount,
  teacherMatchesSubject,
} from './scheduleGenerator';

describe('scheduleGenerator', () => {
  it('mencocokkan sinonim ejaan mapel dan jabatan guru SMA', () => {
    expect(normalizeSubjectKey('PPKn')).toBe('pendidikan pancasila');
    expect(normalizeSubjectKey('Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)')).toBe('pjok');
    expect(normalizeSubjectKey('PKWU')).toBe('prakarya dan kewirausahaan');
    expect(normalizeSubjectKey('PABP')).toBe('pendidikan agama dan budi pekerti');

    expect(teacherMatchesSubject('Guru PPKn', 'Pendidikan Pancasila')).toBe(true);
    expect(teacherMatchesSubject('Guru Sejarah', 'Sejarah')).toBe(true);
    expect(teacherMatchesSubject('Guru Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)', 'PJOK')).toBe(true);
    expect(teacherMatchesSubject('Guru Matematika', 'Fisika')).toBe(false);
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
        { id: 2, name: 'Sari', position: 'Guru Sejarah', isActive: true },
        { id: 3, name: 'Nonaktif', position: 'Guru Matematika', isActive: false },
      ],
      classes: ['X-A', 'XI IPA 1'],
      subjects: [
        { curriculum: 'Kurikulum Merdeka', name: 'Bahasa Indonesia', groupName: 'Wajib', major: 'Semua', jjm: 4 },
        { curriculum: 'Kurikulum Merdeka', name: 'Sejarah', groupName: 'Wajib', major: 'Semua', jjm: 2 },
        { curriculum: 'Kurikulum Merdeka', name: 'Matematika', groupName: 'Wajib', major: 'Semua', jjm: 4 },
      ],
      operationalDays: [1, 2, 3, 4, 5],
      attendanceRules: [
        { target_type: 'student', day_of_week: null, check_in_time: '07:00', check_out_start_time: '13:00' },
      ],
      existingSchedules: [],
    });

    // Bahasa Indonesia: 4 * 2 kelas = 8 JP, Sejarah: 2 * 2 kelas = 4 JP, Matematika skipped (teacher inactive)
    expect(result.assignedHours).toBe(12);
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
    expect(perClassSubject.get('X-A::Bahasa Indonesia')).toBe(4);
    expect(perClassSubject.get('XI IPA 1::Bahasa Indonesia')).toBe(4);
    expect(perClassSubject.get('X-A::Sejarah')).toBe(2);
    expect(perClassSubject.get('XI IPA 1::Sejarah')).toBe(2);
  });

  it('mode fill_empty menghormati JJM yang sudah terisi termasuk sinonim ejaan mapel SMA', () => {
    const result = generateTeachingSchedules({
      curriculum: 'Kurikulum 2013 (SMA)',
      mode: 'fill_empty',
      teachers: [{ id: 10, name: 'Hana', position: 'Guru PPKn', isActive: true }],
      classes: ['X-A'],
      subjects: [
        {
          curriculum: 'Kurikulum 2013 (SMA)',
          name: 'Pendidikan Pancasila dan Kewarganegaraan (PPKn)',
          groupName: 'Kelompok A (Wajib)',
          major: 'Semua',
          jjm: 2,
        },
      ],
      operationalDays: [1, 2, 3, 4, 5],
      attendanceRules: [],
      existingSchedules: [
        {
          id: 99,
          teacher_id: 10,
          day_of_week: 1,
          mapel: 'PPKn',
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
