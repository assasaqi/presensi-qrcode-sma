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

const CHUNK_RELOAD_KEY = 'presensiqr:chunk-reload';

function isChunkLoadError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : String(err ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk|ChunkLoadError/i.test(
    message,
  );
}

function reloadOnceForChunkError(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_KEY);
    const now = Date.now();
    if (raw) {
      const parsed = JSON.parse(raw) as { at?: number; path?: string };
      if (
        parsed.path === window.location.pathname &&
        typeof parsed.at === 'number' &&
        now - parsed.at < 15_000
      ) {
        return false;
      }
    }
    window.sessionStorage.setItem(
      CHUNK_RELOAD_KEY,
      JSON.stringify({ at: now, path: window.location.pathname }),
    );
  } catch {
    // ignore storage restriction
  }
  window.location.reload();
  return true;
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    reloadOnceForChunkError();
  });
}

function lazyWithRetry<T extends ComponentType>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    const delays = [250, 600];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        const mod = await importer();
        try {
          window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
        } catch {
          // ignore
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err) || attempt === delays.length) break;
        await new Promise((resolve) => window.setTimeout(resolve, delays[attempt]));
      }
    }
    if (isChunkLoadError(lastError) && reloadOnceForChunkError()) {
      return new Promise<{ default: T }>(() => {});
    }
    throw lastError;
  });
}

const DashboardPage = lazyWithRetry(() => import('./pages/DashboardPage'));
const GuruPage = lazyWithRetry(() => import('./pages/GuruPage'));
const GuruCardPage = lazyWithRetry(() => import('./pages/GuruCardPage'));
const KioskPage = lazyWithRetry(() => import('./pages/KioskPage'));
const ReportsPage = lazyWithRetry(() => import('./pages/ReportsPage'));
const MonthlyReportPage = lazyWithRetry(() => import('./pages/MonthlyReportPage'));
const MasterDataPage = lazyWithRetry(() => import('./pages/MasterDataPage'));
const CalendarPage = lazyWithRetry(() => import('./pages/CalendarPage'));
const SubjectsPage = lazyWithRetry(() => import('./pages/SubjectsPage'));
const PicketSchedulePage = lazyWithRetry(() => import('./pages/PicketSchedulePage'));
const TeachingSchedulePage = lazyWithRetry(() => import('./pages/TeachingSchedulePage'));
const TeachingScheduleRecapPage = lazyWithRetry(() => import('./pages/TeachingScheduleRecapPage'));
const SettingsPage = lazyWithRetry(() => import('./pages/SettingsPage'));
const GantiPasswordPage = lazyWithRetry(() => import('./pages/GantiPasswordPage'));

export interface RouterContext {
  queryClient: typeof queryClient;
}

export function homePathForRole(role: Role): string {
  if (role === 'guru') return '/guru';
  if (role === 'kepala_madrasah') return '/reports/daily';
  return '/dashboard';
}

function postAuthPath(user: Pick<User, 'role' | 'mustChangePassword'>): string {
  return user.mustChangePassword ? '/ganti-password' : homePathForRole(user.role);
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
    throw redirect({ to: postAuthPath(session.auth.user) as never });
  },
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions());
    if (session.auth.user) {
      throw redirect({ to: postAuthPath(session.auth.user) as never });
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
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions());
    if (!session.auth.user) {
      throw redirect({ to: '/login' });
    }
    if (session.auth.user.mustChangePassword && location.pathname !== '/ganti-password') {
      throw redirect({ to: '/ganti-password' as never });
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
      if (user.mustChangePassword && path !== '/ganti-password') {
        throw redirect({ to: '/ganti-password' as never });
      }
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
    makeGuardedRoute('/subjects', SubjectsPage, ['admin'], true),
    makeGuardedRoute('/calendar', CalendarPage, ['admin', 'kepala_madrasah', 'guru', 'wali_kelas'], true),
    makeGuardedRoute('/holidays', CalendarPage, ['admin'], true),
    makeGuardedRoute('/picket-schedules', PicketSchedulePage, ['admin', 'piket', 'kepala_madrasah'], true),
    makeGuardedRoute('/teaching-schedules', TeachingSchedulePage, ['admin'], true),
    makeGuardedRoute('/teaching-schedules/recap', TeachingScheduleRecapPage, ['admin', 'piket', 'kepala_madrasah'], true),
    makeGuardedRoute('/settings/school', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/operational', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/subjects', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/users', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/security', SettingsPage, ['admin']),
    makeGuardedRoute('/settings/notifications', SettingsPage, ['admin']),
    makeGuardedRoute('/ganti-password', GantiPasswordPage, [
      'admin',
      'piket',
      'wali_kelas',
      'guru',
      'kepala_madrasah',
    ]),
    makeGuardedRoute('/academic-years', SettingsPage, ['admin']),
    makeGuardedRoute('/attendance-rules', SettingsPage, ['admin']),
  ]),
]);

export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  defaultErrorComponent: ({ error }) => {
    const chunkErr = isChunkLoadError(error);
    return (
      <div style={{ padding: '2.5rem', textAlign: 'center', maxWidth: '32rem', marginInline: 'auto' }}>
        <h1>{chunkErr ? 'Pembaruan aplikasi tersedia' : 'Terjadi gangguan memuat halaman'}</h1>
        <p className="cell-sub" style={{ marginTop: '0.5rem' }}>
          {chunkErr
            ? 'Berkas halaman telah diperbarui atau koneksi terputus sesaat. Muat ulang halaman untuk melanjutkan.'
            : error instanceof Error
              ? error.message
              : 'Silakan muat ulang halaman untuk melanjutkan.'}
        </p>
        <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', marginTop: '1.25rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            Muat Ulang Halaman
          </button>
        </div>
      </div>
    );
  },
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
