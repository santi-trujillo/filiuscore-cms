import { validateContent } from './validator.js';

function normalizeHeader(value) {
  return String(value ?? '').trim().toLowerCase();
}

function isRowEmpty(row) {
  return !Array.isArray(row) || row.every((cell) => cell === '' || cell === null || cell === undefined);
}

function parseBooleanCell(raw) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw !== 'string') return raw;
  const norm = raw.trim().toLowerCase();
  if (norm === 'true' || norm === 'sí' || norm === 'si') return true;
  if (norm === 'false' || norm === 'no') return false;
  return raw;
}

function parseCellValue(raw, field) {
  const isEmpty = raw === '' || raw === null || raw === undefined;
  if (isEmpty) return undefined;

  if (field.type === 'boolean') {
    return parseBooleanCell(raw);
  }
  if (field.type === 'number') {
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string') {
      const cleaned = raw.trim().replace(/,/g, '');
      if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
        return Number(cleaned);
      }
    }
    return raw;
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw).trim();
  }
  return typeof raw === 'string' ? raw : String(raw);
}

function generateUniqueId(prefix, usedIds, seq) {
  const cleanPrefix = String(prefix || 'item')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';

  let candidate;
  do {
    const rand = Math.random().toString(36).slice(2, 5);
    candidate = `${cleanPrefix}-${Date.now().toString(36)}-${seq}${rand}`;
  } while (usedIds.has(candidate));

  usedIds.add(candidate);
  return candidate;
}

function mapSingletonTab(section, rows, rowLocations) {
  const fieldsByKey = new Map();
  const fieldsByLabel = new Map();
  for (const field of section.fields || []) {
    fieldsByKey.set(normalizeHeader(field.key), field);
    fieldsByLabel.set(normalizeHeader(field.label), field);
  }

  const record = {};
  const rowMap = new Map();
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (isRowEmpty(row)) continue;

    const colKey = normalizeHeader(row[2]);
    const colLabel = normalizeHeader(row[0]);
    const field = fieldsByKey.get(colKey) || fieldsByLabel.get(colLabel) || fieldsByKey.get(colLabel);
    if (!field) continue;

    const val = parseCellValue(row[1], field);
    if (val !== undefined) {
      record[field.key] = val;
    }
    rowMap.set(field.key, r + 1);
  }

  rowLocations.set(section.id, { type: 'singleton', sheetName: section.sheetName || section.id, rowMap });
  return record;
}

function mapCollectionTab(section, rows, rowLocations, generatedIds) {
  const sheetName = section.sheetName || section.id;
  const headerRow = Array.isArray(rows[0]) ? rows[0] : [];
  const colToField = new Map();
  for (let c = 0; c < headerRow.length; c += 1) {
    const norm = normalizeHeader(headerRow[c]);
    const field = (section.fields || []).find(
      (f) => normalizeHeader(f.key) === norm || normalizeHeader(f.label) === norm
    );
    if (field) colToField.set(c, field);
  }

  const autoIdFields = (section.fields || []).filter((f) => f.autoId);
  const usedIds = new Set();
  const pendingAutoIds = [];
  const items = [];
  const rowNums = [];

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (isRowEmpty(row)) continue;

    const realRow = r + 1;
    const item = {};
    for (const [colIdx, field] of colToField.entries()) {
      const val = parseCellValue(row[colIdx], field);
      if (val !== undefined) {
        item[field.key] = val;
      }
    }

    for (const idField of autoIdFields) {
      if (typeof item[idField.key] === 'string' && item[idField.key].trim()) {
        usedIds.add(item[idField.key].trim());
      } else {
        pendingAutoIds.push({ item, realRow, fieldKey: idField.key });
      }
    }

    items.push(item);
    rowNums.push(realRow);
  }

  let seq = 1;
  for (const pending of pendingAutoIds) {
    const generated = generateUniqueId(section.itemLabel || section.id, usedIds, seq);
    seq += 1;
    pending.item[pending.fieldKey] = generated;
    generatedIds.push({ sheet: sheetName, row: pending.realRow, key: pending.fieldKey, value: generated });
  }

  rowLocations.set(section.id, { type: 'collection', sheetName, rowNums });
  return items;
}

function formatSheetErrors(errors, schema, rowLocations) {
  const sectionsById = new Map((schema.sections || []).map((s) => [s.id, s]));

  return errors.map((err) => {
    const section = sectionsById.get(err.section);
    const locInfo = rowLocations.get(err.section);
    const sheetName = locInfo?.sheetName || section?.sheetName || err.section || 'Hoja';
    const field = section?.fields?.find((f) => f.key === err.field);
    const colLabel = field?.label || err.field || 'Valor';

    let rowNum = 2;
    if (locInfo?.type === 'singleton') {
      rowNum = locInfo.rowMap.get(err.field) || 2;
    } else if (locInfo?.type === 'collection' && typeof err.index === 'number') {
      rowNum = locInfo.rowNums[err.index] || (err.index + 2);
    }

    return {
      sheet: sheetName,
      row: rowNum,
      column: locInfo?.type === 'singleton' ? 'Valor' : colLabel,
      field: colLabel,
      location: `Pestaña "${sheetName}", Fila ${rowNum}, Columna "${locInfo?.type === 'singleton' ? `${colLabel} (Valor)` : colLabel}"`,
      message: err.message
    };
  });
}

/**
 * Convierte pestañas crudas de Google Sheets a JSON canónico y valida contra schema.json.
 */
export function mapTabsToContent(tabs, schema) {
  if (!tabs || typeof tabs !== 'object' || Array.isArray(tabs)) {
    return {
      valid: false,
      data: null,
      generatedIds: [],
      errors: [{ sheet: 'General', row: 1, column: 'General', location: 'General', message: 'No se recibieron pestañas válidas desde Google Sheets.' }]
    };
  }

  const sections = {};
  const rowLocations = new Map();
  const generatedIds = [];
  const missingErrors = [];

  for (const section of schema.sections || []) {
    const sheetName = section.sheetName || section.id;
    const rows = tabs[sheetName] ?? tabs[section.id];
    if (!Array.isArray(rows) || rows.length === 0) {
      missingErrors.push({
        sheet: sheetName,
        row: 1,
        column: 'Encabezado',
        location: `Pestaña "${sheetName}", Fila 1`,
        message: `Falta la pestaña "${sheetName}" o está vacía. Ejecuta "Inicializar / Reparar estructura".`
      });
      continue;
    }

    sections[section.id] = section.type === 'collection'
      ? mapCollectionTab(section, rows, rowLocations, generatedIds)
      : mapSingletonTab(section, rows, rowLocations);
  }

  if (missingErrors.length > 0) {
    return { valid: false, data: null, generatedIds: [], errors: missingErrors };
  }

  const candidate = {
    meta: { version: 1, updatedAt: new Date().toISOString() },
    sections
  };

  const validation = validateContent(candidate, schema);
  if (!validation.valid) {
    return {
      valid: false,
      data: null,
      generatedIds: [],
      errors: formatSheetErrors(validation.errors, schema, rowLocations)
    };
  }

  return { valid: true, data: validation.data, generatedIds, errors: [] };
}
