import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { toWebRequest, sendWebResponse } from './server/lib/node-adapter.js';
import { siteConfig } from './site-config.js';
import { rebuildNeededFrom, selectUpcomingEvent } from './season-utils.js';
import { loadReleasedNews } from './release-content.js';

// News come from the release package (.release/news.json, written by scripts/fetch-release.mjs).
// content-pages.js computes its routes when it is first loaded, so the released news must be in
// siteConfig before site-pages.js (and through it content-pages.js) is imported.
const released = loadReleasedNews();
siteConfig.news = released.news;
const { pages, renderPage } = await import('./site-pages.js');
const { generateRobotsTxt, generateSitemapXml } = await import('./seo-utils.js');

// Every published detail receives the same shell automatically on build/restart.
const pageShell = `<!doctype html>
<html lang="tr"><head><meta charset="UTF-8"><!-- site-head --></head>
<body><!-- site-header --><main id="main" class="container page"><!-- site-content --></main><!-- site-footer --></body></html>`;
for (const page of pages) {
  const filename = resolve(import.meta.dirname, page.file);
  if (page.lang === 'en' && page.originalPath === '/') {
    const template = readFileSync(resolve(import.meta.dirname, 'index.html'), 'utf8');
    mkdirSync(dirname(filename), { recursive: true });
    if (!existsSync(filename) || readFileSync(filename, 'utf8') !== template) writeFileSync(filename, template, 'utf8');
  } else if (!existsSync(filename)) {
    mkdirSync(dirname(filename), { recursive: true });
    writeFileSync(filename, pageShell, 'utf8');
  }
}

// Team panel: /api/panel/* goes to the hosting-independent router; /panel/* deep links get the panel shell.
function panelMiddleware({ loadRouter, loadPanelHtml }) {
  return async (request, response, next) => {
    let url;
    try { url = new URL(request.url, 'http://localhost'); }
    catch { return next(); }
    const { pathname } = url;
    try {
      if (pathname === '/api/panel' || pathname.startsWith('/api/panel/')) {
        const { handleApiRequest } = await loadRouter();
        const origin = `http://${request.headers.host || '127.0.0.1'}`;
        return await sendWebResponse(response, await handleApiRequest(toWebRequest(request, origin), process.env));
      }
      if (!['GET', 'HEAD'].includes(request.method)) return next();
      if (pathname === '/panel') {
        response.statusCode = 301;
        response.setHeader('Location', `/panel/${url.search}`);
        return response.end();
      }
      if (pathname.startsWith('/panel/') && !/\.[^/]+$/.test(pathname) && request.headers.accept?.includes('text/html')) {
        const html = await loadPanelHtml();
        response.statusCode = 200;
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.setHeader('Cache-Control', 'no-store');
        return response.end(request.method === 'HEAD' ? undefined : html);
      }
    } catch (error) { return next(error); }
    next();
  };
}

function notFoundMiddleware(loadHtml) {
  return async (request, response, next) => {
    if (!['GET', 'HEAD'].includes(request.method) || !request.headers.accept?.includes('text/html')) return next();
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
    catch { return next(); }
    // Panel files (e.g. /panel/preview.html) are served as-is; panel deep links are handled above.
    if (pathname.startsWith('/panel/')) return next();
    if (pages.some((page) => !page.hidden && [page.path, `/${page.file}`].includes(pathname))) return next();
    const canonical = pages.find(page => !page.hidden && page.path !== '/' && page.path === `${pathname}/`);
    if (canonical) {
      response.statusCode = 301;
      response.setHeader('Location', canonical.path);
      return response.end();
    }
    // Let Vite handle scripts/assets, but never serve an obsolete draft page shell.
    if (!pathname.endsWith('/') && /\.[^/]+$/.test(pathname) && !pathname.endsWith('.html')) return next();
    try {
      const html = await loadHtml(pathname === '/en' || pathname.startsWith('/en/') ? 'en/404.html' : '404.html');
      response.statusCode = 404;
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      response.end(request.method === 'HEAD' ? undefined : html);
    } catch (error) { next(error); }
  };
}

const panelEntries = ['panel/index.html', 'panel/preview.html'];

