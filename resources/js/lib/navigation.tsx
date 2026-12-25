import { Link as TanStackLink, useRouter } from '@tanstack/react-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from 'react';
import type { SharedPageProps } from '../types/attendance';
import { apiRequest, ValidationError, type MutationResult } from './api';
import { HttpStatusError } from '../services/http';
import { queryClient, setFlashMessage, useFlashState } from './queryClient';

interface PageContextValue {
  props: SharedPageProps;
  url: string;
}

const PageContext = createContext<PageContextValue | null>(null);

export function PageProvider({
  props,
  url,
  children,
}: {
  props: SharedPageProps;
  url: string;
  children: ReactNode;
}) {
  const flash = useFlashState();
  const mergedProps = useMemo<SharedPageProps>(
    () => ({
      ...props,
      flash: {
        success: flash.success ?? props.flash?.success ?? null,
        warning: flash.warning ?? props.flash?.warning ?? null,
        error: flash.error ?? props.flash?.error ?? null,
      },
    }),
    [props, flash],
  );
  const value = useMemo(() => ({ props: mergedProps, url }), [mergedProps, url]);
  return <PageContext.Provider value={value}>{children}</PageContext.Provider>;
}

export function usePage<TProps extends SharedPageProps = SharedPageProps>(): { props: TProps; url: string } {
  const ctx = useContext(PageContext);
  if (!ctx) {
    throw new Error('usePage harus dipanggil di dalam PageProvider.');
  }
  return ctx as { props: TProps; url: string };
}

export function Head({ title }: { title?: string }) {
  useEffect(() => {
    document.title = title ? `${title} — PresensiQR` : 'PresensiQR';
  }, [title]);
  return null;
}

export interface AppLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string;
  replace?: boolean;
}

export function Link({ href, replace, children, ...rest }: AppLinkProps) {
  return (
    <TanStackLink to={href as never} replace={replace} preload="intent" {...rest}>
      {children}
    </TanStackLink>
  );
}

export interface VisitOptions {
  method?: 'get' | 'post' | 'put' | 'patch' | 'delete';
  data?: unknown;
  replace?: boolean;
  preserveScroll?: boolean;
  preserveState?: boolean;
  forceFormData?: boolean;
  onBefore?: () => void;
  onSuccess?: () => void;
  onError?: (errors: Record<string, string>) => void;
  onFinish?: () => void;
}

function buildQueryUrl(path: string, data?: unknown): string {
  if (!data || typeof data !== 'object' || data instanceof FormData) return path;
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(data)) {
    if (val === undefined || val === null || val === '') continue;
    params.set(key, String(val));
  }
  const qs = params.toString();
  if (!qs) return path;
  return path.includes('?') ? `${path}&${qs}` : `${path}?${qs}`;
}

export function useAppNavigation() {
  const router = useRouter();

  const navigate = useCallback(
    async (url: string, opts: { replace?: boolean; data?: unknown } = {}) => {
      const target = buildQueryUrl(url, opts.data);
      await router.navigate({ to: target as never, replace: opts.replace });
    },
    [router],
  );

  const mutate = useCallback(
    async (
      method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: string,
      data?: unknown,
      opts: VisitOptions = {},
    ) => {
      opts.onBefore?.();
      try {
        const targetUrl =
          url.startsWith('/api/') || url === '/api'
            ? url
            : `/api${url.startsWith('/') ? url : `/${url}`}`;
        const res = await apiRequest<MutationResult>(targetUrl, {
          method,
          data,
          forceFormData: opts.forceFormData,
        });
        if (res.flash && (res.flash.success || res.flash.warning || res.flash.error)) {
          setFlashMessage(res.flash);
        } else if (res.message) {
          setFlashMessage(
            res.tone === 'err'
              ? { error: res.message }
              : res.tone === 'warn'
                ? { warning: res.message }
                : { success: res.message },
          );
        }

        await queryClient.invalidateQueries({ queryKey: ['session'] });
        await queryClient.invalidateQueries({ queryKey: ['page'] });

        if (res.redirectTo) {
          await router.navigate({ to: res.redirectTo as never, replace: opts.replace });
        }
        opts.onSuccess?.();
      } catch (err) {
        if (err instanceof ValidationError) {
          opts.onError?.(err.errors);
        } else if (err instanceof HttpStatusError && err.status === 401) {
          queryClient.clear();
          await router.navigate({ to: '/login' as never, replace: true });
        } else {
          const msg = err instanceof Error ? err.message : 'Terjadi kesalahan.';
          opts.onError?.({ error: msg });
        }
      } finally {
        opts.onFinish?.();
      }
    },
    [router],
  );

  const flushAll = useCallback(() => {
    queryClient.clear();
  }, []);

  return { navigate, mutate, flushAll };
}

