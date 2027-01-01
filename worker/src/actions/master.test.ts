import { describe, expect, it } from 'vitest';
import { HttpError, type Ctx } from '../context';
import type { Db } from '../db';
import type { AuthUser, Env, UserRow } from '../types';
import { destroyUserAction } from './master';

interface FakeDbState {
  users: UserRow[];
  sessions: { id: string; user_id: number }[];
  removedStoragePaths: string[];
}

function createFakeDb(state: FakeDbState): Db {
  return {
    from(table: string) {
      if (table === 'users') {
        return {
          select() {
            return {
              eq(col: string, val: unknown) {
                return {
                  async maybeSingle() {
                    const found = state.users.find(
                      (row) => Number((row as unknown as Record<string, unknown>)[col]) === Number(val),
                    );
                    return { data: found ?? null, error: null };
                  },
                };
              },
            };
          },
          delete() {
            return {
              async eq(col: string, val: unknown) {
                state.users = state.users.filter(
                  (row) => Number((row as unknown as Record<string, unknown>)[col]) !== Number(val),
                );
                return { error: null };
              },
            };
          },
        };
      }

      if (table === 'sessions') {
        return {
          delete() {
            return {
              async eq(col: string, val: unknown) {
                state.sessions = state.sessions.filter(
                  (row) => Number((row as unknown as Record<string, unknown>)[col]) !== Number(val),
                );
                return { error: null };
              },
            };
          },
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
    storage: {
      from() {
        return {
          async remove(paths: string[]) {
            state.removedStoragePaths.push(...paths);
            return { error: null };
          },
        };
      },
    },
  } as unknown as Db;
}

function createCtx(user: AuthUser | null, state: FakeDbState): Ctx {
  return {
    env: {} as Env,
    db: createFakeDb(state),
    req: new Request('https://example.test/users/2', { method: 'DELETE' }),
    url: new URL('https://example.test/users/2'),
    user,
    csrf: 'test-csrf',
    csrfIsNew: false,
    secure: true,
    wantsInertia: false,
    wantsJson: true,
    cookies: [],
  };
}

const adminUser: AuthUser = {
  id: 1,
  name: 'Super Admin',
  username: 'admin',
  role: 'admin',
  teacher_id: null,
  kiosk_pin_hash: null,
  is_active: true,
  homeroomClassIds: [],
  additionalTasks: [],
  isWakaKurikulum: false,
  isStudentPicketToday: false,
  mustChangePassword: false,
};

const piketUser: AuthUser = {
  ...adminUser,
  id: 2,
  name: 'Petugas Piket',
  username: 'piket',
  role: 'piket',
};

describe('destroyUserAction', () => {
  it('menghapus akun lain, memutus semua sesinya, dan menghapus foto/kredensial terkait', async () => {
    const state: FakeDbState = {
      users: [
        {
          id: 1,
          name: 'Super Admin',
          username: 'admin',
          password_hash: 'h1',
          role: 'admin',
          teacher_id: null,
          kiosk_pin_hash: null,
          photo_path: null,
          is_active: true,
        },
        {
          id: 2,
          name: 'Petugas Piket',
          username: 'piket',
          password_hash: 'h2',
          role: 'piket',
          teacher_id: 15,
          kiosk_pin_hash: null,
          photo_path: 'users/piket.jpg',
          is_active: true,
        },
      ],
      sessions: [
        { id: 'sess-admin', user_id: 1 },
        { id: 'sess-piket-1', user_id: 2 },
        { id: 'sess-piket-2', user_id: 2 },
      ],
      removedStoragePaths: [],
    };

    const res = await destroyUserAction(createCtx(adminUser, state), 2);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; message: string };
    expect(body.ok).toBe(true);
    expect(body.message).toContain('Petugas Piket');
    expect(state.users.map((u) => u.id)).toEqual([1]);
    expect(state.sessions.map((s) => s.id)).toEqual(['sess-admin']);
    expect(state.removedStoragePaths).toContain('users/piket.jpg');
    expect(state.removedStoragePaths).toContain('credentials/teacher-15.json');
  });

  it('menolak penghapusan akun yang sedang dipakai login', async () => {
    const state: FakeDbState = {
      users: [
        {
          id: 1,
          name: 'Super Admin',
          username: 'admin',
          password_hash: 'h1',
          role: 'admin',
          teacher_id: null,
          kiosk_pin_hash: null,
          photo_path: 'users/admin.jpg',
          is_active: true,
        },
      ],
      sessions: [{ id: 'sess-admin', user_id: 1 }],
      removedStoragePaths: [],
    };

    const res = await destroyUserAction(createCtx(adminUser, state), 1);
    expect(res.status).toBe(422);
    const body = (await res.json()) as { ok: boolean; message: string };
    expect(body.ok).toBe(false);
    expect(body.message).toContain('sedang dipakai masuk');
    expect(state.users).toHaveLength(1);
    expect(state.sessions).toHaveLength(1);
    expect(state.removedStoragePaths).toEqual([]);
  });

  it('menolak akses non-admin dan melempar 404 bila akun tidak ditemukan', async () => {
    const state: FakeDbState = {
      users: [
        {
          id: 2,
          name: 'Petugas Piket',
          username: 'piket',
          password_hash: 'h2',
          role: 'piket',
          teacher_id: null,
          kiosk_pin_hash: null,
          photo_path: null,
          is_active: true,
        },
      ],
      sessions: [],
      removedStoragePaths: [],
    };

    await expect(destroyUserAction(createCtx(piketUser, state), 2)).rejects.toThrow(HttpError);
    await expect(destroyUserAction(createCtx(adminUser, state), 999)).rejects.toMatchObject({
      status: 404,
    });
  });
});
