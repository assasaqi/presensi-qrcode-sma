# PresensiQR — TanStack Router + TanStack Query + Hono (Cloudflare Workers + Supabase)

Aplikasi presensi sekolah berbasis **QR Code** yang dimigrasikan ke **React 19 + TanStack Router + TanStack Query** di frontend, dengan backend **Hono** di **Cloudflare Workers** dan database/storage **Supabase** (serta mode fallback lokal PostgreSQL Laragon lewat `server/index.ts`).

---

## Fitur Utama (Selaras v1.3.5)

- **TanStack Router + TanStack Query:** Navigasi SPA instan dengan *route guards* berbasis peran, *intent preloading*, dan cache/invalidasi query otomatis.
- **Kiosk QR Real-time:** Pemindaian kamera (`html5-qrcode`) & USB scanner, audio umpan balik beep + suara panggilan nama dan status kehadiran (TTS Bahasa Indonesia yang memprioritaskan suara perempuan), notifikasi desktop browser saat tab pemindai tidak aktif (`silent: false`), lock mode PIN, serta **Geofencing GPS** untuk Petugas Piket.
- **Pengaturan Notifikasi Scan QR:** Tab **Notifikasi Scan QR** (`/settings/notifications`) berisi 5 saklar (beep, suara panggilan, notifikasi berhasil/gagal, notifikasi desktop) yang tersimpan otomatis ke kolom `school_settings.scan_*` tanpa tombol Simpan. Suara panggilan dan kartu kiosk hanya menyebut nama serta peran umum Guru/Siswa (tanpa jabatan atau kelas).
- **Peran & Hak Akses Lengkap:** `admin` (Super Admin), `piket` (Petugas Piket), `wali_kelas`, `guru`, `kepala_madrasah` (pemantauan read-only), serta tugas tambahan **Waka Kurikulum**.
- **Kalender Pendidikan & Hari Libur:** Kalender tahunan Kemenag, agenda kalender (`calendar_events`), dan hari libur rentang tanggal (`holidays.end_date`).
- **Jadwal Mengajar, Rekap Jam, & Kegiatan:** Pengelolaan jadwal dengan deteksi bentrok, rekap jam mengajar per guru/kelas, dan jadwal piket mingguan (label menu **Kegiatan**).
- **Kartu QR & Ekspor Laporan:** Kartu QR Guru (`/kartu-qr-saya`) dan Kartu QR Siswa/Guru (`/cards`) dengan unduh JPG (Canvas client-side) & PDF, plus ekspor PDF/XLSX harian dan bulanan.
- **Keamanan & Rilis:** Cloudflare Turnstile opsional di halaman login, CSRF double-submit cookie, security headers CSP, enkripsi kredensial guru, dan dialog pembaruan versi (`AppUpdateDialog`).
- **Keamanan Akun:** Tidak ada kredensial default di source/log. Akun baru, hasil reset, dan akun admin awal wajib mengganti kata sandi saat login pertama melalui halaman `/ganti-password` (`users.must_change_password`). Endpoint perubahan kata sandi tersedia di `/account/change-password` dan `/api/account/change-password`. Endpoint `/kiosk/verify-exit` dibatasi 5 percobaan per menit per PIN.
- **Cron Otomatis:** Cloudflare Workers `scheduled()` tiap jam untuk menjalankan *Generate Alpa* pada pukul 17:00 sesuai zona waktu sekolah.

---

## Setup & Deploy ke Supabase + Cloudflare Workers

### 1. Siapkan Database & Storage di Supabase
Jalankan dua skrip SQL berikut secara berurutan di **Supabase SQL Editor**:
1. [`database/schema.sql`](database/schema.sql) — membuat/memperbarui 14 tabel, index, constraint, dan trigger `updated_at`.
2. [`database/supabase-setup.sql`](database/supabase-setup.sql) — mengaktifkan RLS ketat, membuat bucket privat `school-logos`, dan mengisi data awal (pengaturan sekolah, aturan jam, kaldik Kemenag).

> Untuk membuat akun Super Admin pertama pada database Supabase baru, jalankan `npm run db:local` di lokal atau insert baris ke tabel `public.users` dengan hash PBKDF2 (`pbkdf2$50000$...`). `database/setup-local.mjs` membuat username, kata sandi, dan PIN kiosk admin secara acak (atau mengikuti environment variable `ADMIN_USERNAME`, `ADMIN_PASSWORD`, dan `ADMIN_PIN`), menandai akun dengan `must_change_password = true`, lalu menampilkan kredensial tersebut sekali di terminal. Kredensial wajib diganti saat login pertama di `/ganti-password`.

### 2. Konfigurasi Secret & Uji Lokal Worker
Salin `.dev.vars.example` menjadi `.dev.vars` dan isi kredensial Supabase:
```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SECRET_KEY=your-supabase-service-role-or-secret-key
```

Build frontend dan uji dengan Wrangler:
```bash
npm install
npm run build
npm run dev:worker
```

### 3. Deploy ke Cloudflare Workers
Set secret produksi pada Wrangler lalu deploy:
```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SECRET_KEY
npm run deploy
```

---

## Mode Lokal PostgreSQL (Laragon)

Server Node lokal (`server/index.ts`) tetap tersedia sebagai fallback saat menjalankan dengan database PostgreSQL lokal:
```bash
npm run db:local   # inisialisasi DB lokal presensiqr + buat akun admin acak
npm run build      # build frontend ke dist/client
npm start          # jalankan di http://127.0.0.1:8787
```

Catatan keamanan lokal:
- Kata sandi database default `root` hanya dipakai bila host PostgreSQL berupa loopback (`127.0.0.1`, `localhost`, atau `::1`). Untuk host lain, isi `PGPASSWORD` secara eksplisit (atau lewat secret).
- `npm run db:local` menerima override opsional `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_PIN`, serta `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`. Kredensial admin tidak lagi ditulis tetap di source maupun log server.
- Setelah login pertama (termasuk akun admin awal), pengguna wajib mengganti kata sandi di `/ganti-password` sebelum dapat mengakses halaman lain.
- Pengaturan **Notifikasi Scan QR** di `/settings/notifications` tersimpan otomatis ke database; izin notifikasi desktop browser diminta saat interaksi pertama di halaman pemindai QR.
- Untuk database Supabase produksi yang sudah berjalan, jalankan ulang `database/schema.sql` agar kolom `users.must_change_password` dan `school_settings.scan_*` bertambah.

---

## Perintah `npm`

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Menjalankan Vite dev server (`http://127.0.0.1:5173`, mem-proxy `/api/*` ke `127.0.0.1:8787`) |
| `npm run dev:worker` | Menjalankan Cloudflare Worker lokal (`wrangler dev`) |
| `npm run build` | Typecheck + build SPA TanStack ke `dist/client` |
| `npm run deploy` | Build + deploy Worker & static assets ke Cloudflare (`wrangler deploy`) |
| `npm run typecheck` | Typecheck frontend (`tsconfig.app.json`) + Worker (`tsconfig.worker.json`) |
| `npm test` | Menjalankan seluruh unit test Vitest |
