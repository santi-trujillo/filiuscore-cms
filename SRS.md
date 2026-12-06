# SRS — Motor Universal de Contenidos FiliusTec (v1.0)

**Nombre clave del producto:** FiliusCore CMS (Paquete Cero Servidor)  
**Propósito:** Plantilla web reutilizable y panel de autogestión universal guiado por esquema (`schema.json`), desplegado al 100% en las cuentas gratuitas del cliente (Google, GitHub y Cloudflare), sin costos mensuales de infraestructura ni acceso a modificar el diseño visual.

---

## 1. Visión Comercial, Alcance y Exclusiones

### 1.1 Propuesta de valor
* **Para FiliusTec:** Se construye el núcleo una sola vez. Cada proyecto nuevo consiste en clonar la plantilla, diseñar la web pública a la medida de la marca y editar únicamente el archivo `schema.json` según el negocio del cliente.
* **Para el cliente:** Página web de alto rendimiento, 100% de su propiedad, sin mensualidades (solo renueva su dominio anual) y editable desde el celular (`/admin`) o de forma masiva desde **Google Sheets**.

### 1.2 Alcance incluido (In-Scope)
* Web pública estática de carga ultrarrápida conectada a un archivo JSON estructurado (`content.json`).
* Mini-panel administrativo (`/admin`) autogenerado a partir de `schema.json` con marca del cliente.
* Sincronización bidireccional controlada con **Google Sheets** (edición masiva de tablas + botón de publicación nativo en la hoja).
* Compresión automática de imágenes a **WebP** antes de guardarlas en el repositorio del cliente.
* Aislamiento estricto: el cliente edita únicamente datos y contenido, jamás colores, tipografías ni maquetación.

### 1.3 Exclusiones explícitas (Out-of-Scope)
Para proteger la simplicidad y el costo $0, este motor **no incluye**:
* Carritos con pasarela de pagos en línea ni control transaccional de inventario en tiempo real (para eso se ofrece Shopify).
* Multi-usuario con roles complejos o permisos granulares por departamento.
* Creador visual *drag-and-drop* o edición de CSS/HTML desde el panel.
* Integración con sitios legados externos (WordPress, Wix, etc.).

---

## 2. Arquitectura Técnica y Auditoría en Frío

### 2.1 Stack "Cero Servidor" (100% en cuentas del cliente)

| Componente | Tecnología / Servicio | Cuenta propietaria | Costo |
| :--- | :--- | :--- | :--- |
| **Web pública + `/admin`** | HTML5 semántico, CSS moderno, Vanilla ES Modules (o Vite estático) en **Cloudflare Pages** | Cliente | $0 (tráfico ilimitado, nunca se pausa) |
| **Capa API y Seguridad** | **Cloudflare Pages Functions** (`/functions/api/*`) | Cliente | $0 (hasta 100.000 req/día) |
| **Repositorio y Activos** | **GitHub** (repositorio privado: código + `content.json` + imágenes WebP) | Cliente | $0 |
| **Edición Masiva** | **Google Sheets** + **Google Apps Script** | Cliente | $0 |
| **Dominio** | Registrador a nombre del cliente (ej. Cloudflare Registrar) | Cliente | ~$10–15 USD/año |

### 2.2 Flujo de datos

```text
[Cliente en Celular: /admin] ──(Same-Origin HTTPS + Cookie HttpOnly)──┐
                                                                       ▼
                                                       [Cloudflare Pages Functions]
                                                       • Valida sesión / secreto
                                                       • Valida contra schema.json
                                                       • Sanitiza HTML/XSS
                                                                 │         │
                     (Server-to-Server + BRIDGE_SECRET) ◄────────┘         └───────► (GitHub Contents API)
                                    │                                                      │
                                    ▼                                                      ▼
                     [Google Sheets + Apps Script]                          [GitHub Repo: content.json + WebP]
                     • Edición masiva de precios                                           │
                     • Botón "Publicar en la Web" ──(Webhook + BRIDGE_SECRET)──►  (Auto-deploy ~20s)
                                                                                           ▼
                                                                               [Web Pública Cloudflare Pages]
```

