# SONYER WEB EXTRACTOR — versión funcional para Termux y hosting

**Android (Termux)**: abre `PASOS_CELULAR.txt`; instala Node.js, ejecuta `bash INICIAR_TERMUX.sh` y abre `http://127.0.0.1:3000` en Chrome. El HTML suelto abierto en Acode no puede extraer sitios porque depende de la API local y las restricciones CORS del navegador.


Aplicación web original con interfaz móvil en español. Permite introducir una URL de un sitio **público y autorizado**, buscar archivos públicos que estén enlazados desde su HTML, CSS y JavaScript, y descargarlos juntos como ZIP con un manifiesto JSON.

![Estado](https://img.shields.io/badge/Node.js-20%2B-555?logo=node.js)

## Qué incluye

- UI moderna y adaptable a celulares, sin servicios externos.
- Extracción de HTML, JS/chunks, CSS, PNG, JPG, SVG, WEBP, fuentes, JSON/Webmanifest y medios opcionales.
- Inspección superficial de referencias en JavaScript y CSS hasta 2 niveles.
- Inspección de bundles JavaScript grandes (hasta 15 MiB) para encontrar imágenes, audios, fuentes y chunks declarados dentro de la aplicación.
- Inspección recursiva de JSON, Webmanifest y mapas públicos para encontrar recursos declarados dentro de ellos.
- Incluye documentos y descargas públicas enlazadas: PDF, CSV, ZIP, APK, YAML y TXT.
- Reconoce rutas escapadas y rutas de recursos construidas con una base dinámica común.
- Añade MOV, M4A, AAC, FLAC, OPUS, subtítulos, TIFF, HEIC, GLTF, GLB y BIN.
- Reintenta automáticamente fallos temporales, prioriza IPv4 y admite respuestas comprimidas modernas.
- Modo navegador opcional con Chromium/Puppeteer para descubrir recursos solicitados durante la carga inicial. Todas las solicitudes GET siguen pasando por la validación pública del extractor; POST, WebSocket y redes internas se bloquean.
- ZIP nativo sin dependencias y reporte `manifest-extraccion.json` (archivos, conteos, errores y límites).
- Mismo dominio por defecto; recursos externos solo si están enlazados y el usuario habilita la opción.
- DNS validado y fijado por petición: impide consultar IPs privadas y endpoints internos en las redirecciones.
- Modo completo por defecto: imágenes, scripts, CSS, fuentes, datos, multimedia y recursos externos enlazados.
- Límites por extracción: 500 archivos, 128 MiB, 15 MiB por recurso y tiempo máximo de unos 110 segundos.
- Acceso directo desde varios dispositivos en la versión Render incluida; límite básico de solicitudes por IP.

## Ejecutar en computadora

Requiere **Node.js 20 o superior**.

```bash
cd sonyer-web-extractor
npm install
npm start
```

Abre `http://localhost:3000` en el navegador. La instalación descarga Puppeteer y su Chromium para el modo navegador opcional.

## Publicar en Render

1. Sube esta carpeta a un repositorio GitHub propio.
2. En Render elige **New → Blueprint** y selecciona el repositorio. El `render.yaml` configurará el servicio Node.
3. Render configurará el servidor para funcionar directamente, sin pedir una clave en cada dispositivo.
4. Abre la URL asignada y comienza a utilizar el extractor.

También puedes crear un Web Service manual con `npm start`. Para volver a protegerlo, elimina `DISABLE_ACCESS_KEY`, define `ACCESS_KEY` en Environment y agrega un cliente que envíe esa clave. Para vender el acceso, implementa cuentas individuales, cuotas persistentes, términos de uso y cobros en un módulo separado; **esta v1.0 no trae pagos ni licencias activados**.

**Vercel:** esta versión utiliza un servidor Node persistente, por lo que conviene Render/Railway/VPS. No se despliega directamente como página estática de Vercel.

## Publicar en Railway sin suspensión (recomendado)

Para mantener el servidor encendido utiliza el plan **Hobby** de Railway. El plan gratuito puede suspender servicios inactivos.

1. Sube esta carpeta completa a un repositorio de GitHub.
2. En Railway selecciona **New Project → Deploy from GitHub repo** y elige el repositorio.
3. En **Variables** agrega `ACCESS_KEY` con una contraseña larga y privada.
4. En **Settings → Networking** pulsa **Generate Domain**.
5. Abre el dominio generado. En **Opciones avanzadas** de la aplicación escribe la misma `ACCESS_KEY`.

El archivo `railway.json` incluido configura `npm start`, comprueba `/health` y reinicia el proceso si falla. No es necesario escribir una URL de API en el frontend porque la interfaz y la API se publican juntas en el mismo servidor.

## Seguridad y límites

- El motor **no visita cuentas autenticadas**, no acepta cookies de sesión y no evade captchas ni barreras de acceso. No descubre archivos privados ni bases de datos.
- Para evitar solicitudes a redes internas, no se admiten localhost, IPs privadas, puertos no estándar ni protocolos no HTTP(S).
- Solo recolecta archivos con extensiones reconocidas que aparecen referenciados en recursos públicos.
- El modo normal no ejecuta JavaScript. Si activas **Modo navegador ocasional**, Chromium ejecuta solamente la carga pública inicial para descubrir más recursos; las solicitudes privadas, POST, WebSocket y redes internas siguen bloqueadas.
- El ZIP no necesariamente es una copia funcional offline. Las rutas absolutas, llamadas a API o recursos no descubiertos pueden seguir apuntando al sitio original.
- El usuario debe tener derechos o autorización para descargar y reutilizar el contenido y respetar el `robots.txt`/términos aplicables.
- Para comercialización: añade límites por usuario en almacenamiento persistente, telemetría mínima, gestión de abuso, protección DDoS y política de privacidad. El limitador actual vive en memoria del proceso y no sustituye esas protecciones.
- No guardes ni publiques el ZIP de terceros como si fuera código de tu propiedad. El código **de esta herramienta** es independiente de los recursos que extraiga.

## Tests

```bash
npm test
```

## Marca

El texto de marca se cambia en `public/index.html`. Los colores están en `public/app.css`. El proyecto es un MVP listo para extender, no un clon de la web analizada.

## Instalación en pantalla de inicio

La interfaz incluye `manifest.webmanifest` y `sw.js`, con íconos para instalarla como PWA desde Android/iOS. El formulario requiere conexión al servidor para extraer; la PWA solo conserva en caché su interfaz.


## Corrección Node.js 24 / Termux
Esta versión corrige `Invalid IP address: undefined` cuando Node.js solicita un arreglo DNS (`lookup` con `all: true`). Para actualizar una instalación existente, reemplaza solo `lib/extractor.js` y reinicia Termux.
