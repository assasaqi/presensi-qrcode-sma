import { ArrowsDownUp, PencilSimple, Plus, Printer, Trash } from '@phosphor-icons/react';
import { FormEvent, useMemo, useState } from 'react';
import { CarryOverModal } from '../components/CarryOverModal';
import { NativeDialog } from '../components/NativeDialog';
import { PrintReportFooter, PrintReportHeader } from '../components/PrintReportHeader';
import { RowActionMenu } from '../components/RowActionMenu';
import { TimePickerInput } from '../components/TimePickerInput';
import { Head, useAppForm as useForm, useAppNavigation, usePage } from '../lib/navigation';
import { getTodayIso } from '../services/date';
import { DAY_LABELS, getOperationalDays, resolvePicketDayHours } from '../services/operationalSlots';
import { teacherToneStyle } from '../services/scheduleColor';
import { AcademicYear, AttendanceRule, PicketScheduleRow, SharedPageProps } from '../types/attendance';

interface TeacherOption {
  id: number;
  name: string;
  nip: string | null;
  position: string;
  isActive: boolean;
}

interface PicketScheduleProps extends SharedPageProps {
  schedules: PicketScheduleRow[];
  teachers: TeacherOption[];
  kegiatanOptions: string[];
  attendanceRules?: AttendanceRule[];
  academicYears?: AcademicYear[];
}

interface PicketFormData {
  teacher_ids: number[];
  day_of_week: string;
  jam_masuk: string;
  jam_pulang: string;
  kegiatan: string[];
}

