/**
 * Validador y sanitizador universal guiado por schema.json.
 * Módulo puro sin dependencias de Node (100% compatible con Cloudflare Workers).
 */

const ALLOWED_SECTION_TYPES = new Set(['singleton', 'collection']);
const ALLOWED_FIELD_TYPES = new Set(['text', 'textarea', 'number', 'image', 'boolean', 'select']);
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const HTML_TAG_PATTERN = /<[a-zA-Z!?/]/;
const EVENT_HANDLER_PATTERN = /\bon[a-z]+\s*=/i;
const DANGEROUS_URI_PATTERN = /(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/i;
const SAFE_UPLOAD_PATH_PATTERN = /^\/uploads\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/;

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasUnsafeKeys(obj) {
  return Object.keys(obj).some((key) => RESERVED_KEYS.has(key));
}

export function containsMaliciousHtml(value) {
  return (
    HTML_TAG_PATTERN.test(value) ||
    EVENT_HANDLER_PATTERN.test(value) ||
    DANGEROUS_URI_PATTERN.test(value)
  );
}

function normalizeString(value, allowMultiline) {
  const withoutNulls = allowMultiline
    ? value.replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F\u007F]/g, '')
    : value.replace(/[\u0000-\u001F\u007F]/g, ' ');
  return withoutNulls.trim();
}

export function isSafeImageUrl(value) {
  if (typeof value !== 'string' || !value || containsMaliciousHtml(value)) {
    return false;
  }
  if (value.startsWith('/')) {
    if (value.startsWith('//') || value.includes('..') || value.includes('\\')) {
      return false;
    }
    return SAFE_UPLOAD_PATH_PATTERN.test(value);
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !/\s/.test(value);
  } catch {
    return false;
  }
}

function addError(errors, { path, section, field, index, message }) {
  const err = { path, section, field, message };
  if (index !== undefined) {
    err.index = index;
  }
  errors.push(err);
}

function validateField(rawValue, field, context, errors) {
  const { sectionId, path, index } = context;
  const label = field.label || field.key;

  if (!ALLOWED_FIELD_TYPES.has(field.type)) {
    addError(errors, { path, section: sectionId, field: field.key, index, message: `Tipo de campo no soportado para "${label}".` });
    return undefined;
  }

  const isMissing = rawValue === undefined || rawValue === null;
  if (isMissing) {
    if (field.required) {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" es obligatorio.` });
    }
    return field.type === 'boolean' && typeof field.default === 'boolean' ? field.default : undefined;
  }

  if (field.type === 'number') {
    if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" debe ser un número válido.` });
      return undefined;
    }
    if (typeof field.min === 'number' && rawValue < field.min) {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" debe ser mayor o igual a ${field.min}.` });
      return undefined;
    }
    if (typeof field.max === 'number' && rawValue > field.max) {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" debe ser menor o igual a ${field.max}.` });
      return undefined;
    }
    return rawValue;
  }

  if (field.type === 'boolean') {
    if (typeof rawValue !== 'boolean') {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" debe ser verdadero o falso.` });
      return undefined;
    }
    return rawValue;
  }

  if (typeof rawValue !== 'string') {
    addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" debe ser un texto válido.` });
    return undefined;
  }

  const clean = normalizeString(rawValue, field.type === 'textarea');
  if (clean.length === 0) {
    if (field.required) {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" es obligatorio.` });
    }
    return '';
  }

  if (containsMaliciousHtml(clean)) {
    addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" contiene código HTML o caracteres no permitidos.` });
    return undefined;
  }

  if (typeof field.maxLength === 'number' && clean.length > field.maxLength) {
    addError(errors, { path, section: sectionId, field: field.key, index, message: `El campo "${label}" supera el máximo de ${field.maxLength} caracteres.` });
    return undefined;
  }

  if (typeof field.pattern === 'string') {
    const regex = new RegExp(field.pattern);
    if (!regex.test(clean)) {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `El formato de "${label}" no es válido.` });
      return undefined;
    }
  }

  if (field.type === 'select') {
    if (!Array.isArray(field.options) || !field.options.includes(clean)) {
      addError(errors, { path, section: sectionId, field: field.key, index, message: `La opción seleccionada en "${label}" no es válida.` });
      return undefined;
    }
  }

  if (field.type === 'image' && !isSafeImageUrl(clean)) {
    addError(errors, { path, section: sectionId, field: field.key, index, message: `La ruta de imagen en "${label}" no es segura ni válida.` });
    return undefined;
  }

  return clean;
}

