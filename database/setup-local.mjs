#!/usr/bin/env node
/**
 * Membuat database PostgreSQL lokal (Laragon) `presensiqr`, menerapkan
 * `database/schema.sql`, lalu mengisi data awal (idempotent).
 *
 * Pemakaian:
 *   npm run db:local
 *
 * Env opsional (default untuk Laragon):
 *   PGHOST=127.0.0.1  PGPORT=5432  PGUSER=postgres  PGPASSWORD=root (hanya untuk host loopback)
 *   PGDATABASE=presensiqr  PSQL_BIN=C:/laragon/bin/postgresql/pgsql/bin/psql.exe
 *   ADMIN_USERNAME / ADMIN_PASSWORD / ADMIN_PIN (opsional; default dibuat acak)
 */
import { spawnSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes, randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCHEMA = resolve(HERE, 'schema.sql');
const CALENDAR_SEED = resolve(HERE, 'calendar-seed.sql');

const DB_HOST = process.env.PGHOST || '127.0.0.1';
const DB_LOOPBACK = DB_HOST === '127.0.0.1' || DB_HOST === 'localhost' || DB_HOST === '::1';

const DB = {
  host: DB_HOST,
  port: process.env.PGPORT || '5432',
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD ?? (DB_LOOPBACK ? 'root' : ''),
  database: process.env.PGDATABASE || 'presensiqr_sma',
};

if (!/^[A-Za-z0-9_]+$/.test(DB.database)) {
  console.error(`Nama database tidak valid: ${DB.database}`);
  process.exit(1);
}

const ADMIN = {
  username: (process.env.ADMIN_USERNAME || `admin_${randomBytes(4).toString('hex')}`).trim(),
  password: process.env.ADMIN_PASSWORD || `Pq-${randomBytes(9).toString('base64url')}`,
  kioskPin: process.env.ADMIN_PIN || String(randomInt(100000, 1000000)),
  name: 'Super Admin',
};

const PBKDF2_ITERATIONS = 50_000;

const DEFAULT_RULES = [
  { target_type: 'student', day_of_week: null, check_in_time: '07:00', late_tolerance_minutes: 15, check_in_cutoff_time: '10:30', check_out_start_time: '13:30' },
  { target_type: 'student', day_of_week: 5, check_in_time: '07:00', late_tolerance_minutes: 15, check_in_cutoff_time: '09:30', check_out_start_time: '11:30' },
  { target_type: 'teacher', day_of_week: null, check_in_time: '06:45', late_tolerance_minutes: 15, check_in_cutoff_time: '11:00', check_out_start_time: '14:00' },
  { target_type: 'teacher', day_of_week: 5, check_in_time: '06:45', late_tolerance_minutes: 15, check_in_cutoff_time: '10:00', check_out_start_time: '12:00' },
];

function findPsql() {
  const candidates = [
    process.env.PSQL_BIN,
    'C:/laragon/bin/postgresql/pgsql/bin/psql.exe',
    'C:\\laragon\\bin\\postgresql\\pgsql\\bin\\psql.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'psql';
}

const PSQL = findPsql();

function psql(database, args, input) {
  const res = spawnSync(
    PSQL,
    ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', DB.host, '-p', DB.port, '-U', DB.user, '-d', database, ...args],
    {
      env: { ...process.env, PGPASSWORD: DB.password },
      input,
      encoding: 'utf8',
    },
  );
  if (res.error) throw new Error(`Gagal menjalankan psql (${PSQL}): ${res.error.message}`);
  if (res.status !== 0) throw new Error(`psql gagal (exit ${res.status}):\n${(res.stderr || res.stdout || '').trim()}`);
  return res.stdout || '';
}

function queryScalar(database, sql) {
  return psql(database, ['-tA', '-c', sql]).trim();
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function hashSecret(secret) {
  const salt = randomBytes(16);
  const derived = pbkdf2Sync(secret, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

function currentAcademicYear(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric', month: 'numeric' })
    .formatToParts(now)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  const year = Number(parts.year);
  const month = Number(parts.month);
  if (month >= 7) {
    return {
      name: `${year}/${year + 1}`,
      semester: 'ganjil',
      start_date: `${year}-07-01`,
      end_date: `${year}-12-31`,
    };
  }
  return {
    name: `${year - 1}/${year}`,
    semester: 'genap',
    start_date: `${year}-01-01`,
    end_date: `${year}-06-30`,
  };
}

function ensureDatabase() {
  const exists = queryScalar('postgres', `select 1 from pg_database where datname = ${sqlString(DB.database)}`);
  if (exists === '1') {
    console.log(`• Database "${DB.database}" sudah ada.`);
    return;
  }
  psql('postgres', ['-c', `create database "${DB.database}" encoding 'UTF8'`]);
  console.log(`✓ Database "${DB.database}" dibuat.`);
}

function applySchema() {
  psql(DB.database, ['-f', SCHEMA]);
  console.log('✓ Skema database diterapkan (database/schema.sql).');
}

function seedSql() {
  const year = currentAcademicYear();
  const statements = [];

  statements.push(`
insert into public.school_settings
  (name, npsn, address, principal_name, principal_nip, timezone, operational_days, scan_cooldown_minutes)
select 'Sekolah PresensiQR', '', '', '', null, 'Asia/Jakarta', '[1,2,3,4,5]'::jsonb, 5
where not exists (select 1 from public.school_settings);`);

  statements.push(`
insert into public.academic_years (name, semester, start_date, end_date, is_active)
select ${sqlString(year.name)}, ${sqlString(year.semester)}, ${sqlString(year.start_date)}::date, ${sqlString(year.end_date)}::date, true
where not exists (select 1 from public.academic_years where is_active);`);

  for (const rule of DEFAULT_RULES) {
    const dayValue = rule.day_of_week === null ? 'null' : String(rule.day_of_week);
    const dayCond = rule.day_of_week === null ? 'day_of_week is null' : `day_of_week = ${rule.day_of_week}`;
    statements.push(`
insert into public.attendance_rules
  (target_type, day_of_week, check_in_time, late_tolerance_minutes, check_in_cutoff_time, check_out_start_time)
select ${sqlString(rule.target_type)}, ${dayValue}, ${sqlString(rule.check_in_time)}, ${rule.late_tolerance_minutes},
       ${sqlString(rule.check_in_cutoff_time)}, ${sqlString(rule.check_out_start_time)}
where not exists (
  select 1 from public.attendance_rules
  where target_type = ${sqlString(rule.target_type)} and ${dayCond}
);`);
  }

  const passwordHash = hashSecret(ADMIN.password);
  const pinHash = hashSecret(ADMIN.kioskPin);
  statements.push(`
insert into public.users (name, username, password_hash, role, teacher_id, kiosk_pin_hash, must_change_password, is_active)
select ${sqlString(ADMIN.name)}, ${sqlString(ADMIN.username)}, ${sqlString(passwordHash)},
       'admin', null, ${sqlString(pinHash)}, true, true
where not exists (select 1 from public.users where role = 'admin')
  and not exists (select 1 from public.users where username = ${sqlString(ADMIN.username)});`);

  return statements.join('\n');
}

function seed() {
  const hadAdmin = queryScalar(DB.database, "select count(*) from public.users where role = 'admin'") !== '0';
  psql(DB.database, [], seedSql());
  if (existsSync(CALENDAR_SEED)) {
    psql(DB.database, ['-f', CALENDAR_SEED]);
  }
  console.log('✓ Data awal & kalender pendidikan diterapkan (idempotent).');

  const summary = queryScalar(
    DB.database,
    `select json_build_object(
       'settings', (select count(*) from public.school_settings),
       'academic_years', (select count(*) from public.academic_years),
       'rules', (select count(*) from public.attendance_rules),
       'users', (select count(*) from public.users),
       'calendar_events', (select count(*) from public.calendar_events),
       'holidays', (select count(*) from public.holidays)
     )`,
  );
  console.log('  Ringkasan:', summary);
  if (!hadAdmin) {
    console.log('  Akun Super Admin awal dibuat (kata sandi wajib diganti saat login pertama):');
    console.log(`    Username : ${ADMIN.username}`);
    console.log(`    Password : ${ADMIN.password}`);
    console.log(`    PIN Kiosk: ${ADMIN.kioskPin}`);
    console.log('  ⚠ Ganti kata sandi dan PIN melalui menu Pengaturan → Pengguna setelah masuk.');
  }
}

try {
  console.log(`Target: postgresql://${DB.user}@${DB.host}:${DB.port}/${DB.database} (${PSQL})`);
  ensureDatabase();
  applySchema();
  seed();
  console.log('Selesai.');
} catch (err) {
  console.error('Setup gagal:', err?.message ?? err);
  process.exit(1);
}
