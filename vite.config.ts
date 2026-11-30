import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import type { Plugin } from 'vite';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

/**
 * Preload the two fonts on the critical path (the Fraunces display face used by every page title and the
 * Plus Jakarta Sans body face) so text paints in its final face without a late swap. Build-only: hashed file names
 * are only known once the bundle exists.
 */
function preloadCriticalFonts(): Plugin {
  const wanted = [/fraunces-latin-full-normal-[\w-]+\.woff2$/, /plus-jakarta-sans-latin-wght-normal-[\w-]+\.woff2$/];
  return {
    name: 'preload-critical-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {});
        return wanted.flatMap((re) => {
          const f = files.find((n) => re.test(n));
          return f ? [{ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: '' }, injectTo: 'head' as const }] : [];
        });
      },
    },
  };
}

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
};

/**
 * `vite preview` only — production-like delivery (static hosts do the same; see dist/_headers):
 *  • pre-compressed files written by scripts/prerender.mjs (.br / .gz) are sent when the browser accepts them;
 *  • hashed /assets/* are cached for a year (immutable); images for a week; HTML always revalidates.
 */
function productionDelivery(): Plugin {
  return {
    name: 'production-delivery',
    configurePreviewServer(server) {
      const dist = server.config.build.outDir;
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
        const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable'
          : path.startsWith('/images/') || path === '/favicon.svg' ? 'public, max-age=604800'
          : 'no-cache';
        res.setHeader('Cache-Control', cache);
        const file = join(dist, path.endsWith('/') ? path + 'index.html' : path);
        const type = TYPES[extname(file)];
        if (!type || req.method !== 'GET') return next();
        const accept = String(req.headers['accept-encoding'] ?? '');
        for (const [enc, ext] of [['br', '.br'], ['gzip', '.gz']] as const) {
          if (!accept.includes(enc) || !existsSync(file + ext)) continue;
          res.setHeader('Content-Type', type);
          res.setHeader('Content-Encoding', enc);
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', statSync(file + ext).size);
          createReadStream(file + ext).pipe(res);
          return;
        }
        next();
      });
    },
  };
}

/**
 * `vite preview` only: serve pre-rendered pages (dist/<path>/index.html) for clean URLs without a trailing
 * slash, the way static hosts do, instead of falling back to the SPA shell.
 */
function servePrerendered(): Plugin {
  return {
    name: 'serve-prerendered',
    configurePreviewServer(server) {
      const dist = server.config.build.outDir;
      server.middlewares.use((req, _res, next) => {
        const path = (req.url ?? '/').split('?')[0];
        if (path === '/' || path.includes('.')) return next();
        const query = req.url!.slice(path.length);
        if (existsSync(join(dist, path, 'index.html'))) req.url = `${path.replace(/\/$/, '')}/index.html${query}`;
        else if (existsSync(join(dist, 'app.html'))) req.url = `/app.html${query}`; // SPA shell, as in dist/_redirects
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadCriticalFonts(), servePrerendered(), productionDelivery()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Same-origin API proxy: the browser only ever talks to the host that served the page, so this
  // works on localhost, over a LAN IP and through a forwarded/tunnel URL without changing CORS.
  server: {
    host: '0.0.0.0', port: 5173, allowedHosts: true,
    // OneDrive locks files in build output folders, which crashes the file watcher (EBUSY).
    watch: { ignored: ['**/dist/**', '**/dist-ssr/**'] },
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        // The browser's forwarded/tunnel origin is not in backend CORS_ORIGINS. Removing it makes
        // the call server-to-server from the backend's point of view; the browser sees same-origin.
        onProxyReq: (proxyReq) => proxyReq.removeHeader('origin'),
      },
    },
  },
  preview: {
    host: '0.0.0.0', port: 4173, allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        // The browser's forwarded/tunnel origin is not in backend CORS_ORIGINS. Removing it makes
        // the call server-to-server from the backend's point of view; the browser sees same-origin.
        onProxyReq: (proxyReq) => proxyReq.removeHeader('origin'),
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 1600,
    // Route-preload map (scripts/prerender.mjs reads .vite/manifest.json).
    manifest: true,
    // Never inline fonts as base64 into the render-blocking stylesheet (it held ~32 KB of tiny subsets);
    // unicode-range means most of them are never downloaded at all.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    rollupOptions: {
      output: {
        // Function form so only chart-specific modules land in `charts`. The object form also
        // pulls shared helpers (clsx, CJS interop) into it, which made the entry chunk import all of recharts.
        manualChunks(id) {
          // Tiny helpers shared by app code and vendor chunks get their own chunk, so the entry never
          // has to import a heavy lazy chunk (recharts / jspdf) just to reach a helper.
          if (id.includes('preload-helper') || id.includes('commonjsHelpers') || /node_modules\/(clsx|tailwind-merge|react-is)\//.test(id)) return 'shared';
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'react';
          if (/node_modules\/(jspdf|fflate|fast-png|iobuffer|pako)\//.test(id)) return 'pdf';
          if (/node_modules\/html5-qrcode\//.test(id)) return 'scanner';
          if (/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion';
          // One cached icon chunk instead of ~20 tiny per-icon requests on the landing page.
          if (/node_modules\/lucide-react\//.test(id)) return 'icons';
          return undefined;
        },
      },
    },
  },
});
