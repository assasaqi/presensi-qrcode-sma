#!/usr/bin/env node
/**
 * Mengimpor seluruh data dari database MySQL `absen_qrcode` (Laravel)
 * ke database PostgreSQL lokal `presensiqr` (Laragon).
 *
 * Pemakaian:
 *   node database/import-from-mysql.mjs
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

const MYSQL = {
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: process.env.MYSQL_PORT || '3306',
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE || 'absen_qrcode',
};

const PG_HOST = process.env.PGHOST || '127.0.0.1';
const PG_LOOPBACK = PG_HOST === '127.0.0.1' || PG_HOST === 'localhost' || PG_HOST === '::1';

const PG = {
  host: PG_HOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD ?? (PG_LOOPBACK ? 'root' : ''),
  database: process.env.PGDATABASE || 'presensiqr_sma',
};

const LARAVEL_ROOT = process.env.LARAVEL_ROOT || 'C:/Users/rasma/Downloads/Code/absen-qrcode';

function findPhpBin() {
  if (process.env.PHP_BIN && existsSync(process.env.PHP_BIN)) return process.env.PHP_BIN;
  const phpBase = 'C:/laragon/bin/php';
  if (existsSync(phpBase)) {
    for (const entry of readdirSync(phpBase)) {
      const candidate = resolve(phpBase, entry, 'php.exe');
      if (existsSync(candidate)) return candidate;
    }
  }
  return 'php';
}

function readLaravelAppKey(laravelRoot) {
  const envPath = resolve(laravelRoot, '.env');
  if (!existsSync(envPath)) return '';
  const content = readFileSync(envPath, 'utf8');
  const match = content.match(/^APP_KEY=(.+)$/m);
  return match ? match[1].trim() : '';
}

function exportMysqlJson() {
  const php = findPhpBin();
  const appKey = readLaravelAppKey(LARAVEL_ROOT);
  const phpCode = `
    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', getenv('M_HOST'), getenv('M_PORT'), getenv('M_DB'));
    $pdo = new PDO($dsn, getenv('M_USER'), getenv('M_PASS') ?: '', [
      PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
      PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $tables = [
      'school_settings', 'academic_years', 'teachers', 'users', 'classes',
      'students', 'attendance_rules', 'holidays', 'calendar_events',
      'attendances', 'attendance_logs', 'teaching_schedules', 'teacher_picket_schedules',
    ];
    $out = [];
    foreach ($tables as $t) {
      $out[$t] = $pdo->query("SELECT * FROM \`{$t}\` ORDER BY id ASC")->fetchAll();
    }
    $appKey = getenv('L_KEY') ?: '';
    if ($appKey !== '' && !empty($out['school_settings'])) {
      $rawKey = str_starts_with($appKey, 'base64:') ? base64_decode(substr($appKey, 7)) : $appKey;
      foreach ($out['school_settings'] as &$row) {
        if (!empty($row['recaptcha_secret_key']) && is_string($row['recaptcha_secret_key'])) {
          $payload = json_decode(base64_decode($row['recaptcha_secret_key']), true);
          if (is_array($payload) && isset($payload['iv'], $payload['value'])) {
            $dec = openssl_decrypt($payload['value'], 'aes-256-cbc', $rawKey, 0, base64_decode($payload['iv']));
            if ($dec !== false) {
              $un = @unserialize($dec, ['allowed_classes' => false]);
              $row['recaptcha_secret_key'] = is_string($un) ? $un : $dec;
            }
          }
        }
      }
    }
    echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
  `;

  const res = spawnSync(php, ['-r', phpCode], {
    env: {
      ...process.env,
      M_HOST: MYSQL.host,
      M_PORT: String(MYSQL.port),
      M_USER: MYSQL.user,
      M_PASS: MYSQL.password,
      M_DB: MYSQL.database,
      L_KEY: appKey,
    },
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });

  if (res.error) throw new Error(`Gagal menjalankan PHP (${php}): ${res.error.message}`);
  if (res.status !== 0) throw new Error(`Ekspor MySQL gagal: ${(res.stderr || res.stdout || '').trim()}`);
  return JSON.parse(res.stdout);
}

function asBool(val, fallback = false) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'boolean') return val;
  return Number(val) === 1 || val === '1' || val === 'true';
}

function asJsonValue(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string') {
    JSON.parse(val);
    return val;
  }
  return JSON.stringify(val);
}

function asTimestamp(val) {
  if (!val) return new Date().toISOString();
  return String(val).includes('T') ? String(val) : String(val).replace(' ', 'T') + '+07:00';
}

async function importToPostgres(data) {
  const pool = new pg.Pool(PG);
  const client = await pool.connect();

  const tablesInOrder = [
    'school_settings',
    'academic_years',
    'teachers',
    'users',
    'classes',
    'students',
    'attendance_rules',
    'holidays',
    'calendar_events',
    'attendances',
    'attendance_logs',
    'teaching_schedules',
    'teacher_picket_schedules',
  ];

  try {
    await client.query('BEGIN');
    await client.query(`
      TRUNCATE TABLE
        public.sessions,
        public.attendance_logs,
        public.attendances,
        public.teacher_picket_schedules,
        public.teaching_schedules,
        public.students,
        public.classes,
        public.users,
        public.teachers,
        public.holidays,
        public.calendar_events,
        public.attendance_rules,
        public.academic_years,
        public.school_settings
      RESTART IDENTITY CASCADE
    `);

    for (const s of data.school_settings) {
      await client.query(
        `INSERT INTO public.school_settings (
          id, name, npsn, address, logo_path, principal_name, principal_nip,
          timezone, operational_days, scan_cooldown_minutes,
          picket_location_enabled, location_latitude, location_longitude, location_radius_meters,
          recaptcha_enabled, recaptcha_site_key, recaptcha_secret_key, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [
          Number(s.id),
          s.name ?? 'Sekolah PresensiQR',
          s.npsn ?? '',
          s.address ?? '',
          s.logo_path ?? null,
          s.principal_name ?? '',
          s.principal_nip ?? null,
          s.timezone || 'Asia/Jakarta',
          asJsonValue(s.operational_days) ?? '[1,2,3,4,5]',
          Number(s.scan_cooldown_minutes ?? 5),
          asBool(s.piket_location_enabled, false),
          s.location_latitude !== null && s.location_latitude !== undefined ? Number(s.location_latitude) : null,
          s.location_longitude !== null && s.location_longitude !== undefined ? Number(s.location_longitude) : null,
          Number(s.location_radius_meters ?? 100),
          asBool(s.recaptcha_enabled, false),
          s.recaptcha_site_key ?? null,
          s.recaptcha_secret_key ?? null,
          asTimestamp(s.created_at),
          asTimestamp(s.updated_at),
        ],
      );
    }

    for (const y of data.academic_years) {
      await client.query(
        `INSERT INTO public.academic_years (id, name, semester, start_date, end_date, is_active, created_at, updated_at)
         VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8)`,
        [
          Number(y.id),
          y.name,
          y.semester,
          y.start_date,
          y.end_date,
          asBool(y.is_active, false),
          asTimestamp(y.created_at),
          asTimestamp(y.updated_at),
        ],
      );
    }

    for (const t of data.teachers) {
      await client.query(
        `INSERT INTO public.teachers (
          id, nip, nuptk, name, position, additional_tasks, phone, photo_path, qr_token, is_active, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12)`,
        [
          Number(t.id),
          t.nip || null,
          t.nuptk || null,
          t.name,
          t.position || 'Guru',
          asJsonValue(t.additional_tasks),
          t.phone || null,
          t.photo_path || null,
          t.qr_token,
          asBool(t.is_active, true),
          asTimestamp(t.created_at),
          asTimestamp(t.updated_at),
        ],
      );
    }

    for (const u of data.users) {
      await client.query(
        `INSERT INTO public.users (
          id, name, username, password_hash, role, teacher_id, kiosk_pin_hash, is_active, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          Number(u.id),
          u.name,
          u.username,
          u.password,
          u.role,
          u.teacher_id !== null && u.teacher_id !== undefined ? Number(u.teacher_id) : null,
          u.kiosk_pin_hash || null,
          asBool(u.is_active, true),
          asTimestamp(u.created_at),
          asTimestamp(u.updated_at),
        ],
      );
    }

    for (const c of data.classes) {
      await client.query(
        `INSERT INTO public.classes (
          id, academic_year_id, name, level, homeroom_teacher_id, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          Number(c.id),
          Number(c.academic_year_id),
          c.name,
          c.level,
          c.homeroom_teacher_id !== null && c.homeroom_teacher_id !== undefined ? Number(c.homeroom_teacher_id) : null,
          asTimestamp(c.created_at),
          asTimestamp(c.updated_at),
        ],
      );
    }

    for (const s of data.students) {
      await client.query(
        `INSERT INTO public.students (
          id, nisn, nis, name, gender, class_id, parent_phone, photo_path, qr_token, is_active, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          Number(s.id),
          s.nisn || null,
          s.nis || null,
          s.name,
          s.gender || 'L',
          Number(s.class_id),
          s.parent_phone || null,
          s.photo_path || null,
          s.qr_token,
          asBool(s.is_active, true),
          asTimestamp(s.created_at),
          asTimestamp(s.updated_at),
        ],
      );
    }

    for (const r of data.attendance_rules) {
      await client.query(
        `INSERT INTO public.attendance_rules (
          id, target_type, day_of_week, check_in_time, late_tolerance_minutes,
          check_in_cutoff_time, check_out_start_time, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          Number(r.id),
          r.target_type,
          r.day_of_week !== null && r.day_of_week !== undefined ? Number(r.day_of_week) : null,
          String(r.check_in_time).slice(0, 5),
          Number(r.late_tolerance_minutes ?? 10),
          String(r.check_in_cutoff_time).slice(0, 5),
          String(r.check_out_start_time).slice(0, 5),
          asTimestamp(r.created_at),
          asTimestamp(r.updated_at),
        ],
      );
    }

    for (const h of data.holidays) {
      await client.query(
        `INSERT INTO public.holidays (
          id, date, end_date, name, description, is_national, created_at, updated_at
        ) VALUES ($1,$2::date,$3::date,$4,$5,$6,$7,$8)`,
        [
          Number(h.id),
          h.date,
          h.end_date || h.date,
          h.name,
          h.description || null,
          asBool(h.is_national, true),
          asTimestamp(h.created_at),
          asTimestamp(h.updated_at),
        ],
      );
    }

    for (const e of data.calendar_events) {
      await client.query(
        `INSERT INTO public.calendar_events (
          id, start_date, end_date, title, category, description, source, academic_year, created_at, updated_at
        ) VALUES ($1,$2::date,$3::date,$4,$5,$6,$7,$8,$9,$10)`,
        [
          Number(e.id),
          e.start_date,
          e.end_date || e.start_date,
          e.title,
          e.category,
          e.description || null,
          e.source || null,
          e.academic_year || null,
          asTimestamp(e.created_at),
          asTimestamp(e.updated_at),
        ],
      );
    }

    for (const a of data.attendances) {
      await client.query(
        `INSERT INTO public.attendances (
          id, date, attendable_type, attendable_id, check_in, check_out, last_scanned_at,
          status, notes, recorded_by, updated_by, created_at, updated_at
        ) VALUES ($1,$2::date,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          Number(a.id),
          a.date,
          a.attendable_type,
          Number(a.attendable_id),
          a.check_in || null,
          a.check_out || null,
          a.last_scanned_at ? asTimestamp(a.last_scanned_at) : null,
          a.status,
          a.notes || null,
          a.recorded_by !== null && a.recorded_by !== undefined ? Number(a.recorded_by) : null,
          a.updated_by !== null && a.updated_by !== undefined ? Number(a.updated_by) : null,
          asTimestamp(a.created_at),
          asTimestamp(a.updated_at),
        ],
      );
    }

    for (const l of data.attendance_logs) {
      await client.query(
        `INSERT INTO public.attendance_logs (
          id, attendance_id, actor_id, action, old_values, new_values, reason, created_at
        ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8)`,
        [
          Number(l.id),
          Number(l.attendance_id),
          l.actor_id !== null && l.actor_id !== undefined ? Number(l.actor_id) : null,
          l.action,
          asJsonValue(l.old_values),
          asJsonValue(l.new_values) ?? '{}',
          l.reason || null,
          asTimestamp(l.created_at),
        ],
      );
    }

    for (const ts of data.teaching_schedules) {
      await client.query(
        `INSERT INTO public.teaching_schedules (
          id, teacher_id, day_of_week, mapel, kelas, jam_ke, keterangan, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          Number(ts.id),
          Number(ts.teacher_id),
          Number(ts.day_of_week),
          ts.mapel,
          ts.kelas || null,
          ts.jam_ke || null,
          ts.keterangan || null,
          asTimestamp(ts.created_at),
          asTimestamp(ts.updated_at),
        ],
      );
    }

    for (const ps of data.teacher_picket_schedules) {
      await client.query(
        `INSERT INTO public.teacher_picket_schedules (
          id, teacher_id, day_of_week, jam_masuk, jam_pulang, kegiatan, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          Number(ps.id),
          Number(ps.teacher_id),
          Number(ps.day_of_week),
          ps.jam_masuk || null,
          ps.jam_pulang || null,
          ps.kegiatan || null,
          asTimestamp(ps.created_at),
          asTimestamp(ps.updated_at),
        ],
      );
    }

    for (const t of tablesInOrder) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('public.${t}', 'id'), COALESCE((SELECT MAX(id) FROM public.${t}), 1), (SELECT COUNT(*) > 0 FROM public.${t}))`,
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

function copyLogoIfPresent(data) {
  const logoPath = data.school_settings?.[0]?.logo_path;
  if (!logoPath) return false;
  const src = resolve(LARAVEL_ROOT, 'storage/app/public', logoPath);
  if (!existsSync(src)) return false;
  const dest = resolve(ROOT, 'storage/school-logos', logoPath);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  return true;
}

const exported = exportMysqlJson();
await importToPostgres(exported);
const copiedLogo = copyLogoIfPresent(exported);

console.log('✓ Impor data MySQL absen_qrcode → PostgreSQL presensiqr selesai:');
for (const [table, rows] of Object.entries(exported)) {
  console.log(`  - ${table}: ${rows.length} baris`);
}
if (copiedLogo) {
  console.log('  - Logo sekolah disalin ke storage/school-logos/');
}
