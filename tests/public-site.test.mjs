import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateMediaBytes } from '../functions/api/_lib/media-utils.js';
import {
  applyPublicContent,
  buildWhatsAppUrl,
  filterCatalogItems,
  showLoadError
} from '../public/assets/js/site-render.js';
import { createDevServer } from '../scripts/dev-server.mjs';

const PUBLIC_DIR = path.resolve('public');
const MAX_DEMO_WEBP_BYTES = 50 * 1024;

function createMockDom() {
  const byId = new Map();
  const makeNode = (tag, id = '') => {
    const attrs = {};
    const node = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      textContent: '',
      hidden: false,
      style: {},
      children: [],
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      appendChild(child) { this.children.push(child); return child; },
      append(...nodes) { for (const n of nodes) this.appendChild(n); },
      addEventListener() {},
      querySelectorAll(sel) {
        if (sel === '.filter-chip') return this.children.filter((c) => c.className === 'filter-chip');
        return [];
      },
      get firstChild() { return this.children[0] || null; },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
      }
    };
    if (id) byId.set(id, node);
    return node;
  };

  for (const id of [
    'header-brand-name', 'hero-title', 'hero-description', 'hero-hours', 'hero-image',
    'header-cta-whatsapp', 'hero-cta-whatsapp', 'about-cta-whatsapp', 'catalog-title',
    'catalog-count', 'catalog-search', 'category-filters', 'catalog-status', 'catalog-grid',
    'about-title', 'about-description', 'about-hours', 'footer-brand', 'footer-hours'
  ]) {
    makeNode('div', id);
  }

  const metaTags = {
    'meta[name="description"]': makeNode('meta'),
    'meta[property="og:title"]': makeNode('meta'),
    'meta[property="og:description"]': makeNode('meta'),
    'meta[property="og:image"]': makeNode('meta')
  };
  const cssVars = new Map();

  return {
    title: '',
    documentElement: { style: { setProperty: (k, v) => cssVars.set(k, v) } },
    cssVars,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => metaTags[sel] || null,
    createElement: (tag) => makeNode(tag)
  };
}

test('public/assets/js/ no utiliza innerHTML, outerHTML ni insertAdjacentHTML', () => {
  const jsDir = path.join(PUBLIC_DIR, 'assets', 'js');
  const files = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 1, 'Debe existir al menos un JS público');

  for (const file of files) {
    const code = fs.readFileSync(path.join(jsDir, file), 'utf8');
    assert.equal(/\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(code), false, `Prohibido innerHTML en ${file}`);
  }
});

test('todas las imágenes de content.json existen como .webp reales (<50 KB) con magic bytes válidos', () => {
  const content = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'data', 'content.json'), 'utf8'));
  const imagePaths = [
    content.sections.configuracion.portada,
    ...content.sections.catalogo.map((item) => item.imagen).filter(Boolean)
  ];
  assert.equal(imagePaths.length, 4);

  for (const imgPath of imagePaths) {
    assert.ok(imgPath.startsWith('/uploads/') && imgPath.endsWith('.webp'), `Ruta inesperada: ${imgPath}`);
    const fullPath = path.join(PUBLIC_DIR, imgPath.slice(1));
    assert.equal(fs.existsSync(fullPath), true, `Falta archivo de imagen: ${imgPath}`);
    const buf = fs.readFileSync(fullPath);
    assert.ok(buf.length < MAX_DEMO_WEBP_BYTES, `${imgPath} supera 50 KB (${buf.length} bytes)`);
    const validation = validateMediaBytes(new Uint8Array(buf));
    assert.equal(validation.ok, true, `${imgPath} falló validateMediaBytes: ${validation.error}`);
    assert.equal(validation.format, 'webp');
  }
});

test('public/index.html cumple semántica HTML5, SEO, LCP/CLS y sin aria-hidden en enfocables', () => {
  const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  for (const tag of ['<html lang="es">', '<header', '<nav', '<main', '<section', '<footer', 'meta name="description"', 'og:title', 'og:image', 'fetchpriority="high"']) {
    assert.ok(html.includes(tag), `Falta etiqueta o atributo requerido en index.html: ${tag}`);
  }
  assert.match(html, /id="hero-image"[^>]*width="1280"[^>]*height="720"|width="1280"[^>]*height="720"[^>]*id="hero-image"/);
  assert.equal(/aria-hidden="true"[^>]*<(?:a|button|input)|<(?:a|button|input)[^>]*aria-hidden="true"/i.test(html), false);
});

