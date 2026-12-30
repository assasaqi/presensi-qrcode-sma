import { ArrowLeft, Printer } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { DEFAULT_PAGE_SIZE, PageSizeSelect } from '../components/PageSizeSelect';
import { PrintReportFooter, PrintReportHeader } from '../components/PrintReportHeader';
import { Head, Link, usePage } from '../lib/navigation';
import { getTodayIso } from '../services/date';
import {
  buildTeachingSlotRanges,
  computeOperationalSlotCount,
  DAY_LABELS,
  getOperationalDays,
  MAX_SLOT_COUNT,
} from '../services/operationalSlots';
import { teacherToneStyle } from '../services/scheduleColor';
import { abbreviateMapel, abbreviateTeacherPosition } from '../services/teacherMapel';
import {
  AttendanceRule,
  SharedPageProps,
  TeachingScheduleMatrixItem,
  TeachingScheduleRecapItem,
} from '../types/attendance';

interface TeachingScheduleRecapProps extends SharedPageProps {
  recap: TeachingScheduleRecapItem[];
  matrixSchedules?: TeachingScheduleMatrixItem[];
  attendanceRules?: AttendanceRule[];
}

const DAY_SHORT: Record<number, string> = {
  1: 'Sen',
  2: 'Sel',
  3: 'Rab',
  4: 'Kam',
  5: 'Jum',
  6: 'Sab',
  7: 'Min',
};

const DAY_NAME_TO_NUM: Record<string, number> = {
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5,
  "jum'at": 5,
  sabtu: 6,
  minggu: 7,
};

function parseSlotNums(raw: string): number[] {
  const out = new Set<number>();
  for (const m of raw.matchAll(/Jam\s*ke-?\s*(\d+)/gi)) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 1 && n <= MAX_SLOT_COUNT) out.add(n);
  }
  return Array.from(out).sort((a, b) => a - b);
}

