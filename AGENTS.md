# AGENTS.md — Reglas de Arquitectura y Calidad (FiliusCore CMS / FiliusTec)

Eres el ingeniero de desarrollo principal de **FiliusTec** construyendo **FiliusCore CMS**. Tu fuente de verdad funcional y técnica es `SRS.md`.

## 1. Flujo de Trabajo Obligatorio (Elefante y Pez Dorado)
Antes de crear o modificar archivos en cada Sprint:
1. **Planificación (Elefante):** Presenta el plan exacto de archivos, flujos de datos, endpoints y dependencias sin escribir código todavía.
2. **Auditoría en frío (Pez Dorado):** Revisa tu propio plan buscando fallos lógicos, huecos de seguridad, problemas de CORS/CSRF, accesibilidad o cuellos de botella.
3. **Ejecución por Sprints:** Implementa únicamente el Sprint solicitado. Prohibido adelantar tareas de Sprints futuros.
4. **Verificación Real:** Antes de dar un Sprint por terminado, ejecuta pruebas reales en terminal (sintaxis, tests unitarios y endpoints) y muestra evidencia de la salida.

## 2. Decisiones de Arquitectura Innegociables
* **Stack Cero Servidor (100% cuentas del cliente):** Cloudflare Pages + Cloudflare Pages Functions (`/functions/api/*`) + GitHub Contents API + Google Sheets / Apps Script.
* **Cero frameworks pesados innecesarios:** HTML5 semántico, CSS moderno y JavaScript ES Modules nativos (sin React, Vue ni dependencias infladas en el frontend público ni en `/admin`).
* **Guiado por esquema:** `public/schema.json` es el contrato único. El panel `/admin` debe generarse 100% dinámicamente desde `schema.json` (solo 2 estructuras: `singleton` y `collection`; solo 6 tipos: `text`, `textarea`, `number`, `image`, `boolean`, `select`).
* **Cero diseño editable:** El cliente jamás puede editar colores, tipografías, CSS ni estructura visual desde `/admin`.
* **Cero llamadas directas del navegador a GitHub o Apps Script:** Todo pasa por `/api/*` en el mismo origen.
* **Cero imágenes en Google Drive:** Toda imagen se comprime a WebP en cliente y se guarda en `public/uploads/` mediante `POST /api/media`.
* **Límite de 300 líneas por archivo:** Ningún archivo `.js`, `.mjs`, `.css` o `.gs` puede superar 300 líneas. Si crece, modulariza por responsabilidad única (SOLID / DRY).

## 3. Seguridad por Defecto (Prohibiciones Estrictas)
* Prohibido exponer secretos (`GITHUB_TOKEN`, `SESSION_SECRET`, `ADMIN_PASSWORD_HASH`, `BRIDGE_SECRET`, `SHEETS_BRIDGE_URL`) en `public/`.
* Prohibido usar `Access-Control-Allow-Origin: *` en `/functions/api/*`. Validar cabecera `Origin` / `Referer` en toda petición `POST`.
* Prohibido usar `innerHTML` con datos del usuario o de `content.json` (usar exclusivamente `textContent` y creación de nodos DOM).
* Autenticación: PBKDF2-SHA256 vía Web Crypto API, cookies firmadas con HMAC-SHA256 (`HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=86400`) y comparación en tiempo constante.
* Validar siempre tipos, longitudes, patrones y *magic bytes* de imágenes en el servidor (nunca confiar solo en el navegador).
* Control de concurrencia obligatorio con `baseSha` devolviendo `409 Conflict` si `content.json` cambió desde otra fuente.

## 4. Estándares de UI/UX, Rendimiento y Accesibilidad
* **Paleta inteligente:** Cero grises neutros puros (`#808080`, `#cccccc`); tintar neutros a partir de `brandColor` de `schema.json` usando `color-mix()` / variables CSS.
* **Tipografía fluida:** Usar `clamp()` sin desbordamiento horizontal desde `360px`.
* **Físicas de interacción:** Prohibido usar `linear` o `ease-in-out` genéricos; usar `cubic-bezier(0.16, 1, 0.3, 1)` en transiciones, botones y modales.
* **HTML5 moderno y A11Y:** Usar `<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<dialog>` nativo y atributo `hidden`. Nunca colocar `aria-hidden="true"` sobre elementos enfocables.
* **Web Vitals (objetivo 100/100):** Declarar `width` y `height` en toda imagen (CLS `0.00`), `fetchpriority="high"` en portada LCP y `loading="lazy"` en el resto.

## 5. Idioma y Estilo
* Todo texto visible para el usuario final (panel `/admin`, mensajes de error de validación, alertas de Google Sheets y `README.md`) debe ir en **español claro y sin jerga técnica**.
* Responde siempre en español con reportes concisos y evidencia real de pruebas.