test('CSS público usa tokens tintados, clamp(), spring physics y cero grises puros o ease-in-out', () => {
  const cssDir = path.join(PUBLIC_DIR, 'assets', 'css');
  const cssAll = fs.readdirSync(cssDir).map((f) => fs.readFileSync(path.join(cssDir, f), 'utf8')).join('\n');
  assert.ok(cssAll.includes('color-mix('));
  assert.ok(cssAll.includes('clamp('));
  assert.ok(cssAll.includes('cubic-bezier(0.16, 1, 0.3, 1)'));
  assert.ok(cssAll.includes('prefers-reduced-motion'));
  assert.equal(/\bease-in-out\b|\blinear\b(?![\s\S]*gradient)/.test(cssAll.replace(/linear-gradient/g, '')), false);
  assert.equal(/#(?:808080|cccccc|999999|666666)\b/i.test(cssAll), false);
});

test('robots.txt, sitemap.xml y _headers aplican bloqueo de /admin y políticas de caché/seguridad', () => {
  const robots = fs.readFileSync(path.join(PUBLIC_DIR, 'robots.txt'), 'utf8');
  assert.ok(robots.includes('Disallow: /admin'));
  assert.ok(robots.includes('Sitemap:'));

  const sitemap = fs.readFileSync(path.join(PUBLIC_DIR, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<urlset') && sitemap.includes('<loc>'));

  const headers = fs.readFileSync(path.join(PUBLIC_DIR, '_headers'), 'utf8');
  for (const expected of ['X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', 'Referrer-Policy:', 'Permissions-Policy:', '/uploads/*', 'max-age=31536000, immutable', '/data/content.json', 'must-revalidate', 'noindex, nofollow']) {
    assert.ok(headers.includes(expected), `Falta regla en _headers: ${expected}`);
  }
});

test('site-render filtra disponible: false, construye WhatsApp CTA, renderiza seguro y muestra error limpio', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'schema.json'), 'utf8'));
  const content = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'data', 'content.json'), 'utf8'));
  const cloned = structuredClone(content);
  cloned.sections.catalogo.push({
    id: 'item-oculto',
    nombre: 'Producto Agotado',
    categoria: 'Principal',
    precio: 5000,
    descripcion: 'No debería mostrarse.',
    imagen: '',
    disponible: false
  });

  assert.equal(filterCatalogItems(cloned.sections.catalogo).length, 3);
  assert.equal(filterCatalogItems(cloned.sections.catalogo, { category: 'Principal' }).length, 1);
  assert.equal(filterCatalogItems(cloned.sections.catalogo, { query: 'banano' }).length, 1);
  assert.equal(buildWhatsAppUrl('573001234567', 'Hola').startsWith('https://wa.me/573001234567?text='), true);

  const doc = createMockDom();
  applyPublicContent(schema, cloned, doc);
  assert.equal(doc.cssVars.get('--brand'), '#1E3A5F');
  assert.equal(doc.getElementById('catalog-grid').children.length, 3);
  const firstCardImg = doc.getElementById('catalog-grid').children[0].children[0].children[0];
  assert.equal(firstCardImg.loading, 'lazy');
  assert.equal(firstCardImg.width, 800);
  assert.equal(firstCardImg.height, 600);

  showLoadError(doc, 'Error simulado de carga');
  assert.equal(doc.getElementById('catalog-status').hidden, false);
  assert.equal(doc.getElementById('catalog-status').textContent, 'Error simulado de carga');
});

test('dev-server responde en 127.0.0.1, redirige /admin -> /admin/ y preserva body binario en POST /api/media', async () => {
  const { server, password } = await createDevServer({ password: 'ClaveTestLocal2026' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);

    const adminRedirect = await fetch(`${baseUrl}/admin`, { redirect: 'manual' });
    assert.equal(adminRedirect.status, 302);
    assert.equal(adminRedirect.headers.get('location'), '/admin/');

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ password })
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie');
    assert.ok(setCookie && !/;\s*Secure\b/i.test(setCookie));
    const cookiePair = setCookie.split(';')[0];

    const contentRes = await fetch(`${baseUrl}/api/content`, { headers: { Cookie: cookiePair } });
    assert.equal(contentRes.status, 200);

    const badForm = new FormData();
    badForm.append('file', new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'application/pdf' }), 'falso.pdf');
    const badMediaRes = await fetch(`${baseUrl}/api/media`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookiePair },
      body: badForm
    });
    assert.equal(badMediaRes.status, 415);

    const realWebp = fs.readFileSync(path.join(PUBLIC_DIR, 'uploads', 'torta-banano.webp'));
    const okForm = new FormData();
    okForm.append('file', new Blob([realWebp], { type: 'image/webp' }), 'test-binario.webp');
    okForm.append('slug', 'test-binario');
    const okMediaRes = await fetch(`${baseUrl}/api/media`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookiePair },
      body: okForm
    });
    assert.equal(okMediaRes.status, 201);
    const uploaded = await okMediaRes.json();
    const uploadedDiskPath = path.join(PUBLIC_DIR, uploaded.path.slice(1));
    try {
      assert.equal(Buffer.compare(fs.readFileSync(uploadedDiskPath), realWebp), 0);
    } finally {
      if (fs.existsSync(uploadedDiskPath)) fs.unlinkSync(uploadedDiskPath);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