### 2.3 Decisiones críticas de auditoría (Puntos ciegos resueltos)
1. **Cero llamadas directas del navegador a Google Apps Script ni a GitHub:** Apps Script no maneja bien preflight CORS y exponer un token de GitHub en el frontend es una brecha crítica. Todo tráfico de `/admin` pasa por **Cloudflare Pages Functions** en el mismo dominio (`/api/*`).
2. **Cero imágenes alojadas en Google Drive:** Google bloquea enlaces incrustados de Drive. Las fotos se comprimen a **WebP** en el navegador (máx. 1600 px de ancho, objetivo <180 KB) y se guardan en `public/uploads/` dentro del repo de GitHub del cliente (con interfaz desacoplada por si un cliente con miles de fotos requiere migrar solo el adaptador a Cloudflare R2).
3. **Publicación por lotes (Batch Publish):** Cloudflare Pages Free otorga **500 despliegues/mes**. El panel `/admin` guarda los cambios en estado de borrador local (`draft`) y dispara un único commit en GitHub cuando el cliente pulsa **"Publicar cambios"**, evitando quemar cuota por cada campo editado.
4. **Auto-generación de plantilla en Google Sheets:** El Apps Script lee el mismo `schema.json` del sitio para crear automáticamente las pestañas, encabezados bloqueados, formatos de moneda y listas desplegables del cliente en un clic.
5. **Control de conflictos (`409 Conflict`):** `content.json` almacena el `sha` actual y metadatos de versión. Si el cliente publicó desde Google Sheets mientras tenía `/admin` abierto, el servidor bloquea la sobrescritura silenciosa y le pide recargar antes de guardar.

---

## 3. Contrato Universal de Datos (`schema.json`)

El archivo `schema.json` es la única fuente de verdad compartida entre `/admin`, el validador serverless, la web pública y Apps Script. Soporta **2 estructuras** (`singleton` y `collection`) y **6 tipos de campo** (`text`, `textarea`, `number`, `image`, `boolean`, `select`).

```json
{
  "project": {
    "name": "Nombre del Negocio",
    "brandColor": "#1E3A5F",
    "currency": "COP",
    "locale": "es-CO"
  },
  "sections": [
    {
      "id": "configuracion",
      "label": "Información del Negocio",
      "type": "singleton",
      "sheetName": "Configuracion",
      "fields": [
        { "key": "nombre", "label": "Nombre comercial", "type": "text", "required": true, "maxLength": 80 },
        { "key": "titular", "label": "Frase principal (Portada)", "type": "text", "required": true, "maxLength": 120 },
        { "key": "descripcion", "label": "Quiénes somos", "type": "textarea", "required": true, "maxLength": 600 },
        { "key": "whatsapp", "label": "WhatsApp (con indicativo, ej. 57300...)", "type": "text", "required": true, "pattern": "^[0-9]{10,15}$" },
        { "key": "horario", "label": "Horarios de atención", "type": "text", "required": false, "maxLength": 140 },
        { "key": "portada", "label": "Imagen principal", "type": "image", "required": true, "aspectRatio": "16/9" }
      ]
    },
    {
      "id": "catalogo",
      "label": "Catálogo / Menú",
      "type": "collection",
      "sheetName": "Catalogo",
      "itemLabel": "Ítem",
      "maxItems": 300,
      "fields": [
        { "key": "id", "label": "ID", "type": "text", "required": true, "readonly": true, "autoId": true },
        { "key": "nombre", "label": "Nombre", "type": "text", "required": true, "maxLength": 90 },
        { "key": "categoria", "label": "Categoría", "type": "select", "required": true, "options": ["Destacados", "Principal", "Complementos"] },
        { "key": "precio", "label": "Precio", "type": "number", "required": true, "min": 0 },
        { "key": "descripcion", "label": "Descripción corta", "type": "textarea", "required": false, "maxLength": 280 },
        { "key": "imagen", "label": "Foto", "type": "image", "required": false, "aspectRatio": "4/3" },
        { "key": "disponible", "label": "Disponible", "type": "boolean", "required": true, "default": true }
      ]
    }
  ]
}
```

---

## 4. Requisitos Funcionales (RF)

### 4.1 Módulo Web Pública (Sitio del Cliente)
* **RF-01:** Consumir `/data/content.json` para renderizar textos, colecciones, enlaces de contacto e imágenes sin llamadas externas en tiempo de carga.
* **RF-02:** Ocultar automáticamente cualquier ítem de colección cuyo campo `disponible` sea `false` (o marcarlo como agotado si la plantilla visual lo requiere).
* **RF-03:** Incluir al menos **una plantilla base de demostración** (Catálogo / Servicios adaptable con CTA a WhatsApp) desacoplada del núcleo para validar el flujo de punta a punta.

