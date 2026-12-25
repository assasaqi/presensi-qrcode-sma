// Tipe minimal Cloudflare Workers yang dipakai `worker/src`.
// Sejak project dijalankan di Node (`npm start`), `@cloudflare/workers-types`
// tidak lagi dipasang; cukup deklarasikan permukaan API yang benar-benar dipakai.
interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  props: unknown;
}

interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
  readonly noRetry?: boolean;
}

interface ExportedHandler<E = unknown> {
  fetch: (request: Request, env: E, ctx: ExecutionContext) => Response | Promise<Response>;
  scheduled?: (controller: ScheduledController, env: E, ctx: ExecutionContext) => void | Promise<void>;
}

declare module 'qrcode/lib/core/qrcode.js' {
  interface BitMatrix {
    size: number;
    data: Uint8Array;
    get(row: number, col: number): number;
  }
  const QRCodeCore: {
    create(
      text: string,
      options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'; version?: number; maskPattern?: number },
    ): { modules: BitMatrix };
  };
  export default QRCodeCore;
}
