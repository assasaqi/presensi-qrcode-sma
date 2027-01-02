import { PencilSimple, Plus, Printer, Trash } from '@phosphor-icons/react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useAppForm as useForm, useAppNavigation, usePage } from '../lib/navigation';
import { getTodayIso } from '../services/date';
import { SharedPageProps, Subject } from '../types/attendance';
import { NativeDialog } from './NativeDialog';
import { DEFAULT_PAGE_SIZE, PageSizeSelect } from './PageSizeSelect';
import { PrintReportFooter, PrintReportHeader } from './PrintReportHeader';
import { RowActionMenu } from './RowActionMenu';
import { SortableTh } from './SortableTh';
import { StatusSwitch } from './ToggleSwitch';

export const CURRICULUM_OPTIONS = ['Kurikulum Merdeka'] as const;

export const SUBJECT_GROUP_OPTIONS = [
  'Wajib',
  'Pilihan',
  'Muatan Lokal',
  'Kokurikuler',
  'Layanan',
  'Umum',
] as const;

export const SUBJECT_MAJOR_OPTIONS = ['Semua', 'UMUM', 'IPA', 'IPS', 'Bahasa'] as const;

const formatCurriculumLabel = (name: string): string =>
  name.replace(/\s*\([A-Za-z0-9]{2,8}\)\s*$/g, '').trim() || name;

type SubjectSortKey = 'name' | 'groupName' | 'major' | 'jjm';

function isLegacyK13Curriculum(value: string): boolean {
  return /kurikulum\s*2013|k13/i.test(value);
}

interface SubjectsPanelProps {
  subjects: Subject[];
  activeCurriculum?: string;
  canManage?: boolean;
  showHeading?: boolean;
}

interface ConfirmDeleteSubjectState {
  id: number;
  name: string;
  curriculum: string;
}