function parseKegiatanList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  let parts: string[] = [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      parts = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [trimmed];
    } catch {
      parts = trimmed.split(',');
    }
  } else {
    parts = trimmed.split(',');
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

interface ConfirmActionState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

function collectDayKegiatan(rows: PicketScheduleRow[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const row of rows) {
    for (const item of parseKegiatanList(row.kegiatan)) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

interface DayGroupRow {
  day: number;
  dayLabel: string;
  jamMasuk: string;
  jamPulang: string;
  rows: PicketScheduleRow[];
  kegiatanList: string[];
}

export default function PicketSchedulePage() {
  const { props } = usePage<PicketScheduleProps>();
  const { mutate } = useAppNavigation();
  const {
    auth,
    schedules,
    teachers,
    kegiatanOptions,
    attendanceRules,
    schoolSetting,
    activeAcademicYear,
    academicYears = [],
  } = props;
  const canManage = auth.user?.role === 'admin' || Boolean(auth.user?.isWakaKurikulum);

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [carryOverOpen, setCarryOverOpen] = useState(false);
  const [modalDay, setModalDay] = useState<number | null>(null);
  const [modalHasExisting, setModalHasExisting] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmActionState | null>(null);

  const form = useForm<PicketFormData>({
    teacher_ids: [],
    day_of_week: '1',
    jam_masuk: '',
    jam_pulang: '',
    kegiatan: [],
  });

  const operationalDays = useMemo(
    () =>
      getOperationalDays(
        schoolSetting?.operationalDays,
        schedules.map((s) => s.dayOfWeek),
      ),
    [schoolSetting?.operationalDays, schedules],
  );

  const dayGroups = useMemo<DayGroupRow[]>(() => {
    const byDay = new Map<number, PicketScheduleRow[]>();
    for (const row of schedules) {
      const list = byDay.get(row.dayOfWeek);
      if (list) list.push(row);
      else byDay.set(row.dayOfWeek, [row]);
    }
    return operationalDays.map((day) => {
      const rows = byDay.get(day) ?? [];
      const fallbackHours = resolvePicketDayHours(attendanceRules, day);
      const jamMasuk = rows.find((r) => Boolean(r.jamMasuk))?.jamMasuk ?? fallbackHours.jamMasuk;
      const jamPulang = rows.find((r) => Boolean(r.jamPulang))?.jamPulang ?? fallbackHours.jamPulang;
      return {
        day,
        dayLabel: DAY_LABELS[day] ?? `Hari ${day}`,
        jamMasuk,
        jamPulang,
        rows,
        kegiatanList: collectDayKegiatan(rows),
      };
    });
  }, [operationalDays, schedules, attendanceRules]);

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return dayGroups;
    return dayGroups.filter((group) => {
      if (group.dayLabel.toLowerCase().includes(query)) return true;
      return group.rows.some((row) =>
        [row.teacherName, row.teacherNip ?? '', row.kegiatan ?? '']
          .join(' ')
          .toLowerCase()
          .includes(query),
      );
    });
  }, [dayGroups, search]);

  const openDayModal = (group: DayGroupRow) => {
    setModalDay(group.day);
    setModalHasExisting(group.rows.length > 0);
    form.clearErrors();
    form.setData({
      teacher_ids: group.rows.map((r) => r.teacherId),
      day_of_week: String(group.day),
      jam_masuk: group.jamMasuk,
      jam_pulang: group.jamPulang,
      kegiatan: group.kegiatanList,
    });
    setModalOpen(true);
  };

  const toggleTeacherSelection = (teacherId: number) => {
    const exists = form.data.teacher_ids.includes(teacherId);
    const next = exists
      ? form.data.teacher_ids.filter((id) => id !== teacherId)
      : [...form.data.teacher_ids, teacherId];
    form.setData('teacher_ids', next);
  };

  const toggleKegiatan = (option: string) => {
    const exists = form.data.kegiatan.includes(option);
    const next = exists
      ? form.data.kegiatan.filter((item) => item !== option)
      : [...form.data.kegiatan, option];
    form.setData('kegiatan', next);
  };

  const submitPicket = (event: FormEvent) => {
    event.preventDefault();
    const onSuccess = () => setModalOpen(false);
    if (modalHasExisting && modalDay !== null) {
      form.put(`/picket-schedules/day/${modalDay}`, { onSuccess });
      return;
    }
    form.post('/picket-schedules', { onSuccess });
  };

  const todayIso = getTodayIso();
  const yearLabel = activeAcademicYear
    ? `Tahun Ajaran ${activeAcademicYear.name} (${activeAcademicYear.semester === 'genap' ? 'Genap' : 'Ganjil'})`
    : '';
  const printSubtitle = ['Jadwal Piket Mingguan', yearLabel].filter(Boolean).join(' · ');
  const activeTeacherCount = teachers.filter((teacher) => teacher.isActive).length;
  const emptyLabel = search.trim() ? 'Tidak ada hari piket yang cocok.' : 'Belum ada hari operasional.';

  const requestDeleteDay = (group: DayGroupRow) => {
    setConfirmState({
      title: 'Hapus Jadwal Piket',
      message: `Hapus semua jadwal piket (${group.rows.length} guru) untuk hari ${group.dayLabel}?`,
      confirmLabel: 'Hapus',
      danger: true,
      onConfirm: () => void mutate('DELETE', `/picket-schedules/day/${group.day}`),
    });
  };

  return (
    <>
      <Head title="Jadwal Piket" />
      <style>{`@page { size: A4 portrait; margin: 20mm; @top-left { content: none; } @top-center { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } }`}</style>

      <div className="report-page">
        <PrintReportHeader
          schoolSetting={schoolSetting}
          title="Jadwal Piket Guru"
          subtitle={printSubtitle}
        />

        <div className="page-header no-print">
          <div>
            <h1 className="page-title">Jadwal Piket</h1>
            <p className="page-subtitle">Atur pembagian guru piket pada setiap hari operasional</p>
          </div>
        </div>

        <div className="page-header-actions schedule-page-actions no-print" role="region" aria-label="Aksi jadwal piket">
          <button type="button" className="btn btn-tonal btn-sm" onClick={() => window.print()}>
            <Printer size={16} className="icon-indigo" aria-hidden="true" />
            <span>Cetak</span>
          </button>
          {canManage && (
            <button type="button" className="btn btn-sm" onClick={() => setCarryOverOpen(true)}>
              <ArrowsDownUp size={16} className="icon-teal" aria-hidden="true" />
              <span>Tarik Data</span>
            </button>
          )}
        </div>

        <section className="panel-table picket-panel" aria-label="Jadwal piket guru mingguan">
          <div className="panel-table-head no-print">
            <h2 className="panel-table-title">Jadwal Piket Mingguan</h2>
            <div className="panel-table-filters picket-head-filters" role="region" aria-label="Cari guru piket">
              <search className="field filter-search">
                <label htmlFor="picket-search" className="visually-hidden">
                  Cari guru piket
                </label>
                <input
                  id="picket-search"
                  type="search"
                  className="control-input"
                  placeholder="Cari nama guru piket..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </search>
            </div>
          </div>

          <div
            className="table-wrapper"
            tabIndex={0}
            role="region"
            aria-label="Tabel jadwal piket guru"
          >
            <table className="report-table picket-data-table">
              <thead>
                <tr>
                  <th scope="col" style={{ inlineSize: '3.25rem', textAlign: 'center' }}>
                    No
                  </th>
                  <th scope="col" style={{ inlineSize: '5rem' }}>
                    Hari
                  </th>
                  <th scope="col" style={{ inlineSize: '5.75rem' }}>
                    Jam Masuk
                  </th>
                  <th scope="col" style={{ inlineSize: '5.75rem' }}>
                    Jam Pulang
                  </th>
                  <th scope="col" className="col-nama-guru col-name-wide" style={{ inlineSize: '16rem' }}>
                    Nama Guru
                  </th>
                  <th scope="col" className="col-kegiatan" style={{ inlineSize: '13rem' }}>
                    Kegiatan
                  </th>
                  {canManage && (
                    <th
                      scope="col"
                      className="col-aksi no-print"
                      style={{ inlineSize: '10rem', textAlign: 'right' }}
                    >
                      Aksi
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredGroups.length === 0 ? (
                  <tr>
                    <td colSpan={canManage ? 7 : 6} style={{ textAlign: 'center', padding: '1.5rem' }}>
                      {emptyLabel}
                    </td>
                  </tr>
                ) : (
                  filteredGroups.map((group, idx) => {
                    const kegiatanLabel = group.kegiatanList.join(', ');
                    return (
                    <tr key={group.day}>
                      <td className="num" style={{ textAlign: 'center' }}>
                        {idx + 1}
                      </td>
                      <td>
                        <span className="picket-day-label">
                          {group.dayLabel}
                        </span>
                      </td>
                      <td className="num picket-time-cell">{group.jamMasuk}</td>
                      <td className="num picket-time-cell">{group.jamPulang}</td>
                      <td className="col-nama-guru col-name-wide">
                        {group.rows.length === 0 ? (
                          <span className="cell-sub">-</span>
                        ) : (
                          <ul className="picket-teacher-list">
                            {group.rows.map((row) => (
                              <li
                                key={row.id}
                                className="picket-teacher-item picket-teacher-card"
                                style={teacherToneStyle(row.teacherId)}
                                title={row.teacherName}
                              >
                                {row.teacherName}
                                {row.teacherActive === false ? ' (Nonaktif)' : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="col-kegiatan">
                        {group.kegiatanList.length === 0 ? (
                          '-'
                        ) : (
                          <span className="cell-two-lines" title={kegiatanLabel}>
                            {kegiatanLabel}
                          </span>
                        )}
                      </td>
                      {canManage && (
                        <td className="col-aksi no-print" style={{ textAlign: 'right' }}>
                          {group.rows.length === 0 ? (
                            <button
                              type="button"
                              className="btn btn-primary picket-day-add-btn"
                              aria-label={`Tambah guru piket hari ${group.dayLabel}`}
                              title={`Tambah Jadwal Piket (${group.dayLabel})`}
                              disabled={teachers.length === 0}
                              onClick={() => openDayModal(group)}
                            >
                              <Plus size={16} aria-hidden="true" />
                            </button>
                          ) : (
                            <RowActionMenu
                              ariaLabel={`Aksi jadwal piket hari ${group.dayLabel}`}
                              actions={[
                                {
                                  key: 'edit',
                                  label: 'Edit',
                                  iconOnly: true,
                                  icon: <PencilSimple size={14} aria-hidden="true" />,
                                  onClick: () => openDayModal(group),
                                },
                                {
                                  key: 'delete',
                                  label: 'Hapus',
                                  iconOnly: true,
                                  tone: 'danger',
                                  icon: <Trash size={14} aria-hidden="true" />,
                                  onClick: () => requestDeleteDay(group),
                                },
                              ]}
                            />
                          )}
                        </td>
                      )}
                    </tr>
                  );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="panel-table-foot num">
            <span>
              {filteredGroups.length} hari operasional · {schedules.length} penugasan piket
            </span>
            <span>{activeTeacherCount} guru aktif</span>
          </div>
        </section>

        <PrintReportFooter schoolSetting={schoolSetting} signedDateIso={todayIso} />
      </div>

      <NativeDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          modalDay !== null
            ? `${modalHasExisting ? 'Edit' : 'Tambah'} Jadwal Piket — ${DAY_LABELS[modalDay] ?? ''}`
            : 'Jadwal Piket'
        }
      >
        <form onSubmit={submitPicket}>
          <div className="form-stack">
            <div className="field">
              <div className="picket-kegiatan-head">
                <label id="picket-teachers-label">Guru Piket</label>
                <span className="cell-sub num">
                  {form.data.teacher_ids.length > 0
                    ? `${form.data.teacher_ids.length} guru dipilih`
                    : 'Centang satu atau lebih guru'}
                </span>
              </div>
              <div
                className="picket-modal-teacher-grid"
                role="group"
                aria-labelledby="picket-teachers-label"
              >
                {teachers.map((teacher) => {
                  const checked = form.data.teacher_ids.includes(teacher.id);
                  return (
                    <label
                      key={teacher.id}
                      className={`picket-modal-teacher-pill${checked ? ' is-checked' : ''}`}
                      title={teacher.name}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTeacherSelection(teacher.id)}
                      />
                      <span className="picket-modal-teacher-name">
                        {teacher.name}
                        {teacher.isActive ? '' : ' (Nonaktif)'}
                      </span>
                    </label>
                  );
                })}
              </div>
              {(form.errors.teacher_ids || (form.errors as Record<string, string>).teacher_id) && (
                <span className="error-msg">
                  {form.errors.teacher_ids || (form.errors as Record<string, string>).teacher_id}
                </span>
              )}
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="picket-jam-masuk">Jam Masuk</label>
                <TimePickerInput
                  id="picket-jam-masuk"
                  value={form.data.jam_masuk}
                  onChange={(nextValue) => form.setData('jam_masuk', nextValue)}
                />
                {form.errors.jam_masuk && (
                  <span className="error-msg">{form.errors.jam_masuk}</span>
                )}
              </div>

              <div className="field">
                <label htmlFor="picket-jam-pulang">Jam Pulang</label>
                <TimePickerInput
                  id="picket-jam-pulang"
                  value={form.data.jam_pulang}
                  onChange={(nextValue) => form.setData('jam_pulang', nextValue)}
                />
                {form.errors.jam_pulang && (
                  <span className="error-msg">{form.errors.jam_pulang}</span>
                )}
              </div>
            </div>

            <div className="field">
              <div className="picket-kegiatan-head">
                <label id="picket-kegiatan-label">Kegiatan / Tugas Piket</label>
                <span className="cell-sub num">
                  {form.data.kegiatan.length > 0
                    ? `${form.data.kegiatan.length} dipilih`
                    : 'Bisa pilih lebih dari satu'}
                </span>
              </div>
              <div
                className="picket-kegiatan-grid"
                role="group"
                aria-labelledby="picket-kegiatan-label"
              >
                {kegiatanOptions.map((option) => {
                  const checked = form.data.kegiatan.includes(option);
                  return (
                    <label
                      key={option}
                      className={`picket-kegiatan-pill${checked ? ' is-checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleKegiatan(option)}
                      />
                      <span>{option}</span>
                    </label>
                  );
                })}
              </div>
              {form.errors.kegiatan && (
                <span className="error-msg">{form.errors.kegiatan}</span>
              )}
            </div>
          </div>

          <div className="dialog-footer dialog-footer-inline">
            <button type="button" className="btn btn-sm" onClick={() => setModalOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={form.processing}>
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

      <CarryOverModal
        open={carryOverOpen}
        onClose={() => setCarryOverOpen(false)}
        type="picket_schedules"
        typeLabel="Jadwal Piket"
        academicYears={academicYears}
        activeAcademicYear={activeAcademicYear}
      />
    </>
  );
}
