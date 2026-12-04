'use strict';
const dns = require('node:dns').promises;
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { createZip } = require('./zip');
const { discoverBrowserAssets } = require('./browser-discovery');

const LIMITS = Object.freeze({ files: 500, totalBytes: 128 * 1024 * 1024, fileBytes: 15 * 1024 * 1024, htmlBytes: 15 * 1024 * 1024, seconds: 110, redirects: 5 });
const blockList = new net.BlockList();
const v4 = [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]
];
for (const [ip, prefix] of v4) blockList.addSubnet(ip, prefix, 'ipv4');
for (const [ip, prefix] of [['::',128],['::1',128],['fc00::',7],['fe80::',10],['ff00::',8],['2001:db8::',32],['2001::',32],['2002::',16]]) {
  blockList.addSubnet(ip, prefix, 'ipv6');
}

function isPublicIp(ip) {
  const family = net.isIP(ip);
  if (!family) return false;
  if (family === 6 && ip.toLowerCase().startsWith('::ffff:')) {
    return isPublicIp(ip.slice(7));
  }
  return !blockList.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}
function normalizeUrl(value) {
  if (typeof value !== 'string' || value.length > 2100) throw new Error('URL inválida o demasiado larga');
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('Introduce una URL válida, por ejemplo https://ejemplo.com'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Solo se admiten páginas HTTP y HTTPS');
  if (url.username || url.password) throw new Error('No se permiten credenciales en la URL');
  if (!url.hostname || url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local') || url.hostname.endsWith('.internal')) throw new Error('No se permiten dominios internos');
  if (url.port && !['80','443'].includes(url.port)) throw new Error('Solo se permiten puertos web estándar');
  url.hash = '';
  return url;
}
async function resolvePublic(hostname) {
  const rawHost = hostname.replace(/^\[/,'').replace(/\]$/,'');
  if (net.isIP(rawHost)) {
    if (!isPublicIp(rawHost)) throw new Error('No se permiten direcciones IP privadas o reservadas');
    return [{ address: rawHost, family: net.isIP(rawHost) }];
  }
  const records = await dns.lookup(rawHost, { all: true, verbatim: true });
  if (!records.length || records.some(r => !isPublicIp(r.address))) throw new Error('DNS no válido o dirección interna bloqueada');
  return records;
}
// Node.js 20+ may request DNS lookup with `{ all: true }` when
// auto-selecting IPv4/IPv6. In that case callback requires an array;
// returning a single address causes "Invalid IP address: undefined".
// Keep using ONLY the public DNS address validated above, so the
// HTTP connection cannot silently re-resolve to a private address.
function pinnedLookup(record) {
  return (_hostname, options, callback) => {
    if (options && options.all) {
      callback(null, [{ address: record.address, family: record.family }]);
    } else {
      callback(null, record.address, record.family);
    }
  };
}
function decompress(content, encoding, maxBytes) {
  if (encoding === 'gzip') return zlib.gunzipSync(content, { maxOutputLength: maxBytes + 1 });
  if (encoding === 'deflate') return zlib.inflateSync(content, { maxOutputLength: maxBytes + 1 });
  if (encoding === 'br') return zlib.brotliDecompressSync(content, { maxOutputLength: maxBytes + 1 });
  return content;
}
async function downloadPublic(value, maxBytes = LIMITS.fileBytes, redirects = 0) {
  const url = normalizeUrl(typeof value === 'string' ? value : value.href);
  const resolved = await resolvePublic(url.hostname);
  const preferredRecord = resolved.find(record => record.family === 4) || resolved[0];
  return new Promise((resolve, reject) => {
    const requester = url.protocol === 'https:' ? https : http;
    const req = requester.request(url, {
      method: 'GET',
      lookup: pinnedLookup(preferredRecord),
      servername: url.hostname,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 SonyerWebExtractor/1.6',
        'Accept': 'text/html,text/css,application/javascript,image/*,font/*,*/*;q=0.5',
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'es-PE,es;q=0.9,en;q=0.7'
      },
      timeout: 11000,
      maxHeaderSize: 16384
    }, async response => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        if (redirects >= LIMITS.redirects) return reject(new Error('Demasiadas redirecciones'));
        let next;
        try { next = new URL(response.headers.location, url); } catch { return reject(new Error('Redirección inválida')); }
        try { resolve(await downloadPublic(next, maxBytes, redirects + 1)); } catch (err) { reject(err); }
        return;
      }
      if (status !== 200) { response.resume(); return reject(new Error(`HTTP ${status}`)); }
      const declaredLength = Number(response.headers['content-length']);
      if (declaredLength > maxBytes) { response.resume(); return reject(new Error('Archivo demasiado grande')); }
      const chunks = [];
      let length = 0;
      response.on('data', chunk => {
        length += chunk.length;
        if (length > maxBytes) {
          response.destroy(new Error('Archivo supera el límite permitido'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const data = decompress(Buffer.concat(chunks), String(response.headers['content-encoding'] || '').toLowerCase(), maxBytes);
          if (data.length > maxBytes) throw new Error('Archivo descomprimido demasiado grande');
          resolve({ data, type: String(response.headers['content-type'] || '').split(';')[0].toLowerCase(), finalUrl: url.href });
        } catch (error) { reject(error); }
      });
      response.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Tiempo de conexión agotado')));
    req.on('error', reject);
    req.end();
  });
}
function transientDownloadError(error) {
  const message = String(error?.message || error);
  return /HTTP (?:408|425|429|500|502|503|504)|tiempo|timeout|ECONNRESET|EPIPE|socket hang up|network/i.test(message);
}
async function downloadWithRetry(value, maxBytes = LIMITS.fileBytes) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await downloadPublic(value, maxBytes); }
    catch (error) {
      lastError = error;
      if (!transientDownloadError(error) || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt)));
    }
  }
  throw lastError;
}

