import { QueryClientProvider, useSuspenseQuery } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  useLocation,
} from '@tanstack/react-router';
import { lazy, Suspense, type ComponentType } from 'react';
import { AuthenticatedLayout } from './components/AuthenticatedLayout';
import { pageQueryOptions, sessionQueryOptions } from './lib/api';
import { PageProvider } from './lib/navigation';
import { queryClient, setFlashMessage } from './lib/queryClient';
import LoginPage from './pages/LoginPage';
import type { Role, SharedPageProps, User } from './types/attendance';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const GuruPage = lazy(() => import('./pages/GuruPage'));
const GuruCardPage = lazy(() => import('./pages/GuruCardPage'));
const KioskPage = lazy(() => import('./pages/KioskPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const MonthlyReportPage = lazy(() => import('./pages/MonthlyReportPage'));
const MasterDataPage = lazy(() => import('./pages/MasterDataPage'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const PicketSchedulePage = lazy(() => import('./pages/PicketSchedulePage'));
const TeachingSchedulePage = lazy(() => import('./pages/TeachingSchedulePage'));
const TeachingScheduleRecapPage = lazy(() => import('./pages/TeachingScheduleRecapPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

export interface RouterContext {
  queryClient: typeof queryClient;
}

export function homePathForRole(role: Role): string {
  if (role === 'guru') return '/guru';
  if (role === 'kepala_madrasah') return '/reports/daily';
  return '/dashboard';
}

function canAccess(
  user: Pick<User, 'role' | 'isWakaKurikulum' | 'isStudentPicketToday'>,
  roles: Role[],
  allowWakaOrOpts: boolean | { allowWaka?: boolean; allowStudentPicket?: boolean } = false,
): boolean {
  if (roles.includes(user.role)) return true;
  const opts =
    typeof allowWakaOrOpts === 'boolean' ? { allowWaka: allowWakaOrOpts } : allowWakaOrOpts;
  if (opts.allowWaka && Boolean(user.isWakaKurikulum)) return true;
  return Boolean(opts.allowStudentPicket) && Boolean(user.isStudentPicketToday);
}

function PageLoadingFallback() {
  return (
    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted, #64748b)' }}>
      Memuat halaman...
    </div>
  );
}

function createProtectedPage(Component: ComponentType) {
  return function ProtectedRoutePage() {
    const location = useLocation();
    const pathWithSearch = location.pathname + (location.searchStr || '');
    const { data } = useSuspenseQuery(pageQueryOptions(pathWithSearch));

    return (
      <PageProvider props={data} url={pathWithSearch}>
        <Suspense fallback={<PageLoadingFallback />}>
          <Component />
        </Suspense>
      </PageProvider>
    );
  };
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  ),
  notFoundComponent: () => {
    const location = useLocation();
    return (
      <div style={{ padding: '2.5rem', textAlign: 'center' }}>
        <h1>Halaman tidak ditemukan</h1>
        <p className="cell-sub">{location.pathname}</p>
        <a href="/" className="btn btn-primary" style={{ marginTop: '1rem', display: 'inline-flex' }}>
          Kembali ke Beranda
        </a>
      </div>
    );
  },
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions());
    if (!session.auth.user) {
      throw redirect({ to: '/login' });
    }
    throw redirect({ to: homePathForRole(session.auth.user.role) as never });
  },
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions());
    if (session.auth.user) {
      throw redirect({ to: homePathForRole(session.auth.user.role) as never });
    }
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(sessionQueryOptions()),
  component: function LoginRouteView() {
    const { data } = useSuspenseQuery(sessionQueryOptions());
    return (
      <PageProvider props={data} url="/login">
        <LoginPage />
      </PageProvider>
    );
  },
});

const authLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_auth',
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions());
    if (!session.auth.user) {
      throw redirect({ to: '/login' });
    }
    return { session };
  },
  component: function AuthShell() {
    const location = useLocation();
    const { data } = useSuspenseQuery(sessionQueryOptions());
    const url = location.pathname + (location.searchStr || '');
    return (
      <PageProvider props={data} url={url}>
        <AuthenticatedLayout>
          <Suspense fallback={<PageLoadingFallback />}>
            <Outlet />
          </Suspense>
        </AuthenticatedLayout>
      </PageProvider>
    );
  },
});

function makeGuardedRoute(
  path: string,
  Component: ComponentType,
  roles: Role[],
  allowWakaOrOpts: boolean | { allowWaka?: boolean; allowStudentPicket?: boolean } = false,
) {
  return createRoute({
    getParentRoute: () => authLayoutRoute,
    path,
    beforeLoad: ({ context }) => {
      const user = (context as { session: SharedPageProps }).session.auth.user!;
      if (!canAccess(user, roles, allowWakaOrOpts)) {
        setFlashMessage({ error: 'Akses ditolak untuk peran Anda.' });
        throw redirect({ to: homePathForRole(user.role) as never });
      }
    },
    loader: async ({ context, location }) => {
      const pathWithSearch = location.pathname + (location.searchStr || '');
      await context.queryClient.ensureQueryData(pageQueryOptions(pathWithSearch));
    },
    component: createProtectedPage(Component),
  });
}

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  authLayoutRoute.addChildren([
    makeGuardedRoute('/dashboard', DashboardPage, ['admin', 'piket', 'wali_kelas']),
    makeGuardedRoute('/guru', GuruPage, ['guru']),
    makeGuardedRoute('/guru/schedule', GuruPage, ['guru']),
    makeGuardedRoute('/kartu-qr-saya', GuruCardPage, ['guru', 'wali_kelas']),
    makeGuardedRoute('/kiosk', KioskPage, ['admin', 'piket'], { allowStudentPicket: true }),
    makeGuardedRoute('/reports/daily', ReportsPage, ['admin', 'piket', 'wali_kelas', 'kepala_madrasah'], {
      allowStudentPicket: true,
    }),
    makeGuardedRoute('/reports/logs', ReportsPage, ['admin', 'kepala_madrasah']),
    makeGuardedRoute('/reports/monthly', MonthlyReportPage, ['admin', 'wali_kelas']),
    makeGuardedRoute('/cards', MasterDataPage, ['admin', 'wali_kelas']),
    makeGuardedRoute('/teachers', MasterDataPage, ['admin'], true),
    makeGuardedRoute('/students', MasterDataPage, ['admin']),
    makeGuardedRoute('/classes', MasterDataPage, ['admin']),
    makeGuardedRoute('/calendar', CalendarPage, ['admin', 'kepala_madrasah', 'guru', 'wali_kelas'], true),
    makeGuardedRoute('/holidays', CalendarPage, ['admin'], true),
    makeGuardedRoute('/picket-schedules', PicketSchedulePage, ['admin', 'piket', 'kepala_madrasah'], true),
    makeGuardedRoute('/teaching-schedules', TeachingSchedulePage, ['admin'], true),
    makeGuardedRoute('/teaching-schedules/recap', TeachingScheduleRecapPage, ['admin', 'piket', 'kepala_madrasah'], true),
    makeGuardedRoute('/settings/school', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/operational', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/users', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/security', SettingsPage, ['admin']),
    makeGuardedRoute('/academic-years', SettingsPage, ['admin']),
    makeGuardedRoute('/attendance-rules', SettingsPage, ['admin']),
  ]),
]);

export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
