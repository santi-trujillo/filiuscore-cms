import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from '../functions/api/_lib/crypto.js';
import { utf8ToBase64 } from '../functions/api/_lib/github.js';
import { mapTabsToContent } from '../functions/api/_lib/sheet-mapper.js';
import { onRequestPost as loginHandler } from '../functions/api/auth/login.js';
import { onRequestPost as publishHandler } from '../functions/api/publish.js';
import { onRequestPost as syncSheetHandler } from '../functions/api/sync-sheet.js';

const schemaText = fs.readFileSync(path.resolve('public/schema.json'), 'utf8');
const schema = JSON.parse(schemaText);
const initialContent = JSON.parse(fs.readFileSync(path.resolve('public/data/content.json'), 'utf8'));

const BRIDGE_SECRET = 'secreto-puente-sheets-de-prueba-32-chars';
const SESSION_SECRET = 'secreto-super-largo-para-pruebas-sheets-sprint3';

function createValidTabs({ includeBlankRowAndNewItem = false, badPrice = false } = {}) {
  const configRows = [
    ['Campo', 'Valor', 'Clave'],
    ['Nombre comercial', 'Café & Taller Origen', 'nombre'],
    ['Frase principal (Portada)', 'Café fresco cada día', 'titular'],
    ['Quiénes somos', 'Descripción válida de prueba.', 'descripcion'],
    ['WhatsApp (con indicativo, ej. 57300...)', 573001234567, 'whatsapp'], // número sin comillas en Sheets
    ['Horarios de atención', 'Lun-Sáb 8am a 8pm', 'horario'],
    ['Imagen principal', '/uploads/portada-demo.webp', 'portada']
  ];

  const catalogRows = [
    ['ID', 'Nombre', 'Categoría', 'Precio', 'Descripción corta', 'Foto', 'Disponible'],
    ['item-1', 'Espresso Huila', 'Destacados', 8500, 'Notas dulces', '/uploads/espresso.webp', 'Sí']
  ];

  if (includeBlankRowAndNewItem) {
    catalogRows.push(['', '', '', '', '', '', '']); // Fila 3 en blanco
    catalogRows.push([
      '',
      'Torta de Chocolate',
      'Complementos',
      badPrice ? 'gratis' : 11000,
      'Receta artesanal',
      '',
      'No'
    ]); // Fila 4 real sin ID
  }

  return { Configuracion: configRows, Catalogo: catalogRows };
}

function createEnv() {
  return {
    BRIDGE_SECRET,
    SESSION_SECRET,
    GITHUB_TOKEN: 'ghp_test_sheets',
    GITHUB_REPO: 'filiustec/demo-client',
    GITHUB_BRANCH: 'main',
    SHEETS_BRIDGE_URL: 'https://script.google.com/macros/s/demo/exec',
    ASSETS: {
      fetch: async () => new Response(schemaText, { status: 200 })
    }
  };
}

test('POST /api/sync-sheet rechaza secreto ausente o inválido con 401', async () => {
  const env = createEnv();

  const noSecretRes = await syncSheetHandler({
    request: new Request('https://cliente.com/api/sync-sheet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tabs: createValidTabs() })
    }),
    env
  });
  assert.equal(noSecretRes.status, 401);

  const badSecretRes = await syncSheetHandler({
    request: new Request('https://cliente.com/api/sync-sheet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Filius-Secret': 'secreto-incorrecto' },
      body: JSON.stringify({ tabs: createValidTabs() })
    }),
    env
  });
  assert.equal(badSecretRes.status, 401);
});

test('mapTabsToContent soporta filas vacías, booleanos Sí/No, teléfonos numéricos y autoId en fila exacta', () => {
  const tabs = createValidTabs({ includeBlankRowAndNewItem: true });
  const result = mapTabsToContent(tabs, schema);

  assert.equal(result.valid, true);
  assert.equal(result.data.sections.configuracion.whatsapp, '573001234567');
  assert.equal(result.data.sections.catalogo.length, 2);
  assert.equal(result.data.sections.catalogo[0].disponible, true);
  assert.equal(result.data.sections.catalogo[1].disponible, false);

  assert.equal(result.generatedIds.length, 1);
  assert.equal(result.generatedIds[0].sheet, 'Catalogo');
  assert.equal(result.generatedIds[0].row, 4); // Fila 3 estaba en blanco -> la fila real es la 4
  assert.equal(result.generatedIds[0].key, 'id');
  assert.match(result.generatedIds[0].value, /^item-/);
});

