# FiliusCore CMS — Motor Universal de Contenidos (FiliusTec)

Plantilla web reutilizable y panel de autogestión universal guiado por esquema (`public/schema.json`), diseñada para desplegarse **100% en las cuentas gratuitas del cliente** (GitHub, Cloudflare Pages y Google Sheets), sin costos mensuales de infraestructura ni acceso para alterar el diseño visual.

---

## 1. Arquitectura en resumen

- **Web pública (`public/index.html` + `public/assets/`):** HTML5 semántico, diseño responsivo (`360px`+), neutros tintados desde `brandColor`, tipografía fluida `clamp()` y renderizado seguro desde `public/data/content.json` con pedidos directos a WhatsApp.
- **Micro-panel (`public/admin/`):** Generado 100% desde `public/schema.json`, con borrador local, publicación por lotes, control de conflictos (`409 Conflict`) y conversión automática de imágenes a **WebP** en el navegador.
- **Capa API (`functions/api/`):** Cloudflare Pages Functions en el mismo dominio con autenticación PBKDF2-SHA256, cookies `HttpOnly; Secure; SameSite=Strict`, validación de `Origin` y sanitización estricta contra XSS.
- **Puente Google Sheets (`scripts/apps-script.gs`):** Edición masiva en hoja de cálculo con encabezados bloqueados, desplegables automáticos y publicación en un clic.

---

## 2. Vista previa y pruebas en local

Requiere **Node.js 22+** (sin instalar dependencias externas):

```bash
# 1. Levantar servidor local (web pública + /admin + API en disco)
npm run dev

# 2. Ejecutar suite completa de pruebas automatizadas
npm test

# 3. Verificar sintaxis JS/MJS/GS, JSONs y límite de líneas (<300)
npm run check:syntax
```

Al ejecutar `npm run dev`, el servidor escucha únicamente en `http://127.0.0.1:4173`:
- **Web pública:** `http://127.0.0.1:4173/`
- **Panel administrativo:** `http://127.0.0.1:4173/admin/`
- **Clave demo por defecto:** `FiliusDemo2026` (puedes cambiarla con `DEV_ADMIN_PASSWORD=TuClave npm run dev`).

---

## 3. Variables de entorno (Cloudflare Pages)

Configurar las variables cifradas en **Cloudflare Pages > Settings > Environment variables** (ver referencia en `.env.example`):

| Variable | Propósito |
| :--- | :--- |
| `ADMIN_PASSWORD_HASH` | Hash PBKDF2-SHA256 de la clave del cliente (`node scripts/hash-password.mjs`). |
| `SESSION_SECRET` | Cadena aleatoria mínima de 32 caracteres (`openssl rand -hex 32`). |
| `GITHUB_TOKEN` | *Fine-Grained PAT* limitado solo a `Contents: Read and Write` del repositorio del cliente. |
| `GITHUB_REPO` | Repositorio destino en formato `usuario-o-org/nombre-repo`. |
| `GITHUB_BRANCH` | Rama de publicación (por defecto `main`). |
| `SHEETS_BRIDGE_URL` | URL `/exec` del Web App de Google Apps Script. |
| `BRIDGE_SECRET` | Secreto compartido entre Cloudflare y Google Apps Script (`X-Filius-Secret`). |

---

## 4. Checklist de entrega al cliente (Onboarding en ~15 minutos)

1. **Crear el repositorio del cliente:** En la cuenta de GitHub del cliente, crea un repositorio privado usando este proyecto como base.
2. **Personalizar esquema y dominio SEO:**
   - Ajusta `public/schema.json` con los textos, moneda (`currency`), `brandColor` y campos del negocio.
   - Reemplaza el dominio de ejemplo `https://tudominio.com` por el dominio real del cliente en `public/robots.txt` y `public/sitemap.xml`.
   - Adapta `public/index.html` y `public/assets/css/` si el diseño a medida lo requiere.
3. **Conectar Cloudflare Pages:** En la cuenta de Cloudflare del cliente, conecta el repositorio privado (directorio de salida `public`, sin comando de build) y vincula su dominio con HTTPS estricto.
4. **Generar credenciales de seguridad:**
   - Crea un **Fine-Grained Personal Access Token** en GitHub limitado únicamente a `Contents: Read and Write` de ese repositorio.  
     > **Nota operativa:** Agenda con el cliente la **renovación anual** de este Fine-Grained PAT (junto con la renovación de su dominio) y actualiza `GITHUB_TOKEN` en Cloudflare antes de su vencimiento para que `/admin` y Google Sheets no pierdan permisos de publicación.
   - Ejecuta `node scripts/hash-password.mjs` para generar el `ADMIN_PASSWORD_HASH` de la contraseña inicial del cliente.
5. **Cargar variables en Cloudflare Pages:** Ingresa `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH`, `SHEETS_BRIDGE_URL` y `BRIDGE_SECRET` en producción y vista previa, y realiza un redeploy.
6. **Configurar Google Sheets:**
   - Crea la hoja de cálculo en el Google Drive del cliente y abre **Extensiones > Apps Script**.
   - Pega el contenido de `scripts/apps-script.gs`, configura las propiedades del script `SITE_URL` (`https://dominio-del-cliente.com`) y `BRIDGE_SECRET`, y despliega como **Aplicación web** (acceso: *Cualquier usuario*) para obtener `SHEETS_BRIDGE_URL`.
   - Recarga la hoja y ejecuta **Mi Web (FiliusTec) > Inicializar / Reparar estructura**.
7. **Verificación final y entrega:**
   - Prueba la web pública en móvil (`360px`) y escritorio.
   - Haz un cambio de prueba desde el celular en `https://dominio-del-cliente.com/admin/` (subiendo una foto y publicando) y otro desde Google Sheets.
   - Graba un video corto de 3 minutos mostrando al cliente cómo editar precios y fotos sin tocar el diseño.
