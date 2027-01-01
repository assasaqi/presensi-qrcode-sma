import { Key } from '@phosphor-icons/react';
import { FormEvent, useState } from 'react';
import { ToggleField } from '../components/ToggleSwitch';
import { Head, useAppForm as useForm, usePage } from '../lib/navigation';
import { SharedPageProps } from '../types/attendance';

export default function GantiPasswordPage() {
  const { props } = usePage<SharedPageProps>();
  const username = props.auth.user?.username ?? '';
  const [showPasswords, setShowPasswords] = useState(false);
  const { data, setData, post, processing, errors } = useForm({
    current_password: '',
    password: '',
    password_confirmation: '',
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    post('/account/change-password');
  };

  return (
    <>
      <Head title="Ganti Kata Sandi" />

      <div className="report-page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Ganti Kata Sandi</h1>
            <p className="page-subtitle">
              Perbarui kata sandi akun {username ? <span className="mono">{username}</span> : 'Anda'} untuk
              melanjutkan.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="panel"
          style={{ maxInlineSize: '34rem' }}
          aria-label="Formulir Ganti Kata Sandi"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
            <Key size={20} className="icon-amber" aria-hidden="true" />
            <h2 className="panel-title panel-title-tight">Keamanan Akun</h2>
          </div>
          <div className="cell-sub" style={{ marginBottom: '1rem' }}>
            Kata sandi baru minimal 6 karakter dan berbeda dari kata sandi saat ini.
          </div>

          <div className="form-stack">
            <div className="field">
              <label htmlFor="cp-current">Kata Sandi Saat Ini</label>
              <input
                id="cp-current"
                type={showPasswords ? 'text' : 'password'}
                className="control-input"
                placeholder="Masukkan kata sandi saat ini"
                value={data.current_password}
                onChange={(event) => setData('current_password', event.target.value)}
                autoComplete="current-password"
                required
              />
              {errors.current_password && <span className="error-msg">{errors.current_password}</span>}
            </div>

            <div className="field">
              <label htmlFor="cp-new">Kata Sandi Baru</label>
              <input
                id="cp-new"
                type={showPasswords ? 'text' : 'password'}
                className="control-input"
                placeholder="Minimal 6 karakter"
                value={data.password}
                onChange={(event) => setData('password', event.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />
              {errors.password && <span className="error-msg">{errors.password}</span>}
            </div>

            <div className="field">
              <label htmlFor="cp-confirm">Konfirmasi Kata Sandi Baru</label>
              <input
                id="cp-confirm"
                type={showPasswords ? 'text' : 'password'}
                className="control-input"
                placeholder="Ulangi kata sandi baru"
                value={data.password_confirmation}
                onChange={(event) => setData('password_confirmation', event.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />
              {errors.password_confirmation && (
                <span className="error-msg">{errors.password_confirmation}</span>
              )}
            </div>

            <ToggleField
              label="Tampilkan kata sandi"
              ariaLabel="Tampilkan kata sandi"
              checked={showPasswords}
              onChange={setShowPasswords}
            />

            <div className="form-actions">
              <button type="submit" className="btn btn-primary btn-sm" disabled={processing}>
                <span>{processing ? 'Menyimpan...' : 'Simpan Kata Sandi'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
