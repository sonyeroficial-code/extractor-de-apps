# SONYER WEB EXTRACTOR — versión funcional para Termux y hosting

**Android (Termux)**: abre `PASOS_CELULAR.txt`; instala Node.js, ejecuta `bash INICIAR_TERMUX.sh` y abre `http://127.0.0.1:3000` en Chrome. El HTML suelto abierto en Acode no puede extraer sitios porque depende de la API local y las restricciones CORS del navegador.


Aplicación web original con interfaz móvil en español. Permite introducir una URL de un sitio **público y autorizado**, buscar archivos públicos que estén enlazados desde su HTML, CSS y JavaScript, y descargarlos juntos como ZIP con un manifiesto JSON.

![Estado](https://img.shields.io/badge/Node.js-20%2B-555?logo=node.js)

## Qué incluye

- UI moderna y adaptable a celulares, sin servicios externos.
- Extracción de HTML, JS/chunks, CSS, PNG, JPG, SVG, WEBP, fuentes, JSON/Webmanifest y medios opcionales.
- Inspección superficial de referencias en JavaScript y CSS hasta 2 niveles.
- ZIP nativo sin dependencias y reporte `manifest-extraccion.json` (archivos, conteos, errores y límites).
- Mismo dominio por defecto; recursos externos solo si están enlazados y el usuario habilita la opción.
- DNS validado y fijado por petición: impide consultar IPs privadas y endpoints internos en las redirecciones.
- Límites por extracción: 140 archivos, 32 MiB, 5 MiB por recurso y tiempo máximo de unos 55 segundos.
- Clave de acceso `ACCESS_KEY` opcional para uso local, **necesaria para publicar**; límite básico de solicitudes por IP.

## Ejecutar en computadora

Requiere **Node.js 20 o superior**.

```bash
cd sonyer-web-extractor
npm start
```

Abre `http://localhost:3000` en el navegador. No hay dependencias npm externas.

## Publicar en Render

1. Sube esta carpeta a un repositorio GitHub propio.
2. En Render elige **New → Blueprint** y selecciona el repositorio. El `render.yaml` configurará el servicio Node.
3. Render creará una variable de entorno `ACCESS_KEY` aleatoria. **Conserva esa clave** y compártela solo con las personas autorizadas.
4. Abre la URL asignada, entra a **Opciones avanzadas** e introduce la clave para poder extraer.

También puedes crear un Web Service manual con `npm start`, Node 20+, y definir `ACCESS_KEY` en Environment. Para vender el acceso, implementa cuentas individuales, cuotas persistentes, términos de uso y cobros en un módulo separado; **esta v1.0 no trae pagos ni licencias activados**.

**Vercel:** esta versión utiliza un servidor Node persistente, por lo que conviene Render/Railway/VPS. No se despliega directamente como página estática de Vercel.

## Seguridad y límites

- El motor **no visita cuentas autenticadas**, no acepta cookies de sesión y no evade captchas ni barreras de acceso. No descubre archivos privados ni bases de datos.
- Para evitar solicitudes a redes internas, no se admiten localhost, IPs privadas, puertos no estándar ni protocolos no HTTP(S).
- Solo recolecta archivos con extensiones reconocidas que aparecen referenciados en recursos públicos.
- No ejecuta el JavaScript del sitio; no tiene navegador Chromium/Playwright. Páginas que dependan de rendering dinámico pueden quedar parcialmente capturadas.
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