### 4.2 Módulo Micro-Panel (`/admin`)
* **RF-04 (Autenticación):** Pantalla de acceso minimalista protegida por contraseña única del cliente, con cierre de sesión explícito.
* **RF-05 (Generación dinámica):** Leer `schema.json` y dibujar automáticamente pestañas, formularios (`singleton`) y tablas editables (`collection`) con el vocabulario exacto del negocio.
* **RF-06 (Gestión de colecciones):** Permitir crear, editar, reordenar, activar/desactivar (`boolean`) y eliminar ítems (confirmación mediante `<dialog>` nativo), además de búsqueda y filtro por categoría.
* **RF-07 (Gestor de imágenes):** Al seleccionar una foto desde móvil o PC, redimensionar y comprimir en cliente a **WebP** (máx. 1600 px, calidad 0.82), mostrar vista previa y subir mediante `POST /api/media`.
* **RF-08 (Borrador y Publicación):** Mostrar contador de cambios pendientes sin publicar, validación visual en tiempo real antes de enviar, botón **"Publicar cambios"** con indicador de progreso y confirmación al completar.
* **RF-09 (Sincronización desde Sheets):** Botón **"Traer cambios de Google Sheets"** para refrescar el panel si el cliente editó la hoja primero.

### 4.3 Módulo API Serverless (`/functions/api/*`)
* **RF-10 (`POST /api/auth/login` y `/logout`):** Verificar contraseña mediante PBKDF2-SHA256 (Web Crypto API nativa de Cloudflare Workers) contra `ADMIN_PASSWORD_HASH` y emitir/limpiar cookie de sesión firmada con HMAC-SHA256.
* **RF-11 (`GET /api/content`):** Devolver el `content.json` vigente junto con su `sha` de GitHub y metadatos de última actualización.
* **RF-12 (`POST /api/media`):** Validar sesión, tamaño máximo (2 MB), firma binaria real (*magic bytes* WebP/PNG/JPEG), generar nombre seguro (`<slug>-<timestamp>.webp`) y subir al repositorio en `public/uploads/`.
* **RF-13 (`POST /api/publish`):** Validar sesión, verificar `baseSha` (prevenir conflictos `409`), validar estrictamente todo el JSON contra `schema.json`, sanitizar textos, escribir en GitHub (`public/data/content.json`) y replicar a Google Sheets vía `SHEETS_BRIDGE_URL`.
* **RF-14 (`POST /api/sync-sheet`):** Endpoint invocado por Google Apps Script autenticado por cabecera `X-Filius-Secret`. Recibe las pestañas crudas de la hoja, transforma y valida contra `schema.json`; si hay errores, devuelve lista exacta de fila y columna en español sin tocar el sitio en vivo; si todo es válido, publica en GitHub.

### 4.4 Módulo Puente Google Sheets (`scripts/apps-script.gs`)
* **RF-15 (Menú personalizado):** Al abrir la hoja, añadir el menú superior **"Mi Web (FiliusTec)"** con dos opciones: **Publicar cambios en la web** e **Inicializar / Reparar estructura**.
* **RF-16 (Blindaje de plantilla):** Al inicializar, crear automáticamente las pestañas definidas en `schema.json`, congelar la fila 1, aplicar validaciones de lista en campos `select`/`boolean` y proteger la fila de encabezados contra edición accidental.
* **RF-17 (Feedback claro):** Al publicar desde Sheets, mostrar un cuadro de alerta en español indicando éxito o el detalle exacto de la celda que impidió publicar.

---

## 5. Requisitos No Funcionales y Estándares de Ingeniería (RNF)

### 5.1 Seguridad por Defecto (Obligatorio)
* **HTTPS estricto** en web pública, `/admin` y webhook de Apps Script.
* **Cero secretos en el cliente:** `GITHUB_TOKEN`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `SHEETS_BRIDGE_URL` y `BRIDGE_SECRET` viven exclusivamente en variables de entorno cifradas de Cloudflare Pages.
* **Principio de mínimo privilegio:** El `GITHUB_TOKEN` debe ser un *Fine-Grained PAT* limitado **únicamente** a `Contents: Read and Write` del repositorio específico del cliente.
* **Cookies seguras:** `HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=86400`.
* **CORS y CSRF:** Prohibido usar `Access-Control-Allow-Origin: *` en `/api/*`. Validar cabecera `Origin` / `Referer` contra el dominio configurado del cliente en todas las peticiones mutables (`POST`).
* **Anti-XSS y Sanitización:** Prohibido usar `innerHTML` con datos de usuario en la web pública y en `/admin` (usar `textContent` y nodos DOM). Sanitizar/recortar cadenas en el servidor y validar que las URLs de imágenes sean rutas locales `/uploads/...` o `https://`.
* **Comparación en tiempo constante** para validar hashes de contraseña y `BRIDGE_SECRET` (evitar ataques de temporización).

