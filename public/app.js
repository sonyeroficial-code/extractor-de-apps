'use strict';
const form = document.querySelector('#extract-form');
const button = document.querySelector('#submit');
const buttonLabel = document.querySelector('#button-label');
const result = document.querySelector('#result');
const urlField = document.querySelector('#url');
document.querySelector('#clear-url').addEventListener('click', () => { urlField.value = ''; urlField.focus(); });
document.querySelector('#advanced-button').addEventListener('click', (event) => {
  const target = event.currentTarget;
  const content = document.querySelector('#advanced-content');
  const expanded = target.getAttribute('aria-expanded') !== 'true';
  target.setAttribute('aria-expanded', String(expanded));
  content.hidden = !expanded;
  document.querySelector('#advanced-arrow').textContent = expanded ? '⌃' : '⌄';
});
function showResult(message, detail = '', failed = false) {
  result.hidden = false;
  result.classList.toggle('error', failed);
  result.replaceChildren();
  const title = document.createElement('b'); title.textContent = message;
  const p = document.createElement('p'); p.textContent = detail;
  result.append(title, p);
}
function bytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024*1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024*1024)).toFixed(1) + ' MB';
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const url = urlField.value.trim();
  const data = Object.fromEntries(new FormData(form));
  const options = {};
  for (const item of ['images','scripts','styles','fonts','data','media','deep','external','browser']) {
    options[item] = form.elements.namedItem(item).checked;
  }
  button.disabled = true;
  buttonLabel.textContent = 'Analizando recursos públicos…';
  result.hidden = true;
  try {
    const response = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, options, authorized: document.querySelector('#authorized').checked })
    });
    if (!response.ok) {
      let detail = 'Error inesperado';
      try { detail = (await response.json()).error || detail; } catch { /* ignore */ }
      throw new Error(detail);
    }
    const blob = await response.blob();
    const count = Number(response.headers.get('X-Extracted-Files') || 0);
    const originalSize = Number(response.headers.get('X-Extracted-Size') || 0);
    const warnings = Number(response.headers.get('X-Extracted-Errors') || 0);
    const browserStatus = response.headers.get('X-Browser-Mode') || 'off';
    const browserDiscovered = Number(response.headers.get('X-Browser-Discovered') || 0);
    const fileName = 'extraccion-' + new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '_') + '.zip';
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl; a.download = fileName; a.style.display = 'none';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    const browserDetail = browserStatus === 'active'
      ? ` · Navegador activo: ${browserDiscovered} solicitudes detectadas`
      : browserStatus === 'failed' ? ' · ADVERTENCIA: el modo navegador no pudo iniciarse' : '';
    showResult('✓ ZIP generado y descarga iniciada', `${count} recursos públicos · ${bytes(originalSize)} originales · ZIP ${bytes(blob.size)}${browserDetail}${warnings ? ' · ' + warnings + ' recursos omitidos; consulta el manifiesto' : ''}.`, browserStatus === 'failed');
  } catch (error) {
    showResult('No se pudo completar la extracción', error?.message || 'Vuelve a intentarlo', true);
  } finally {
    button.disabled = false;
    buttonLabel.textContent = 'Extraer y descargar ZIP';
  }
});

if ('serviceWorker' in navigator) { window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {})); }
