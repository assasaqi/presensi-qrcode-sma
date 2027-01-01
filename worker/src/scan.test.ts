import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from './context';
import { addMinutesToTime, normalizeHis, processScan } from './scan';
import type { AuthUser } from './types';

// ---------------------------------------------------------------------------
// Pengganti query builder Supabase di memori (subset yang dipakai `scan.ts`).
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

class FakeQuery {
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private filters: Array<(row: Row) => boolean> = [];
  private payload: Row | Row[] | null = null;
  private orders: Array<{ col: string; asc: boolean }> = [];
  private limitN: number | null = null;
  private mode: 'many' | 'single' | 'maybeSingle' = 'many';
  private returning = false;

  constructor(
    private readonly db: FakeDb,
    private readonly table: string,
  ) {}

  select(_columns = '*'): this {
    if (this.op !== 'select') this.returning = true;
    return this;
  }
  insert(values: Row | Row[]): this {
    this.op = 'insert';
    this.payload = values;
    return this;
  }
  update(values: Row): this {
    this.op = 'update';
    this.payload = values;
    return this;
  }
  delete(): this {
    this.op = 'delete';
    return this;
  }
  eq(col: string, value: unknown): this {
    this.filters.push((row) => row[col] === value);
    return this;
  }
  neq(col: string, value: unknown): this {
    this.filters.push((row) => row[col] !== value);
    return this;
  }
  lte(col: string, value: unknown): this {
    this.filters.push((row) => row[col] <= (value as string | number));
    return this;
  }
  gte(col: string, value: unknown): this {
    this.filters.push((row) => row[col] >= (value as string | number));
    return this;
  }
  lt(col: string, value: unknown): this {
    this.filters.push((row) => row[col] < (value as string | number));
    return this;
  }
  gt(col: string, value: unknown): this {
    this.filters.push((row) => row[col] > (value as string | number));
    return this;
  }
  is(col: string, value: unknown): this {
    this.filters.push((row) => (row[col] ?? null) === (value ?? null));
    return this;
  }
  in(col: string, values: unknown[]): this {
    this.filters.push((row) => values.includes(row[col]));
    return this;
  }
  order(col: string, opts: { ascending?: boolean } = {}): this {
    this.orders.push({ col, asc: opts.ascending !== false });
    return this;
  }
  limit(n: number): this {
    this.limitN = n;
    return this;
  }
  single(): this {
    this.mode = 'single';
    return this;
  }
  maybeSingle(): this {
    this.mode = 'maybeSingle';
    return this;
  }

  private matches(row: Row): boolean {
    return this.filters.every((filter) => filter(row));
  }

  private run(): { data: unknown; error: { message: string } | null } {
    const rows = this.db.table(this.table);

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
      const inserted = items.map((value) => {
        const row = { ...value };
        if (row.id === undefined) row.id = this.db.nextId++;
        rows.push(row);
        return { ...row };
      });
      return { data: this.returning ? inserted : null, error: null };
    }

    if (this.op === 'update') {
      const hit = rows.filter((row) => this.matches(row));
      for (const row of hit) Object.assign(row, this.payload as Row);
      return { data: this.returning ? hit.map((row) => ({ ...row })) : null, error: null };
    }

    if (this.op === 'delete') {
      this.db.tables[this.table] = rows.filter((row) => !this.matches(row));
      return { data: null, error: null };
    }

    let result = rows.filter((row) => this.matches(row));
    for (const { col, asc } of [...this.orders].reverse()) {
      result = result.sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1));
    }
    if (this.limitN !== null) result = result.slice(0, this.limitN);

    if (this.mode === 'single') {
      if (result.length !== 1) return { data: null, error: { message: 'expected 1 row' } };
      return { data: { ...result[0] }, error: null };
    }
    if (this.mode === 'maybeSingle') {
      return { data: result[0] ? { ...result[0] } : null, error: null };
    }
    return { data: result.map((row) => ({ ...row })), error: null };
  }

  then<TResult = { data: unknown; error: { message: string } | null }>(
    onFulfilled?: (value: { data: unknown; error: { message: string } | null }) => TResult | PromiseLike<TResult>,
    onRejected?: (reason: unknown) => TResult | PromiseLike<TResult>,
  ): PromiseLike<TResult> {
    return Promise.resolve(this.run()).then(onFulfilled, onRejected);
  }
}

class FakeDb {
  tables: Record<string, Row[]> = {};
  nextId = 100;

  table(name: string): Row[] {
    if (!this.tables[name]) this.tables[name] = [];
    return this.tables[name];
  }

  from(name: string): FakeQuery {
    return new FakeQuery(this, name);
  }
}

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

