'use strict';

const path = require('node:path');

// Se guarda junto a node_modules para que el navegador descargado durante
// el build de Render también exista cuando el servicio arranque.
module.exports = {
  cacheDirectory: path.join(__dirname, 'node_modules', '.puppeteer_cache'),
  chrome: { skipDownload: false }
};
