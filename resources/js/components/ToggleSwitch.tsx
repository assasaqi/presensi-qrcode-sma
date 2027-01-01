import type { ReactNode } from 'react';

interface StatusSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
  title?: string;
  id?: string;
  className?: string;
}

/** Saklar status ringkas untuk tabel & toolbar (hanya tampilan saklar geser). */
export function StatusSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
  title,
  id,
  className = '',
}: StatusSwitchProps) {
  return (
    <label
      className={`toggle-switch${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}${
        className ? ` ${className}` : ''
      }`}
      title={title}
    >
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="toggle-switch-input"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="toggle-switch-track" aria-hidden="true">
        <span className="toggle-switch-thumb" />
      </span>
    </label>
  );
}

interface ToggleFieldProps extends Omit<StatusSwitchProps, 'title'> {
  label: ReactNode;
  description?: ReactNode;
}

/** Baris label + saklar On/Off untuk formulir pengaturan. */
export function ToggleField({
  label,
  description,
  checked,
  onChange,
  ariaLabel,
  disabled = false,
  id,
  className = '',
}: ToggleFieldProps) {
  return (
    <label
      className={`toggle-field${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}${
        className ? ` ${className}` : ''
      }`}
    >
      <span className="toggle-field-copy">
        <span className="toggle-field-label">{label}</span>
        {description ? <span className="toggle-field-desc">{description}</span> : null}
      </span>
      <span className="toggle-field-control">
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="toggle-switch-input"
          checked={checked}
          disabled={disabled}
          aria-label={ariaLabel}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="toggle-switch-track" aria-hidden="true">
          <span className="toggle-switch-thumb" />
        </span>
      </span>
    </label>
  );
}
