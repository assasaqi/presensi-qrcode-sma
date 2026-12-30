import { SubjectsPanel } from '../components/SubjectsPanel';
import { Head, usePage } from '../lib/navigation';
import { SharedPageProps, Subject } from '../types/attendance';

interface SubjectsPageProps extends SharedPageProps {
  subjects?: Subject[];
}

export default function SubjectsPage() {
  const { props } = usePage<SubjectsPageProps>();
  const { auth, schoolSetting, subjects = [] } = props;
  const canManage = auth.user?.role === 'admin';
  const activeCurriculum = schoolSetting?.activeCurriculum ?? 'Kurikulum Merdeka';

  return (
    <>
      <Head title="Data Mapel" />

      <div className="report-page">
        <div className="page-header no-print">
          <div>
            <h1 className="page-title">Data Mapel</h1>
            <p className="page-subtitle">Kelola kurikulum aktif, daftar mata pelajaran SMA, dan beban jam mengajar (JJM)</p>
          </div>
        </div>

        <SubjectsPanel
          subjects={subjects}
          activeCurriculum={activeCurriculum}
          canManage={canManage}
          showHeading={false}
        />
      </div>
    </>
  );
}
