-- =====================================================================
-- PresensiQR — Setup Khusus Supabase (jalankan setelah database/schema.sql)
-- Mengaktifkan RLS ketat (hanya service_role / Worker yang mengakses DB),
-- membuat bucket Storage privat `school-logos`, dan mengisi seed awal + Kaldik.
-- =====================================================================

-- 1. Kunci akses langsung anon/authenticated lewat PostgREST (semua lewat Worker)
do $$
declare
  t text;
begin
  foreach t in array array[
    'school_settings', 'academic_years', 'teachers', 'users', 'classes',
    'students', 'attendance_rules', 'holidays', 'calendar_events',
    'attendances', 'attendance_logs', 'teaching_schedules',
    'teacher_picket_schedules', 'sessions', 'subjects'
  ]
  loop
    execute format('alter table public.%1$I enable row level security', t);
  end loop;
end;
$$;

-- Pastikan role backend (service_role / sb_secret) punya izin penuh atas tabel & sequence public
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

-- 2. Bucket Storage privat untuk logo sekolah
insert into storage.buckets (id, name, public)
values ('school-logos', 'school-logos', false)
on conflict (id) do nothing;

-- 3. Seed pengaturan sekolah & aturan jam default (idempotent)
insert into public.school_settings
  (name, npsn, address, principal_name, principal_nip, timezone, operational_days, scan_cooldown_minutes)
select 'Sekolah PresensiQR', '', '', '', null, 'Asia/Jakarta', '[1,2,3,4,5]'::jsonb, 5
where not exists (select 1 from public.school_settings);

insert into public.academic_years (name, semester, start_date, end_date, is_active)
select '2026/2027', 'ganjil', '2026-07-01'::date, '2026-12-31'::date, true
where not exists (select 1 from public.academic_years where is_active);

insert into public.attendance_rules (target_type, day_of_week, check_in_time, late_tolerance_minutes, check_in_cutoff_time, check_out_start_time)
select v.target_type, v.day_of_week, v.check_in_time, v.late_tolerance_minutes, v.check_in_cutoff_time, v.check_out_start_time
from (
  values
    ('student', null::smallint, '07:00', 15::smallint, '10:30', '13:30'),
    ('student', 5::smallint,    '07:00', 15::smallint, '09:30', '11:30'),
    ('teacher', null::smallint, '06:45', 15::smallint, '11:00', '14:00'),
    ('teacher', 5::smallint,    '06:45', 15::smallint, '10:00', '12:00')
) as v(target_type, day_of_week, check_in_time, late_tolerance_minutes, check_in_cutoff_time, check_out_start_time)
where not exists (
  select 1 from public.attendance_rules r
  where r.target_type = v.target_type
    and (r.day_of_week is not distinct from v.day_of_week)
);

-- 4. Seed Kalender Pendidikan SMA TA 2026/2027 (Kemendikdasmen) (idempotent)
insert into public.calendar_events (start_date, end_date, title, category, description, source, academic_year)
select v.start_date::date, v.end_date::date, v.title, v.category, v.description,
       'Kalender Pendidikan SMA TA 2026/2027 (Kemendikdasmen)', '2026/2027'
from (
  values
    ('2026-07-13', '2026-07-13', 'Awal Masuk Tahun Ajaran 2026/2027', 'semester', 'Hari pertama masuk sekolah Semester Ganjil Tahun Ajaran 2026/2027.'),
    ('2026-07-13', '2026-07-17', 'Masa Pengenalan Lingkungan Sekolah (MPLS)', 'mpls', 'Pengenalan lingkungan sekolah bagi peserta didik baru kelas X SMA.'),
    ('2026-09-21', '2026-09-26', 'Asesmen Sumatif Tengah Semester (ASTS) Ganjil', 'asesmen', 'Perkiraan pelaksanaan Asesmen/Penilaian Sumatif Tengah Semester Ganjil SMA.'),
    ('2026-11-30', '2026-12-11', 'Asesmen Sumatif Akhir Semester (ASAS) Ganjil', 'asesmen', 'Perkiraan pelaksanaan Asesmen/Penilaian Sumatif Akhir Semester Ganjil SMA.'),
    ('2026-12-18', '2026-12-19', 'Penyerahan Rapor Semester Ganjil', 'rapor', 'Pembagian Laporan Hasil Belajar Semester Ganjil TA 2026/2027.'),
    ('2027-01-04', '2027-01-04', 'Awal Masuk Semester Genap 2026/2027', 'semester', 'Hari pertama kegiatan belajar mengajar Semester Genap TA 2026/2027.'),
    ('2027-02-22', '2027-02-27', 'Asesmen Sumatif Tengah Semester (ASTS) Genap', 'asesmen', 'Perkiraan pelaksanaan Asesmen/Penilaian Sumatif Tengah Semester Genap SMA.'),
    ('2027-04-12', '2027-04-24', 'Ujian Sekolah / Asesmen Akhir Jenjang Kelas XII', 'ujian', 'Perkiraan pelaksanaan Ujian Sekolah peserta didik kelas XII SMA.'),
    ('2027-05-02', '2027-05-02', 'Hari Pendidikan Nasional (Hardiknas)', 'kegiatan', 'Peringatan Hari Pendidikan Nasional Kementerian Pendidikan Dasar dan Menengah.'),
    ('2027-05-24', '2027-06-05', 'Asesmen Sumatif Akhir Tahun (ASAT) Genap', 'asesmen', 'Perkiraan pelaksanaan Asesmen Sumatif Akhir Tahun kenaikan kelas X dan XI SMA.'),
    ('2027-06-18', '2027-06-19', 'Penyerahan Rapor Semester Genap', 'rapor', 'Pembagian Laporan Hasil Belajar Semester Genap dan kenaikan kelas TA 2026/2027.')
) as v(start_date, end_date, title, category, description)
where not exists (
  select 1 from public.calendar_events e
  where e.title = v.title and e.start_date = v.start_date::date and e.end_date = v.end_date::date
);

