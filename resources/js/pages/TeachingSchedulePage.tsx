import {
  ArrowsDownUp,
  ChartBar,
  Plus,
  Sparkle,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import { FormEvent, useMemo, useState } from 'react';
import { CarryOverModal } from '../components/CarryOverModal';
import { NativeDialog } from '../components/NativeDialog';
import { PrintReportFooter, PrintReportHeader } from '../components/PrintReportHeader';
import { Head, Link, useAppForm as useForm, useAppNavigation, usePage } from '../lib/navigation';
import { getTodayIso } from '../services/date';
import {
  buildTeachingSlotRanges,
  computeOperationalSlotCount,
  DAY_LABELS,
  getOperationalDays,
  MAX_SLOT_COUNT,
} from '../services/operationalSlots';
import { teacherToneStyle } from '../services/scheduleColor';
import { abbreviateMapel, MAPEL_GROUPS } from '../services/teacherMapel';
import { AcademicYear, AttendanceRule, SharedPageProps, Subject } from '../types/attendance';

interface ScheduleRow {
  id: number;
  teacherId: number;
  teacherName: string;
  teacherNip: string | null;
  teacherActive: boolean | null;
  dayOfWeek: number;
  mapel: string;
  kelas: string;
  jamKe: string;
  keterangan: string;
}

interface TeacherOption {
  id: number;
  name: string;
  nip: string | null;
  isActive: boolean;
}

interface TeachingScheduleProps extends SharedPageProps {
  schedules: ScheduleRow[];
  teachers: TeacherOption[];
  classes: string[];
  attendanceRules?: AttendanceRule[];
  academicYears?: AcademicYear[];
  subjects?: Subject[];
}

interface ScheduleFormData {
  teacher_id: string;
  day_of_week: string;
  mapel: string;
  kelas: string;
  jam_ke: string[];
  keterangan: string;
}

interface ConfirmActionState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

interface ConflictInfo {
  key: string;
  message: string;
}

function parseSlots(raw: string): number[] {
  const slots = new Set<number>();
  for (const match of raw.matchAll(/Jam\s*ke-?\s*(\d+)/gi)) {
    const slot = Number(match[1]);
    if (slot >= 1 && slot <= MAX_SLOT_COUNT) slots.add(slot);
  }
  return Array.from(slots).sort((a, b) => a - b);
}

function formatSlots(slots: number[]): string {
  return slots.map((slot) => `Jam ke-${slot}`).join(', ');
}

const formatCurriculumLabel = (name: string): string =>
  name.replace(/\s*\([A-Za-z0-9]{2,8}\)\s*$/g, '').trim() || name;

function normalizeClass(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildClassOptions(classes: string[], schedules: ScheduleRow[]): string[] {
  const set = new Set<string>(classes.map((name) => name.trim()).filter(Boolean));
  for (const row of schedules) {
    if (row.kelas.trim()) set.add(row.kelas.trim());
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
}

export default function TeachingSchedulePage() {
  const { props } = usePage<TeachingScheduleProps>();
  const { mutate } = useAppNavigation();
  const {
    schedules,
    teachers,
    classes,
    schoolSetting,
    activeAcademicYear,
    attendanceRules,
    academicYears = [],
    subjects = [],
  } = props;

  const operationalDayOrder = useMemo(
    () => getOperationalDays(schoolSetting?.operationalDays),
    [schoolSetting?.operationalDays],
  );
  const gridDayOrder = useMemo(
    () => getOperationalDays(schoolSetting?.operationalDays, schedules.map((row) => row.dayOfWeek)),
    [schoolSetting?.operationalDays, schedules],
  );
  const slotCount = useMemo(() => {
    const fromRules = computeOperationalSlotCount(attendanceRules, operationalDayOrder);
    let maxExisting = 0;
    for (const row of schedules) {
      for (const s of parseSlots(row.jamKe)) {
        if (s > maxExisting) maxExisting = s;
      }
    }
    return Math.max(fromRules, Math.min(MAX_SLOT_COUNT, maxExisting));
  }, [attendanceRules, operationalDayOrder, schedules]);

  const jamKeOptions = useMemo(
    () => Array.from({ length: slotCount }, (_, idx) => `Jam ke-${idx + 1}`),
    [slotCount],
  );
  const jamKeSet = useMemo(() => new Set(jamKeOptions), [jamKeOptions]);

  const slotRanges = useMemo(
    () => buildTeachingSlotRanges(attendanceRules, operationalDayOrder, slotCount),
    [attendanceRules, operationalDayOrder, slotCount],
  );

  const activeCurriculum =
    (schoolSetting?.activeCurriculum ?? '').trim() || 'Kurikulum Merdeka';

  const curriculumOptions = useMemo(() => {
    const set = new Set<string>(['Kurikulum Merdeka']);
    if (activeCurriculum && !/kurikulum\s*2013|k13/i.test(activeCurriculum)) {
      set.add(activeCurriculum);
    }
    for (const s of subjects) {
      const cur = s.curriculum.trim();
      if (cur && !/kurikulum\s*2013|k13/i.test(cur)) set.add(cur);
    }
    return Array.from(set);
  }, [subjects, activeCurriculum]);

  const defaultAutoCurriculum = curriculumOptions.includes(activeCurriculum)
    ? activeCurriculum
    : (curriculumOptions[0] ?? 'Kurikulum Merdeka');

  const subjectSelectGroups = useMemo(() => {
    const scopedSubjects = subjects.filter(
      (s) => s.curriculum.trim().toLowerCase() === activeCurriculum.toLowerCase(),
    );
    const sourceSubjects = scopedSubjects.length > 0 ? scopedSubjects : subjects;
    const groups: { label: string; options: string[] }[] = [];
    const seenLower = new Set<string>();
    const byGroup = new Map<string, string[]>();
    for (const s of sourceSubjects) {
      const name = s.name.trim();
      if (!name || seenLower.has(name.toLowerCase())) continue;
      seenLower.add(name.toLowerCase());
      const grpLabel = s.groupName.trim() || activeCurriculum;
      const arr = byGroup.get(grpLabel) ?? [];
      arr.push(name);
      byGroup.set(grpLabel, arr);
    }
    for (const [label, options] of byGroup.entries()) {
      groups.push({ label: `${label} (${activeCurriculum})`, options });
    }
    if (groups.length === 0) {
      for (const grp of MAPEL_GROUPS) {
        groups.push({ label: grp.label, options: [...grp.options] });
      }
    }
    return groups;
  }, [subjects, activeCurriculum]);

  const subjectNameSet = useMemo(
    () => new Set(subjectSelectGroups.flatMap((g) => g.options)),
    [subjectSelectGroups],
  );

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>(
    () => buildClassOptions(classes, schedules)[0] ?? '',
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [autoModalOpen, setAutoModalOpen] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [carryOverOpen, setCarryOverOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRow | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmActionState | null>(null);

  const autoForm = useForm({
    curriculum: defaultAutoCurriculum,
    mode: 'replace' as 'replace' | 'fill_empty',
  });

  const clearForm = useForm({
    scope: 'all' as 'all' | 'class',
    kelas: '',
  });

  const defaultTeacherId = useMemo(() => {
    const active = teachers.find((teacher) => teacher.isActive) ?? teachers[0];
    return active ? String(active.id) : '';
  }, [teachers]);

  const form = useForm<ScheduleFormData>({
    teacher_id: defaultTeacherId,
    day_of_week: String(operationalDayOrder[0] ?? 1),
    mapel: '',
    kelas: '',
    jam_ke: [],
    keterangan: '',
  });

  const errorsRecord = form.errors as Record<string, string | undefined>;
  const jamKeError = form.errors.jam_ke ?? errorsRecord['jam_ke.0'];
  const serverConflict = errorsRecord.bentrok ?? '';

  const updateField = <K extends keyof ScheduleFormData>(key: K, value: ScheduleFormData[K]) => {
    form.clearErrors();
    form.setData({ ...form.data, [key]: value } as ScheduleFormData);
  };

  const toggleJamKe = (value: string) => {
    const current = form.data.jam_ke;
    updateField(
      'jam_ke',
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
    );
  };

  const classOptions = useMemo(() => buildClassOptions(classes, schedules), [classes, schedules]);
  const activeClass = classOptions.includes(classFilter)
    ? classFilter
    : (classOptions[0] ?? '');

  const searchedSchedules = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return schedules;

    return schedules.filter((row) => {
      const haystack = [
        row.teacherName,
        row.teacherNip ?? '',
        row.mapel,
        row.kelas,
        row.jamKe,
        DAY_LABELS[row.dayOfWeek] ?? '',
        row.keterangan,
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(query);
    });
  }, [schedules, search]);

  const weeklySchedules = useMemo(() => {
    const targetClass = normalizeClass(activeClass);
    if (!targetClass) return searchedSchedules;
    return searchedSchedules.filter((row) => normalizeClass(row.kelas) === targetClass);
  }, [searchedSchedules, activeClass]);

  // Deteksi bentrok pada data yang sudah tersimpan (mis. data lama) agar bisa ditandai.
  const conflictIds = useMemo(() => {
    const ids = new Set<number>();
    for (let i = 0; i < schedules.length; i += 1) {
      for (let j = i + 1; j < schedules.length; j += 1) {
        const a = schedules[i];
        const b = schedules[j];
        if (a.dayOfWeek !== b.dayOfWeek) continue;

        const slotsA = parseSlots(a.jamKe);
        const slotsB = parseSlots(b.jamKe);
        if (!slotsA.some((slot) => slotsB.includes(slot))) continue;

        const sameTeacher = a.teacherId === b.teacherId;
        const sameClass =
          normalizeClass(a.kelas) !== '' &&
          normalizeClass(a.kelas) === normalizeClass(b.kelas);

        if (sameTeacher || sameClass) {
          ids.add(a.id);
          ids.add(b.id);
        }
      }
    }
    return ids;
  }, [schedules]);

  // Deteksi bentrok langsung saat mengisi form (guru dan kelas pada hari & jam yang sama).
  const liveConflicts = useMemo<ConflictInfo[]>(() => {
    if (!modalOpen) return [];

    const candidateSlots = parseSlots(form.data.jam_ke.join(', '));
    if (candidateSlots.length === 0) return [];

    const day = Number(form.data.day_of_week);
    const teacherId = Number(form.data.teacher_id);
    const kelas = normalizeClass(form.data.kelas);
    const displayClass = form.data.kelas.trim();
    const dayLabel = DAY_LABELS[day] ?? '-';
    const teacherName = teachers.find((teacher) => teacher.id === teacherId)?.name ?? 'Guru';
    const conflicts: ConflictInfo[] = [];

    for (const row of schedules) {
      if (editingSchedule && row.id === editingSchedule.id) continue;
      if (row.dayOfWeek !== day) continue;

      const rowSlots = parseSlots(row.jamKe);
      const overlap = candidateSlots.filter((slot) => rowSlots.includes(slot));
      if (overlap.length === 0) continue;

      const overlapLabel = formatSlots(overlap);

      if (teacherId > 0 && row.teacherId === teacherId) {
        conflicts.push({
          key: `guru-${row.id}`,
          message: `Bentrok Guru: ${teacherName} sudah mengajar ${row.mapel} di kelas ${row.kelas || '-'} pada ${dayLabel} (${overlapLabel}).`,
        });
      }

      if (kelas !== '' && normalizeClass(row.kelas) === kelas) {
        conflicts.push({
          key: `kelas-${row.id}`,
          message: `Bentrok Kelas: Kelas ${displayClass} sudah terisi ${row.mapel} oleh ${row.teacherName} pada ${dayLabel} (${overlapLabel}).`,
        });
      }
    }

    return conflicts;
  }, [
    modalOpen,
    form.data.teacher_id,
    form.data.day_of_week,
    form.data.kelas,
    form.data.jam_ke,
    schedules,
    teachers,
    editingSchedule,
  ]);

  const conflictMessages = useMemo(() => {
    if (liveConflicts.length > 0) return liveConflicts.map((conflict) => conflict.message);
    if (!serverConflict) return [];
    return serverConflict.split('\n').map((line) => line.trim()).filter(Boolean);
  }, [liveConflicts, serverConflict]);

  const legacyJamKe = useMemo(
    () => form.data.jam_ke.filter((item) => !jamKeSet.has(item)),
    [form.data.jam_ke, jamKeSet],
  );

  const openCreate = (day: number = operationalDayOrder[0] ?? 1, slot?: number) => {
    setEditingSchedule(null);
    form.clearErrors();
    form.setData({
      teacher_id: defaultTeacherId,
      day_of_week: String(day),
      mapel: '',
      kelas: activeClass,
      jam_ke: slot ? [`Jam ke-${slot}`] : [],
      keterangan: '',
    });
    setModalOpen(true);
  };

  const openEdit = (row: ScheduleRow) => {
    setEditingSchedule(row);
    form.clearErrors();
    form.setData({
      teacher_id: String(row.teacherId),
      day_of_week: String(row.dayOfWeek),
      mapel: row.mapel,
      kelas: row.kelas,
      jam_ke: row.jamKe
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
      keterangan: row.keterangan,
    });
    setModalOpen(true);
  };

  const submitSchedule = (e: FormEvent) => {
    e.preventDefault();

    if (form.data.jam_ke.length === 0) {
      form.setError('jam_ke', 'Pilih minimal 1 jam pelajaran.');
      return;
    }

    if (liveConflicts.length > 0) return;

    const savedClass = form.data.kelas;
    const onSuccess = () => {
      setModalOpen(false);
      if (savedClass) setClassFilter(savedClass);
    };

    if (editingSchedule) {
      form.put(`/teaching-schedules/${editingSchedule.id}`, {
        preserveScroll: true,
        onSuccess,
      });
      return;
    }

    form.post('/teaching-schedules', {
      preserveScroll: true,
      onSuccess,
    });
  };

  const todayIso = getTodayIso();
  const printSubtitle = [
    'Jadwal Mingguan',
    activeClass ? `Kelas ${activeClass}` : '',
    activeAcademicYear
      ? `Tahun Ajaran ${activeAcademicYear.name} (${activeAcademicYear.semester === 'genap' ? 'Genap' : 'Ganjil'})`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const weeklyConflictCount = weeklySchedules.filter((row) => conflictIds.has(row.id)).length;

  return (
    <>
      <Head title="Jadwal Mengajar" />
      <style>{`@page { size: A4 landscape; margin: 15mm 12mm; @top-left { content: none; } @top-center { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } }`}</style>

      <div className="report-page">
        <PrintReportHeader
          schoolSetting={schoolSetting}
          title="Jadwal Mengajar"
          subtitle={printSubtitle}
        />

        <div className="page-header no-print">
          <div>
            <h1 className="page-title">Jadwal Mengajar</h1>
            <p className="page-subtitle">Atur jadwal mengajar guru per kelas sesuai jam operasional</p>
          </div>
        </div>

        <div className="page-header-actions schedule-page-actions no-print" role="region" aria-label="Aksi jadwal mengajar">
          <Link href="/teaching-schedules/recap" className="btn btn-tonal btn-sm">
            <ChartBar size={16} className="icon-pink" aria-hidden="true" />
            <span>Rekap Jam</span>
          </Link>
          <button type="button" className="btn btn-sm" onClick={() => setCarryOverOpen(true)}>
            <ArrowsDownUp size={16} className="icon-teal" aria-hidden="true" />
            <span>Tarik Data</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Buat Jadwal Otomatis"
            title="Buat Jadwal Otomatis"
            onClick={() => {
              autoForm.clearErrors();
              autoForm.setData({
                curriculum: defaultAutoCurriculum,
                mode: 'replace',
              });
              setAutoModalOpen(true);
            }}
          >
            <Sparkle size={16} className="icon-violet" aria-hidden="true" />
            <span>Otomatis</span>
          </button>
          {schedules.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Kosongkan Jadwal"
              title="Kosongkan Jadwal"
              onClick={() => {
                clearForm.clearErrors();
                clearForm.setData({ scope: 'all', kelas: activeClass });
                setClearModalOpen(true);
              }}
            >
              <Trash size={16} className="icon-red" aria-hidden="true" />
              <span>Kosongkan</span>
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openCreate()} aria-label="Tambah Jadwal" title="Tambah Jadwal">
            <Plus size={16} aria-hidden="true" />
            <span>Tambah</span>
          </button>
        </div>

        <section className="panel-table schedule-panel">
          <div className="panel-table-head no-print">
            <div className="panel-table-filters" role="region" aria-label="Filter Jadwal Mengajar">
              {classOptions.length > 0 && (
                <div className="field filter-select-class schedule-class-filter">
                  <label htmlFor="schedule-class" className="visually-hidden">
                    Kelas
                  </label>
                  <select
                    id="schedule-class"
                    className="control-input"
                    value={activeClass}
                    onChange={(e) => setClassFilter(e.target.value)}
                  >
                    {classOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <search className="field filter-search">
                <label htmlFor="schedule-search" className="visually-hidden">
                  Cari jadwal
                </label>
                <input
                  id="schedule-search"
                  type="search"
                  className="control-input"
                  placeholder="Cari guru, mapel, atau kelas SMA..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </search>
            </div>
          </div>

            <div
              className="table-wrapper schedule-grid-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Kalender jadwal mengajar mingguan"
            >
              <table className="schedule-grid-table">
                <thead>
                  <tr>
                    <th scope="col" className="schedule-slot-head">
                      Jam Ke-
                    </th>
                    {gridDayOrder.map((day) => (
                      <th key={day} scope="col" className="schedule-day-head">
                        <span className="schedule-day-name">{DAY_LABELS[day]}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: slotCount }, (_, idx) => {
                    const slot = idx + 1;
                    return (
                      <tr key={slot}>
                        <th scope="row" className="schedule-slot-head">
                          <span className="schedule-slot-name">Jam ke-{slot}</span>
                          <span className="schedule-slot-range">{slotRanges[idx]}</span>
                        </th>
                        {gridDayOrder.map((day) => {
                          const slotItems = weeklySchedules.filter(
                            (row) => row.dayOfWeek === day && parseSlots(row.jamKe).includes(slot),
                          );

                          return (
                            <td key={day} className="schedule-cell">
                              <div className="schedule-cell-items">
                                {slotItems.map((item) => {
                                  const isConflict = conflictIds.has(item.id);
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      className="schedule-chip schedule-chip-compact"
                                      style={teacherToneStyle(item.teacherId)}
                                      data-conflict={isConflict ? 'true' : undefined}
                                      title={`${item.teacherName} · ${item.kelas || '-'} · ${item.mapel} · ${item.jamKe}${item.keterangan ? ` · ${item.keterangan}` : ''}`}
                                      onClick={() => openEdit(item)}
                                    >
                                      <span className="schedule-chip-class">
                                        <span>{`${item.kelas || '-'} · ${abbreviateMapel(item.mapel)}`}</span>
                                        {isConflict && (
                                          <Warning size={12} weight="fill" aria-hidden="true" />
                                        )}
                                      </span>
                                      <span className="schedule-chip-teacher">{item.teacherName}</span>
                                    </button>
                                  );
                                })}
                                {slotItems.length === 0 && (
                                  <button
                                    type="button"
                                    className="schedule-cell-add"
                                    onClick={() => openCreate(day, slot)}
                                    aria-label={`Tambah jadwal ${DAY_LABELS[day]} Jam ke-${slot}`}
                                    title="Tambah jadwal"
                                  >
                                    <Plus size={14} className="icon-green" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="panel-table-foot">
              <span className="num">Menampilkan {weeklySchedules.length} entri</span>
              {weeklyConflictCount > 0 && (
                <span className="schedule-conflict-note">
                  <Warning size={14} weight="fill" aria-hidden="true" />
                  <span>{weeklyConflictCount} jadwal bentrok</span>
                </span>
              )}
            </div>
          </section>

        <PrintReportFooter schoolSetting={schoolSetting} signedDateIso={todayIso} />
      </div>

      <NativeDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingSchedule ? 'Edit Jadwal Mengajar' : 'Tambah Jadwal Mengajar'}
      >
        <form onSubmit={submitSchedule}>
          <div className="form-stack">
            <div className="field">
              <label htmlFor="sch-teacher">Guru</label>
              <select
                id="sch-teacher"
                className="control-input"
                value={form.data.teacher_id}
                onChange={(e) => updateField('teacher_id', e.target.value)}
                required
              >
                <option value="" disabled>
                  Pilih guru
                </option>
                {teachers.map((teacher) => (
                  <option key={teacher.id} value={String(teacher.id)}>
                    {teacher.name}
                    {teacher.isActive ? '' : ' (Nonaktif)'}
                  </option>
                ))}
              </select>
              {form.errors.teacher_id && <span className="error-msg">{form.errors.teacher_id}</span>}
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="sch-day">Hari</label>
                <select
                  id="sch-day"
                  className="control-input"
                  value={form.data.day_of_week}
                  onChange={(e) => updateField('day_of_week', e.target.value)}
                  required
                >
                  {operationalDayOrder.map((day) => (
                    <option key={day} value={String(day)}>
                      {DAY_LABELS[day]}
                    </option>
                  ))}
                </select>
                {form.errors.day_of_week && (
                  <span className="error-msg">{form.errors.day_of_week}</span>
                )}
              </div>

              <div className="field">
                <label htmlFor="sch-kelas">Kelas</label>
                <select
                  id="sch-kelas"
                  className="control-input"
                  value={form.data.kelas}
                  onChange={(e) => updateField('kelas', e.target.value)}
                  required
                >
                  <option value="" disabled>
                    Pilih kelas
                  </option>
                  {form.data.kelas.trim() !== '' && !classOptions.includes(form.data.kelas) && (
                    <option value={form.data.kelas}>{form.data.kelas}</option>
                  )}
                  {classOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                {form.errors.kelas && <span className="error-msg">{form.errors.kelas}</span>}
              </div>
            </div>

            <div className="field">
              <label htmlFor="sch-mapel">Mata Pelajaran</label>
              <select
                id="sch-mapel"
                className="control-input"
                value={form.data.mapel}
                onChange={(e) => updateField('mapel', e.target.value)}
                required
              >
                <option value="" disabled>
                  Pilih mata pelajaran
                </option>
                {form.data.mapel && !subjectNameSet.has(form.data.mapel) && (
                  <option value={form.data.mapel}>{form.data.mapel}</option>
                )}
                {subjectSelectGroups.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((mapel) => (
                      <option key={mapel} value={mapel}>
                        {mapel}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {activeCurriculum && (
                <span className="cell-sub">Kurikulum aktif: {formatCurriculumLabel(activeCurriculum)}</span>
              )}
              {form.errors.mapel && <span className="error-msg">{form.errors.mapel}</span>}
            </div>

            <div className="field">
              <div className="picket-kegiatan-head">
                <label id="sch-jam-label">Jam Ke</label>
                <span className="cell-sub num">
                  {form.data.jam_ke.length > 0
                    ? `${form.data.jam_ke.length} jam dipilih`
                    : 'Bisa pilih lebih dari satu'}
                </span>
              </div>
              <div className="picket-kegiatan-grid" role="group" aria-labelledby="sch-jam-label">
                {legacyJamKe.map((legacy) => (
                  <label key={legacy} className="picket-kegiatan-pill is-checked">
                    <input type="checkbox" checked onChange={() => toggleJamKe(legacy)} />
                    <span>{legacy}</span>
                  </label>
                ))}
                {jamKeOptions.map((jamKe) => {
                  const checked = form.data.jam_ke.includes(jamKe);
                  return (
                    <label
                      key={jamKe}
                      className={`picket-kegiatan-pill${checked ? ' is-checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleJamKe(jamKe)}
                      />
                      <span>{jamKe}</span>
                    </label>
                  );
                })}
              </div>
              {jamKeError && <span className="error-msg">{jamKeError}</span>}
            </div>

            <div className="field">
              <label htmlFor="sch-ket">Keterangan</label>
              <input
                id="sch-ket"
                type="text"
                className="control-input"
                placeholder="Contoh: Ruang Lab Komputer / Praktikum (opsional)"
                value={form.data.keterangan}
                onChange={(e) => updateField('keterangan', e.target.value)}
              />
              {form.errors.keterangan && (
                <span className="error-msg">{form.errors.keterangan}</span>
              )}
            </div>

            {conflictMessages.length > 0 && (
              <div role="alert" className="schedule-conflict-alert">
                <Warning size={18} weight="fill" aria-hidden="true" />
                <div>
                  <strong className="schedule-conflict-title">Jadwal bentrok</strong>
                  <ul className="schedule-conflict-list">
                    {conflictMessages.map((message, idx) => (
                      <li key={`${idx}-${message}`}>{message}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>

          <div className="dialog-footer dialog-footer-inline">
            {editingSchedule && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                style={{ marginInlineEnd: 'auto' }}
                onClick={() => {
                  const target = editingSchedule;
                  setModalOpen(false);
                  setConfirmState({
                    title: 'Hapus Jadwal Mengajar',
                    message: `Hapus jadwal ${target.mapel} di kelas ${target.kelas || '-'} hari ${DAY_LABELS[target.dayOfWeek] ?? '-'}?`,
                    confirmLabel: 'Hapus',
                    danger: true,
                    onConfirm: () =>
                      void mutate('DELETE', `/teaching-schedules/${target.id}`),
                  });
                }}
              >
                <Trash size={15} className="icon-red" aria-hidden="true" />
                <span>Hapus</span>
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => setModalOpen(false)}>
              Batal
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={form.processing || liveConflicts.length > 0}
              title={
                liveConflicts.length > 0
                  ? 'Selesaikan bentrok jadwal terlebih dahulu'
                  : undefined
              }
            >
              <span>{form.processing ? 'Menyimpan...' : 'Simpan'}</span>
            </button>
          </div>
        </form>
      </NativeDialog>

      <NativeDialog
        open={confirmState !== null}
        onClose={() => setConfirmState(null)}
        title={confirmState?.title ?? 'Konfirmasi'}
      >
        <p style={{ margin: 0 }}>{confirmState?.message}</p>
        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="btn btn-sm" onClick={() => setConfirmState(null)}>
            Batal
          </button>
          <button
            type="button"
            className={confirmState?.danger ? 'btn btn-danger btn-sm' : 'btn btn-primary btn-sm'}
            onClick={() => {
              const fn = confirmState?.onConfirm;
              setConfirmState(null);
              fn?.();
            }}
          >
            <span>{confirmState?.confirmLabel ?? 'Lanjutkan'}</span>
          </button>
        </div>
      </NativeDialog>

      <NativeDialog
        open={autoModalOpen}
        onClose={() => setAutoModalOpen(false)}
        title="Buat Jadwal Mengajar Otomatis"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            autoForm.post('/teaching-schedules/generate', {
              preserveScroll: true,
              onSuccess: () => setAutoModalOpen(false),
            });
          }}
        >
          <div className="form-stack">
            <div className="cell-sub">
              Sistem menyusun jadwal bebas bentrok guru maupun kelas sesuai bobot JJM kurikulum dan jam operasional aktif.
            </div>

            <div className="field">
              <label htmlFor="auto-curriculum">Kurikulum Mata Pelajaran</label>
              <select
                id="auto-curriculum"
                className="control-input"
                value={autoForm.data.curriculum}
                onChange={(e) => autoForm.setData('curriculum', e.target.value)}
                required
              >
                {curriculumOptions.map((cur) => (
                  <option key={cur} value={cur}>{formatCurriculumLabel(cur)}</option>
                ))}
              </select>
              {autoForm.errors.curriculum && (
                <span className="error-msg">{autoForm.errors.curriculum}</span>
              )}
            </div>

            <div className="field">
              <label htmlFor="auto-mode">Metode Penyusunan</label>
              <select
                id="auto-mode"
                className="control-input"
                value={autoForm.data.mode}
                onChange={(e) => autoForm.setData('mode', e.target.value as 'replace' | 'fill_empty')}
              >
                <option value="replace">Susun ulang semua jadwal</option>
                <option value="fill_empty">Lengkapi slot kosong yang belum memenuhi JJM</option>
              </select>
              {autoForm.errors.mode && (
                <span className="error-msg">{autoForm.errors.mode}</span>
              )}
            </div>
          </div>

          <div className="dialog-footer dialog-footer-inline">
            <button type="button" className="btn btn-sm" onClick={() => setAutoModalOpen(false)}>Batal</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={autoForm.processing}>
              <span>{autoForm.processing ? 'Menyusun...' : 'Susun Jadwal'}</span>
            </button>
          </div>
        </form>
      </NativeDialog>

      <NativeDialog
        open={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        title="Kosongkan Jadwal Mengajar"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            clearForm.post('/teaching-schedules/clear', {
              preserveScroll: true,
              onSuccess: () => setClearModalOpen(false),
            });
          }}
        >
          <div className="form-stack">
            <div className="field">
              <label htmlFor="clear-scope">Cakupan Pengosongan</label>
              <select
                id="clear-scope"
                className="control-input"
                value={clearForm.data.scope}
                onChange={(e) =>
                  clearForm.setData({
                    scope: e.target.value as 'all' | 'class',
                    kelas: e.target.value === 'class' ? activeClass : '',
                  })
                }
              >
                <option value="all">Semua Kelas pada Tahun Ajaran Aktif</option>
                {activeClass && <option value="class">Hanya Kelas {activeClass}</option>}
              </select>
              {clearForm.errors.kelas && <span className="error-msg">{clearForm.errors.kelas}</span>}
            </div>
            <p className="cell-sub" style={{ margin: 0 }}>
              Tindakan ini menghapus entri jadwal mengajar terpilih secara permanen dari periode aktif.
            </p>
          </div>

          <div className="dialog-footer dialog-footer-inline">
            <button type="button" className="btn btn-sm" onClick={() => setClearModalOpen(false)}>Batal</button>
            <button type="submit" className="btn btn-danger btn-sm" disabled={clearForm.processing}>
              <span>{clearForm.processing ? 'Mengosongkan...' : 'Kosongkan Jadwal'}</span>
            </button>
          </div>
        </form>
      </NativeDialog>

      <CarryOverModal
        open={carryOverOpen}
        onClose={() => setCarryOverOpen(false)}
        type="teaching_schedules"
        typeLabel="Jadwal Mengajar"
        academicYears={academicYears}
        activeAcademicYear={activeAcademicYear}
      />
    </>
  );
}
