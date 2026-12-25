import { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export interface FlashState {
  success: string | null;
  warning: string | null;
  error: string | null;
  seq: number;
}

let currentFlash: FlashState = { success: null, warning: null, error: null, seq: 0 };
const flashListeners = new Set<() => void>();

function emitFlash(): void {
  flashListeners.forEach((cb) => cb());
}

export function setFlashMessage(flash: {
  success?: string | null;
  warning?: string | null;
  error?: string | null;
}): void {
  currentFlash = {
    success: flash.success ?? null,
    warning: flash.warning ?? null,
    error: flash.error ?? null,
    seq: currentFlash.seq + 1,
  };
  emitFlash();
}

export function clearFlashMessage(): void {
  if (!currentFlash.success && !currentFlash.warning && !currentFlash.error) return;
  currentFlash = { success: null, warning: null, error: null, seq: currentFlash.seq + 1 };
  emitFlash();
}

export function useFlashState(): FlashState {
  return useSyncExternalStore(
    (cb) => {
      flashListeners.add(cb);
      return () => flashListeners.delete(cb);
    },
    () => currentFlash,
  );
}
