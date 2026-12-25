import { homePathForRole, type Ctx, type PageExtras } from './context';
import { renderDashboard } from './pages/dashboard';
import { renderGuru } from './pages/guru';
import { renderKiosk } from './pages/kiosk';
import { renderMaster, renderSettings, type MasterTab, type SettingsTab } from './pages/master';
import { renderMonthly, renderReport } from './pages/reports';
import { renderTeachingSchedules } from './pages/schedules';
import { baseProps } from './pages/shared';
import { HttpError } from './context';
import type { PageResult } from './types';

function withExtras(page: PageResult, extras: PageExtras, url: string): PageResult {
  const flash = extras.flash ?? {};
  page.props.flash = {
    success: flash.success ?? null,
    warning: flash.warning ?? null,
    error: flash.error ?? null,
  };
  page.props.errors = extras.errors ?? {};
  page.url = url;
  return page;
}

/**
 * Resolusi path → halaman Inertia (komponen + props), dengan aturan peran yang sama
 * seperti routes/web.php Laravel. Mengembalikan halaman LoginPage untuk tamu,
 * atau mengarahkan ke beranda peran bila akses ditolak.
 */
export async function renderPath(ctx: Ctx, target: string, extras: PageExtras = {}): Promise<PageResult> {
  let parsed: URL;
  try {
    parsed = new URL(target, 'http://local');
  } catch {
    parsed = new URL('/', 'http://local');
  }
  const path = parsed.pathname.replace(/\/+$/, '') || '/';
  const search = parsed.search;
  const user = ctx.user;

  // Tamu: hanya halaman login.
  if (!user) {
    const props = await baseProps(ctx);
    return withExtras({ component: 'LoginPage', props, url: '/login' }, extras, '/login');
  }

  const home = homePathForRole(user.role);
  if (path === '/' || path === '/login') {
    return renderPath(ctx, home, extras);
  }

  const deny = (): Promise<PageResult> =>
    renderPath(ctx, home, {
      flash: { error: 'Akses ditolak untuk peran Anda.' },
      errors: extras.errors,
    });

  const rctx: Ctx = { ...ctx, url: new URL(path + search, 'http://local') };
  const url = path + search;
  const isAdmin = user.role === 'admin';
  const isWali = user.role === 'wali_kelas';

  try {
    switch (path) {
      case '/dashboard': {
        if (user.role === 'guru') return deny();
        return withExtras({ component: 'DashboardPage', props: await renderDashboard(rctx), url }, extras, url);
      }
      case '/guru': {
        if (user.role !== 'guru') return deny();
        return withExtras({ component: 'GuruPage', props: await renderGuru(rctx, 'daily'), url }, extras, url);
      }
      case '/guru/schedule': {
        if (user.role !== 'guru') return deny();
        return withExtras({ component: 'GuruPage', props: await renderGuru(rctx, 'schedule'), url }, extras, url);
      }
      case '/kiosk': {
        if (user.role !== 'admin' && user.role !== 'piket') return deny();
        return withExtras({ component: 'KioskPage', props: await renderKiosk(rctx), url }, extras, url);
      }
      case '/reports/daily':
      case '/reports/logs': {
        if (!isAdmin && !isWali) return deny();
        const props = await renderReport(rctx, path === '/reports/logs' ? 'logs' : 'daily');
        return withExtras({ component: 'ReportsPage', props, url }, extras, url);
      }
      case '/reports/monthly': {
        if (!isAdmin && !isWali) return deny();
        return withExtras({ component: 'MonthlyReportPage', props: await renderMonthly(rctx), url }, extras, url);
      }
      case '/cards': {
        if (!isAdmin && !isWali) return deny();
        return withExtras(
          { component: 'MasterDataPage', props: await renderMaster(rctx, 'cards'), url },
          extras,
          url,
        );
      }
      case '/students':
      case '/teachers':
      case '/classes': {
        if (!isAdmin) return deny();
        const tab = path.slice(1) as MasterTab;
        return withExtras({ component: 'MasterDataPage', props: await renderMaster(rctx, tab), url }, extras, url);
      }
      case '/teaching-schedules': {
        if (!isAdmin) return deny();
        return withExtras(
          { component: 'TeachingSchedulePage', props: await renderTeachingSchedules(rctx), url },
          extras,
          url,
        );
      }
      case '/settings/school':
      case '/settings/operational':
      case '/settings/users':
      case '/holidays':
      case '/academic-years':
      case '/attendance-rules': {
        if (!isAdmin) return deny();
        const tab = (
          {
            '/settings/school': 'school',
            '/settings/operational': 'operational',
            '/settings/users': 'users',
            '/holidays': 'holidays',
            '/academic-years': 'academic-years',
            '/attendance-rules': 'rules',
          } as Record<string, SettingsTab>
        )[path];
        return withExtras(
          { component: 'SettingsPage', props: await renderSettings(rctx, tab), url },
          extras,
          url,
        );
      }
      default:
        // Path tidak dikenal → kembali ke beranda tanpa pesan tambahan.
        return renderPath(ctx, home, extras);
    }
  } catch (err) {
    if (err instanceof HttpError && err.status === 403) return deny();
    throw err;
  }
}