function formatSlotRangesCompact(nums: number[]): string {
  if (nums.length === 0) return '';
  const ranges: string[] = [];
  let start = nums[0];
  let end = nums[0];
  for (let i = 1; i < nums.length; i += 1) {
    if (nums[i] === end + 1) {
      end = nums[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}–${end}`);
      start = nums[i];
      end = nums[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}–${end}`);
  return ranges.join(',');
}

function formatCompactSubjectTime(subject: {
  hours: number;
  days: string[];
  slots?: string[];
}): string {
  const slotTexts = subject.slots ?? [];
  const dayParts: string[] = [];
  for (const entry of slotTexts) {
    const [dayRaw, jamRaw] = entry.split(':');
    const dayNum = DAY_NAME_TO_NUM[(dayRaw ?? '').trim().toLowerCase()];
    const dayShort = dayNum ? DAY_SHORT[dayNum] : (dayRaw ?? '').trim().slice(0, 3);
    const nums = parseSlotNums(jamRaw ?? '');
    const range = formatSlotRangesCompact(nums);
    if (dayShort && range) {
      dayParts.push(`${dayShort} ${range}`);
    } else if (dayShort) {
      dayParts.push(dayShort);
    }
  }
  if (dayParts.length === 0 && subject.days.length > 0) {
    for (const d of subject.days) {
      const dn = DAY_NAME_TO_NUM[d.trim().toLowerCase()];
      dayParts.push(dn ? DAY_SHORT[dn] : d.trim().slice(0, 3));
    }
  }
  const jpLabel = `${subject.hours} JP`;
  return dayParts.length > 0 ? `${dayParts.join(', ')} · ${jpLabel}` : jpLabel;
}

function deriveMatrixFromRecap(recap: TeachingScheduleRecapItem[]): TeachingScheduleMatrixItem[] {
  const list: TeachingScheduleMatrixItem[] = [];
  let seq = 1;
  for (const teacher of recap) {
    for (const kelas of teacher.classes) {
      for (const subj of kelas.subjects) {
        const slotEntries = subj.slots ?? [];
        if (slotEntries.length > 0) {
          for (const entry of slotEntries) {
            const [dayRaw, jamRaw] = entry.split(':');
            const dayNum = DAY_NAME_TO_NUM[(dayRaw ?? '').trim().toLowerCase()] ?? 1;
            list.push({
              id: seq++,
              teacherId: teacher.teacherId,
              teacherName: teacher.teacherName,
              teacherNip: teacher.teacherNip,
              teacherPosition: teacher.teacherPosition,
              teacherActive: teacher.teacherActive,
              dayOfWeek: dayNum,
              mapel: subj.mapel,
              kelas: kelas.name,
              jamKe: (jamRaw ?? '').trim(),
              keterangan: '',
            });
          }
        }
      }
    }
  }
  return list;
}

function buildSearchText(row: TeachingScheduleRecapItem): string {
  const parts: string[] = [row.teacherName, row.teacherNip ?? '', row.teacherPosition];
  for (const kelas of row.classes) {
    parts.push(kelas.name);
    for (const subject of kelas.subjects) {
      parts.push(subject.mapel, abbreviateMapel(subject.mapel), ...subject.days);
    }
  }
  return parts.join(' ').toLowerCase();
}

export default function TeachingScheduleRecapPage() {
  const { props } = usePage<TeachingScheduleRecapProps>();
  const { auth, recap, matrixSchedules, attendanceRules, schoolSetting, activeAcademicYear } = props;
  const canManageSchedules = auth.user?.role === 'admin' || Boolean(auth.user?.isWakaKurikulum);
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  const filteredRecap = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return recap;
    return recap.filter((row) => buildSearchText(row).includes(query));
  }, [recap, search]);

  const filteredTeacherIds = useMemo(
    () => new Set(filteredRecap.map((r) => r.teacherId)),
    [filteredRecap],
  );

  const resolvedMatrixSchedules = useMemo(
    () => (Array.isArray(matrixSchedules) ? matrixSchedules : deriveMatrixFromRecap(recap)),
    [matrixSchedules, recap],
  );

  const filteredMatrixSchedules = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return resolvedMatrixSchedules;
    return resolvedMatrixSchedules.filter((row) => {
      if (filteredTeacherIds.has(row.teacherId)) return true;
      return [row.teacherName, row.mapel, abbreviateMapel(row.mapel), row.kelas]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [resolvedMatrixSchedules, filteredTeacherIds, search]);

  const matrixDayOrder = useMemo(
    () =>
      getOperationalDays(
        schoolSetting?.operationalDays,
        resolvedMatrixSchedules.map((row) => row.dayOfWeek),
      ),
    [schoolSetting?.operationalDays, resolvedMatrixSchedules],
  );

  const matrixSlotCount = useMemo(() => {
    const fromRules = computeOperationalSlotCount(attendanceRules, matrixDayOrder);
    let maxSlot = 0;
    for (const row of resolvedMatrixSchedules) {
      for (const s of parseSlotNums(row.jamKe)) {
        if (s > maxSlot) maxSlot = s;
      }
    }
    return Math.max(fromRules, Math.min(MAX_SLOT_COUNT, maxSlot));
  }, [attendanceRules, matrixDayOrder, resolvedMatrixSchedules]);

  const matrixSlotRanges = useMemo(
    () => buildTeachingSlotRanges(attendanceRules, matrixDayOrder, matrixSlotCount),
    [attendanceRules, matrixDayOrder, matrixSlotCount],
  );

  const filteredSummary = useMemo(() => {
    const classNames = new Set<string>();
    let totalHours = 0;
    let totalClassSlots = 0;
    for (const row of filteredRecap) {
      totalHours += row.totalHours;
      totalClassSlots += row.classCount;
      for (const kelas of row.classes) {
        classNames.add(kelas.name.trim().toLowerCase());
      }
    }
    return {
      teacherCount: filteredRecap.length,
      classCount: classNames.size,
      totalClassSlots,
      totalHours,
    };
  }, [filteredRecap]);

  const yearLabel = activeAcademicYear
    ? `Tahun Ajaran ${activeAcademicYear.name} (${activeAcademicYear.semester === 'genap' ? 'Genap' : 'Ganjil'})`
    : '';
  const printSubtitle = ['Matriks Jadwal Mengajar', yearLabel].filter(Boolean).join(' · ');
  const todayIso = getTodayIso();

  return (
    <>
      <Head title="Rekap Jadwal Mengajar" />
      <style>{`@page { size: A4 landscape; margin: 6mm; @top-left { content: none; } @top-center { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } }`}</style>

      <div className="report-page">
        <div className="recap-screen-only no-print">
          <div className="page-header no-print">
            <div>
              <h1 className="page-title">Rekap Jadwal Mengajar</h1>
              <p className="page-subtitle">Ringkasan beban jam mengajar dan distribusi kelas setiap guru</p>
            </div>
          </div>

          <div className="page-header-actions schedule-page-actions no-print" role="region" aria-label="Aksi rekap jadwal mengajar">
            {canManageSchedules && (
              <Link href="/teaching-schedules" className="btn btn-sm">
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Jadwal Mengajar</span>
              </Link>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => window.print()}
              aria-label="Cetak Rekap Jadwal Mengajar"
              title="Cetak"
            >
              <Printer size={16} className="icon-indigo" aria-hidden="true" />
              <span>Cetak</span>
            </button>
          </div>

          <section className="panel-table">
            <div className="panel-table-head">
              <div
                className="panel-table-filters no-print"
                role="region"
                aria-label="Filter Rekap Jadwal Mengajar"
              >
                <PageSizeSelect
                  id="recap-per-page"
                  value={pageSize}
                  onChange={setPageSize}
                  ariaLabel="Jumlah baris rekap jadwal"
                />

                <search className="field filter-search">
                  <label htmlFor="recap-search" className="visually-hidden">
                    Cari guru, PegID, kelas, atau mata pelajaran
                  </label>
                  <input
                    id="recap-search"
                    type="search"
                    className="control-input"
                    placeholder="Cari guru, NIP, kelas SMA, atau mapel..."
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
              aria-label="Tabel rekap jadwal mengajar"
            >
              <table className="report-table teaching-recap-table">
                <colgroup>
                  <col style={{ width: '2.75rem' }} />
                  <col style={{ width: '15.5rem' }} />
                  <col />
                  <col style={{ width: '4.25rem' }} />
                  <col style={{ width: '5.5rem' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">No</th>
                    <th scope="col">Nama Guru</th>
                    <th scope="col">Kelas yang Diajar</th>
                    <th scope="col" className="col-num-center">Kls</th>
                    <th scope="col" className="col-num-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecap.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: '1.5rem' }}>
                        {recap.length === 0
                          ? 'Belum ada data guru untuk direkap.'
                          : 'Tidak ada guru yang cocok dengan pencarian.'}
                      </td>
                    </tr>
                  ) : (
                    filteredRecap.map((row, idx) => {
                      const toneStyle = teacherToneStyle(row.teacherId);
                      const inLimit = idx < pageSize;
                      return (
                        <tr key={row.teacherId} className={inLimit ? undefined : 'print-only-row'}>
                          <td className="num">{idx + 1}</td>
                          <td className="cell-wrap">
                            <div className="recap-teacher-card" style={toneStyle}>
                              <div className="recap-teacher-head">
                                <span className="recap-teacher-name cell-two-lines">{row.teacherName}</span>
                                {!row.teacherActive && (
                                  <span className="status-tag" data-tone="neutral">
                                    Nonaktif
                                  </span>
                                )}
                              </div>
                              <div className="cell-sub recap-teacher-pos" title={row.teacherPosition}>
                                {abbreviateTeacherPosition(row.teacherPosition)}
                              </div>
                              {row.teacherNip && (
                                <div className="cell-sub recap-pegid num">PegID: {row.teacherNip}</div>
                              )}
                            </div>
                          </td>
                          <td className="recap-classes-cell">
                            {row.classes.length === 0 ? (
                              <span className="recap-empty">Belum ada jadwal mengajar.</span>
                            ) : (
                              <div className="recap-class-list">
                                {row.classes.map((kelas) => (
                                  <div key={kelas.name} className="recap-class-group" style={toneStyle}>
                                    <div className="recap-class-head">
                                      <span className="recap-class-name">{kelas.name}</span>
                                    </div>
                                    <div className="recap-subject-list">
                                      {kelas.subjects.map((subject) => (
                                        <div key={subject.mapel} className="recap-subject-row">
                                          <span className="recap-subject-name" title={subject.mapel}>
                                            {abbreviateMapel(subject.mapel)}
                                          </span>
                                          <span className="recap-subject-meta num">
                                            {formatCompactSubjectTime(subject)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="num col-num-center">{row.classCount}</td>
                          <td className="col-num-right">
                            <span className="recap-total-hours num">{row.totalHours}</span>
                            <span className="recap-total-unit"> JP</span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredRecap.length > 0 && (
                  <tfoot>
                    <tr className="table-summary-row">
                      <td colSpan={2}>Total ({filteredSummary.teacherCount} guru)</td>
                      <td>{filteredSummary.classCount} kelas diajar</td>
                      <td className="col-num-center num">{filteredSummary.totalClassSlots}</td>
                      <td className="col-num-right">
                        <span className="num">{filteredSummary.totalHours}</span> JP
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <div className="panel-table-foot num">
              <span>
                Menampilkan {Math.min(pageSize, filteredRecap.length)} dari {filteredRecap.length} guru
              </span>
              <span>
                {filteredSummary.classCount} kelas · {filteredSummary.totalHours} JP / minggu
              </span>
            </div>
          </section>
        </div>

        <div className="recap-print-only" aria-hidden="true">
          <PrintReportHeader
            schoolSetting={schoolSetting}
            title="Rekap Jadwal Mengajar (Matriks)"
            subtitle={printSubtitle}
          />
          <table className="recap-print-matrix">
            <thead>
              <tr>
                <th scope="col" className="recap-matrix-slot-th">Jam Ke-</th>
                {matrixDayOrder.map((day) => (
                  <th key={day} scope="col">
                    {DAY_LABELS[day] ?? `Hari ${day}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: matrixSlotCount }, (_, idx) => {
                const slot = idx + 1;
                return (
                  <tr key={slot}>
                    <th scope="row" className="recap-matrix-slot-th">
                      <div>Jam {slot}</div>
                      {matrixSlotRanges[idx] && (
                        <div className="recap-matrix-slot-time num">{matrixSlotRanges[idx]}</div>
                      )}
                    </th>
                    {matrixDayOrder.map((day) => {
                      const items = filteredMatrixSchedules
                        .filter((row) => row.dayOfWeek === day && parseSlotNums(row.jamKe).includes(slot))
                        .sort((a, b) => a.kelas.localeCompare(b.kelas, 'id', { numeric: true }));
                      return (
                        <td key={day} className="recap-matrix-cell">
                          {items.length > 0 && (
                            <div className="recap-matrix-items">
                              {items.map((item) => (
                                <div
                                  key={`${item.id}-${slot}`}
                                  className="recap-matrix-card"
                                  style={teacherToneStyle(item.teacherId)}
                                >
                                  {`${item.teacherName} — ${abbreviateMapel(item.mapel)} · ${item.kelas || '-'}`}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <PrintReportFooter schoolSetting={schoolSetting} signedDateIso={todayIso} />
        </div>
      </div>
    </>
  );
}