### 5.2 Rendimiento y Web Vitals
* Objetivo obligatorio en la web pública: **100/100 en Lighthouse** (Performance, Accessibility, Best Practices, SEO).
* **CLS 0.00:** Toda imagen renderizada debe incluir atributos explícitos `width` y `height` acordes al `aspectRatio` definido en `schema.json`.
* **LCP optimizado:** La imagen de portada principal lleva `fetchpriority="high"` y `decoding="async"`; las imágenes de colecciones debajo del primer pliegue llevan `loading="lazy"`.
* **DOM minimalista:** Sin frameworks pesados ni dependencias infladas en el bundle público.

### 5.3 Diseño UI/UX, Interacción y Accesibilidad
* **Paleta inteligente:** Cero grises neutros puros (`#808080`, `#cccccc`); todos los neutros de `/admin` y la web base se tintan dinámicamente a partir del `brandColor` definido en `schema.json` usando `color-mix()` / variables CSS HSL/OKLCH.
* **Tipografía fluida:** Jerarquía con `clamp()` garantizando legibilidad perfecta en móvil (`360px`+) sin desbordamiento horizontal.
* **Físicas de interacción:** Prohibido usar `linear` o `ease-in-out` genéricos. Todas las transiciones de botones, tarjetas, modales y estados interactivos deben usar `cubic-bezier(0.16, 1, 0.3, 1)`.
* **Estética de tarjetas e imágenes:** Glassmorphism sutil en barras/modales de `/admin`; en la web pública, etalonaje sutil en imágenes que realza el color en hover cuando aplique al diseño.
* **Semántica y A11Y:** HTML5 estricto (`<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<aside>`), `<dialog>` nativo para confirmaciones y formularios modales, atributo nativo `hidden`, contraste mínimo WCAG AA y prohibido colocar `aria-hidden="true"` en contenedores con elementos enfocables.
* **SEO:** Metadatos dinámicos (title, description, Open Graph) y `robots.txt` / `sitemap.xml` listos desde la plantilla base.

### 5.4 Arquitectura de Código ("Anti-Slop")
* **Límite estricto de 300 líneas por archivo:** Ningún archivo `.js`, `.mjs`, `.css` o `.gs` puede superar las 300 líneas; debe dividirse por responsabilidad única (SOLID / DRY).
* **Estándares modernos:** ES Modules nativos, `fetch`, Web Crypto API, CSS moderno (nesting/variables/grid). Sin librerías obsoletas ni código muerto.

---

## 6. Estructura Modular del Repositorio

```text
filiuscore-template/
├── public/
│   ├── schema.json                # Contrato único del proyecto (editable por FiliusTec)
│   ├── data/
│   │   └── content.json           # Datos publicados (autogenerado por la API)
│   ├── uploads/                   # Imágenes WebP comprimidas del cliente
│   ├── index.html                 # Web pública semántica (plantilla demo)
│   ├── robots.txt
│   ├── assets/
│   │   ├── css/
│   │   │   ├── tokens.css         # Variables, neutros tintados, tipografía clamp()
│   │   │   └── site.css           # Estilos web pública
│   │   └── js/
│   │       └── site-render.js     # Render seguro de content.json en web pública
│   └── admin/
│       ├── index.html             # Contenedor semántico del micro-panel
│       ├── admin.css              # UI premium del panel (glassmorphism + spring physics)
│       └── js/
│           ├── app.js             # Orquestador de estado y borrador local
│           ├── api-client.js      # Cliente fetch same-origin + manejo de errores/409
│           ├── form-builder.js    # Generador dinámico de secciones singleton
│           ├── table-builder.js   # Generador de colecciones, filtros y reordenamiento
│           └── image-compress.js  # Conversión y redimensionamiento a WebP en cliente
├── functions/
│   └── api/
│       ├── _lib/
│       │   ├── crypto.js          # PBKDF2, HMAC cookies y comparación tiempo constante
│       │   ├── security.js        # Middleware sesión, validación Origin/CSRF y respuestas
│       │   ├── validator.js       # Validador/sanitizador universal contra schema.json
│       │   ├── github.js          # Cliente GitHub Contents API (lectura, commit, media)
│       │   └── sheets.js          # Cliente servidor-a-servidor hacia Apps Script
│       ├── auth/
│       │   ├── login.js           # POST /api/auth/login
│       │   └── logout.js          # POST /api/auth/logout
│       ├── content.js             # GET /api/content
│       ├── media.js               # POST /api/media
│       ├── publish.js             # POST /api/publish
│       └── sync-sheet.js          # POST /api/sync-sheet
├── scripts/
│   ├── apps-script.gs             # Código listo para pegar en Google Sheets del cliente
│   └── hash-password.mjs          # CLI local (FiliusTec) para generar ADMIN_PASSWORD_HASH
├── .env.example                   # Plantilla de variables para Cloudflare Pages
└── README.md                      # Manual operativo de clonado y entrega
```

