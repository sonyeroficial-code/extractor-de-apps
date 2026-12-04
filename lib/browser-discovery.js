'use strict';

const path = require('node:path');

const MAX_BROWSER_REQUESTS = 420;
const MAX_BROWSER_SECONDS = 42;

function mapResourceKind(type, contentType = '') {
  if (type === 'script' || /javascript/i.test(contentType)) return 'scripts';
  if (type === 'stylesheet' || /text\/css/i.test(contentType)) return 'styles';
  if (type === 'image' || /^image\//i.test(contentType)) return 'images';
  if (type === 'font' || /font|woff|opentype/i.test(contentType)) return 'fonts';
  if (type === 'media' || /^(?:audio|video)\//i.test(contentType)) return 'media';
  if (['xhr','fetch','manifest','other'].includes(type) || /json|xml|wasm|pdf|zip/i.test(contentType)) return 'data';
  return null;
}

async function discoverBrowserAssets({ website, download, maxBytes }) {
  // Evita que Render busque Chrome en /opt/render/.cache, fuera del build.
  process.env.PUPPETEER_CACHE_DIR ||= path.join(__dirname, '..', 'node_modules', '.puppeteer_cache');
  let puppeteer;
  try { puppeteer = require('puppeteer'); }
  catch { throw new Error('El modo navegador no está instalado en este servidor'); }

  const found = new Map();
  let requestCount = 0;
  let browser;
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote']
    });
    const page = await browser.newPage();
    await page.setBypassServiceWorker(true);
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36');
    await page.evaluateOnNewDocument(() => {
      class BlockedSocket { constructor() { throw new Error('WebSocket bloqueado en modo extracción'); } }
      try { Object.defineProperty(globalThis, 'WebSocket', { value: BlockedSocket }); } catch { /* no disponible */ }
      try { Object.defineProperty(globalThis, 'EventSource', { value: BlockedSocket }); } catch { /* no disponible */ }
      try {
        if (navigator.sendBeacon) Object.defineProperty(navigator, 'sendBeacon', { value: () => false });
      } catch { /* no disponible */ }
    });
    await page.setRequestInterception(true);
    page.on('request', async request => {
      const url = request.url();
      const protocol = (() => { try { return new URL(url).protocol; } catch { return ''; } })();
      if (!['http:','https:'].includes(protocol)) {
        const localProtocol = ['data:','blob:','about:'].includes(protocol);
        try {
          if (localProtocol) await request.continue();
          else await request.abort('blockedbyclient');
        } catch { /* already handled */ }
        return;
      }
      if (request.method() !== 'GET' || ++requestCount > MAX_BROWSER_REQUESTS) {
        try { await request.abort('blockedbyclient'); } catch { /* already handled */ }
        return;
      }
      try {
        const response = await download(url, maxBytes);
        const kind = mapResourceKind(request.resourceType(), response.type);
        if (kind) found.set(response.finalUrl || url, { url: response.finalUrl || url, kind, source: 'browser' });
        await request.respond({
          status: 200,
          contentType: response.type || 'application/octet-stream',
          headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
          body: response.data
        });
      } catch {
        try { await request.abort('failed'); } catch { /* already handled */ }
      }
    });
    await page.goto(website, { waitUntil: 'domcontentloaded', timeout: MAX_BROWSER_SECONDS * 1000 }).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 6500));
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  return [...found.values()];
}

module.exports = { discoverBrowserAssets, mapResourceKind, MAX_BROWSER_REQUESTS, MAX_BROWSER_SECONDS };
