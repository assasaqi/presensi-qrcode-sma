-- =====================================================================
-- PresensiQR SMA — Migrasi Skema Supabase (Perubahan 28 Desember 2026)
-- Mencakup seluruh perubahan sejak pagi hari hingga v2.7.0 + Mata Pelajaran:
--   1. public.users        : kolom photo_path & constraint role
--   2. public.students     : isolasi academic_year_id & indeks unik per tahun ajaran
--   3. public.teaching_schedules       : isolasi academic_year_id & indeks tahun ajaran
--   4. public.teacher_picket_schedules : isolasi academic_year_id, multi-kegiatan text, indeks
--   5. public.subjects     : tabel mata pelajaran SMA & seed Kurikulum Merdeka (25) + K13 SMA (21)
--   6. Trigger updated_at, sinkronisasi sequence ID, RLS & grant service_role (Supabase)
-- Aman dijalankan berulang (idempotent) di Supabase SQL Editor tanpa menghapus data lama.
-- =====================================================================

begin;

-- Pastikan helper trigger updated_at tersedia
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. public.users — foto profil akun & daftar peran
-- ---------------------------------------------------------------------
alter table public.users add column if not exists photo_path text;
alter table public.users drop constraint if exists users_role_check;
alter table public.users add constraint users_role_check
  check (role in ('admin', 'piket', 'wali_kelas', 'guru', 'kepala_madrasah'));

-- ---------------------------------------------------------------------
-- 2. public.students — isolasi per tahun ajaran
-- ---------------------------------------------------------------------
alter table public.students add column if not exists academic_year_id bigint references public.academic_years (id) on delete cascade;

update public.students s
set academic_year_id = c.academic_year_id
from public.classes c
where s.class_id = c.id
  and s.academic_year_id is null;

alter table public.students drop constraint if exists students_nisn_key;
alter table public.students drop constraint if exists students_qr_token_key;

create unique index if not exists uq_students_year_nisn
  on public.students (academic_year_id, nisn) where nisn is not null and nisn <> '';
create unique index if not exists uq_students_year_qr_token
  on public.students (academic_year_id, qr_token);
create index if not exists idx_students_year on public.students (academic_year_id);

-- ---------------------------------------------------------------------
-- 3. public.teaching_schedules — isolasi per tahun ajaran
-- ---------------------------------------------------------------------
alter table public.teaching_schedules add column if not exists academic_year_id bigint references public.academic_years (id) on delete cascade;

update public.teaching_schedules ts
set academic_year_id = coalesce(
  (select id from public.academic_years where is_active = true order by id desc limit 1),
  (select id from public.academic_years order by id desc limit 1)
)
where ts.academic_year_id is null;

create index if not exists idx_teaching_schedules_year
  on public.teaching_schedules (academic_year_id, day_of_week, teacher_id);

-- ---------------------------------------------------------------------
-- 4. public.teacher_picket_schedules — isolasi per tahun ajaran & multi-kegiatan
-- ---------------------------------------------------------------------
alter table public.teacher_picket_schedules add column if not exists academic_year_id bigint references public.academic_years (id) on delete cascade;

update public.teacher_picket_schedules ps
set academic_year_id = coalesce(
  (select id from public.academic_years where is_active = true order by id desc limit 1),
  (select id from public.academic_years order by id desc limit 1)
)
where ps.academic_year_id is null;

alter table public.teacher_picket_schedules drop constraint if exists teacher_picket_unique_day;
alter table public.teacher_picket_schedules alter column kegiatan type text;

create index if not exists idx_teacher_picket_year
  on public.teacher_picket_schedules (academic_year_id, day_of_week, teacher_id);

-- ---------------------------------------------------------------------
-- 5. public.subjects — mata pelajaran per kurikulum & JJM + seed awal
-- ---------------------------------------------------------------------
create table if not exists public.subjects (
  id bigserial primary key,
  curriculum varchar(100) not null,
  name varchar(150) not null,
  group_name varchar(100) not null default 'Umum',
  major varchar(80) not null default 'Semua',
  jjm smallint not null default 2 check (jjm >= 1 and jjm <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_subjects_curriculum_name_unique
  on public.subjects (curriculum, lower(name));
create index if not exists idx_subjects_curriculum
  on public.subjects (curriculum);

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
    -- Kurikulum Merdeka SMA (25 mapel — Permendikbudristek No. 12 Tahun 2024)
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
    -- Kurikulum 2013 SMA (21 mapel — Kelompok Wajib & Peminatan SMA)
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

-- ---------------------------------------------------------------------
-- 6. Sinkronisasi sequence ID, trigger updated_at & RLS/Grant Supabase
-- ---------------------------------------------------------------------
do $$
declare
  t text;
  seq text;
begin
  foreach t in array array[
    'school_settings', 'academic_years', 'teachers', 'users', 'classes',
    'students', 'attendance_rules', 'holidays', 'calendar_events',
    'attendances', 'attendance_logs', 'teaching_schedules', 'teacher_picket_schedules', 'subjects'
  ]
  loop
    seq := pg_get_serial_sequence('public.' || t, 'id');
    if seq is not null then
      execute format(
        'select setval(%L, coalesce((select max(id) from public.%I), 1), (select exists (select 1 from public.%I)))',
        seq, t, t
      );
    end if;
  end loop;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'school_settings', 'academic_years', 'teachers', 'users', 'classes',
    'students', 'attendance_rules', 'holidays', 'calendar_events',
    'attendances', 'teaching_schedules', 'teacher_picket_schedules', 'subjects'
  ]
  loop
    execute format('drop trigger if exists trg_%1$s_updated_at on public.%1$I', t);
    execute format(
      'create trigger trg_%1$s_updated_at before update on public.%1$I for each row execute function public.set_updated_at()',
      t
    );
  end loop;
end;
$$;

-- Aktifkan RLS ketat & beri hak penuh ke service_role Supabase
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

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant usage on schema public to service_role';
    execute 'grant all privileges on all tables in schema public to service_role';
    execute 'grant all privileges on all sequences in schema public to service_role';
  end if;
end;
$$;

commit;