---

## 7. Plan de Sprints (MVP Verificable) y Criterios de Aceptación

| Sprint | Objetivo y Entregables | Criterios de Aceptación (Verificación Real) |
| :--- | :--- | :--- |
| **Sprint 1: Núcleo, Contrato y Seguridad** | `schema.json`, `content.json` inicial, `scripts/hash-password.mjs`, `functions/api/_lib/` (`crypto.js`, `security.js`, `validator.js`, `github.js`) y endpoints `/auth/login`, `/auth/logout`, `/content`. | 1. Pruebas unitarias del validador rechazan tipos inválidos, textos que exceden `maxLength`, HTML malicioso y campos requeridos vacíos.<br>2. Login con clave incorrecta devuelve `401`; con clave correcta emite cookie `HttpOnly; Secure; SameSite=Strict`.<br>3. Petición `POST` sin sesión o desde `Origin` ajeno devuelve `401`/`403`. |
| **Sprint 2: Micro-Panel `/admin` + WebP** | Interfaz completa en `public/admin/` (`app.js`, `form-builder.js`, `table-builder.js`, `image-compress.js`) + endpoints `/api/media` y `/api/publish`. | 1. Al cambiar `schema.json` (ej. de Catálogo a Menú o Servicios), `/admin` reconstruye formularios y tablas sin tocar código JS.<br>2. Subir un JPG de 4 MB genera un WebP <200 KB en `public/uploads/` y rechaza archivos que no sean imágenes reales.<br>3. Publicar actualiza `content.json` en GitHub y un conflicto de `baseSha` devuelve `409` con aviso claro. |
| **Sprint 3: Puente Google Sheets** | `scripts/apps-script.gs`, `functions/api/_lib/sheets.js` y endpoint `POST /api/sync-sheet`. | 1. "Inicializar estructura" en Google Sheets crea pestañas, encabezados bloqueados y desplegables leyendo `schema.json`.<br>2. Editar 20 precios en Sheets y pulsar "Publicar" actualiza la web en <30 segundos.<br>3. Dejar un precio con texto (`"gratis"`) aborta la publicación con alerta exacta de fila/columna y mantiene el sitio en vivo intacto.<br>4. Publicar desde `/admin` actualiza las filas en Google Sheets sin duplicados. |
| **Sprint 4: Web Pública Demo, Auditoría y Packaging** | Plantilla pública en `public/index.html`, auditoría Lighthouse, revisión límite <300 líneas por archivo y guía `README.md` de onboarding. | 1. Lighthouse marca 98–100 en Performance, A11Y, Best Practices y SEO con CLS `0.00`.<br>2. Ningún archivo del proyecto supera las 300 líneas.<br>3. Flujo completo probado en móvil (`360px`) y escritorio sin errores en consola. |

---

## 8. Checklist de Entrega al Cliente (Onboarding en ~15 minutos)

1. Crear con el correo del cliente su repositorio privado en **GitHub** a partir de `filiuscore-template`.
2. Personalizar el diseño de la web pública (`public/index.html` + `site.css`) y editar `public/schema.json` con los campos del negocio.
3. Conectar el repositorio a **Cloudflare Pages** en la cuenta del cliente y vincular su dominio.
4. Generar el Fine-Grained PAT en GitHub (solo ese repo, `Contents: Read & Write`) y correr `node scripts/hash-password.mjs` para la clave inicial del cliente.
5. Cargar las 5 variables de entorno en Cloudflare Pages (`ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `GITHUB_TOKEN`, `SHEETS_BRIDGE_URL`, `BRIDGE_SECRET`).
6. Crear el **Google Sheets** en el Drive del cliente, pegar `scripts/apps-script.gs` con el dominio y `BRIDGE_SECRET`, y ejecutar **"Inicializar estructura"**.
7. Probar un cambio desde el celular en `dominio.com/admin` y un cambio desde Google Sheets; entregar video corto de 3 minutos al cliente.