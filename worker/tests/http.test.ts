import { describe, expect, it } from 'vitest';
import { changePasswordAction, verifyKioskExitAction } from '../src/actions/auth';
import type { Ctx } from '../src/context';
import { hashSecret, verifySecret } from '../src/crypto';
import { app } from '../src/index';
import type { AuthUser, Env } from '../src/types';

const CSRF = 'test-csrf-token-1234567890';

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SECRET_KEY: 'test-secret',
  ASSETS: {
    fetch: async () =>
      new Response('<!doctype html><div id="app"></div>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
  },
} as unknown as Env;

function mutationHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'X-XSRF-TOKEN': CSRF,
    Cookie: `XSRF-TOKEN=${CSRF}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

describe('HTTP routing & middleware', () => {
  it('GET aset statis diteruskan ke ASSETS tanpa cookie sesi', async () => {
    const res = await app.request('/assets/index-abc.js', {}, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="app"');
  });

  it('GET halaman (non-Inertia) → index.html SPA', async () => {
    const res = await app.request('/dashboard', {}, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="app"');
  });

  it('GET / → index.html SPA', async () => {
    const res = await app.request('/', {}, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="app"');
  });

  it('trailing slash endpoint API dirapikan (307)', async () => {
    const res = await app.request('/api/attendance/today/?date=2026-12-18', {}, env);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/api/attendance/today?date=2026-12-18');
  });

  it('mutasi tanpa token CSRF → 419', async () => {
    const res = await app.request(
      '/login',
      { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } },
      env,
    );
    expect(res.status).toBe(419);
    const body = (await res.json()) as { message: string };
    expect(body.message.toLowerCase()).toContain('muat ulang');
  });

  it('POST /kiosk/verify-exit tanpa sesi → 401 JSON { ok: false }', async () => {
    const res = await app.request(
      '/kiosk/verify-exit',
      {
        method: 'POST',
        headers: mutationHeaders({ 'cf-connecting-ip': '198.51.100.2' }),
        body: JSON.stringify({ credential: '1234' }),
      },
      env,
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { ok: boolean; message: string };
    expect(body.ok).toBe(false);
    expect(body.message).toBe('Sesi tidak ditemukan.');
  });

  it('POST /api/attendance/scan tanpa sesi → 401 JSON', async () => {
    const res = await app.request(
      '/api/attendance/scan',
      {
        method: 'POST',
        headers: mutationHeaders({ 'cf-connecting-ip': '198.51.100.3' }),
        body: JSON.stringify({ qr_token: 'STD-abc' }),
      },
      env,
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('GET /api/tidak-ada → 404 JSON, bukan index.html', async () => {
    const res = await app.request('/api/tidak-ada', { headers: { Accept: 'application/json' } }, env);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('POST /account/change-password tanpa sesi → 401 JSON', async () => {
    const res = await app.request(
      '/account/change-password',
      {
        method: 'POST',
        headers: mutationHeaders({ 'cf-connecting-ip': '198.51.100.4' }),
        body: JSON.stringify({
          current_password: 'lama',
          password: 'baru123',
          password_confirmation: 'baru123',
        }),
      },
      env,
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { ok: boolean; message: string };
    expect(body.ok).toBe(false);
  });

  it('POST /api/account/change-password tanpa sesi → 401 JSON', async () => {
    const res = await app.request(
      '/api/account/change-password',
      {
        method: 'POST',
        headers: mutationHeaders({ 'cf-connecting-ip': '198.51.100.5' }),
        body: JSON.stringify({
          current_password: 'lama',
          password: 'baru123',
          password_confirmation: 'baru123',
        }),
      },
      env,
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('GET /ganti-password dan /settings/notifications → index.html SPA', async () => {
    for (const path of ['/ganti-password', '/settings/notifications']) {
      const res = await app.request(path, {}, env);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('id="app"');
    }
  });
});

function fakeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 77,
    name: 'Petugas Uji',
    username: 'petugas-uji',
    role: 'piket',
    teacher_id: null,
    kiosk_pin_hash: null,
    photoUrl: null,
    is_active: true,
    mustChangePassword: false,
    homeroomClassIds: [],
    additionalTasks: [],
    isWakaKurikulum: false,
    isStudentPicketToday: false,
    ...overrides,
  };
}

function jsonCtx(user: AuthUser, body: Record<string, unknown>, db: unknown): Ctx {
  const url = new URL('https://example.test/account/change-password');
  return {
    env: {} as Env,
    db,
    req: new Request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    url,
    user,
    csrf: 'test-csrf',
    csrfIsNew: false,
    secure: true,
    wantsInertia: false,
    wantsJson: true,
    cookies: [],
  };
}

describe('Keamanan kata sandi & throttle kiosk', () => {
  it('verify-exit dibatasi 5 percobaan per menit per PIN', async () => {
    const user = fakeAuthUser({ id: 9101 });
    const db = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: { password_hash: null, kiosk_pin_hash: null }, error: null };
                  },
                };
              },
            };
          },
        };
      },
    };
    const credential = `salah-${Date.now()}-pin`;
    for (let i = 0; i < 5; i += 1) {
      const res = await verifyKioskExitAction(jsonCtx(user, { credential }, db));
      expect(res.status).toBe(422);
    }
    await expect(verifyKioskExitAction(jsonCtx(user, { credential }, db))).rejects.toMatchObject({
      status: 429,
    });
  });

  it('change-password memverifikasi kata sandi lama, memperbarui hash, dan menghapus must_change_password', async () => {
    const oldHash = await hashSecret('SandiLama!123', 1000);
    const updates: Record<string, unknown>[] = [];
    const db = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: { password_hash: oldHash, teacher_id: null }, error: null };
                  },
                };
              },
            };
          },
          update(payload: Record<string, unknown>) {
            updates.push(payload);
            return {
              async eq() {
                return { error: null };
              },
            };
          },
        };
      },
    };
    const user = fakeAuthUser({ id: 9102, mustChangePassword: true });
    const res = await changePasswordAction(
      jsonCtx(
        user,
        {
          current_password: 'SandiLama!123',
          password: 'SandiBaru!456',
          password_confirmation: 'SandiBaru!456',
        },
        db,
      ),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; redirectTo: string };
    expect(body.ok).toBe(true);
    expect(body.redirectTo).toBe('/dashboard');
    expect(updates).toHaveLength(1);
    expect(updates[0].must_change_password).toBe(false);
    expect(await verifySecret('SandiBaru!456', updates[0].password_hash as string)).toBe(true);
  });

  it('change-password menolak konfirmasi tidak cocok dan kata sandi lama salah', async () => {
    const db = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: { password_hash: null, teacher_id: null }, error: null };
                  },
                };
              },
            };
          },
        };
      },
    };
    const user = fakeAuthUser({ id: 9103 });
    await expect(
      changePasswordAction(
        jsonCtx(
          user,
          { current_password: 'lama', password: 'baru123', password_confirmation: 'beda123' },
          db,
        ),
      ),
    ).rejects.toMatchObject({ status: 422 });

    const oldHash = await hashSecret('SandiLama!123', 1000);
    const dbWithHash = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: { password_hash: oldHash, teacher_id: null }, error: null };
                  },
                };
              },
            };
          },
        };
      },
    };
    await expect(
      changePasswordAction(
        jsonCtx(
          user,
          {
            current_password: 'Salah!123',
            password: 'SandiBaru!456',
            password_confirmation: 'SandiBaru!456',
          },
          dbWithHash,
        ),
      ),
    ).rejects.toMatchObject({ status: 422 });
  });
});
