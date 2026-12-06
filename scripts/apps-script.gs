/**
 * FiliusCore CMS — Puente Google Sheets (Google Apps Script V8)
 * Pega este archivo en Extensiones > Apps Script y configura SITE_URL y BRIDGE_SECRET.
 */

var DEFAULT_SITE_URL = 'https://tudominio.com';
var DEFAULT_BRIDGE_SECRET = 'REEMPLAZAR_CON_BRIDGE_SECRET';

function getConfig_() {
  var props = PropertiesService.getScriptProperties();
  var siteUrl = (props.getProperty('SITE_URL') || DEFAULT_SITE_URL).replace(/\/+$/, '');
  var secret = props.getProperty('BRIDGE_SECRET') || DEFAULT_BRIDGE_SECRET;
  return { siteUrl: siteUrl, secret: secret };
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Mi Web (FiliusTec)')
    .addItem('Publicar cambios en la web', 'publishToWeb')
    .addItem('Inicializar / Reparar estructura', 'initializeStructure')
    .addToUi();
}

function isPlainTextType_(type) {
  return type === 'text' || type === 'textarea' || type === 'image';
}

function timingSafeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var maxLen = Math.max(a.length, b.length);
  var diff = a.length ^ b.length;
  for (var i = 0; i < maxLen; i++) {
    var ca = i < a.length ? a.charCodeAt(i) : 0;
    var cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function fetchSchema_(cfg) {
  var res = UrlFetchApp.fetch(cfg.siteUrl + '/schema.json', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error('No se pudo leer ' + cfg.siteUrl + '/schema.json (HTTP ' + res.getResponseCode() + ').');
  }
  return JSON.parse(res.getContentText());
}

function buildFieldValidation_(field) {
  if (field.type === 'select' && Array.isArray(field.options) && field.options.length > 0) {
    return SpreadsheetApp.newDataValidation().requireValueInList(field.options, true).setAllowInvalid(false).build();
  }
  if (field.type === 'boolean') {
    return SpreadsheetApp.newDataValidation().requireValueInList(['Sí', 'No'], true).setAllowInvalid(false).build();
  }
  return null;
}

function protectHeader_(range) {
  var p = range.protect().setDescription('Encabezado protegido FiliusCore CMS');
  p.setWarningOnly(true);
}

function ensureSingletonSheet_(ss, section) {
  var name = section.sheetName || section.id;
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  var existing = {};
  var prevRows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues() : [];
  prevRows.forEach(function (r) {
    if (r[2]) existing[String(r[2]).trim()] = r[1];
    else if (r[0]) existing[String(r[0]).trim()] = r[1];
  });

  sheet.getRange(1, 1, 1, 3).setValues([['Campo', 'Valor', 'Clave']]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  protectHeader_(sheet.getRange(1, 1, 1, 3));

  var fields = section.fields || [];
  fields.forEach(function (field, idx) {
    var row = idx + 2;
    var valCell = sheet.getRange(row, 2);
    if (isPlainTextType_(field.type)) valCell.setNumberFormat('@');
    else if (field.type === 'number') valCell.setNumberFormat('#,##0');

    var rule = buildFieldValidation_(field);
    valCell.setDataValidation(rule);

    var val = existing.hasOwnProperty(field.key) ? existing[field.key] : (existing.hasOwnProperty(field.label) ? existing[field.label] : '');
    if (field.type === 'boolean' && typeof val === 'boolean') val = val ? 'Sí' : 'No';
    sheet.getRange(row, 1, 1, 3).setValues([[field.label, val, field.key]]);
  });
  sheet.autoResizeColumns(1, 3);
}

function ensureCollectionSheet_(ss, section) {
  var name = section.sheetName || section.id;
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  var fields = section.fields || [];
  var headers = fields.map(function (f) { return f.label; });
  var maxRows = Math.min(section.maxItems || 300, 500);

  if (sheet.getLastRow() > 1 && sheet.getLastColumn() > 0) {
    var oldData = sheet.getDataRange().getValues();
    var oldHeaders = oldData[0] || [];
    var mappedRows = oldData.slice(1).map(function (r) {
      return fields.map(function (f) {
        var idx = oldHeaders.indexOf(f.label);
        if (idx === -1) idx = oldHeaders.indexOf(f.key);
        return idx >= 0 ? r[idx] : '';
      });
    });
    if (mappedRows.length > 0) {
      sheet.getRange(2, 1, mappedRows.length, fields.length).setValues(mappedRows);
    }
  }

  sheet.getRange(1, 1, 1, fields.length).setValues([headers]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  protectHeader_(sheet.getRange(1, 1, 1, fields.length));

  fields.forEach(function (field, cIdx) {
    var colRange = sheet.getRange(2, cIdx + 1, maxRows, 1);
    if (isPlainTextType_(field.type)) colRange.setNumberFormat('@');
    else if (field.type === 'number') colRange.setNumberFormat('#,##0');
    colRange.setDataValidation(buildFieldValidation_(field));
  });
  sheet.autoResizeColumns(1, fields.length);
}

function initializeStructure() {
  var ui = SpreadsheetApp.getUi();
  try {
    var cfg = getConfig_();
    var schema = fetchSchema_(cfg);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    (schema.sections || []).forEach(function (sec) {
      if (sec.type === 'collection') ensureCollectionSheet_(ss, sec);
      else ensureSingletonSheet_(ss, sec);
    });
    ui.alert('Estructura lista', 'Las pestañas, encabezados y validaciones se configuraron correctamente.', ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Error al inicializar', err.message, ui.ButtonSet.OK);
  }
}

function publishToWeb() {
  var ui = SpreadsheetApp.getUi();
  try {
    var cfg = getConfig_();
    var schema = fetchSchema_(cfg);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var tabs = {};

    (schema.sections || []).forEach(function (sec) {
      var name = sec.sheetName || sec.id;
      var sheet = ss.getSheetByName(name);
      if (sheet && sheet.getLastRow() > 0) {
        tabs[name] = sheet.getDataRange().getValues();
      }
    });

    var res = UrlFetchApp.fetch(cfg.siteUrl + '/api/sync-sheet', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-Filius-Secret': cfg.secret },
      payload: JSON.stringify({ tabs: tabs }),
      muteHttpExceptions: true
    });

    var code = res.getResponseCode();
    var json = {};
    try { json = JSON.parse(res.getContentText()); } catch (e) { json = {}; }

    if (code >= 400 || !json.ok) {
      var detailLines = Array.isArray(json.details)
        ? json.details.map(function (d) { return '• ' + d.location + ': ' + d.message; }).join('\n')
        : '';
      var errorMsg = (json.error || 'Error HTTP ' + code) + (detailLines ? '\n\n' + detailLines : '');
      ui.alert('No se pudo publicar', errorMsg, ui.ButtonSet.OK);
      return;
    }

    (json.generatedIds || []).forEach(function (gen) {
      var targetSheet = ss.getSheetByName(gen.sheet);
      if (!targetSheet) return;
      var sec = (schema.sections || []).filter(function (s) { return (s.sheetName || s.id) === gen.sheet; })[0];
      if (!sec) return;
      var colIdx = (sec.fields || []).map(function (f) { return f.key; }).indexOf(gen.key);
      if (colIdx >= 0) {
        var cell = targetSheet.getRange(gen.row, colIdx + 1);
        cell.setNumberFormat('@');
        cell.setValue(gen.value);
      }
    });

    ui.alert('¡Cambios publicados!', 'Tu página web se actualizará en 20 a 30 segundos.', ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Error de conexión', err.message, ui.ButtonSet.OK);
  }
}

function writeSectionsFromAdmin_(ss, schema, content) {
  var sectionsData = (content && content.sections) || {};
  (schema.sections || []).forEach(function (sec) {
    var name = sec.sheetName || sec.id;
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    var fields = sec.fields || [];

    if (sec.type === 'singleton') {
      ensureSingletonSheet_(ss, sec);
      var record = sectionsData[sec.id] || {};
      var rows = fields.map(function (f) {
        var val = record[f.key];
        if (f.type === 'boolean') val = val ? 'Sí' : 'No';
        return [f.label, val === undefined || val === null ? '' : val, f.key];
      });
      fields.forEach(function (f, idx) {
        if (isPlainTextType_(f.type)) sheet.getRange(idx + 2, 2).setNumberFormat('@');
      });
      if (rows.length > 0) sheet.getRange(2, 1, rows.length, 3).setValues(rows);
      return;
    }

    ensureCollectionSheet_(ss, sec);
    var list = Array.isArray(sectionsData[sec.id]) ? sectionsData[sec.id] : [];
    var prevLast = sheet.getLastRow();
    if (list.length > 0) {
      fields.forEach(function (f, cIdx) {
        if (isPlainTextType_(f.type)) sheet.getRange(2, cIdx + 1, list.length, 1).setNumberFormat('@');
      });
      var matrix = list.map(function (item) {
        return fields.map(function (f) {
          var v = item[f.key];
          if (f.type === 'boolean') return v ? 'Sí' : 'No';
          return v === undefined || v === null ? '' : v;
        });
      });
      sheet.getRange(2, 1, matrix.length, fields.length).setValues(matrix);
    }
    var newLast = list.length + 1;
    if (prevLast > newLast) {
      sheet.getRange(newLast + 1, 1, prevLast - newLast, fields.length).clearContent();
    }
  });
}

function doPost(e) {
  var cfg = getConfig_();
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'JSON inválido' })).setMimeType(ContentService.MimeType.JSON);
  }

  if (!timingSafeEquals_(body.secret || '', cfg.secret)) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'No autorizado' })).setMimeType(ContentService.MimeType.JSON);
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(8000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var schema = body.schema || fetchSchema_(cfg);
    writeSectionsFromAdmin_(ss, schema, body.content);
    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}
