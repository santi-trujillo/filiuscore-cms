/**
 * FiliusCore CMS — Renderizador seguro para la web pública.
 * Construye todo el DOM únicamente con nodos nativos y textContent (anti-XSS).
 */
import {
  buildWhatsAppUrl,
  filterCatalogItems,
  formatPrice,
  getContrastTextColor,
  isSafeImageUrl,
  parseAspectRatio,
  resolveSchemaInfo
} from './site-helpers.js';

export {
  buildWhatsAppUrl,
  filterCatalogItems,
  formatPrice,
  getContrastTextColor,
  isSafeImageUrl,
  parseAspectRatio
};

function createEl(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clearChildren(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function updateMetaTag(doc, selector, value) {
  if (!value) return;
  const tag = doc.querySelector(selector);
  if (tag) tag.setAttribute('content', value);
}

export function renderCatalogCards(gridEl, items, options = {}) {
  const { project = {}, whatsapp = '', imageAspectRatio = '4/3', doc = document } = options;
  const dims = parseAspectRatio(imageAspectRatio, 800);
  clearChildren(gridEl);

  for (const item of items) {
    const card = createEl(doc, 'article', 'catalog-card');
    const mediaBox = createEl(doc, 'div', 'card__media');
    mediaBox.style.aspectRatio = dims.aspectRatio;

    if (isSafeImageUrl(item.imagen)) {
      const img = createEl(doc, 'img', 'card__img');
      img.src = item.imagen.trim();
      img.alt = item.nombre || 'Producto del catálogo';
      img.width = dims.width;
      img.height = dims.height;
      img.loading = 'lazy';
      img.decoding = 'async';
      mediaBox.appendChild(img);
    } else {
      mediaBox.appendChild(createEl(doc, 'div', 'card__placeholder', item.categoria || item.nombre || 'Disponible'));
    }

    const body = createEl(doc, 'div', 'card__body');
    const meta = createEl(doc, 'div', 'card__meta');
    meta.appendChild(createEl(doc, 'span', 'card__category', item.categoria || 'General'));
    meta.appendChild(createEl(doc, 'span', 'card__price', formatPrice(item.precio, project)));

    const title = createEl(doc, 'h3', 'card__title', item.nombre || 'Ítem disponible');
    const desc = createEl(doc, 'p', 'card__description', item.descripcion || '');

    const cta = createEl(doc, 'a', 'btn btn--ghost card__cta', 'Pedir por WhatsApp');
    cta.href = buildWhatsAppUrl(
      whatsapp,
      `Hola, me interesa "${item.nombre}" (${formatPrice(item.precio, project)}).`
    );
    cta.target = '_blank';
    cta.rel = 'noopener noreferrer';

    body.append(meta, title, desc, cta);
    card.append(mediaBox, body);
    gridEl.appendChild(card);
  }
}

export function showLoadError(doc, message) {
  const heroTitle = doc.getElementById('hero-title');
  const heroDesc = doc.getElementById('hero-description');
  const countEl = doc.getElementById('catalog-count');
  const statusEl = doc.getElementById('catalog-status');

  if (heroTitle) heroTitle.textContent = 'Contenido temporalmente no disponible';
  if (heroDesc) heroDesc.textContent = message;
  if (countEl) countEl.textContent = 'Sin datos disponibles en este momento';
  if (statusEl) {
    statusEl.textContent = message;
    statusEl.className = 'status-message status-message--error';
    statusEl.hidden = false;
  }
}

export function applyPublicContent(schema, content, doc = document) {
  const project = schema?.project || {};
  const info = resolveSchemaInfo(schema);
  const config = content?.sections?.[info.singletonId] || {};
  const rawItems = Array.isArray(content?.sections?.[info.collectionId]) ? content.sections[info.collectionId] : [];
  const availableItems = filterCatalogItems(rawItems);

  if (typeof project.brandColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(project.brandColor)) {
    doc.documentElement.style.setProperty('--brand', project.brandColor);
    doc.documentElement.style.setProperty('--brand-contrast', getContrastTextColor(project.brandColor));
  }

  const businessName = config.nombre || project.name || 'FiliusCore CMS';
  const headline = config.titular || businessName;
  const description = config.descripcion || '';
  const whatsapp = config.whatsapp || '';

  doc.title = `${businessName} — ${headline}`;
  updateMetaTag(doc, 'meta[name="description"]', description);
  updateMetaTag(doc, 'meta[property="og:title"]', `${businessName} — ${headline}`);
  updateMetaTag(doc, 'meta[property="og:description"]', description);
  if (isSafeImageUrl(config.portada)) {
    updateMetaTag(doc, 'meta[property="og:image"]', config.portada.trim());
  }

  const setText = (id, text) => {
    const el = doc.getElementById(id);
    if (el) el.textContent = text;
  };

  setText('header-brand-name', businessName);
  setText('hero-title', headline);
  setText('hero-description', description);
  setText('catalog-title', info.collectionLabel);
  setText('about-title', `Sobre ${businessName}`);
  setText('about-description', description);
  setText('footer-brand', businessName);
  setText('footer-hours', config.horario || '');

  for (const hoursId of ['hero-hours', 'about-hours']) {
    const el = doc.getElementById(hoursId);
    if (el) {
      el.textContent = config.horario ? `Horario: ${config.horario}` : '';
      el.hidden = !config.horario;
    }
  }

  const globalWaUrl = buildWhatsAppUrl(whatsapp, `Hola ${businessName}, quisiera hacer una consulta.`);
  for (const ctaId of ['header-cta-whatsapp', 'hero-cta-whatsapp', 'about-cta-whatsapp']) {
    const el = doc.getElementById(ctaId);
    if (el) el.href = globalWaUrl;
  }

  const heroImg = doc.getElementById('hero-image');
  if (heroImg && isSafeImageUrl(config.portada)) {
    const heroDims = parseAspectRatio(info.heroAspectRatio, 1280);
    heroImg.width = heroDims.width;
    heroImg.height = heroDims.height;
    heroImg.src = config.portada.trim();
    heroImg.alt = `${businessName}: ${headline}`;
    heroImg.hidden = false;
  }

  const categories = ['Todos', ...new Set([...info.categories, ...availableItems.map((i) => i.categoria).filter(Boolean)])];
  let activeCategory = 'Todos';
  let activeQuery = '';

  const filterBar = doc.getElementById('category-filters');
  const searchInput = doc.getElementById('catalog-search');
  const gridEl = doc.getElementById('catalog-grid');
  const countEl = doc.getElementById('catalog-count');
  const statusEl = doc.getElementById('catalog-status');

  const refreshGrid = () => {
    const visible = filterCatalogItems(rawItems, { category: activeCategory, query: activeQuery });
    if (countEl) {
      countEl.textContent = visible.length === 1 ? '1 opción disponible' : `${visible.length} opciones disponibles`;
    }
    if (statusEl) {
      if (visible.length === 0) {
        statusEl.textContent = 'No encontramos productos que coincidan con tu búsqueda actual.';
        statusEl.className = 'status-message';
        statusEl.hidden = false;
      } else {
        statusEl.hidden = true;
      }
    }
    if (gridEl) {
      renderCatalogCards(gridEl, visible, { project, whatsapp, imageAspectRatio: info.cardAspectRatio, doc });
    }
  };

  if (filterBar) {
    clearChildren(filterBar);
    for (const cat of categories) {
      const btn = createEl(doc, 'button', 'filter-chip', cat);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(cat === activeCategory));
      btn.addEventListener('click', () => {
        activeCategory = cat;
        for (const sibling of filterBar.querySelectorAll('.filter-chip')) {
          sibling.setAttribute('aria-pressed', String(sibling.textContent === cat));
        }
        refreshGrid();
      });
      filterBar.appendChild(btn);
    }
  }

  if (searchInput) {
    searchInput.addEventListener('input', (event) => {
      activeQuery = event.target.value || '';
      refreshGrid();
    });
  }

  refreshGrid();
}

export async function initPublicSite() {
  try {
    const [schemaRes, contentRes] = await Promise.all([
      fetch('/schema.json', { cache: 'default' }),
      fetch('/data/content.json', { cache: 'default' })
    ]);
    if (!schemaRes.ok || !contentRes.ok) {
      throw new Error('No pudimos cargar el catálogo actualizado.');
    }
    const [schema, content] = await Promise.all([schemaRes.json(), contentRes.json()]);
    applyPublicContent(schema, content, document);
  } catch {
    showLoadError(document, 'No pudimos cargar la información del catálogo. Por favor recarga la página en unos segundos.');
  }
}

if (typeof document !== 'undefined') {
  initPublicSite();
}