const ADMIN: AuthUser = {
  id: 9,
  name: 'Admin Uji',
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

const DEFAULT_RULES: Row[] = [
  {
    id: 1,
    target_type: 'student',
    day_of_week: null,
    check_in_time: '07:00',
    late_tolerance_minutes: 15,
    check_in_cutoff_time: '10:30',
    check_out_start_time: '13:30',
  },
  {
    id: 2,
    target_type: 'teacher',
    day_of_week: null,
    check_in_time: '06:45',
    late_tolerance_minutes: 15,
    check_in_cutoff_time: '10:00',
    check_out_start_time: '12:00',
  },
];

interface SetupOptions {
  setting?: Row;
  teachers?: Row[];
  students?: Row[];
  classes?: Row[];
  rules?: Row[];
  holidays?: Row[];
  attendances?: Row[];
  teaching_schedules?: Row[];
  teacher_picket_schedules?: Row[];
}

function setup(opts: SetupOptions = {}) {
  const db = new FakeDb();
  db.tables.school_settings = [
    {
      id: 1,
      name: 'SMA Uji',
      timezone: 'Asia/Jakarta',
      operational_days: [1, 2, 3, 4, 5],
      scan_cooldown_minutes: 5,
      ...opts.setting,
    },
  ];
  db.tables.teachers = opts.teachers ?? [
    { id: 1, name: 'Budi', position: 'Guru Matematika', nip: '1980', qr_token: 'T-1', is_active: true },
  ];
  db.tables.students = opts.students ?? [{ id: 2, name: 'Ani', class_id: 10, qr_token: 'S-1', is_active: true }];
  db.tables.classes = opts.classes ?? [{ id: 10, name: 'X-1' }];
  db.tables.attendance_rules = opts.rules ?? DEFAULT_RULES.map((rule) => ({ ...rule }));
  db.tables.teaching_schedules = opts.teaching_schedules ?? [];
  db.tables.teacher_picket_schedules = opts.teacher_picket_schedules ?? [];
  db.tables.holidays = opts.holidays ?? [];
  db.tables.attendances = opts.attendances ?? [];
  db.tables.attendance_logs = [];
  return { db, ctx: { db } as unknown as Ctx };
}

function attendanceRow(overrides: Row = {}): Row {
  return {
    id: 5,
    date: '2026-12-18',
    attendable_type: 'student',
    attendable_id: 2,
    check_in: '07:00:00',
    check_out: null,
    last_scanned_at: '2026-12-17T23:00:00.000Z',
    status: 'hadir',
    notes: null,
    recorded_by: 9,
    updated_by: null,
    ...overrides,
  };
}

// Jumat 18 Des 2026, 07:05 WIB
const FRIDAY_0705 = new Date('2026-12-18T00:05:00Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(FRIDAY_0705);
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------

describe('helper waktu scan', () => {
  it('normalizeHis melengkapi jam/menit/detik', () => {
    expect(normalizeHis('7:5')).toBe('07:05:00');
    expect(normalizeHis('13:30')).toBe('13:30:00');
    expect(normalizeHis('06:45:30')).toBe('06:45:30');
  });

  it('addMinutesToTime menambahkan toleransi dan menutup di :59', () => {
    expect(addMinutesToTime('07:00', 15)).toBe('07:15:59');
    expect(addMinutesToTime('06:45', 0)).toBe('06:45:59');
  });
});

describe('processScan — validasi awal', () => {
  it('token tidak terdaftar → 404 INVALID_TOKEN', async () => {
    const { ctx } = setup();
    const res = await processScan(ctx, 'tidak-ada', ADMIN);
    expect(res.httpStatus).toBe(404);
    expect(res.body.code).toBe('INVALID_TOKEN');
  });

  it('entitas nonaktif → 403 INACTIVE_ENTITY', async () => {
    const { ctx } = setup({
      students: [{ id: 2, name: 'Ani', class_id: 10, qr_token: 'S-1', is_active: false }],
    });
    const res = await processScan(ctx, 'S-1', ADMIN);
    expect(res.httpStatus).toBe(403);
    expect(res.body.code).toBe('INACTIVE_ENTITY');
    expect(res.body.entityName).toBe('Ani');
  });

  it('hari libur → 422 HOLIDAY', async () => {
    const { ctx } = setup({ holidays: [{ id: 1, date: '2026-12-18', name: 'Libur Uji' }] });
    const res = await processScan(ctx, 'S-1', ADMIN);
    expect(res.httpStatus).toBe(422);
    expect(res.body.code).toBe('HOLIDAY');
    expect(res.body.message).toContain('Libur Uji');
  });

  it('bukan hari operasional (Sabtu) → 422 NON_OPERATIONAL_DAY', async () => {
    vi.setSystemTime(new Date('2026-12-19T00:05:00Z')); // Sabtu 07:05 WIB
    const { ctx } = setup();
    const res = await processScan(ctx, 'S-1', ADMIN);
    expect(res.httpStatus).toBe(422);
    expect(res.body.code).toBe('NON_OPERATIONAL_DAY');
  });

  it('aturan jam belum diatur → 422 RULE_NOT_FOUND', async () => {
    const { ctx } = setup({ rules: [] });
    const res = await processScan(ctx, 'S-1', ADMIN);
    expect(res.httpStatus).toBe(422);
    expect(res.body.code).toBe('RULE_NOT_FOUND');
  });

  it('aturan khusus hari Jumat dipakai lebih dulu daripada aturan umum', async () => {
    const { ctx } = setup({
      rules: [
        ...DEFAULT_RULES,
        {
          id: 3,
          target_type: 'student',
          day_of_week: 5,
          check_in_time: '07:00',
          late_tolerance_minutes: 15,
          check_in_cutoff_time: '07:00', // sudah lewat pukul 07:05
          check_out_start_time: '13:30',
        },
      ],
    });
    const res = await processScan(ctx, 'S-1', ADMIN);
    expect(res.httpStatus).toBe(422);
    expect(res.body.code).toBe('CUTOFF_EXCEEDED');
  });
});

describe('processScan — check-in', () => {
  it('tepat waktu → 200 CHECK_IN_SUCCESS (hadir) dan mencatat baris presensi', async () => {
    const { db, ctx } = setup();
    const res = await processScan(ctx, ' S-1 ', ADMIN);

    expect(res.httpStatus).toBe(200);
    expect(res.body.code).toBe('CHECK_IN_SUCCESS');
    expect(res.body.status).toBe('hadir');
    expect(res.body.actionType).toBe('check_in');
    expect(res.body.entityType).toBe('student');
    expect(res.body.entityName).toBe('Ani');
    expect(res.body.entityRoleLabel).toBe('Siswa · X-1');
    expect(res.body.scanTime).toBe('07:05:00');

    expect(db.tables.attendances).toHaveLength(1);
    expect(db.tables.attendances[0]).toMatchObject({
      date: '2026-12-18',
      attendable_type: 'student',
      attendable_id: 2,
      check_in: '07:05:00',
      check_out: null,
      status: 'hadir',
      recorded_by: 9,
    });
    expect(db.tables.attendance_logs).toHaveLength(0);
  });

  it('lewat batas toleransi tapi sebelum cutoff → terlambat', async () => {
    vi.setSystemTime(new Date('2026-12-18T00:20:00Z')); // 07:20 WIB, deadline 07:15:59
    const { db, ctx } = setup();
    const res = await processScan(ctx, 'S-1', ADMIN);

    expect(res.httpStatus).toBe(200);
    expect(res.body.status).toBe('terlambat');
    expect(res.body.headline).toBe('Presensi Masuk Terlambat');
    expect(db.tables.attendances[0].status).toBe('terlambat');
  });

  it('setelah cutoff → 422 CUTOFF_EXCEEDED tanpa mencatat presensi', async () => {
    vi.setSystemTime(new Date('2026-12-18T03:31:00Z')); // 10:31 WIB, cutoff 10:30
    const { db, ctx } = setup();
    const res = await processScan(ctx, 'S-1', ADMIN);

    expect(res.httpStatus).toBe(422);
    expect(res.body.code).toBe('CUTOFF_EXCEEDED');
    expect(db.tables.attendances).toHaveLength(0);
  });

  it('konflik dengan status sakit → 409 STATUS_CONFLICT', async () => {
    const { ctx } = setup({ attendances: [attendanceRow({ status: 'sakit', check_in: null })] });
    const res = await processScan(ctx, 'S-1', ADMIN);
    expect(res.httpStatus).toBe(409);
    expect(res.body.code).toBe('STATUS_CONFLICT');
    expect(res.body.status).toBe('sakit');
  });

  it('menggantikan status alpa dan menulis log alpa_override', async () => {
    const { db, ctx } = setup({ attendances: [attendanceRow({ status: 'alpa', check_in: null })] });
    const res = await processScan(ctx, 'S-1', ADMIN);

    expect(res.httpStatus).toBe(200);
    expect(res.body.code).toBe('CHECK_IN_SUCCESS');
    expect(res.body.status).toBe('hadir');
    expect(res.body.message).toContain('menggantikan status Alpa');

    expect(db.tables.attendances).toHaveLength(1);
    expect(db.tables.attendances[0]).toMatchObject({ status: 'hadir', check_in: '07:05:00', updated_by: 9 });
    expect(db.tables.attendances[0].notes).toContain('menggantikan status Alpa');

    expect(db.tables.attendance_logs).toHaveLength(1);
    expect(db.tables.attendance_logs[0]).toMatchObject({
      attendance_id: 5,
      actor_id: 9,
      action: 'alpa_override',
    });
    expect(db.tables.attendance_logs[0].old_values).toMatchObject({ status: 'alpa', check_in: null });
  });

  it('guru terdeteksi sebagai teacher dengan label jabatan', async () => {
    const { ctx } = setup();
    const res = await processScan(ctx, 'T-1', ADMIN);
    expect(res.httpStatus).toBe(200);
    expect(res.body.entityType).toBe('teacher');
    expect(res.body.entityRoleLabel).toBe('Guru Matematika');
  });

  it('guru tanpa jadwal mengajar/piket pada hari itu (jika jadwal terisi di hari lain) → 422 NO_TEACHING_SCHEDULE', async () => {
    // 2026-12-18 adalah Jumat (day_of_week = 5), jadwal guru hanya hari Senin (1)
    const { ctx } = setup({
      teaching_schedules: [{ id: 1, teacher_id: 1, day_of_week: 1, mapel: 'Matematika' }],
    });
    const res = await processScan(ctx, 'T-1', ADMIN);
    expect(res.httpStatus).toBe(422);
    expect(res.body.code).toBe('NO_TEACHING_SCHEDULE');
  });

  it('guru tanpa jadwal mengajar tetap boleh scan jika punya jadwal piket hari itu', async () => {
    const { ctx } = setup({
      teaching_schedules: [{ id: 1, teacher_id: 1, day_of_week: 1, mapel: 'Matematika' }],
      teacher_picket_schedules: [{ id: 1, teacher_id: 1, day_of_week: 5 }],
    });
    const res = await processScan(ctx, 'T-1', ADMIN);
    expect(res.httpStatus).toBe(200);
    expect(res.body.code).toBe('CHECK_IN_SUCCESS');
  });

  it('guru dengan piket kehadiran siswa boleh scan siswa tetapi ditolak saat scan guru', async () => {
    const guruPiketSiswa: AuthUser = {
      ...ADMIN,
      id: 12,
      role: 'guru',
      teacher_id: 1,
      isStudentPicketToday: true,
    };
    const { ctx } = setup();
    const studentScan = await processScan(ctx, 'S-1', guruPiketSiswa);
    expect(studentScan.httpStatus).toBe(200);
    expect(studentScan.body.code).toBe('CHECK_IN_SUCCESS');

    const teacherScan = await processScan(ctx, 'T-1', guruPiketSiswa);
    expect(teacherScan.httpStatus).toBe(403);
    expect(teacherScan.body.code).toBe('STUDENT_ONLY_PICKET');
  });
});

describe('processScan — cooldown & pulang', () => {
  it('scan ulang dalam jendela cooldown → 429 COOLDOWN_ACTIVE', async () => {
    const { ctx } = setup({
      attendances: [attendanceRow({ last_scanned_at: '2026-12-18T00:02:00.000Z' })], // 3 menit lalu
    });
    const res = await processScan(ctx, 'S-1', ADMIN);
    expect(res.httpStatus).toBe(429);
    expect(res.body.code).toBe('COOLDOWN_ACTIVE');
    expect(res.body.message).toContain('2 menit');
  });

  it('sebelum jam pulang → 422 BEFORE_CHECKOUT_TIME', async () => {
    vi.setSystemTime(new Date('2026-12-18T05:00:00Z')); // 12:00 WIB, pulang mulai 13:30
    const { db, ctx } = setup({ attendances: [attendanceRow()] });
    const res = await processScan(ctx, 'S-1', ADMIN);

    expect(res.httpStatus).toBe(422);
    expect(res.body.code).toBe('BEFORE_CHECKOUT_TIME');
    expect(db.tables.attendances[0].check_out).toBeNull();
  });

  it('setelah jam pulang → 200 CHECK_OUT_SUCCESS dan mengisi check_out', async () => {
    vi.setSystemTime(new Date('2026-12-18T07:00:00Z')); // 14:00 WIB
    const { db, ctx } = setup({ attendances: [attendanceRow()] });
    const res = await processScan(ctx, 'S-1', ADMIN);

    expect(res.httpStatus).toBe(200);
    expect(res.body.code).toBe('CHECK_OUT_SUCCESS');
    expect(res.body.actionType).toBe('check_out');
    expect(res.body.status).toBe('hadir');
    expect(db.tables.attendances[0].check_out).toBe('14:00:00');
    expect(db.tables.attendances[0].updated_by).toBe(9);
  });

  it('sudah absen pulang → 409 ALREADY_CHECKED_OUT', async () => {
    vi.setSystemTime(new Date('2026-12-18T07:00:00Z'));
    const { db, ctx } = setup({ attendances: [attendanceRow({ check_out: '13:45:00' })] });
    const res = await processScan(ctx, 'S-1', ADMIN);

    expect(res.httpStatus).toBe(409);
    expect(res.body.code).toBe('ALREADY_CHECKED_OUT');
    expect(db.tables.attendances[0].check_out).toBe('13:45:00');
  });
});
