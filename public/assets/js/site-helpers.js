/**
 * Helpers puros para validación de rutas, formato, filtrado y enlaces de WhatsApp.
 */

const DEFAULT_HERO_DIMS = { width: 1280, height: 720, aspectRatio: '16 / 9' };
const DEFAULT_CARD_DIMS = { width: 800, height: 600, aspectRatio: '4 / 3' };

export function isSafeImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const trimmed = value.trim();
  if (trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..') && !trimmed.includes('\\') && !/\s/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && !/\s/.test(trimmed);
  } catch {
    return false;
  }
}

export function parseAspectRatio(ratioStr, baseWidth = 800) {
  const match = typeof ratioStr === 'string' && ratioStr.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!match) {
    return baseWidth === 1280 ? DEFAULT_HERO_DIMS : DEFAULT_CARD_DIMS;
  }
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return baseWidth === 1280 ? DEFAULT_HERO_DIMS : DEFAULT_CARD_DIMS;
  }
  return {
    width: baseWidth,
    height: Math.round((baseWidth * h) / w),
    aspectRatio: `${w} / ${h}`
  };
}

export function getContrastTextColor(hexColor) {
  if (typeof hexColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hexColor)) {
    return '#ffffff';
  }
  const r = Number.parseInt(hexColor.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hexColor.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hexColor.slice(5, 7), 16) / 255;
  const toLinear = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.36 ? '#0b111a' : '#ffffff';
}

export function formatPrice(amount, project = {}) {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return '';
  try {
    return new Intl.NumberFormat(project.locale || 'es-CO', {
      style: 'currency',
      currency: project.currency || 'COP',
      maximumFractionDigits: 0
    }).format(numeric);
  } catch {
    return `$${numeric}`;
  }
}

export function buildWhatsAppUrl(rawPhone, message) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return '#catalogo';
  }
  const text = typeof message === 'string' && message.trim()
    ? message.trim()
    : 'Hola, quisiera más información.';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function filterCatalogItems(items, { category = 'Todos', query = '' } = {}) {
  if (!Array.isArray(items)) return [];
  const normalizedQuery = String(query || '').trim().toLowerCase();

  return items.filter((item) => {
    if (!item || item.disponible === false) return false;
    if (category && category !== 'Todos' && item.categoria !== category) return false;
    if (!normalizedQuery) return true;

    const haystack = [item.nombre, item.descripcion, item.categoria]
      .filter((v) => typeof v === 'string')
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function resolveSchemaInfo(schema) {
  const sections = Array.isArray(schema?.sections) ? schema.sections : [];
  const singleton = sections.find((s) => s.type === 'singleton') || sections[0];
  const collection = sections.find((s) => s.type === 'collection') || sections[1];
  const portadaField = singleton?.fields?.find((f) => f.key === 'portada');
  const imgField = collection?.fields?.find((f) => f.key === 'imagen');
  const catField = collection?.fields?.find((f) => f.key === 'categoria');

  return {
    singletonId: singleton?.id || 'configuracion',
    collectionId: collection?.id || 'catalogo',
    collectionLabel: collection?.label || 'Catálogo',
    heroAspectRatio: portadaField?.aspectRatio || '16/9',
    cardAspectRatio: imgField?.aspectRatio || '4/3',
    categories: Array.isArray(catField?.options) ? catField.options : []
  };
}