const EXT_KIND = {
  '.html':'html','.htm':'html', '.js':'scripts', '.mjs':'scripts', '.css':'styles',
  '.png':'images','.jpg':'images','.jpeg':'images','.gif':'images','.svg':'images','.webp':'images','.avif':'images','.ico':'images','.bmp':'images','.tif':'images','.tiff':'images','.heic':'images','.heif':'images',
  '.woff':'fonts','.woff2':'fonts','.ttf':'fonts','.otf':'fonts','.eot':'fonts',
  '.json':'data','.webmanifest':'data','.xml':'data','.map':'data','.wasm':'data','.txt':'data',
  '.csv':'data','.tsv':'data','.yaml':'data','.yml':'data','.md':'data','.pdf':'data','.zip':'data','.apk':'data','.bin':'data','.gltf':'data','.glb':'data',
  '.mp4':'media','.webm':'media','.mov':'media','.m4v':'media','.mp3':'media','.ogg':'media','.wav':'media','.m4a':'media','.aac':'media','.flac':'media','.opus':'media','.vtt':'media','.srt':'media'
};
const CONTENT_KIND = {
  'text/html':'html','text/css':'styles','text/javascript':'scripts','application/javascript':'scripts',
  'image/svg+xml':'images','image/png':'images','image/jpeg':'images','image/webp':'images','image/avif':'images','image/gif':'images',
  'application/json':'data','application/manifest+json':'data','application/wasm':'data','application/xml':'data','text/xml':'data',
  'text/csv':'data','application/pdf':'data','application/zip':'data','application/octet-stream':'data',
  'font/woff':'fonts','font/woff2':'fonts','video/mp4':'media'
};
function extensionKind(urlString) {
  try { return EXT_KIND[path.posix.extname(new URL(urlString).pathname).toLowerCase()] || null; } catch { return null; }
}
function addCandidate(out, asset, baseUrl, source, hintedKind = null) {
  if (!asset || typeof asset !== 'string') return;
  let clean = asset.trim().replace(/^['"]|['"]$/g, '').replace(/&amp;/g,'&').replace(/\\\//g, '/');
  if (!clean || /^(?:data:|blob:|javascript:|mailto:|tel:|#)/i.test(clean)) return;
  // Bundlers often prepend a runtime base variable. Try the public root path
  // when the remaining suffix is an explicit asset filename.
  clean = clean.replace(/^\/?\$\{[^}]+\}(?=\/)/, '').replace(/^\/?\$%7b[^%]+%7d(?=\/)/i, '');
  if (clean && !/^(?:https?:|\/|\.\.?(?:\/|$))/i.test(clean) && /\.[a-z0-9]{2,8}(?:\?|$)/i.test(clean)) clean = '/' + clean;
  // Ignore placeholders that remain unresolved; they are not downloadable URLs.
  if (/\$\{|\$%7b|%7b[^%/]+%7d|\{\d+\}/i.test(clean)) return;
  try {
    const url = new URL(clean, baseUrl);
    if (!['https:', 'http:'].includes(url.protocol)) return;
    url.hash = '';
    if (url.href.length > 2100) return;
    const previous = out.get(url.href);
    out.set(url.href, { url: url.href, source, kind: hintedKind || previous?.kind || null });
  } catch { /* malformed attribute */ }
}
function extractAssets(source, baseUrl, kind) {
  const found = new Map();
  const scanSource = source.replace(/\\\//g, '/');
  if (kind === 'html') {
    for (const match of source.matchAll(/<(script|link|img|source|video|audio|object|embed|image|use)\b([^>]*)>/gi)) {
      const tag = match[1].toLowerCase();
      const attrs = match[2];
      for (const attr of attrs.matchAll(/\b(src|href|poster|data|srcset|imagesrcset|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
        const key = attr[1].toLowerCase();
        if (tag === 'link' && key === 'href' && !/(?:stylesheet|icon|preload|modulepreload|manifest)/i.test(attrs)) continue;
        const val = attr[2] ?? attr[3] ?? attr[4];
        let hintedKind = null;
        if (tag === 'script') hintedKind = 'scripts';
        else if (tag === 'link' && /stylesheet/i.test(attrs)) hintedKind = 'styles';
        else if (tag === 'link' && /manifest/i.test(attrs)) hintedKind = 'data';
        else if (['img','image','use'].includes(tag) || (tag === 'link' && /icon/i.test(attrs))) hintedKind = 'images';
        else if (['video','audio'].includes(tag)) hintedKind = 'media';
        if (key.endsWith('srcset')) val.split(',').forEach(v => addCandidate(found, v.trim().split(/\s+/)[0], baseUrl, kind, hintedKind || 'images'));
        else addCandidate(found, val, baseUrl, kind, hintedKind);
      }
    }
    for (const m of source.matchAll(/<meta\b[^>]*\bcontent\s*=\s*['"](https?:\/\/[^'"]+\.(?:png|jpg|webp|jpeg|svg|gif))['"][^>]*>/gi)) {
      addCandidate(found, m[1], baseUrl, kind);
    }
    // Include explicit public downloads without crawling ordinary navigation links.
    for (const m of source.matchAll(/<a\b(?=[^>]*\bdownload(?:\s|=|>))[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)) {
      addCandidate(found, m[1] || m[2] || m[3], baseUrl, kind, 'data');
    }
  }
  if (kind === 'html' || kind === 'styles') {
    for (const m of source.matchAll(/url\(\s*(?:['"])?([^\)"']+)(?:['"])?\s*\)/gi)) addCandidate(found, m[1].trim(), baseUrl, kind);
    for (const m of source.matchAll(/@import\s+(?:url\()?\s*['"]([^'"]+)['"]/gi)) addCandidate(found, m[1], baseUrl, kind);
    for (const m of source.matchAll(/(?:image-set|-webkit-image-set)\([^)]*?['"]([^'"]+)['"]/gi)) addCandidate(found, m[1], baseUrl, kind, 'images');
  }
  if (kind === 'html' || kind === 'scripts' || kind === 'data') {
    // Scan explicit assets in string literals, including Angular/Vite generated chunk names.
    const assetLiteral = /["'`]((?:(?:https?:\/\/|\/|\.\.?\/|\$\{[^}]+\}\/)?)[^\s"'`<>\\]{1,260}\.(?:m?js|css|svg|png|jpe?g|gif|webp|avif|ico|bmp|tiff?|heic|heif|woff2?|ttf|otf|eot|json|webmanifest|xml|map|wasm|txt|csv|tsv|ya?ml|md|pdf|zip|apk|bin|gltf|glb|mp4|webm|mov|m4v|mp3|ogg|wav|m4a|aac|flac|opus|vtt|srt)(?:\?[^\s"'`<>\\]{0,150})?)["'`]/gi;
    for (const m of scanSource.matchAll(assetLiteral)) addCandidate(found, m[1], baseUrl, kind);
  }
  return [...found.values()];
}
function outputName(inputUrl, known) {
  const url = new URL(inputUrl);
  let name = url.pathname;
  try { name = decodeURIComponent(name); } catch { /* keep encoded path */ }
  name = name.replace(/[\\\x00-\x1f<>:"|?*]/g, '_').replace(/^\/+/, '');
  name = path.posix.normalize(name);
  name = name.split('/').filter(p => p !== '..' && p !== '.').join('/');
  if (!name || name.endsWith('/')) name += 'index.html';
  if (name.length > 240) name = name.slice(0,200) + crypto.createHash('sha256').update(url.pathname).digest('hex').slice(0,12);
  if (url.search || known.has(name)) {
    const ext = path.posix.extname(name);
    const suffix = crypto.createHash('sha256').update(url.href).digest('hex').slice(0,8);
    name = (ext ? name.slice(0, -ext.length) : name) + '_' + suffix + ext;
  }
  known.add(name);
  return name;
}
async function extractWebsite({ website, options = {} }) {
  let root = normalizeUrl(website);
  const include = {
    images: options.images !== false,
    scripts: options.scripts !== false,
    styles: options.styles !== false,
    fonts: options.fonts !== false,
    data: options.data !== false,
    media: options.media !== false,
  };
  const deep = options.deep !== false;
  const external = options.external !== false;
  const browserMode = options.browser === true;
  const deadline = Date.now() + LIMITS.seconds * 1000;
  const successes = [], skipped = [], errors = [], visited = new Set(), queue = [];
  const browserReport = { requested: browserMode, status: browserMode ? 'pending' : 'off', discovered: 0 };
  const knownNames = new Set();
  let total = 0;
  const hostFolder = root.hostname.replace(/[^a-z0-9.\-]/gi,'_').slice(0,100);
  const queueCandidate = (candidate, depth = 0) => {
    if (queue.length >= 700) return;
    let u;
    try { u = normalizeUrl(candidate.url); } catch { return; }
    if (!external && u.hostname !== root.hostname) return;
    if (visited.has(u.href) || queue.some(v => v.url === u.href)) return;
    const kind = extensionKind(u.href) || candidate.kind;
    if (!kind || !include[kind]) return;
    queue.push({ url: u.href, depth, kind });
  };
  const home = await downloadWithRetry(root, LIMITS.htmlBytes);
  root = normalizeUrl(home.finalUrl);
  if (home.type && !/html|text\/plain/.test(home.type)) throw new Error('La URL inicial no parece una página HTML');
  visited.add(root.href);
  total += home.data.length;
  successes.push({ name: `${hostFolder}/index.html`, data: home.data, kind: 'html', sourceUrl: root.href });
  const html = home.data.toString('utf8');
  let documentBase = root;
  const baseMatch = html.match(/<base\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  if (baseMatch) {
    try { documentBase = normalizeUrl(new URL(baseMatch[1] || baseMatch[2] || baseMatch[3], root).href); } catch { documentBase = root; }
  }
  for (const candidate of extractAssets(html, documentBase, 'html')) queueCandidate(candidate, 0);

  if (browserMode && Date.now() < deadline) {
    try {
      const browserAssets = await discoverBrowserAssets({ website: root.href, download: downloadWithRetry, maxBytes: LIMITS.fileBytes });
      browserReport.status = 'active';
      browserReport.discovered = browserAssets.length;
      for (const candidate of browserAssets) queueCandidate(candidate, 0);
    } catch (error) {
      browserReport.status = 'failed';
      browserReport.error = String(error.message || error).split('\n')[0].slice(0, 240);
      errors.push({ path: '/', reason: `Modo navegador: ${error.message}` });
    }
  }

  while (queue.length && successes.length < LIMITS.files && Date.now() < deadline) {
    if (total >= LIMITS.totalBytes) break;
    const batch = queue.splice(0, 4);
    const output = await Promise.all(batch.map(async item => {
      visited.add(item.url);
      try {
        const downloaded = await downloadWithRetry(item.url, LIMITS.fileBytes);
        if (!external && new URL(downloaded.finalUrl).hostname !== root.hostname) throw new Error('Redirección a dominio externo');
        if (downloaded.type === 'text/html' && item.kind !== 'html') throw new Error('El servidor devolvió HTML en lugar del recurso');
        return { item, downloaded };
      } catch (error) { return { item, error: error.message }; }
    }));
    for (const result of output) {
      if (result.error) {
        if (errors.length < 50) errors.push({ path: new URL(result.item.url).pathname, reason: result.error });
        continue;
      }
      const { item, downloaded } = result;
      const kind = CONTENT_KIND[downloaded.type] || item.kind;
      if (!include[kind]) { skipped.push(new URL(item.url).pathname); continue; }
      if (total + downloaded.data.length > LIMITS.totalBytes) { skipped.push('Límite total alcanzado'); continue; }
      total += downloaded.data.length;
      successes.push({ name: `${hostFolder}/${outputName(item.url, knownNames)}`, data: downloaded.data, kind, sourceUrl: item.url });
      if (deep && item.depth < 4 && ['scripts','styles','data'].includes(kind) && downloaded.data.length <= LIMITS.fileBytes) {
        for (const candidate of extractAssets(downloaded.data.toString('utf8'), item.url, kind)) queueCandidate(candidate, item.depth + 1);
      }
    }
  }
  const stats = {};
  for (const file of successes) stats[file.kind] = (stats[file.kind] || 0) + 1;
  const report = {
    product: 'SONYER WEB EXTRACTOR',
    source: root.origin + root.pathname,
    generatedAt: new Date().toISOString(),
    note: 'Copia de recursos públicos. No es una copia de base de datos ni del servidor. No se garantiza funcionamiento offline.',
    limits: LIMITS,
    counts: stats,
    browser: browserReport,
    files: successes.map(f => ({ file: f.name, kind: f.kind, bytes: f.data.length, source: new URL(f.sourceUrl).origin + new URL(f.sourceUrl).pathname })),
    errors,
    skipped: skipped.slice(0, 30),
    truncated: queue.length > 0 || total >= LIMITS.totalBytes || Date.now() >= deadline || successes.length >= LIMITS.files
  };
  const readme = `SONYER WEB EXTRACTOR\n\nOrigen: ${report.source}\nFecha: ${report.generatedAt}\nRecursos: ${successes.length}\nTamaño sin comprimir: ${total} bytes\n\nCONTENIDO\n- Archivos públicos observables en el HTML, CSS y JavaScript de la web.\n- manifest-extraccion.json: listado y reporte de la extracción.\n\nLIMITACIONES\nEste archivo NO contiene bases de datos privadas, sesiones, credenciales, backend ni código fuente privado.\nAlgunos recursos externos o generados dinámicamente pueden no estar presentes.\nNo se garantiza que index.html funcione sin conexión.\nUsa los archivos solamente si tienes derechos o autorización para analizarlos o reutilizarlos.\n`;
  const zip = createZip([
    ...successes.map(f => ({ name: f.name, data: f.data })),
    { name: 'manifest-extraccion.json', data: Buffer.from(JSON.stringify(report, null, 2)) },
    { name: 'LEEME.txt', data: Buffer.from(readme) }
  ]);
  return { zip, report, totalBytes: total, fileCount: successes.length, browser: browserReport };
}
module.exports = { extractWebsite, extractAssets, normalizeUrl, isPublicIp, pinnedLookup, outputName, transientDownloadError, LIMITS };
