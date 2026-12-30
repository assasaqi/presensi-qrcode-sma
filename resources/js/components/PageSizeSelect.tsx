import { useId } from 'react';

export const DEFAULT_PAGE_SIZE = 25;
export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

interface PageSizeSelectProps {
  id?: string;
  value: number;
  onChange: (nextSize: number) => void;
  ariaLabel?: string;
  options?: readonly number[];
  className?: string;
}

/**
 * Dropdown pemilih jumlah baris tabel yang tampil di layar (default 25 baris).
 */
export function PageSizeSelect({
  id,
  value,
  onChange,
  ariaLabel = 'Jumlah baris per tampilan',
  options = PAGE_SIZE_OPTIONS,
  className,
}: PageSizeSelectProps) {
  const generatedId = useId();
  const selectId = id ?? `page-size-${generatedId.replace(/:/g, '')}`;

  return (
    <div className={['field filter-select-per-page', className].filter(Boolean).join(' ')}>
      <label htmlFor={selectId} className="visually-hidden">
        {ariaLabel}
      </label>
      <select
        id={selectId}
        className="control-input num"
        aria-label={ariaLabel}
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value) || DEFAULT_PAGE_SIZE)}
      >
        {options.map((n) => (
          <option key={n} value={n}>
            {n} baris
          </option>
        ))}
      </select>
    </div>
  );
}