export function SubjectsPanel({
  subjects,
  activeCurriculum,
  canManage = true,
  showHeading = true,
}: SubjectsPanelProps) {
  const { props } = usePage<SharedPageProps>();
  const { mutate } = useAppNavigation();
  const { schoolSetting } = props;

  const resolvedActiveCurriculum =
    (activeCurriculum ?? schoolSetting?.activeCurriculum ?? '').trim() || CURRICULUM_OPTIONS[0];

  const curriculumOptions = useMemo(() => {
    const set = new Set<string>(CURRICULUM_OPTIONS);
    if (resolvedActiveCurriculum && !isLegacyK13Curriculum(resolvedActiveCurriculum)) {
      set.add(resolvedActiveCurriculum);
    }
    for (const s of subjects) {
      const cur = s.curriculum.trim();
      if (cur && !isLegacyK13Curriculum(cur)) {
        set.add(cur);
      }
    }
    return Array.from(set);
  }, [subjects, resolvedActiveCurriculum]);

  const [selectedCurriculum, setSelectedCurriculum] = useState<string>(() =>
    curriculumOptions.includes(resolvedActiveCurriculum)
      ? resolvedActiveCurriculum
      : (curriculumOptions[0] ?? CURRICULUM_OPTIONS[0]),
  );
  const [subjSearch, setSubjSearch] = useState('');
  const [subjPerPage, setSubjPerPage] = useState<number>(DEFAULT_PAGE_SIZE);
  const [subjSort, setSubjSort] = useState<{ key: SubjectSortKey; dir: 'asc' | 'desc' }>({
    key: 'name',
    dir: 'asc',
  });
  const [subjModalOpen, setSubjModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConfirmDeleteSubjectState | null>(null);
  const [activatingCurriculum, setActivatingCurriculum] = useState(false);

  useEffect(() => {
    if (!curriculumOptions.includes(selectedCurriculum)) {
      setSelectedCurriculum(curriculumOptions[0] ?? CURRICULUM_OPTIONS[0]);
    }
  }, [curriculumOptions, selectedCurriculum]);

  const subjectForm = useForm({
    curriculum: selectedCurriculum,
    name: '',
    group_name: 'Wajib',
    major: 'Semua',
    jjm: '2',
  });

  const filteredSubjects = useMemo(() => {
    const q = subjSearch.trim().toLowerCase();
    const list = subjects.filter((s) => {
      if (s.curriculum !== selectedCurriculum) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.groupName.toLowerCase().includes(q) ||
        s.major.toLowerCase().includes(q) ||
        String(s.jjm).includes(q)
      );
    });
    const collator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });
    const factor = subjSort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (subjSort.key === 'jjm') {
        return factor * (a.jjm - b.jjm) || collator.compare(a.name, b.name);
      }
      const primary = collator.compare(String(a[subjSort.key]), String(b[subjSort.key]));
      return primary !== 0 ? factor * primary : collator.compare(a.name, b.name);
    });
  }, [subjects, selectedCurriculum, subjSearch, subjSort]);

  const totalSubjectJjm = useMemo(
    () => filteredSubjects.reduce((sum, item) => sum + item.jjm, 0),
    [filteredSubjects],
  );

  const toggleSubjSort = (key: SubjectSortKey) => {
    setSubjSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'asc' },
    );
  };

  const openSubjCreate = () => {
    setEditingSubject(null);
    subjectForm.clearErrors();
    subjectForm.setData({
      curriculum: selectedCurriculum,
      name: '',
      group_name: 'Wajib',
      major: 'Semua',
      jjm: '2',
    });
    setSubjModalOpen(true);
  };

  const openSubjEdit = (s: Subject) => {
    setEditingSubject(s);
    subjectForm.clearErrors();
    subjectForm.setData({
      curriculum: s.curriculum,
      name: s.name,
      group_name: s.groupName,
      major: s.major,
      jjm: String(s.jjm),
    });
    setSubjModalOpen(true);
  };

  const submitSubject = (e: FormEvent) => {
    e.preventDefault();
    const opts = { preserveScroll: true, onSuccess: () => setSubjModalOpen(false) };
    if (editingSubject) {
      subjectForm.put(`/subjects/${editingSubject.id}`, opts);
    } else {
      subjectForm.post('/subjects', opts);
    }
  };

  const handleActivateCurriculum = () => {
    if (!canManage || activatingCurriculum || selectedCurriculum === resolvedActiveCurriculum) return;
    setActivatingCurriculum(true);
    void mutate(
      'PUT',
      '/settings/school',
      {
        section: 'curriculum',
        active_curriculum: selectedCurriculum,
      },
      {
        preserveScroll: true,
        onFinish: () => setActivatingCurriculum(false),
      },
    );
  };

  const isSelectedActive = selectedCurriculum === resolvedActiveCurriculum;
  const todayIso = getTodayIso();
  const subjectsPrintSubtitle = [
    formatCurriculumLabel(selectedCurriculum),
    `${filteredSubjects.length} mata pelajaran · Total ${totalSubjectJjm} JP`,
  ].join(' · ');

  const groupChoices = useMemo(() => {
    const current = subjectForm.data.group_name.trim();
    if (current && !SUBJECT_GROUP_OPTIONS.includes(current as (typeof SUBJECT_GROUP_OPTIONS)[number])) {
      return [current, ...SUBJECT_GROUP_OPTIONS];
    }
    return [...SUBJECT_GROUP_OPTIONS];
  }, [subjectForm.data.group_name]);

  const majorChoices = useMemo(() => {
    const current = subjectForm.data.major.trim();
    if (current && !SUBJECT_MAJOR_OPTIONS.includes(current as (typeof SUBJECT_MAJOR_OPTIONS)[number])) {
      return [current, ...SUBJECT_MAJOR_OPTIONS];
    }
    return [...SUBJECT_MAJOR_OPTIONS];
  }, [subjectForm.data.major]);

  return (
    <>
      <style>{`@page { size: A4 portrait; margin: 20mm; @top-left { content: none; } @top-center { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } }`}</style>
      <PrintReportHeader
        schoolSetting={schoolSetting}
        title="Daftar Mata Pelajaran & Beban JJM"
        subtitle={subjectsPrintSubtitle}
      />

      {!showHeading && (
        <div className="page-header-actions panel-table-actions no-print" role="region" aria-label="Aksi data mata pelajaran">
          <button type="button" className="btn btn-sm" onClick={() => window.print()}>
            <Printer size={16} className="icon-indigo" aria-hidden="true" />
            <span>Cetak</span>
          </button>
          {canManage && (
            <button type="button" className="btn btn-primary btn-sm" onClick={openSubjCreate}>
              <md-ripple />
              <Plus size={16} aria-hidden="true" />
              <span>Tambah</span>
            </button>
          )}
        </div>
      )}

      <section className="panel-table" aria-label="Daftar Mata Pelajaran SMA">
        {showHeading && (
          <div className="panel-table-head subjects-table-head no-print">
            <div style={{ minInlineSize: 0 }}>
              <h2 className="panel-table-title">Daftar Mata Pelajaran</h2>
              <div className="panel-table-meta">Kelola daftar mata pelajaran SMA per kurikulum dan beban jam mengajar (JJM)</div>
            </div>
            <div className="panel-table-actions subjects-header-actions">
              <button type="button" className="btn btn-sm" onClick={() => window.print()}>
                <Printer size={16} className="icon-indigo" aria-hidden="true" />
                <span>Cetak</span>
              </button>
              {canManage && (
                <button type="button" className="btn btn-primary btn-sm" onClick={openSubjCreate}>
                  <md-ripple />
                  <Plus size={16} aria-hidden="true" />
                  <span>Tambah</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="panel-table-head subjects-filter-head no-print">
          <div className="panel-table-filters subjects-table-filters" role="region" aria-label="Filter Mata Pelajaran">
            <div className="field filter-select-curriculum">
              <label htmlFor="subj-curriculum-filter" className="visually-hidden">
                Kurikulum
              </label>
              <select
                id="subj-curriculum-filter"
                className="control-input"
                value={selectedCurriculum}
                onChange={(e) => setSelectedCurriculum(e.target.value)}
              >
                {curriculumOptions.map((cur) => (
                  <option key={cur} value={cur}>
                    {formatCurriculumLabel(cur)}
                  </option>
                ))}
              </select>
            </div>

            <StatusSwitch
              checked={isSelectedActive}
              disabled={!canManage || isSelectedActive || activatingCurriculum}
              ariaLabel={`Kurikulum ${selectedCurriculum}: ${isSelectedActive ? 'Aktif' : 'Nonaktif'}`}
              title={
                isSelectedActive
                  ? `${selectedCurriculum} sedang aktif untuk jadwal mengajar`
                  : `Aktifkan ${selectedCurriculum} sebagai kurikulum utama`
              }
              onChange={(next) => {
                if (next && !isSelectedActive) handleActivateCurriculum();
              }}
            />

            <PageSizeSelect
              id="subj-per-page"
              value={subjPerPage}
              onChange={setSubjPerPage}
              ariaLabel="Jumlah baris mata pelajaran"
            />

            <search className="field filter-search">
              <label htmlFor="subj-search" className="visually-hidden">
                Cari mata pelajaran
              </label>
              <input
                id="subj-search"
                type="search"
                className="control-input"
                placeholder="Cari mata pelajaran, kelompok, jurusan..."
                value={subjSearch}
                onChange={(e) => setSubjSearch(e.target.value)}
              />
            </search>
          </div>
        </div>

        <div className="table-wrapper" tabIndex={0} role="region" aria-label="Tabel mata pelajaran">
          <table className="report-table">
            <thead>
              <tr>
                <th scope="col" className="col-num-center" style={{ inlineSize: '2.75rem' }}>No</th>
                <SortableTh
                  label="Mata Pelajaran"
                  className="col-name-wide"
                  sortKey="name"
                  sort={subjSort}
                  onToggle={() => toggleSubjSort('name')}
                />
                <SortableTh
                  label="Kelompok"
                  sortKey="groupName"
                  sort={subjSort}
                  onToggle={() => toggleSubjSort('groupName')}
                />
                <SortableTh
                  label="Jurusan"
                  sortKey="major"
                  sort={subjSort}
                  onToggle={() => toggleSubjSort('major')}
                />
                <SortableTh
                  label="JJM"
                  className="col-num-center"
                  sortKey="jjm"
                  sort={subjSort}
                  onToggle={() => toggleSubjSort('jjm')}
                />
                {canManage && (
                  <th scope="col" className="col-num-right no-print" style={{ inlineSize: '4.75rem', whiteSpace: 'nowrap' }}>
                    Aksi
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredSubjects.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 6 : 5} className="empty-row">
                    {subjSearch.trim()
                      ? 'Tidak ada mata pelajaran yang cocok dengan pencarian.'
                      : 'Belum ada mata pelajaran untuk kurikulum ini.'}
                  </td>
                </tr>
              ) : (
                filteredSubjects.map((s, idx) => {
                  const inLimit = idx < subjPerPage;
                  return (
                    <tr key={s.id} className={inLimit ? undefined : 'print-only-row'}>
                      <td className="num">{idx + 1}</td>
                      <td className="col-name-wide" style={{ fontWeight: 600 }}>
                        <span className="cell-two-lines">{s.name}</span>
                      </td>
                      <td className="cell-wrap">{s.groupName}</td>
                      <td className="cell-wrap">{s.major}</td>
                      <td className="num col-num-center">{s.jjm} JP</td>
                      {canManage && (
                        <td className="no-print" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <RowActionMenu
                            ariaLabel={`Aksi mapel ${s.name}`}
                            actions={[
                              {
                                key: 'edit',
                                label: 'Edit',
                                iconOnly: true,
                                icon: <PencilSimple size={14} aria-hidden="true" />,
                                onClick: () => openSubjEdit(s),
                              },
                              {
                                key: 'delete',
                                label: 'Hapus',
                                iconOnly: true,
                                tone: 'danger',
                                icon: <Trash size={14} aria-hidden="true" />,
                                onClick: () =>
                                  setDeleteTarget({
                                    id: s.id,
                                    name: s.name,
                                    curriculum: s.curriculum,
                                  }),
                              },
                            ]}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredSubjects.length > 0 && (
              <tfoot>
                <tr className="table-summary-row">
                  <td colSpan={4}>Total ({filteredSubjects.length} mata pelajaran)</td>
                  <td className="col-num-center num">{totalSubjectJjm} JP</td>
                  {canManage && <td className="no-print" />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <div className="panel-table-foot no-print num">
          <span>
            {filteredSubjects.length === 0
              ? '0 mata pelajaran'
              : `Menampilkan ${Math.min(subjPerPage, filteredSubjects.length)} dari ${filteredSubjects.length} mapel`}
          </span>
          <span>Total {totalSubjectJjm} JP</span>
        </div>
      </section>
      <PrintReportFooter schoolSetting={schoolSetting} signedDateIso={todayIso} />

      <NativeDialog
        open={subjModalOpen}
        onClose={() => setSubjModalOpen(false)}
        title={editingSubject ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
      >
        <form onSubmit={submitSubject}>
          <div className="form-stack">
            <div className="field">
              <label htmlFor="subj-curriculum">Kurikulum</label>
              <select
                id="subj-curriculum"
                className="control-input"
                value={subjectForm.data.curriculum}
                onChange={(e) => subjectForm.setData('curriculum', e.target.value)}
                required
              >
                {curriculumOptions.map((cur) => (
                  <option key={cur} value={cur}>
                    {formatCurriculumLabel(cur)}
                  </option>
                ))}
              </select>
              {subjectForm.errors.curriculum && (
                <span className="error-msg">{subjectForm.errors.curriculum}</span>
              )}
            </div>

            <div className="field">
              <label htmlFor="subj-name">Nama Mata Pelajaran</label>
              <input
                id="subj-name"
                type="text"
                className="control-input"
                placeholder="cth. Matematika / Fisika / Koding & Kecerdasan Artifisial"
                value={subjectForm.data.name}
                onChange={(e) => subjectForm.setData('name', e.target.value)}
                required
              />
              {subjectForm.errors.name && (
                <span className="error-msg">{subjectForm.errors.name}</span>
              )}
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="subj-group">Kelompok</label>
                <select
                  id="subj-group"
                  className="control-input"
                  value={subjectForm.data.group_name}
                  onChange={(e) => subjectForm.setData('group_name', e.target.value)}
                  required
                >
                  {groupChoices.map((group) => (
                    <option key={group} value={group}>
                      {group}
                    </option>
                  ))}
                </select>
                {subjectForm.errors.group_name && (
                  <span className="error-msg">{subjectForm.errors.group_name}</span>
                )}
              </div>

              <div className="field">
                <label htmlFor="subj-major">Jurusan / Peminatan</label>
                <select
                  id="subj-major"
                  className="control-input"
                  value={subjectForm.data.major}
                  onChange={(e) => subjectForm.setData('major', e.target.value)}
                  required
                >
                  {majorChoices.map((major) => (
                    <option key={major} value={major}>
                      {major}
                    </option>
                  ))}
                </select>
                {subjectForm.errors.major && (
                  <span className="error-msg">{subjectForm.errors.major}</span>
                )}
              </div>
            </div>

            <div className="field">
              <label htmlFor="subj-jjm">JJM (Jam Pelajaran per Minggu)</label>
              <input
                id="subj-jjm"
                type="number"
                min={1}
                max={20}
                className="control-input num"
                value={subjectForm.data.jjm}
                onChange={(e) => subjectForm.setData('jjm', e.target.value)}
                required
              />
              {subjectForm.errors.jjm && (
                <span className="error-msg">{subjectForm.errors.jjm}</span>
              )}
            </div>
          </div>

          <div className="dialog-footer dialog-footer-inline">
            <button type="button" className="btn btn-sm" onClick={() => setSubjModalOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={subjectForm.processing}>
              <span>{subjectForm.processing ? 'Menyimpan...' : 'Simpan'}</span>
            </button>
          </div>
        </form>
      </NativeDialog>

      <NativeDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Mata Pelajaran"
      >
        <p style={{ margin: 0 }}>
          Hapus mata pelajaran <strong>{deleteTarget?.name}</strong> ({deleteTarget?.curriculum})?
        </p>
        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="btn btn-sm" onClick={() => setDeleteTarget(null)}>
            Batal
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => {
              const target = deleteTarget;
              setDeleteTarget(null);
              if (target) {
                void mutate('DELETE', `/subjects/${target.id}`);
              }
            }}
          >
            <span>Hapus</span>
          </button>
        </div>
      </NativeDialog>
    </>
  );
}