test('POST /api/sync-sheet rechaza precio "gratis" con fila/columna exacta y no llama a GitHub', async () => {
  const env = createEnv();
  let githubCalled = false;

  const res = await syncSheetHandler({
    request: new Request('https://cliente.com/api/sync-sheet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Filius-Secret': BRIDGE_SECRET },
      body: JSON.stringify({ tabs: createValidTabs({ includeBlankRowAndNewItem: true, badPrice: true }) })
    }),
    env,
    fetchImpl: async () => {
      githubCalled = true;
      return new Response('{}', { status: 200 });
    }
  });

  assert.equal(res.status, 422);
  assert.equal(githubCalled, false);
  const body = await res.json();
  assert.equal(body.details[0].sheet, 'Catalogo');
  assert.equal(body.details[0].row, 4);
  assert.equal(body.details[0].column, 'Precio');
  assert.ok(body.details[0].location.includes('Fila 4'));
});

test('POST /api/sync-sheet publica en GitHub y devuelve generatedIds exactos', async () => {
  const env = createEnv();
  let committedPayload = null;

  const mockFetch = async (url, options) => {
    if (options.method === 'GET' && url.includes('public/data/content.json')) {
      return new Response(
        JSON.stringify({
          path: 'public/data/content.json',
          sha: 'sha-previo',
          content: utf8ToBase64(JSON.stringify(initialContent))
        }),
        { status: 200 }
      );
    }
    if (options.method === 'PUT' && url.includes('public/data/content.json')) {
      committedPayload = JSON.parse(options.body);
      return new Response(
        JSON.stringify({ content: { path: 'public/data/content.json', sha: 'sha-sheets-ok' } }),
        { status: 200 }
      );
    }
    return new Response('Not found', { status: 404 });
  };

  const res = await syncSheetHandler({
    request: new Request('https://cliente.com/api/sync-sheet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Filius-Secret': BRIDGE_SECRET },
      body: JSON.stringify({ tabs: createValidTabs({ includeBlankRowAndNewItem: true }) })
    }),
    env,
    fetchImpl: mockFetch
  });

  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.sha, 'sha-sheets-ok');
  assert.equal(json.version, 2);
  assert.equal(json.generatedIds.length, 1);
  assert.equal(json.generatedIds[0].row, 4);
  assert.equal(committedPayload.sha, 'sha-previo');
});

test('POST /api/publish replica a Sheets con secret en JSON y no bloquea si Sheets falla', async () => {
  const env = { ...createEnv(), ADMIN_PASSWORD_HASH: await hashPassword('ClavePublish3!') };
  const loginRes = await loginHandler({
    request: new Request('https://cliente.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://cliente.com' },
      body: JSON.stringify({ password: 'ClavePublish3!' })
    }),
    env
  });
  const cookie = loginRes.headers.get('Set-Cookie').split(';')[0];

  let sheetsBody = null;
  const okPublishRes = await publishHandler({
    request: new Request('https://cliente.com/api/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://cliente.com', Cookie: cookie },
      body: JSON.stringify({ baseSha: 'sha-base', content: initialContent })
    }),
    env,
    fetchImpl: async (url, options) => {
      if (url.includes('api.github.com')) {
        return new Response(JSON.stringify({ content: { sha: 'sha-new' } }), { status: 200 });
      }
      if (url === env.SHEETS_BRIDGE_URL) {
        sheetsBody = JSON.parse(options.body);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('Error', { status: 500 });
    }
  });
  assert.equal(okPublishRes.status, 200);
  const okJson = await okPublishRes.json();
  assert.equal(okJson.sheetsSync.ok, true);
  assert.equal(sheetsBody.secret, BRIDGE_SECRET);
  assert.equal(sheetsBody.action, 'syncFromAdmin');

  const warnPublishRes = await publishHandler({
    request: new Request('https://cliente.com/api/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://cliente.com', Cookie: cookie },
      body: JSON.stringify({ baseSha: 'sha-base', content: initialContent })
    }),
    env,
    fetchImpl: async (url) => {
      if (url.includes('api.github.com')) {
        return new Response(JSON.stringify({ content: { sha: 'sha-new-2' } }), { status: 200 });
      }
      throw new Error('Timeout de Google Sheets');
    }
  });
  assert.equal(warnPublishRes.status, 200);
  const warnJson = await warnPublishRes.json();
  assert.equal(warnJson.sha, 'sha-new-2');
  assert.equal(warnJson.sheetsSync.ok, false);
  assert.equal(warnJson.sheetsSync.skipped, false);
  assert.ok(warnJson.sheetsSync.warning.includes('Google Sheets'));
});
