/**
 * Shim `@inertiajs/react` untuk SPA PresensiQR di Cloudflare Workers.
 *
 * Protokol dengan Worker:
 *  - GET halaman dengan header `X-Inertia: true`  -> JSON { component, props, url, version }
 *  - GET halaman biasa (tanpa header)             -> index.html (SPA) lalu boot fetch ke URL saat ini
 *  - Mutasi (POST/PUT/PATCH/DELETE) dengan `X-Inertia: true`:
 *      sukses          -> 200 JSON halaman hasil "redirect back" (props.flash terisi)
 *      validasi gagal  -> 422 JSON { message, errors }
 *      sesi habis      -> 401 (diarahkan ke /login)
 *      CSRF kedaluwarsa-> 419 (muat ulang halaman)
 *
 * API yang ditiru: createInertiaApp, usePage, useForm, router, Link, Head.
 */
import {
  Fragment,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type ComponentType,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PageProps = Record<string, any>;

export interface Page<TP = PageProps> {
  component: string;
  props: TP;
  url: string;
  version?: string | null;
}

type LayoutFn = (page: ReactNode) => ReactNode;
type PageComponent = ComponentType<PageProps> & { layout?: LayoutFn | LayoutFn[] };

export interface VisitOptions {
  method?: 'get' | 'post' | 'put' | 'patch' | 'delete';
  data?: unknown;
  replace?: boolean;
  preserveScroll?: boolean;
  preserveState?: boolean;
  forceFormData?: boolean;
  onBefore?: () => void;
  onSuccess?: (page: Page) => void;
  onError?: (errors: Record<string, string>) => void;
  onFinish?: () => void;
}

export type FormErrors<TForm extends object> = Partial<Record<keyof TForm & string, string>> &
  Record<string, string | undefined>;

export interface FormSubmitOptions {
  preserveScroll?: boolean;
  preserveState?: boolean;
  replace?: boolean;
  forceFormData?: boolean;
  onBefore?: () => void;
  onSuccess?: (page: Page) => void;
  onError?: (errors: Record<string, string>) => void;
  onFinish?: () => void;
}

export type SetData<TForm extends object> = {
  <K extends keyof TForm>(key: K, value: TForm[K]): void;
  (data: Partial<TForm>): void;
  (updater: (data: TForm) => Partial<TForm> | TForm): void;
};

export interface UseFormReturn<TForm extends object> {
  data: TForm;
  setData: SetData<TForm>;
  errors: FormErrors<TForm>;
  setError: (key: keyof TForm & string, message: string) => void;
  clearErrors: (...fields: (string | string[])[]) => void;
  reset: (...fields: (keyof TForm & string)[]) => void;
  post: (url: string, options?: FormSubmitOptions) => void;
  put: (url: string, options?: FormSubmitOptions) => void;
  patch: (url: string, options?: FormSubmitOptions) => void;
  delete: (url: string, options?: FormSubmitOptions) => void;
  processing: boolean;
  recentlySuccessful: boolean;
  isDirty: boolean;
  transform: (callback: (data: TForm) => unknown) => void;
}

// ---------------------------------------------------------------------------
// Store internal
// ---------------------------------------------------------------------------

interface StoreState {
  page: Page | null;
  key: number;
}

const XSRF_COOKIE = 'XSRF-TOKEN';

let storeState: StoreState = { page: null, key: 0 };
const subscribers = new Set<() => void>();
const navigateListeners = new Set<(page: Page, meta: { replace: boolean }) => void>();

function subscribeStore(callback: () => void): () => void {
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}

function getStoreSnapshot(): StoreState {
  return storeState;
}

function emitStore(): void {
  subscribers.forEach((cb) => cb());
}

function setStorePage(page: Page, remount: boolean): void {
  storeState = { page, key: remount ? storeState.key + 1 : storeState.key };
  emitStore();
  navigateListeners.forEach((cb) => {
    try {
      cb(page, { replace: false });
    } catch {
      // listener error tidak boleh menggagalkan navigasi
    }
  });
}

interface InertiaConfig {
  version: string;
  title: (title: string) => string;
  resolveComponent: (name: string) => Promise<PageComponent> | PageComponent;
  boot: () => void;
}

let config: InertiaConfig = {
  version: '',
  title: (title) => title,
  resolveComponent: () => {
    throw new Error('createInertiaApp belum dipanggil.');
  },
  boot: () => undefined,
};

// ---------------------------------------------------------------------------
// Utilitas request
// ---------------------------------------------------------------------------

function cookieValue(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return null;
}

function buildQuery(data: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item !== undefined && item !== null) params.append(`${key}[]`, String(item));
      });
    } else if (typeof value === 'object') {
      params.append(key, JSON.stringify(value));
    } else {
      params.append(key, String(value));
    }
  }
  return params.toString();
}

