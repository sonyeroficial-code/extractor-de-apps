'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { extractAssets, normalizeUrl, isPublicIp, pinnedLookup, outputName, transientDownloadError } = require('../lib/extractor');
const { createZip, crc32 } = require('../lib/zip');
const { mapResourceKind } = require('../lib/browser-discovery');

test('rejects private IPs and local domains', () => {
  for (const host of ['http://localhost','http://127.0.0.1','http://192.168.1.1','http://[::1]','http://169.254.169.254']) {
    if (host.includes('localhost')) assert.throws(() => normalizeUrl(host));
    else assert.equal(isPublicIp(new URL(host).hostname.replace(/\[|\]/g,'')), false);
  }
  assert.equal(isPublicIp('8.8.8.8'), true);
  assert.equal(isPublicIp('216.198.79.195'), true);
  assert.equal(isPublicIp('::1'), false);
  assert.equal(isPublicIp('::ffff:127.0.0.1'), false);
});
test('finds common HTML resources and ignores page navigation links', () => {
  const html = '<script src="/main-AB1.js"></script><script src="/assets/runtime"></script><link rel="stylesheet" href="/styles.css"><img src="/a.png" srcset="/b.webp 2x, /c.png 3x"><a href="/login">Login</a><div style="background-image:url(/bg.svg)"></div>';
  const assets = extractAssets(html, 'https://example.com/', 'html');
  const found = assets.map(x => x.url);
  for (const name of ['main-AB1.js','runtime','styles.css','a.png','b.webp','c.png','bg.svg']) assert.ok(found.some(x => x.endsWith(name)), name);
  assert.equal(assets.find(x => x.url.endsWith('/runtime')).kind, 'scripts');
  assert.ok(!found.some(x => x.endsWith('/login')));
});
test('finds static chunks referenced in JS and urls in CSS', () => {
  const js = 'var chunks=["chunk-ABCD1234.js","/assets/logo.svg"];';
  const found = extractAssets(js, 'https://example.com/main.js', 'scripts').map(x => x.url);
  assert.ok(found.includes('https://example.com/chunk-ABCD1234.js'));
  assert.ok(found.includes('https://example.com/assets/logo.svg'));
  assert.equal(extractAssets('@font-face{src:url("/fonts/hi.woff2")}', 'https://example.com/main.css','styles')[0].url, 'https://example.com/fonts/hi.woff2');
});
test('finds assets listed inside public JSON and explicit downloads', () => {
  const json = '{"icon":"/icons/app.png","manual":"/docs/manual.pdf"}';
  const dataFound = extractAssets(json, 'https://example.com/manifest.json', 'data').map(x => x.url);
  assert.ok(dataFound.includes('https://example.com/icons/app.png'));
  assert.ok(dataFound.includes('https://example.com/docs/manual.pdf'));
  const html = '<a href="/normal-page">Página</a><a download href="/release/app.zip">Descargar</a>';
  const htmlFound = extractAssets(html, 'https://example.com/', 'html').map(x => x.url);
  assert.ok(htmlFound.includes('https://example.com/release/app.zip'));
  assert.ok(!htmlFound.includes('https://example.com/normal-page'));
});
test('normalizes escaped and runtime-base asset paths', () => {
  const js = String.raw`const a="https:\/\/cdn.example.com\/img\/logo.webp";` + ' const b="${BASE}/audio/notice.m4a";';
  const found = extractAssets(js, 'https://example.com/app.js', 'scripts').map(x => x.url);
  assert.ok(found.includes('https://cdn.example.com/img/logo.webp'));
  assert.ok(found.includes('https://example.com/audio/notice.m4a'));
});
test('creates safe normalized relative output names', () => {
  const seen = new Set();
  assert.equal(outputName('https://example.com/assets/a.png',seen), 'assets/a.png');
  assert.match(outputName('https://example.com/assets/a.png?version=1',seen), /^assets\/a_[a-f0-9]{8}\.png$/);
});
test('creates valid ZIP signatures and crc', () => {
  const zip = createZip([{ name:'archivo.txt', data:Buffer.from('hola') },{ name:'images/ícono.svg', data: Buffer.from('<svg/>') }]);
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
  assert.equal(crc32(Buffer.from('123456789')),0xcbf43926);
});

test('pinned DNS lookup handles both Node.js lookup callback shapes', async () => {
  const lookup = pinnedLookup({ address: '8.8.8.8', family: 4 });
  await new Promise((resolve, reject) => {
    lookup('example.com', { all: true }, (err, records) => {
      if (err) return reject(err);
      try { assert.deepEqual(records, [{ address: '8.8.8.8', family: 4 }]); resolve(); } catch (e) { reject(e); }
    });
  });
  await new Promise((resolve, reject) => {
    lookup('example.com', { all: false }, (err, address, family) => {
      if (err) return reject(err);
      try { assert.equal(address, '8.8.8.8'); assert.equal(family, 4); resolve(); } catch (e) { reject(e); }
    });
  });
});
test('retries only transient public download failures', () => {
  assert.equal(transientDownloadError(new Error('HTTP 503')), true);
  assert.equal(transientDownloadError(new Error('Tiempo de conexión agotado')), true);
  assert.equal(transientDownloadError(new Error('HTTP 404')), false);
  assert.equal(transientDownloadError(new Error('HTTP 403')), false);
});
test('maps browser resource types without launching Chromium', () => {
  assert.equal(mapResourceKind('image', 'image/webp'), 'images');
  assert.equal(mapResourceKind('script', 'application/javascript'), 'scripts');
  assert.equal(mapResourceKind('xhr', 'application/json'), 'data');
});
