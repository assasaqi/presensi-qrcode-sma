# PresensiQR — React SPA + Backend Hono + PostgreSQL Laragon (Lokal)

Project ini sebelumnya disiapkan untuk deploy ke **Cloudflare Workers + Supabase**. Setup Supabase dan Cloudflare (migrasi SQL Supabase, `wrangler.jsonc`, `.dev.vars.example`, dependensi `@supabase/supabase-js`, `wrangler`, `@cloudflare/workers-types`, serta image Docker Supabase) **sudah dihapus**.

Sekarang project berjalan penuh secara lokal: backend Hono (`worker/src`) dijalankan di Node lewat `server/index.ts` dan tersambung ke **PostgreSQL Laragon** (database `presensiqr`).

## Isi project

| Bagian | Status |
|---|---|
| `resources/js/` | Frontend React 19 (halaman, komponen, styles, services) + shim `@inertiajs/react` lokal (`resources/js/lib/inertia.tsx`) |
| `public/` | `_headers` (header keamanan & cache) |
| `server/` | Server lokal Node: `index.ts` (menjalankan backend Hono via `@hono/node-server`), `local-db.ts` (adapter query gaya Supabase di atas `pg` + penyimpanan logo lokal), `assets.ts` (penyaji `dist/client` + fallback SPA) |
| `worker/src/` | Kode backend Hono (router, aksi, halaman, ekspor PDF/XLSX, scan QR) yang dipakai server lokal |
| `database/schema.sql` | Skema PostgreSQL untuk Laragon (12 tabel, index, constraint, trigger `updated_at`; tanpa RLS/bucket Supabase) |
| `database/setup-local.mjs` | Script pembuat database `presensiqr` + penerap skema + seed awal (idempotent) |
| `worker/tests/`, `tsconfig.worker.json` | `tsconfig.worker.json` meng-typecheck `worker/src` (`npm run typecheck`); `worker/tests/` adalah arsip test Worker lama (tidak aktif) |
| `index.html`, `vite.config.ts`, `tsconfig*.json`, `package.json` | Konfigurasi build frontend |

## Menjalankan project secara lokal

Prasyarat: PostgreSQL Laragon berjalan di `127.0.0.1:5432`, Node.js terpasang, dan dependensi sudah diinstal (`npm install`).

```bash
npm run db:local   # sekali / saat ingin reset skema + seed (aman diulang)
npm run build      # build frontend ke dist/client (ulangi setelah ubah frontend)
npm start          # jalankan server lokal: http://127.0.0.1:8787
```

Buka `http://127.0.0.1:8787` di browser, lalu login dengan akun default di bawah.

- `npm run dev` (Vite di `http://127.0.0.1:5173`) sudah mem-proxy request `X-Inertia` dan semua mutasi ke backend `http://127.0.0.1:8787`; jalankan `npm start` di terminal lain. Navigasi GET biasa tetap dilayani Vite (HTML + HMR).
- Logo sekolah yang diunggah disimpan di folder `storage/school-logos/` (dibuat otomatis, tidak ikut git).
- Konfigurasi server lokal lewat env (opsional): `PORT` (default `8787`), `HOST` (default `127.0.0.1`), `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `LOCAL_STORAGE_DIR`.

## Database lokal (Laragon)

Prasyarat: PostgreSQL Laragon berjalan di `127.0.0.1:5432` (user `postgres`).

```bash
npm run db:local
```

Script akan:

1. Membuat database `presensiqr` bila belum ada.
2. Menerapkan `database/schema.sql` (idempotent — aman dijalankan ulang):
   - `school_settings`, `academic_years`, `teachers`, `users`, `classes`, `students`
   - `attendance_rules`, `holidays`, `attendances`, `attendance_logs`, `teaching_schedules`, `sessions`
   - index, constraint, trigger `updated_at`.
3. Mengisi data awal (hanya bila belum ada):
   - Pengaturan sekolah `Sekolah PresensiQR`, timezone `Asia/Jakarta`, hari operasional Senin–Jumat, cooldown scan 5 menit.
   - Tahun ajaran aktif sesuai tanggal hari ini (Juli–Desember → ganjil, Januari–Juni → genap).
   - 4 aturan jam presensi default (siswa & guru, hari umum & Jumat).
   - Akun Super Admin default.

Koneksi default (bisa diubah lewat env `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PSQL_BIN`):

| | |
|---|---|
| Host / Port | `127.0.0.1:5432` |
| Database | `presensiqr` |
| User / Password | `postgres` / `root` |

### Akun default hasil seed

| | |
|---|---|
| Username | `50202062186002` |
| Password | `GantiPasswordSegera!123` |
| PIN Kiosk | `482910` |

> **Segera ganti kata sandi dan PIN** melalui **Pengaturan → Pengguna** setelah login pertama.

Hash password/PIN memakai format yang sama dengan backend (`pbkdf2$50000$salt$hash`, PBKDF2-SHA256 50.000 iterasi, 32 byte).

Alternatif manual tanpa script: buat database `presensiqr` di pgAdmin/psql, lalu jalankan file `database/schema.sql`.

## Perintah npm

| Perintah | Fungsi |
|---|---|
| `npm start` | Jalankan backend + frontend lokal di `http://127.0.0.1:8787` (butuh `npm run build` sekali dan database Laragon aktif) |
| `npm run dev` | Jalankan Vite dev server di `http://127.0.0.1:5173` |
| `npm run build` | Typecheck + build frontend ke `dist/client` |
| `npm run preview` | Pratinjau hasil build |
| `npm run typecheck` | Typecheck frontend + backend (`tsc -b` + `tsconfig.worker.json`) |
| `npm test` | Unit test frontend (Vitest) |
| `npm run db:local` | Buat/terapkan database `presensiqr` + seed awal di PostgreSQL Laragon |

## Catatan

- `npm start` menjalankan `server/index.ts` dengan `tsx`: request diteruskan ke aplikasi Hono di `worker/src/index.ts` (dengan `env.LOCAL_DB` sebagai pengganti Supabase dan `env.ASSETS` menyajikan `dist/client`). Cron generate Alpa otomatis (Cloudflare scheduled) tidak berjalan di server lokal; gunakan tombol **Generate Alpa** / `POST /attendances/generate-absent` dari halaman laporan.
- `worker/src/` sekarang ikut di-typecheck lewat `npm run typecheck` (`tsc -b && tsc -p tsconfig.worker.json`); tipe global Cloudflare yang dipakai sudah dideklarasikan ulang di `worker/src/shims.d.ts`.
- Server lokal (`server/index.ts`) memasang header keamanan (CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy) yang sama dengan `public/_headers` untuk semua respons.
- `worker/tests/` adalah arsip test Worker lama dan tidak aktif; test aktif ada di `worker/src/*.test.ts` (scan QR, crypto) dan `resources/js/**/*.test.ts`.
