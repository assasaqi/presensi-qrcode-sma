/**
 * Pengganti binding Cloudflare `ASSETS`: melayani hasil build Vite di `dist/client`
 * dan fallback SPA ke `index.html` untuk path halaman tanpa ekstensi.
 */
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

export function createAssetsFetcher(rootDir: string) {
  const root = resolve(rootDir);

  return {
    async fetch(request: Request): Promise<Response> {
      const method = request.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }

      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(request.url).pathname);
      } catch {
        return new Response('Bad Request', { status: 400 });
      }

      const wanted = pathname === '/' ? '/index.html' : pathname;
      const candidate = resolve(root, `.${wanted}`);
      if (candidate !== root && !candidate.startsWith(root + sep)) {
        return new Response('Not Found', { status: 404 });
      }

      let filePath: string | null = null;
      try {
        const st = await stat(candidate);
        if (st.isFile()) filePath = candidate;
      } catch {
        filePath = null;
      }

      if (!filePath) {
        // Aset yang tidak ada (punya ekstensi) → 404; path halaman SPA → index.html.
        if (extname(wanted) !== '') return new Response('Not Found', { status: 404 });
        filePath = resolve(root, 'index.html');
      }

      let data: Buffer;
      try {
        data = await readFile(filePath);
      } catch {
        return new Response('Build frontend belum tersedia. Jalankan: npm run build', {
          status: 500,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      const ext = extname(filePath).toLowerCase();
      const headers: Record<string, string> = {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
      };
      if (filePath.includes(`${sep}assets${sep}`)) {
        headers['Cache-Control'] = 'public, max-age=31536000, immutable';
      } else if (ext === '.html') {
        headers['Cache-Control'] = 'no-cache';
      }
      return new Response(method === 'HEAD' ? null : new Uint8Array(data), { status: 200, headers });
    },
  };
}