function validateRecord(record, section, index, errors) {
  const basePath = index === undefined ? `sections.${section.id}` : `sections.${section.id}[${index}]`;
  if (!isPlainObject(record) || hasUnsafeKeys(record)) {
    addError(errors, { path: basePath, section: section.id, field: null, index, message: `La estructura de "${section.label || section.id}" no es válida.` });
    return null;
  }

  const allowedKeys = new Set(section.fields.map((f) => f.key));
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      addError(errors, { path: `${basePath}.${key}`, section: section.id, field: key, index, message: `El campo "${key}" no está definido en el esquema.` });
    }
  }

  const sanitized = {};
  for (const field of section.fields) {
    const val = validateField(record[field.key], field, { sectionId: section.id, path: `${basePath}.${field.key}`, index }, errors);
    if (val !== undefined) {
      sanitized[field.key] = val;
    }
  }
  return sanitized;
}

function validateMeta(meta, errors) {
  if (meta === undefined) {
    return { version: 1, updatedAt: new Date().toISOString() };
  }
  if (!isPlainObject(meta) || hasUnsafeKeys(meta)) {
    addError(errors, { path: 'meta', section: 'meta', field: null, message: 'El bloque meta debe ser un objeto válido.' });
    return null;
  }
  const version = meta.version === undefined ? 1 : meta.version;
  if (!Number.isInteger(version) || version < 1) {
    addError(errors, { path: 'meta.version', section: 'meta', field: 'version', message: 'meta.version debe ser un entero positivo.' });
  }
  const updatedAt = meta.updatedAt === undefined ? new Date().toISOString() : meta.updatedAt;
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) {
    addError(errors, { path: 'meta.updatedAt', section: 'meta', field: 'updatedAt', message: 'meta.updatedAt debe ser una fecha ISO-8601 válida.' });
  }
  return { version, updatedAt };
}

/**
 * Valida un payload canónico `{ meta, sections }` contra el objeto `schema`.
 */
export function validateContent(payload, schema) {
  const errors = [];
  if (!schema || !Array.isArray(schema.sections)) {
    throw new Error('El esquema proporcionado no es válido.');
  }

  if (!isPlainObject(payload) || hasUnsafeKeys(payload)) {
    addError(errors, { path: '$', section: null, field: null, message: 'El contenido raíz debe ser un objeto JSON válido.' });
    return { valid: false, data: null, errors };
  }

  for (const key of Object.keys(payload)) {
    if (key !== 'meta' && key !== 'sections') {
      addError(errors, { path: key, section: null, field: key, message: `La propiedad raíz "${key}" no está permitida.` });
    }
  }

  const cleanMeta = validateMeta(payload.meta, errors);
  if (!isPlainObject(payload.sections) || hasUnsafeKeys(payload.sections)) {
    addError(errors, { path: 'sections', section: null, field: null, message: 'La propiedad "sections" es obligatoria y debe ser un objeto.' });
    return { valid: false, data: null, errors };
  }

  const definedSections = new Set(schema.sections.map((s) => s.id));
  for (const secKey of Object.keys(payload.sections)) {
    if (!definedSections.has(secKey)) {
      addError(errors, { path: `sections.${secKey}`, section: secKey, field: null, message: `La sección "${secKey}" no existe en schema.json.` });
    }
  }

  const cleanSections = {};
  for (const section of schema.sections) {
    if (!ALLOWED_SECTION_TYPES.has(section.type)) {
      addError(errors, { path: `sections.${section.id}`, section: section.id, field: null, message: `Tipo de sección "${section.type}" no soportado.` });
      continue;
    }

    const sectionData = payload.sections[section.id];
    if (section.type === 'singleton') {
      cleanSections[section.id] = validateRecord(sectionData, section, undefined, errors);
      continue;
    }

    if (!Array.isArray(sectionData)) {
      addError(errors, { path: `sections.${section.id}`, section: section.id, field: null, message: `La sección "${section.label || section.id}" debe ser una lista de elementos.` });
      continue;
    }

    if (typeof section.maxItems === 'number' && sectionData.length > section.maxItems) {
      addError(errors, { path: `sections.${section.id}`, section: section.id, field: null, message: `La sección "${section.label || section.id}" supera el límite de ${section.maxItems} elementos.` });
      continue;
    }

    const seenIds = new Set();
    cleanSections[section.id] = sectionData.map((item, idx) => {
      const cleanItem = validateRecord(item, section, idx, errors);
      if (cleanItem && typeof cleanItem.id === 'string' && cleanItem.id) {
        if (seenIds.has(cleanItem.id)) {
          addError(errors, { path: `sections.${section.id}[${idx}].id`, section: section.id, field: 'id', index: idx, message: `El ID "${cleanItem.id}" está duplicado.` });
        }
        seenIds.add(cleanItem.id);
      }
      return cleanItem;
    });
  }

  if (errors.length > 0) {
    return { valid: false, data: null, errors };
  }
  return { valid: true, data: { meta: cleanMeta, sections: cleanSections }, errors: [] };
}
