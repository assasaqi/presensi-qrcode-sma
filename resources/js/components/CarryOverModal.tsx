import { ArrowsDownUp } from '@phosphor-icons/react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useAppNavigation } from '../lib/navigation';
import { getJson } from '../services/http';
import { AcademicYear } from '../types/attendance';
import { NativeDialog } from './NativeDialog';

export type CarryOverType = 'classes' | 'students' | 'teaching_schedules' | 'picket_schedules';

interface CarryOverPreviewItem {
  id: number;
  label: string;
  sublabel: string;
  alreadyExists: boolean;
}

interface CarryOverModalProps {
  open: boolean;
  onClose: () => void;
  type: CarryOverType;
  typeLabel: string;
  academicYears: AcademicYear[];
  activeAcademicYear: AcademicYear | null;
}

function extractYearStart(year: Pick<AcademicYear, 'name' | 'startDate'>): number {
  const m = /^(\d{4})/.exec(year.name.trim());
  if (m) return Number(m[1]);
  const d = /^(\d{4})/.exec((year.startDate ?? '').trim());
  if (d) return Number(d[1]);
  return 0;
}

/** Urutkan dua periode tahun ajaran (< 0 jika `a` lebih awal daripada `b`). */
export function compareAcademicYearPeriods(
  a: Pick<AcademicYear, 'id' | 'name' | 'semester' | 'startDate'>,
  b: Pick<AcademicYear, 'id' | 'name' | 'semester' | 'startDate'>,
): number {
  const yearDiff = extractYearStart(a) - extractYearStart(b);
  if (yearDiff !== 0) return yearDiff;
  const semA = a.semester === 'genap' ? 1 : 0;
  const semB = b.semester === 'genap' ? 1 : 0;
  if (semA !== semB) return semA - semB;
  const dateDiff = (a.startDate ?? '').localeCompare(b.startDate ?? '');
  if (dateDiff !== 0) return dateDiff;
  return a.id - b.id;
}

/** Batasi daftar sumber Tarik Data hanya pada periode sebelum tahun ajaran aktif. */
export function filterPreviousAcademicYears(
  years: AcademicYear[],
  activeYear: AcademicYear | null | undefined,
): AcademicYear[] {
  if (!activeYear) return [];
  return years
    .filter((y) => y.id !== activeYear.id && compareAcademicYearPeriods(y, activeYear) < 0)
    .sort((a, b) => compareAcademicYearPeriods(b, a));
}

export function CarryOverModal({
  open,
  onClose,
  type,
  typeLabel,
  academicYears,
  activeAcademicYear,
}: CarryOverModalProps) {
  const { mutate } = useAppNavigation();

  const previousYears = useMemo(
    () => filterPreviousAcademicYears(academicYears, activeAcademicYear),
    [academicYears, activeAcademicYear],
  );

  const [sourceYearId, setSourceYearId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<CarryOverPreviewItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setErrorMsg(null);
    setSourceYearId(previousYears[0] ? String(previousYears[0].id) : '');
  }, [open, previousYears]);

  useEffect(() => {
    if (!open || !sourceYearId) {
      setItems([]);
      setSelectedIds([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    getJson<{ items: CarryOverPreviewItem[] }>(
      `/api/carry-over/preview?type=${encodeURIComponent(type)}&source_year_id=${encodeURIComponent(sourceYearId)}`,
    )
      .then((res) => {
        if (cancelled) return;
        const list = res.items ?? [];
        setItems(list);
        setSelectedIds(list.filter((it) => !it.alreadyExists).map((it) => it.id));
      })
      .catch((err) => {
        if (cancelled) return;
        setItems([]);
        setSelectedIds([]);
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data sumber.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, type, sourceYearId]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) => it.label.toLowerCase().includes(q) || it.sublabel.toLowerCase().includes(q),
    );
  }, [items, search]);

  const selectableFiltered = useMemo(
    () => filteredItems.filter((it) => !it.alreadyExists),
    [filteredItems],
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    selectableFiltered.length > 0 && selectableFiltered.every((it) => selectedSet.has(it.id));

  const toggleAll = () => {
    if (allFilteredSelected) {
      const drop = new Set(selectableFiltered.map((it) => it.id));
      setSelectedIds((prev) => prev.filter((id) => !drop.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const it of selectableFiltered) next.add(it.id);
      setSelectedIds(Array.from(next));
    }
  };

  const toggleItem = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!sourceYearId || selectedIds.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    void mutate(
      'POST',
      '/carry-over',
      {
        type,
        source_year_id: Number(sourceYearId),
        item_ids: selectedIds,
      },
      {
        preserveScroll: true,
        onSuccess: () => onClose(),
        onError: (errors) => {
          const msg = Object.values(errors)[0];
          if (msg) setErrorMsg(msg);
        },
        onFinish: () => setSubmitting(false),
      },
    );
  };

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title={`Tarik Data ${typeLabel}`}
    >
      <form onSubmit={handleSubmit}>
        <div className="form-stack">
          {previousYears.length === 0 ? (
            <p className="cell-sub" style={{ margin: 0 }}>
              Belum ada periode sebelum tahun ajaran aktif yang dapat dijadikan sumber tarik data.
            </p>
          ) : (
            <>
              <div className="field">
                <label htmlFor="co-source-year">Dari Periode Sebelumnya</label>
                <select
                  id="co-source-year"
                  className="control-input"
                  value={sourceYearId}
                  onChange={(e) => setSourceYearId(e.target.value)}
                >
                  {previousYears.map((y) => (
                    <option key={y.id} value={String(y.id)}>
                      {y.name} ({y.semester === 'genap' ? 'Genap' : 'Ganjil'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="carry-over-toolbar">
                <input
                  type="search"
                  className="control-input"
                  placeholder={`Cari ${typeLabel.toLowerCase()}...`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={selectableFiltered.length === 0 || loading}
                  onClick={toggleAll}
                >
                  {allFilteredSelected ? 'Batal Pilih' : 'Pilih Semua'}
                </button>
              </div>

              {errorMsg && <span className="error-msg">{errorMsg}</span>}

              <div className="carry-over-list" role="group" aria-label={`Daftar ${typeLabel}`}>
                {loading ? (
                  <div className="carry-over-empty">Memuat daftar data...</div>
                ) : filteredItems.length === 0 ? (
                  <div className="carry-over-empty">
                    {items.length === 0
                      ? `Tidak ada data ${typeLabel.toLowerCase()} pada periode ini.`
                      : 'Tidak ada item yang cocok.'}
                  </div>
                ) : (
                  filteredItems.map((it) => {
                    const checked = selectedSet.has(it.id);
                    return (
                      <label
                        key={it.id}
                        className={`carry-over-item${checked ? ' is-checked' : ''}${it.alreadyExists ? ' is-existing' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={it.alreadyExists}
                          onChange={() => toggleItem(it.id)}
                        />
                        <span className="carry-over-item-text">
                          <span className="carry-over-item-label">{it.label}</span>
                          {it.sublabel && <span className="carry-over-item-sub">{it.sublabel}</span>}
                        </span>
                        {it.alreadyExists && <span className="carry-over-badge">Sudah ada</span>}
                      </label>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Batal
          </button>
          {previousYears.length > 0 && (
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={submitting || loading || selectedIds.length === 0}
            >
              <ArrowsDownUp size={15} aria-hidden="true" />
              <span>{submitting ? 'Menarik...' : `Tarik (${selectedIds.length})`}</span>
            </button>
          )}
        </div>
      </form>
    </NativeDialog>
  );
}