export type FormErrors<TForm extends object> = Partial<Record<keyof TForm & string, string>> &
  Record<string, string | undefined>;

export type SetData<TForm extends object> = {
  <K extends keyof TForm>(key: K, value: TForm[K]): void;
  (data: Partial<TForm>): void;
  (updater: (data: TForm) => Partial<TForm> | TForm): void;
};

export interface FormSubmitOptions {
  preserveScroll?: boolean;
  preserveState?: boolean;
  replace?: boolean;
  forceFormData?: boolean;
  onBefore?: () => void;
  onSuccess?: () => void;
  onError?: (errors: Record<string, string>) => void;
  onFinish?: () => void;
}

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

export function useAppForm<TForm extends object>(initialValues: TForm): UseFormReturn<TForm> {
  const { mutate } = useAppNavigation();
  const initialRef = useRef<TForm>({ ...initialValues });
  const [data, setDataState] = useState<TForm>({ ...initialValues });
  const [errors, setErrors] = useState<FormErrors<TForm>>({});
  const [processing, setProcessing] = useState(false);
  const [recentlySuccessful, setRecentlySuccessful] = useState(false);
  const transformRef = useRef<(data: TForm) => unknown>((d) => d);
  const successTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
    };
  }, []);

  const setData: SetData<TForm> = useCallback((arg1: unknown, arg2?: unknown) => {
    setDataState((prev) => {
      if (typeof arg1 === 'function') {
        return { ...prev, ...(arg1 as (d: TForm) => Partial<TForm>)(prev) };
      }
      if (typeof arg1 === 'string') {
        return { ...prev, [arg1]: arg2 };
      }
      return { ...prev, ...(arg1 as Partial<TForm>) };
    });
  }, []);

  const setError = useCallback((key: keyof TForm & string, message: string) => {
    setErrors((prev) => ({ ...prev, [key]: message }));
  }, []);

  const clearErrors = useCallback((...fields: (string | string[])[]) => {
    const flat = fields.flat();
    if (flat.length === 0) {
      setErrors({});
      return;
    }
    setErrors((prev) => {
      const next = { ...prev };
      for (const f of flat) delete next[f];
      return next;
    });
  }, []);

  const reset = useCallback((...fields: (keyof TForm & string)[]) => {
    if (fields.length === 0) {
      setDataState({ ...initialRef.current });
      return;
    }
    setDataState((prev) => {
      const next = { ...prev };
      for (const f of fields) next[f] = initialRef.current[f];
      return next;
    });
  }, []);

  const transform = useCallback((callback: (d: TForm) => unknown) => {
    transformRef.current = callback;
  }, []);

  const submit = useCallback(
    (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, options: FormSubmitOptions = {}) => {
      setProcessing(true);
      setErrors({});
      const payload = transformRef.current(data);
      void mutate(method, url, payload, {
        ...options,
        onSuccess: () => {
          setRecentlySuccessful(true);
          if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
          successTimerRef.current = window.setTimeout(() => setRecentlySuccessful(false), 2000);
          options.onSuccess?.();
        },
        onError: (errs) => {
          setErrors(errs as FormErrors<TForm>);
          options.onError?.(errs);
        },
        onFinish: () => {
          setProcessing(false);
          options.onFinish?.();
        },
      });
    },
    [data, mutate],
  );

  const isDirty = useMemo(
    () => JSON.stringify(data) !== JSON.stringify(initialRef.current),
    [data],
  );

  return {
    data,
    setData,
    errors,
    setError,
    clearErrors,
    reset,
    post: (url, opts) => submit('POST', url, opts),
    put: (url, opts) => submit('PUT', url, opts),
    patch: (url, opts) => submit('PATCH', url, opts),
    delete: (url, opts) => submit('DELETE', url, opts),
    processing,
    recentlySuccessful,
    isDirty,
    transform,
  };
}
