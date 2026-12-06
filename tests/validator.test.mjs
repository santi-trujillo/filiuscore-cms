import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateContent } from '../functions/api/_lib/validator.js';

const schema = JSON.parse(
  fs.readFileSync(path.resolve('public/schema.json'), 'utf8')
);
const initialContent = JSON.parse(
  fs.readFileSync(path.resolve('public/data/content.json'), 'utf8')
);

function cloneValidContent() {
  return structuredClone(initialContent);
}

test('validateContent acepta el content.json inicial frente a schema.json', () => {
  const result = validateContent(cloneValidContent(), schema);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.data.sections.configuracion.nombre, initialContent.sections.configuracion.nombre);
});

test('validateContent rechaza tipos inválidos (number/boolean/text)', () => {
  const payload = cloneValidContent();
  payload.sections.catalogo[0].precio = '8500';
  payload.sections.catalogo[0].disponible = 'si';
  payload.sections.configuracion.nombre = 12345;

  const result = validateContent(payload, schema);
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 3);
});

test('validateContent rechaza campos requeridos vacíos o ausentes y permite 0/false', () => {
  const payload = cloneValidContent();
  payload.sections.configuracion.nombre = '   ';
  delete payload.sections.configuracion.titular;
  payload.sections.catalogo[0].precio = 0;
  payload.sections.catalogo[0].disponible = false;

  const result = validateContent(payload, schema);
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 2);
  assert.ok(result.errors.some((e) => e.field === 'nombre'));
  assert.ok(result.errors.some((e) => e.field === 'titular'));
});

test('validateContent rechaza textos que exceden maxLength y patrones inválidos', () => {
  const payload = cloneValidContent();
  payload.sections.configuracion.nombre = 'A'.repeat(81);
  payload.sections.configuracion.whatsapp = '300-abc';

  const result = validateContent(payload, schema);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.field === 'nombre' && e.message.includes('80')));
  assert.ok(result.errors.some((e) => e.field === 'whatsapp'));
});

test('validateContent rechaza HTML malicioso y vectores XSS, permitiendo texto seguro con <', () => {
  const payloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'Texto normal onclick=alert(1)',
    'javascript:alert(1)',
    'data:text/html,<svg onload=alert(1)>'
  ];

  for (const xss of payloads) {
    const payload = cloneValidContent();
    payload.sections.configuracion.titular = xss;
    const result = validateContent(payload, schema);
    assert.equal(result.valid, false, `Debió rechazar vector XSS: ${xss}`);
  }

  const safePayload = cloneValidContent();
  safePayload.sections.configuracion.titular = 'Café < 100% artesanal y > frescura';
  const safeResult = validateContent(safePayload, schema);
  assert.equal(safeResult.valid, true);
});

test('validateContent rechaza URLs de imagen inseguras y acepta /uploads/ o https://', () => {
  const badImages = [
    'http://inseguro.com/foto.webp',
    '/uploads/../secreto.webp',
    '//evil.com/foto.webp',
    'javascript:alert(1)'
  ];

  for (const img of badImages) {
    const payload = cloneValidContent();
    payload.sections.configuracion.portada = img;
    const result = validateContent(payload, schema);
    assert.equal(result.valid, false, `Debió rechazar imagen insegura: ${img}`);
  }

  const okPayload = cloneValidContent();
  okPayload.sections.configuracion.portada = 'https://cdn.ejemplo.com/portada.webp';
  assert.equal(validateContent(okPayload, schema).valid, true);
});

test('validateContent rechaza opciones select inválidas, precios negativos, IDs duplicados y maxItems', () => {
  const payload = cloneValidContent();
  payload.sections.catalogo[0].categoria = 'Inventada';
  payload.sections.catalogo[0].precio = -100;
  payload.sections.catalogo[1].id = payload.sections.catalogo[0].id;

  const result = validateContent(payload, schema);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.field === 'categoria'));
  assert.ok(result.errors.some((e) => e.field === 'precio'));
  assert.ok(result.errors.some((e) => e.field === 'id' && e.message.includes('duplicado')));

  const overLimit = cloneValidContent();
  const baseItem = overLimit.sections.catalogo[0];
  overLimit.sections.catalogo = Array.from({ length: 301 }, (_, idx) => ({
    ...baseItem,
    id: `item-${idx + 1}`
  }));
  const limitResult = validateContent(overLimit, schema);
  assert.equal(limitResult.valid, false);
  assert.ok(limitResult.errors[0].message.includes('300'));
});

test('validateContent rechaza claves desconocidas o __proto__ en JSON', () => {
  const raw = JSON.parse('{"meta":{"version":1},"sections":{"configuracion":{"nombre":"Ok","titular":"Ok","descripcion":"Ok","whatsapp":"573001234567","portada":"/uploads/a.webp","__proto__":{"polluted":true}},"catalogo":[]}}');
  const result = validateContent(raw, schema);
  assert.equal(result.valid, false);
});
