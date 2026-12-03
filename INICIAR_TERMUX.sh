#!/data/data/com.termux/files/usr/bin/bash
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Instalando Node.js en Termux..."
  pkg install nodejs-lts -y
fi
export HOST=127.0.0.1
export PORT=3000
printf '
========================================
'
printf 'SONYER WEB EXTRACTOR REAL
'
printf 'Abre en Chrome: http://127.0.0.1:3000
'
printf 'Deja Termux funcionando. Ctrl+C para cerrar.
'
printf '========================================

'
exec node server.js
