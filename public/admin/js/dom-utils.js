/**
 * Utilidades seguras para manipulación DOM mediante nodos nativos y helpers de esquema.
 */

export function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * Crea un elemento DOM asignando propiedades, atributos y eventos de forma segura.
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;

    if (key === 'className') {
      node.className = value;
    } else if (key === 'textContent') {
      node.textContent = String(value);
    } else if (key === 'dataset' && typeof value === 'object') {
      for (const [dKey, dVal] of Object.entries(value)) {
        node.dataset[dKey] = String(dVal);
      }
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key in node && key !== 'list' && key !== 'type') {
      node[key] = value;
    } else {
      node.setAttribute(key, String(value));
    }
  }

  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }

  return node;
}

export function formatCurrency(amount, project = {}) {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return '';
  const locale = project.locale || 'es-CO';
  const currency = project.currency || 'COP';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0
    }).format(numeric);
  } catch {
    return `${numeric}`;
  }
}

export function formatDateTime(isoString, locale = 'es-CO') {
  if (!isoString) return 'Sin publicar aún';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return 'Fecha no disponible';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(parsed);
}

/**
 * Genera un identificador único legible para campos con autoId: true.
 */
export function generateAutoId(prefix = 'item') {
  const cleanPrefix = String(prefix)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';

  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 6);
  return `${cleanPrefix}-${timePart}-${randPart}`;
}

/**
 * Construye un registro inicial válido para un elemento nuevo de colección.
 */
export function createDefaultItem(section) {
  const item = {};
  const prefix = section.itemLabel || section.id || 'item';

  for (const field of section.fields || []) {
    if (field.autoId) {
      item[field.key] = generateAutoId(prefix);
    } else if (field.type === 'boolean') {
      item[field.key] = typeof field.default === 'boolean' ? field.default : true;
    } else if (field.type === 'number') {
      item[field.key] = typeof field.min === 'number' ? field.min : 0;
    } else if (field.type === 'select') {
      item[field.key] = Array.isArray(field.options) && field.options.length > 0 ? field.options[0] : '';
    } else {
      item[field.key] = '';
    }
  }

  return item;
}