// The news preview (panel/preview.html) renders with the site's own modules and CSS. Shared
// modules would become chunks shared with public pages (check:build refuses those, and they
// would add requests to every public page), so in the build every module the preview reaches
// gets a `?af-preview` id: the preview bundles its own copies and public output is unchanged.
const PREVIEW_TAG = '?af-preview';
const previewRoots = ['panel/preview.html', 'panel/src/preview.js'].map(file => resolve(import.meta.dirname, file));
function previewIsolation() {
  const clean = id => id.split('?')[0];
  return {
    name: 'air-force-preview-isolation',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || source.startsWith('\0') || source.includes('?')) return null;
      const fromPreview = importer.includes(PREVIEW_TAG) || previewRoots.includes(resolve(clean(importer)));
      if (!fromPreview) return null;
      const resolved = await this.resolve(source, clean(importer), { ...options, skipSelf: true });
      if (!resolved || resolved.external || resolved.id.includes('?') || resolved.id.startsWith('\0')) return resolved;
      if (resolved.id.includes('node_modules') || !resolve(resolved.id).startsWith(import.meta.dirname)) return resolved;
      if (!/\.(?:js|css)$/.test(resolved.id)) return resolved;
      return { ...resolved, id: `${resolved.id}${PREVIEW_TAG}` };
    },
  };
}

export default defineConfig(({ mode }) => {
  // Local panel API reads its settings (SUPABASE_*, DEPLOY_HOOK_URL…) from process.env; shell values win.
  Object.assign(process.env, loadEnv(mode, import.meta.dirname, ''));
  return {
    appType: 'mpa',
    plugins: [previewIsolation(), {
      name: 'air-force-pages',
      configureServer(server) {
        server.middlewares.use(panelMiddleware({
          loadRouter: () => server.ssrLoadModule('/server/router.js'),
          loadPanelHtml: async () => {
            const template = await readFile(resolve(server.config.root, 'panel/index.html'), 'utf8');
            return server.transformIndexHtml('/panel/index.html', template);
          },
        }));
        server.middlewares.use((request, response, next) => {
          if (request.url === '/robots.txt') {
            response.setHeader('Content-Type', 'text/plain; charset=utf-8');
            return response.end(generateRobotsTxt(siteConfig.siteUrl));
          }
          if (request.url === '/sitemap.xml') {
            const xml = generateSitemapXml(pages, siteConfig.siteUrl);
            if (xml) {
              response.setHeader('Content-Type', 'application/xml; charset=utf-8');
              return response.end(xml);
            }
          }
          next();
        });
        server.middlewares.use(notFoundMiddleware(async (file) => {
          const template = await readFile(resolve(server.config.root, file), 'utf8');
          return server.transformIndexHtml(`/${file}`, template);
        }));
      },
      configurePreviewServer(server) {
        server.middlewares.use(panelMiddleware({
          loadRouter: () => import(pathToFileURL(resolve(import.meta.dirname, 'server/router.js')).href),
          loadPanelHtml: () => readFile(resolve(server.config.root, server.config.build.outDir, 'panel/index.html'), 'utf8'),
        }));
        server.middlewares.use(notFoundMiddleware(file =>
          readFile(resolve(server.config.root, server.config.build.outDir, file), 'utf8')));
      },
      buildStart() {
        const event = selectUpcomingEvent(siteConfig.events);
        const stale = rebuildNeededFrom(siteConfig.events);
        console.log(event
          ? `Sezon: yaklaşan etkinlik "${event.title}" (${event.date}). Etkinlik menüsü, ana sayfa paneli ve şemalar ${stale} tarihinden itibaren eskir; o gün siteyi yeniden derleyin.`
          : 'Sezon: yaklaşan etkinlik yok; takvim değişince (yeni etkinlik ya da yeni yıl) yeniden derleyin.');
      },
      transformIndexHtml: {
        order: 'pre',
        handler(html, context) {
          const page = pages.find(({ file }) => resolve(import.meta.dirname, file) === resolve(context.filename));
          return page ? renderPage(html, page) : html;
        },
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'robots.txt', source: generateRobotsTxt(siteConfig.siteUrl) });
        const sitemap = generateSitemapXml(pages, siteConfig.siteUrl);
        if (sitemap) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap });
        // Which release this build shows; the panel compares it to know when a publish is live.
        this.emitFile({ type: 'asset', fileName: 'release.json', source: `${JSON.stringify({ releaseId: released.releaseId, builtAt: new Date().toISOString() })}\n` });
      },
    }],
    build: {
      rolldownOptions: {
        input: [...pages.map(({ file }) => file), ...panelEntries].map(file => resolve(import.meta.dirname, file)),
      },
    },
  };
});