-- 5. Seed hari libur nasional & cuti bersama 2026-2027 (SKB 3 Menteri) + libur semester (idempotent)
insert into public.holidays (date, end_date, name, description, is_national)
select v.start_date::date, v.end_date::date, v.name, v.description, v.is_national
from (
  values
    ('2026-01-01', '2026-01-01', 'Tahun Baru 2026 Masehi', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-01-16', '2026-01-16', 'Isra Mikraj Nabi Muhammad SAW', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-02-16', '2026-02-16', 'Cuti Bersama Tahun Baru Imlek 2577 Kongzili', 'Cuti bersama 2026 (SKB 3 Menteri).', true),
    ('2026-02-17', '2026-02-17', 'Tahun Baru Imlek 2577 Kongzili', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-03-18', '2026-03-18', 'Cuti Bersama Hari Raya Idulfitri 1447 H', 'Cuti bersama 2026 (SKB 3 Menteri).', true),
    ('2026-03-19', '2026-03-19', 'Hari Suci Nyepi (Tahun Baru Saka 1948)', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-03-20', '2026-03-20', 'Cuti Bersama Hari Raya Idulfitri 1447 H', 'Cuti bersama 2026 (SKB 3 Menteri).', true),
    ('2026-03-21', '2026-03-22', 'Hari Raya Idulfitri 1447 H', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-03-23', '2026-03-23', 'Cuti Bersama Hari Raya Idulfitri 1447 H', 'Cuti bersama 2026 (SKB 3 Menteri).', true),
    ('2026-04-03', '2026-04-03', 'Wafat Yesus Kristus', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-04-05', '2026-04-05', 'Kebangkitan Yesus Kristus (Paskah)', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-05-01', '2026-05-01', 'Hari Buruh Internasional', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-05-14', '2026-05-14', 'Kenaikan Yesus Kristus', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-05-27', '2026-05-27', 'Hari Raya Iduladha 1447 H', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-05-28', '2026-05-28', 'Cuti Bersama Hari Raya Iduladha 1447 H', 'Cuti bersama 2026 (SKB 3 Menteri).', true),
    ('2026-05-31', '2026-05-31', 'Hari Raya Waisak 2570 BE', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-06-01', '2026-06-01', 'Hari Lahir Pancasila', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-06-16', '2026-06-16', 'Tahun Baru Islam 1448 H', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-06-17', '2026-06-17', 'Cuti Bersama Tahun Baru Islam 1448 H', 'Cuti bersama 2026 (SKB 3 Menteri).', true),
    ('2026-08-17', '2026-08-17', 'Hari Kemerdekaan RI', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-08-25', '2026-08-25', 'Maulid Nabi Muhammad SAW', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2026-12-21', '2027-01-02', 'Libur Semester Ganjil TA 2026/2027', 'Libur semester ganjil (Kalender Pendidikan SMA TA 2026/2027).', false),
    ('2026-12-24', '2026-12-24', 'Cuti Bersama Kelahiran Yesus Kristus (Natal)', 'Cuti bersama 2026 (SKB 3 Menteri).', true),
    ('2026-12-25', '2026-12-25', 'Kelahiran Yesus Kristus (Hari Raya Natal)', 'Hari libur nasional 2026 (SKB 3 Menteri).', true),
    ('2027-01-01', '2027-01-01', 'Tahun Baru 2027 Masehi', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-01-05', '2027-01-05', 'Isra Mikraj Nabi Muhammad SAW 1448 H', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-02-05', '2027-02-05', 'Cuti Bersama Tahun Baru Imlek 2578 Kongzili', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-02-06', '2027-02-06', 'Tahun Baru Imlek 2578 Kongzili', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-03-08', '2027-03-08', 'Hari Suci Nyepi (Tahun Baru Saka 1949)', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-03-09', '2027-03-09', 'Cuti Bersama Hari Raya Idulfitri 1448 H', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-03-10', '2027-03-11', 'Hari Raya Idulfitri 1448 H', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-03-12', '2027-03-12', 'Cuti Bersama Hari Raya Idulfitri 1448 H', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-03-15', '2027-03-15', 'Cuti Bersama Hari Raya Idulfitri 1448 H', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-03-25', '2027-03-25', 'Cuti Bersama Wafat Yesus Kristus', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-03-26', '2027-03-26', 'Wafat Yesus Kristus', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-03-28', '2027-03-28', 'Hari Kebangkitan Yesus Kristus (Paskah)', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-05-01', '2027-05-01', 'Hari Buruh Internasional', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-05-06', '2027-05-06', 'Kenaikan Yesus Kristus', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-05-17', '2027-05-17', 'Hari Raya Iduladha 1448 H', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-05-18', '2027-05-18', 'Cuti Bersama Hari Raya Iduladha 1448 H', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-05-19', '2027-05-19', 'Cuti Bersama Hari Raya Waisak 2571 BE', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-05-20', '2027-05-20', 'Hari Raya Waisak 2571 BE', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-06-01', '2027-06-01', 'Hari Lahir Pancasila', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-06-06', '2027-06-06', 'Tahun Baru Islam 1449 H', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-06-21', '2027-07-10', 'Libur Akhir Tahun Ajaran 2026/2027', 'Libur kenaikan kelas (Kalender Pendidikan SMA TA 2026/2027).', false),
    ('2027-08-15', '2027-08-15', 'Maulid Nabi Muhammad SAW 1449 H', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-08-17', '2027-08-17', 'Hari Kemerdekaan RI', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-12-24', '2027-12-24', 'Cuti Bersama Kelahiran Yesus Kristus (Natal)', 'Cuti bersama 2027 (SKB 3 Menteri).', true),
    ('2027-12-25', '2027-12-25', 'Kelahiran Yesus Kristus (Hari Raya Natal)', 'Hari libur nasional 2027 (SKB 3 Menteri).', true),
    ('2027-12-26', '2027-12-26', 'Isra Mikraj Nabi Muhammad SAW 1449 H', 'Hari libur nasional 2027 (SKB 3 Menteri).', true)
) as v(start_date, end_date, name, description, is_national)
where not exists (
  select 1 from public.holidays h where h.date = v.start_date::date
);

-- 6. Seed Mata Pelajaran Jenjang SMA (Kurikulum Merdeka 25 mapel & Kurikulum 2013 SMA 21 mapel) (idempotent)
delete from public.subjects
where curriculum = 'Kurikulum Berbasis Cinta (KBC)'
   or (
     curriculum = 'Kurikulum Merdeka'
     and (
       group_name in ('Umum', 'PAI', 'Wajib Bahasa')
       or lower(name) in ('al-qur''an hadis', 'akidah akhlak', 'fiqih', 'ski', 'ipa', 'ips', 'prakarya', 'pjok')
       or (lower(name) = 'informatika' and group_name = 'Pilihan')
     )
   );

insert into public.subjects (curriculum, name, group_name, major, jjm)
select v.curriculum, v.name, v.group_name, v.major, v.jjm
from (
  values
    ('Kurikulum Merdeka', 'Pendidikan Agama dan Budi Pekerti', 'Wajib', 'Semua', 3::smallint),
    ('Kurikulum Merdeka', 'Pendidikan Pancasila', 'Wajib', 'Semua', 2::smallint),
    ('Kurikulum Merdeka', 'Bahasa Indonesia', 'Wajib', 'Semua', 4::smallint),
    ('Kurikulum Merdeka', 'Matematika', 'Wajib', 'Semua', 4::smallint),
    ('Kurikulum Merdeka', 'Bahasa Inggris', 'Wajib', 'Semua', 3::smallint),
    ('Kurikulum Merdeka', 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)', 'Wajib', 'Semua', 3::smallint),
    ('Kurikulum Merdeka', 'Sejarah', 'Wajib', 'Semua', 2::smallint),
    ('Kurikulum Merdeka', 'Seni Budaya', 'Wajib', 'Semua', 2::smallint),
    ('Kurikulum Merdeka', 'Prakarya dan Kewirausahaan', 'Wajib', 'Semua', 2::smallint),
    ('Kurikulum Merdeka', 'Informatika', 'Wajib', 'Semua', 2::smallint),
    ('Kurikulum Merdeka', 'Muatan Lokal', 'Muatan Lokal', 'Semua', 2::smallint),
    ('Kurikulum Merdeka', 'Matematika Tingkat Lanjut', 'Pilihan', 'IPA', 5::smallint),
    ('Kurikulum Merdeka', 'Fisika', 'Pilihan', 'IPA', 5::smallint),
    ('Kurikulum Merdeka', 'Kimia', 'Pilihan', 'IPA', 5::smallint),
    ('Kurikulum Merdeka', 'Biologi', 'Pilihan', 'IPA', 5::smallint),
    ('Kurikulum Merdeka', 'Ekonomi', 'Pilihan', 'IPS', 5::smallint),
    ('Kurikulum Merdeka', 'Sosiologi', 'Pilihan', 'IPS', 5::smallint),
    ('Kurikulum Merdeka', 'Geografi', 'Pilihan', 'IPS', 5::smallint),
    ('Kurikulum Merdeka', 'Antropologi', 'Pilihan', 'IPS', 5::smallint),
    ('Kurikulum Merdeka', 'Bahasa Indonesia Tingkat Lanjut', 'Pilihan', 'Bahasa', 5::smallint),
    ('Kurikulum Merdeka', 'Bahasa Inggris Tingkat Lanjut', 'Pilihan', 'Bahasa', 5::smallint),
    ('Kurikulum Merdeka', 'Bahasa Arab', 'Pilihan', 'Semua', 4::smallint),
    ('Kurikulum Merdeka', 'Bahasa Jepang', 'Pilihan', 'Bahasa', 4::smallint),
    ('Kurikulum Merdeka', 'Koding dan Kecerdasan Artifisial', 'Pilihan', 'Semua', 2::smallint),
    ('Kurikulum Merdeka', 'Bimbingan dan Konseling (BK)', 'Layanan', 'Semua', 2::smallint),
    ('Kurikulum 2013 (SMA)', 'Pendidikan Agama dan Budi Pekerti', 'Kelompok A (Wajib)', 'Semua', 3::smallint),
    ('Kurikulum 2013 (SMA)', 'Pendidikan Pancasila dan Kewarganegaraan (PPKn)', 'Kelompok A (Wajib)', 'Semua', 2::smallint),
    ('Kurikulum 2013 (SMA)', 'Bahasa Indonesia', 'Kelompok A (Wajib)', 'Semua', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Matematika', 'Kelompok A (Wajib)', 'Semua', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Sejarah Indonesia', 'Kelompok A (Wajib)', 'Semua', 2::smallint),
    ('Kurikulum 2013 (SMA)', 'Bahasa Inggris', 'Kelompok A (Wajib)', 'Semua', 2::smallint),
    ('Kurikulum 2013 (SMA)', 'Seni Budaya', 'Kelompok B (Wajib)', 'Semua', 2::smallint),
    ('Kurikulum 2013 (SMA)', 'Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)', 'Kelompok B (Wajib)', 'Semua', 3::smallint),
    ('Kurikulum 2013 (SMA)', 'Prakarya dan Kewirausahaan', 'Kelompok B (Wajib)', 'Semua', 2::smallint),
    ('Kurikulum 2013 (SMA)', 'Muatan Lokal', 'Muatan Lokal', 'Semua', 2::smallint),
    ('Kurikulum 2013 (SMA)', 'Matematika Peminatan', 'Peminatan MIPA', 'IPA', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Fisika', 'Peminatan MIPA', 'IPA', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Kimia', 'Peminatan MIPA', 'IPA', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Biologi', 'Peminatan MIPA', 'IPA', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Sejarah Peminatan', 'Peminatan IPS', 'IPS', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Ekonomi', 'Peminatan IPS', 'IPS', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Sosiologi', 'Peminatan IPS', 'IPS', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Geografi', 'Peminatan IPS', 'IPS', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Bahasa dan Sastra Arab', 'Peminatan Bahasa', 'Bahasa', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Bahasa dan Sastra Inggris', 'Peminatan Bahasa', 'Bahasa', 4::smallint),
    ('Kurikulum 2013 (SMA)', 'Bimbingan dan Konseling (BK)', 'Layanan', 'Semua', 2::smallint)
) as v(curriculum, name, group_name, major, jjm)
where not exists (
  select 1 from public.subjects s
  where s.curriculum = v.curriculum and lower(s.name) = lower(v.name)
);
