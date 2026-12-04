'use strict';
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { extractWebsite } = require('./lib/extractor');

const PORT = Number(process.env.PORT || 3000);
const ACCESS_KEY = process.env.ACCESS_KEY || '';
// En Render, HOST se define como 0.0.0.0 desde render.yaml.
// En uso local permanece limitado al propio dispositivo.
const HOST = process.env.HOST || (ACCESS_KEY ? '0.0.0.0' : '127.0.0.1');
const MAX_REQUEST_SIZE = 12 * 1024;
const rateMap = new Map();
let active = 0;
const windowMs = 15 * 60 * 1000;

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(obj));
}
function headers(res, contentType) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'");
}
function getIp(req) {
  // Don't trust spoofable X-Forwarded-For; host provider can override via trusted proxy if needed.
  return req.socket.remoteAddress || 'unknown';
}
function checkRate(ip) {
  const now = Date.now();
  const data = rateMap.get(ip);
  if (!data || now > data.resetAt) { rateMap.set(ip, { count: 1, resetAt: now + windowMs }); return true; }
  if (data.count >= 8) return false;
  data.count++;
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of rateMap) if (data.resetAt <= now) rateMap.delete(ip);
}, 10 * 60 * 1000).unref();
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0, body = '';
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_REQUEST_SIZE) { reject(new Error('Solicitud demasiado grande')); req.destroy(); return; }
      body += chunk.toString('utf8');
    });
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch { reject(new Error('JSON inválido')); } });
    req.on('error', reject);
  });
}
async function router(req, res) {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    headers(res, 'text/html; charset=utf-8');
    return fs.createReadStream(path.join(__dirname,'public/index.html')).pipe(res);
  }
  if (req.method === 'GET' && pathname === '/app.css') {
    headers(res, 'text/css; charset=utf-8');
    return fs.createReadStream(path.join(__dirname,'public/app.css')).pipe(res);
  }
  if (req.method === 'GET' && pathname === '/app.js') {
    headers(res, 'application/javascript; charset=utf-8');
    return fs.createReadStream(path.join(__dirname,'public/app.js')).pipe(res);
  }
  if (req.method === 'GET' && pathname === '/manifest.webmanifest') {
    headers(res, 'application/manifest+json; charset=utf-8');
    return fs.createReadStream(path.join(__dirname,'public/manifest.webmanifest')).pipe(res);
  }
  if (req.method === 'GET' && pathname === '/sw.js') {
    headers(res, 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    return fs.createReadStream(path.join(__dirname,'public/sw.js')).pipe(res);
  }
  if (req.method === 'GET' && (pathname === '/icon-192.png' || pathname === '/icon-512.png')) {
    headers(res, 'image/png');
    return fs.createReadStream(path.join(__dirname,'public',pathname.slice(1))).pipe(res);
  }
  if (req.method === 'GET' && pathname === '/health') return json(res, 200, { ok: true, product: 'SONYER WEB EXTRACTOR' });
  if (req.method === 'POST' && pathname === '/api/extract') {
    if (!checkRate(getIp(req))) return json(res, 429, { error: 'Alcanzaste el límite temporal de extracciones. Inténtalo más tarde.' });
    if (active >= 2) return json(res, 503, { error: 'Hay otras extracciones en curso. Vuelve a intentarlo.' });
    let body;
    try { body = await readJson(req); } catch (e) { return json(res, 400, { error: e.message }); }
    if (body.authorized !== true) return json(res, 400, { error: 'Debes confirmar que tienes autorización para analizar el contenido.' });
    if (body?.options?.browser === true && active >= 1) {
      return json(res, 503, { error: 'El modo navegador ya está siendo utilizado. Vuelve a intentarlo.' });
    }
    active++;
    try {
      const extracted = await extractWebsite({ website: body.url, options: body.options || {} });
      const filename = 'extraccion-' + new URL(body.url).hostname.replace(/[^a-z0-9.\-]/gi, '_') + '.zip';
      headers(res, 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', extracted.zip.length);
      res.setHeader('X-Extracted-Files', String(extracted.fileCount));
      res.setHeader('X-Extracted-Size', String(extracted.totalBytes));
      res.setHeader('X-Extracted-Errors', String(extracted.report.errors.length));
      res.setHeader('X-Browser-Mode', extracted.browser.status);
      res.setHeader('X-Browser-Discovered', String(extracted.browser.discovered || 0));
      res.end(extracted.zip);
    } catch (error) {
      console.error('Extract failed:', String(error?.message || error).slice(0, 200));
      if (!res.headersSent) json(res, 400, { error: error?.message || 'No se pudo extraer la página' });
    } finally { active--; }
    return;
  }
  return json(res, 404, { error: 'Ruta no encontrada' });
}
const server = http.createServer((req,res) => {
  router(req,res).catch(error => {
    console.error('Server error:', error.message);
    if (!res.headersSent) json(res, 500, { error: 'Error interno' });
  });
});
if (require.main === module) server.listen(PORT, HOST, () => {
  console.log(`SONYER WEB EXTRACTOR: http://127.0.0.1:${PORT}`);
  if (!ACCESS_KEY) console.warn('AVISO: El servicio está funcionando sin clave de acceso.');
});
module.exports = { server };