function appendFormValue(form: FormData, key: string, value: unknown): void {
  if (value === undefined || value === null) {
    form.append(key, '');
  } else if (typeof File !== 'undefined' && value instanceof File) {
    form.append(key, value, value.name);
  } else if (typeof Blob !== 'undefined' && value instanceof Blob) {
    form.append(key, value);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => appendFormValue(form, `${key}[${index}]`, item));
  } else if (typeof value === 'object') {
    for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
      appendFormValue(form, `${key}[${childKey}]`, childValue);
    }
  } else {
    form.append(key, String(value));
  }
}

function containsFile(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (typeof File !== 'undefined' && value instanceof File) return true;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true;
  if (value instanceof FormData) return true;
  return Object.values(value as Record<string, unknown>).some((v) => containsFile(v));
}

function toFormData(data: unknown): FormData {
  if (data instanceof FormData) return data;
  const form = new FormData();
  if (data && typeof data === 'object') {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      appendFormValue(form, key, value);
    }
  }
  return form;
}

function currentUrlForHeader(): string {
  if (storeState.page?.url) return storeState.page.url;
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}`;
}

// ---------------------------------------------------------------------------
// Inti navigasi
// ---------------------------------------------------------------------------

interface VisitContext {
  initial?: boolean;
  pop?: boolean;
}

async function performVisit(target: string, options: VisitOptions = {}, ctx: VisitContext = {}): Promise<void> {
  const method = (options.method ?? 'get').toUpperCase();
  const isGet = method === 'GET';
  const current = storeState.page;

  let url = target;
  let rawData = options.data;

  if (isGet && rawData !== undefined && rawData !== null && typeof rawData === 'object' && !(rawData instanceof FormData)) {
    const qs = buildQuery(rawData as Record<string, unknown>);
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
    rawData = undefined;
  }

  const headers: Record<string, string> = {
    'X-Inertia': 'true',
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json, text/html',
    'X-Current-Url': currentUrlForHeader(),
  };
  if (config.version) headers['X-Inertia-Version'] = config.version;

  let body: BodyInit | undefined;
  if (!isGet) {
    const token = cookieValue(XSRF_COOKIE);
    if (token) headers['X-XSRF-TOKEN'] = token;
    if (options.forceFormData || containsFile(rawData)) {
      body = toFormData(rawData);
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(rawData ?? {});
    }
  }

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    try {
      options.onFinish?.();
    } catch {
      // abaikan error callback
    }
  };

  try {
    options.onBefore?.();
  } catch {
    // abaikan
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body,
      credentials: 'same-origin',
      redirect: 'follow',
    });
  } catch {
    options.onError?.({ network: 'Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.' });
    finish();
    return;
  }

  if (response.status === 204) {
    finish();
    return;
  }

  // Inertia location (redirect paksa dari server)
  const inertiaLocation = response.headers.get('x-inertia-location');
  if (inertiaLocation) {
    if (typeof window !== 'undefined') window.location.assign(inertiaLocation);
    finish();
    return;
  }

  if (response.status === 401) {
    finish();
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
    return;
  }

  if (response.status === 419) {
    finish();
    if (typeof window !== 'undefined') window.location.reload();
    return;
  }

  if (response.status === 422) {
    let payload: { message?: string; errors?: Record<string, string> } = {};
    try {
      payload = (await response.json()) as { message?: string; errors?: Record<string, string> };
    } catch {
      payload = {};
    }
    const errors: Record<string, string> =
      payload.errors && Object.keys(payload.errors).length > 0
        ? payload.errors
        : { error: payload.message || 'Data yang dikirim tidak valid.' };

    // Validasi gagal: komponen tidak di-remount, error juga dipasang di props.errors.
    if (storeState.page) {
      storeState = {
        ...storeState,
        page: {
          ...storeState.page,
          props: { ...storeState.page.props, errors },
        },
      };
      emitStore();
    }
    try {
      options.onError?.(errors);
    } catch {
      // abaikan
    }
    finish();
    return;
  }

  if (!response.ok) {
    let message = `Permintaan gagal (HTTP ${response.status}).`;
    try {
      const payload = (await response.json()) as { message?: string; errors?: Record<string, string> };
      if (payload?.message) message = payload.message;
      const errors =
        payload?.errors && Object.keys(payload.errors).length > 0 ? payload.errors : { error: message };
      if (!isGet && storeState.page) {
        // tampilkan sebagai error flash tanpa berpindah halaman
        const prevFlash = (storeState.page.props.flash ?? {}) as Record<string, unknown>;
        storeState = {
          ...storeState,
          page: {
            ...storeState.page,
            props: { ...storeState.page.props, errors, flash: { ...prevFlash, error: message } },
          },
        };
        emitStore();
      }
      options.onError?.(errors);
    } catch {
      options.onError?.({ error: message });
    }
    finish();
    return;
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    // Server membalas HTML (bukan respons Inertia) — lakukan navigasi penuh.
    finish();
    if (typeof window !== 'undefined' && isGet) window.location.assign(url);
    return;
  }

  let page: Page;
  try {
    page = (await response.json()) as Page;
  } catch {
    options.onError?.({ error: 'Respons server tidak valid.' });
    finish();
    return;
  }

  const isMutation = !isGet;
  const sameComponent = current !== null && current.component === page.component;

  let preserveState: boolean;
  if (options.preserveState !== undefined) preserveState = options.preserveState;
  else if (isMutation) preserveState = false;
  else preserveState = sameComponent;

  const remount = !(preserveState && sameComponent);

  // Riwayat browser
  if (typeof window !== 'undefined' && !ctx.pop) {
    const targetUrl = page.url || url;
    try {
      if (ctx.initial) {
        window.history.replaceState({ inertia: true }, '', targetUrl);
      } else if (options.replace) {
        window.history.replaceState({ inertia: true }, '', targetUrl);
      } else if (isMutation) {
        if (targetUrl !== `${window.location.pathname}${window.location.search}`) {
          window.history.pushState({ inertia: true }, '', targetUrl);
        }
      } else {
        window.history.pushState({ inertia: true }, '', targetUrl);
      }
    } catch {
      // abaikan kegagalan history API
    }
  }

  if (page.version) config.version = String(page.version);

  setStorePage(page, remount);

  if (typeof window !== 'undefined' && !options.preserveScroll && !ctx.initial) {
    window.scrollTo(0, 0);
  }

  try {
    options.onSuccess?.(page);
  } catch {
    // abaikan error callback pengguna
  }
  finish();
}

function navigateListenerOff(event: string, callback: (page: Page, meta: { replace: boolean }) => void): void {
  if (event === 'navigate') navigateListeners.delete(callback);
}

export const router = {
  visit(url: string, options: VisitOptions = {}): Promise<void> {
    return performVisit(url, options);
  },
  get(url: string, data: Record<string, unknown> = {}, options: VisitOptions = {}): Promise<void> {
    return performVisit(url, { ...options, method: 'get', data });
  },
  post(url: string, data: unknown = {}, options: VisitOptions = {}): Promise<void> {
    return performVisit(url, { ...options, method: 'post', data });
  },
  put(url: string, data: unknown = {}, options: VisitOptions = {}): Promise<void> {
    return performVisit(url, { ...options, method: 'put', data });
  },
  patch(url: string, data: unknown = {}, options: VisitOptions = {}): Promise<void> {
    return performVisit(url, { ...options, method: 'patch', data });
  },
  delete(url: string, options: VisitOptions = {}): Promise<void> {
    return performVisit(url, { ...options, method: 'delete' });
  },
  reload(options: VisitOptions = {}): Promise<void> {
    const target = currentUrlForHeader();
    return performVisit(target, { preserveState: true, preserveScroll: true, ...options, method: 'get' });
  },
  on(event: string, callback: (page: Page, meta: { replace: boolean }) => void): () => void {
    if (event === 'navigate') {
      navigateListeners.add(callback);
      return () => {
        navigateListeners.delete(callback);
      };
    }
    return () => undefined;
  },
  off: navigateListenerOff,
  /** SPA tidak menyimpan cache halaman di memori; cukup bersihkan state riwayat Inertia. */
  flushAll(): void {
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState({ inertia: true }, '', `${window.location.pathname}${window.location.search}`);
      } catch {
        // abaikan
      }
    }
  },
};

// ---------------------------------------------------------------------------
// createInertiaApp & root
// ---------------------------------------------------------------------------

const resolvedComponents = new Map<string, Promise<PageComponent>>();

function loadComponent(name: string): Promise<PageComponent> {
  let existing = resolvedComponents.get(name);
  if (!existing) {
    existing = Promise.resolve(config.resolveComponent(name));
    resolvedComponents.set(name, existing);
  }
  return existing;
}

function InertiaRoot(_props: Record<string, unknown>) {
  const snapshot = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreSnapshot);
  const page = snapshot.page;
  const componentName = page?.component ?? '';
  const [entry, setEntry] = useState<{ name: string; component: PageComponent } | null>(null);

  useEffect(() => {
    if (!componentName) return;
    let active = true;
    loadComponent(componentName)
      .then((component) => {
        if (active) setEntry({ name: componentName, component });
      })
      .catch((error) => {
        console.error(error);
      });
    return () => {
      active = false;
    };
  }, [componentName]);

  if (!page) return null;
  if (!entry || entry.name !== componentName) {
    return <Suspense fallback={null} />;
  }

  const PageComponent = entry.component;
  let node: ReactNode = <PageComponent {...(page.props as PageProps)} />;
  const layout = PageComponent.layout;
  if (typeof layout === 'function') {
    node = layout(node);
  } else if (Array.isArray(layout)) {
    node = layout.reduce<ReactNode>((acc, fn) => fn(acc), node);
  }
  return <Fragment key={snapshot.key}>{node}</Fragment>;
}

export interface CreateInertiaAppOptions {
  title?: (title: string) => string;
  resolve: (name: string) => Promise<PageComponent> | PageComponent;
  setup: (options: { el: HTMLElement; App: ComponentType<Record<string, unknown>>; props: Record<string, unknown> }) => void;
  progress?: { color?: string; showSpinner?: boolean; delay?: number } | false;
}

export function createInertiaApp(options: CreateInertiaAppOptions): void {
  const el = document.getElementById('app');
  if (!el) throw new Error('#app element tidak ditemukan.');

  config = {
    version: '',
    title: options.title ?? ((title) => title),
    resolveComponent: options.resolve,
    boot: () => undefined,
  };

  let booted = false;
  config.boot = () => {
    if (booted) return;
    booted = true;

    // Tangani tombol Back/Forward browser.
    window.addEventListener('popstate', () => {
      const url = `${window.location.pathname}${window.location.search}`;
      void performVisit(url, { preserveScroll: false }, { pop: true });
    });

    // Muat halaman awal berdasarkan URL saat ini (index.html dilayani Worker).
    const initialUrl = `${window.location.pathname}${window.location.search}`;
    void performVisit(initialUrl, { preserveScroll: true }, { initial: true });
  };

  const App = InertiaRoot;
  options.setup({ el, App, props: {} });
  config.boot();
}

// ---------------------------------------------------------------------------
// Hooks & komponen
// ---------------------------------------------------------------------------

export function usePage<TP = PageProps>(): Page<TP> {
  const snapshot = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreSnapshot);
  const page = snapshot.page;
  if (!page) {
    const fallbackUrl = typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/';
    return { component: '', props: {} as TP, url: fallbackUrl, version: null };
  }
  return page as unknown as Page<TP>;
}

export function Head({ title }: { title?: string; children?: ReactNode }) {
  useEffect(() => {
    if (title !== undefined) {
      document.title = config.title(title);
    }
  }, [title]);
  return null;
}

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string;
  method?: 'get' | 'post' | 'put' | 'patch' | 'delete';
  data?: Record<string, unknown>;
  replace?: boolean;
  preserveScroll?: boolean;
  preserveState?: boolean;
  as?: string;
  prefetch?: boolean | string[] | Record<string, unknown>;
  cacheFor?: number | string;
}

function isExternalHref(href: string): boolean {
  return (
    !href ||
    /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(href) ||
    /^(?:mailto|tel|sms|blob|data):/i.test(href) ||
    href.startsWith('#')
  );
}

export function Link({
  href,
  method = 'get',
  data,
  replace,
  preserveScroll,
  preserveState,
  as: _as,
  prefetch: _prefetch,
  cacheFor: _cacheFor,
  onClick,
  children,
  ...rest
}: LinkProps) {
  const handleClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    try {
      onClick?.(event);
    } catch {
      // abaikan
    }
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    if (isExternalHref(href)) return;
    if (rest.target && rest.target !== '_self') return;

    event.preventDefault();
    const visitOptions: VisitOptions = { replace, preserveScroll, preserveState };
    if (method === 'get') void router.get(href, data ?? {}, visitOptions);
    else if (method === 'post') void router.post(href, data ?? {}, visitOptions);
    else if (method === 'put') void router.put(href, data ?? {}, visitOptions);
    else if (method === 'patch') void router.patch(href, data ?? {}, visitOptions);
    else void router.delete(href, visitOptions);
  };

  return (
    <a href={href} {...rest} onClick={handleClick}>
      {children}
    </a>
  );
}

function cloneInitial<TForm extends object>(value: TForm): TForm {
  try {
    return JSON.parse(JSON.stringify(value)) as TForm;
  } catch {
    return { ...value };
  }
}

export function useForm<TForm extends object = Record<string, unknown>>(
  initialData: TForm | (() => TForm),
): UseFormReturn<TForm> {
  const defaultsRef = useRef<TForm | undefined>(undefined);
  if (defaultsRef.current === undefined) {
    const resolved = typeof initialData === 'function' ? (initialData as () => TForm)() : initialData;
    defaultsRef.current = cloneInitial(resolved);
  }

  const [data, setDataState] = useState<TForm>(() => cloneInitial(defaultsRef.current as TForm));
  const dataRef = useRef<TForm>(data);
  const [errors, setErrorsState] = useState<FormErrors<TForm>>({});
  const errorsRef = useRef<FormErrors<TForm>>({});
  const [processing, setProcessing] = useState(false);
  const [recentlySuccessful, setRecentlySuccessful] = useState(false);
  const transformRef = useRef<((data: TForm) => unknown) | null>(null);
  const recentTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (recentTimerRef.current !== null) window.clearTimeout(recentTimerRef.current);
    };
  }, []);

  const setData = useCallback<SetData<TForm>>(
    ((keyOrData: unknown, value?: unknown) => {
      let next: TForm;
      if (typeof keyOrData === 'function') {
        const updater = keyOrData as (current: TForm) => Partial<TForm> | TForm;
        next = { ...dataRef.current, ...updater(dataRef.current) };
      } else if (keyOrData !== null && typeof keyOrData === 'object') {
        next = { ...dataRef.current, ...(keyOrData as Partial<TForm>) };
      } else {
        next = { ...dataRef.current, [keyOrData as string]: value };
      }
      dataRef.current = next;
      setDataState(next);
    }) as SetData<TForm>,
    [],
  );

  const setError = useCallback((key: keyof TForm & string, message: string) => {
    const next = { ...errorsRef.current, [key]: message } as FormErrors<TForm>;
    errorsRef.current = next;
    setErrorsState(next);
  }, []);

  const clearErrors = useCallback((...fields: (string | string[])[]) => {
    if (fields.length === 0) {
      errorsRef.current = {};
      setErrorsState({});
      return;
    }
    const flat = fields.flatMap((field) => (Array.isArray(field) ? field : [field]));
    const next = { ...errorsRef.current };
    if (flat.length === 0) {
      errorsRef.current = {};
      setErrorsState({});
      return;
    }
    for (const key of flat) delete next[key];
    errorsRef.current = next;
    setErrorsState(next);
  }, []);

  const reset = useCallback((...fields: (keyof TForm & string)[]) => {
    const defaults = defaultsRef.current as TForm;
    let next: TForm;
    if (fields.length === 0) {
      next = cloneInitial(defaults);
    } else {
      next = { ...dataRef.current };
      for (const field of fields) {
        (next as Record<string, unknown>)[field as string] = (defaults as Record<string, unknown>)[
          field as string
        ];
      }
    }
    dataRef.current = next;
    setDataState(next);
  }, []);

  const transform = useCallback((callback: (data: TForm) => unknown) => {
    transformRef.current = callback;
  }, []);

  const submit = useCallback((method: 'post' | 'put' | 'patch' | 'delete', url: string, options: FormSubmitOptions = {}) => {
    const payload = transformRef.current ? transformRef.current(dataRef.current) : dataRef.current;
    transformRef.current = null;

    setProcessing(true);
    setErrorsState({});
    errorsRef.current = {};

    void performVisit(url, {
      method,
      data: payload,
      replace: options.replace,
      preserveScroll: options.preserveScroll,
      preserveState: options.preserveState,
      forceFormData: options.forceFormData,
      onBefore: options.onBefore,
      onSuccess: (page) => {
        setProcessing(false);
        setRecentlySuccessful(true);
        if (recentTimerRef.current !== null) window.clearTimeout(recentTimerRef.current);
        recentTimerRef.current = window.setTimeout(() => setRecentlySuccessful(false), 2000);
        try {
          options.onSuccess?.(page);
        } catch {
          // abaikan
        }
      },
      onError: (formErrors) => {
        setProcessing(false);
        errorsRef.current = formErrors as FormErrors<TForm>;
        setErrorsState(formErrors as FormErrors<TForm>);
        try {
          options.onError?.(formErrors);
        } catch {
          // abaikan
        }
      },
      onFinish: () => {
        setProcessing(false);
        try {
          options.onFinish?.();
        } catch {
          // abaikan
        }
      },
    });
  }, []);

  const post = useCallback((url: string, options?: FormSubmitOptions) => submit('post', url, options), [submit]);
  const put = useCallback((url: string, options?: FormSubmitOptions) => submit('put', url, options), [submit]);
  const patch = useCallback((url: string, options?: FormSubmitOptions) => submit('patch', url, options), [submit]);
  const del = useCallback((url: string, options?: FormSubmitOptions) => submit('delete', url, options), [submit]);

  const isDirty = useMemo(() => {
    try {
      return JSON.stringify(data) !== JSON.stringify(defaultsRef.current);
    } catch {
      return false;
    }
  }, [data]);

  return {
    data,
    setData,
    errors,
    setError,
    clearErrors,
    reset,
    post,
    put,
    patch,
    delete: del,
    processing,
    recentlySuccessful,
    isDirty,
    transform,
  };
}

export default {
  createInertiaApp,
  usePage,
  useForm,
  router,
  Link,
  Head,
};
