-- =====================================================================
-- Seed Kalender Pendidikan SMA TA 2026/2027 (Kemendikdasmen)
-- & Hari Libur Nasional / Cuti Bersama 2026-2027 (SKB 3 Menteri)
-- Idempotent: aman dijalankan ulang.
-- =====================================================================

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

insert into public.holidays (date, end_date, name, description, is_national)
select v.start_date::date, v.end_date::date, v.name, v.description, v.is_national
from (
  values
    -- Tahun 2026 (SKB 3 Menteri + Libur Semester)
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

    -- Tahun 2027 (SKB 3 Menteri + Libur Akhir Tahun Ajaran)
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
