import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultItem, generateAutoId } from '../public/admin/js/dom-utils.js';
import { validateFieldValue } from '../public/admin/js/field-renderer.js';
import { validateContent } from '../functions/api/_lib/validator.js';

const alternativeSchema = {
  project: {
    name: 'Estudio Legal Andino',
    brandColor: '#2C4A3E',
    currency: 'COP',
    locale: 'es-CO'
  },
  sections: [
    {
      id: 'despacho',
      label: 'Información del Despacho',
      type: 'singleton',
      fields: [
        { key: 'nombre', label: 'Firma', type: 'text', required: true, maxLength: 80 },
        { key: 'portada', label: 'Portada', type: 'image', required: true }
      ]
    },
    {
      id: 'servicios',
      label: 'Servicios Legales',
      type: 'collection',
      itemLabel: 'Servicio',
      maxItems: 100,
      fields: [
        { key: 'id', label: 'ID', type: 'text', required: true, readonly: true, autoId: true },
        { key: 'nombre', label: 'Servicio', type: 'text', required: true, maxLength: 90 },
        { key: 'area', label: 'Área', type: 'select', required: true, options: ['Civil', 'Laboral'] },
        { key: 'tarifa', label: 'Tarifa base', type: 'number', required: true, min: 0 },
        { key: 'activo', label: 'Activo', type: 'boolean', required: true, default: true }
      ]
    }
  ]
};

test('createDefaultItem genera autoId automáticamente para cualquier esquema alternativo', () => {
  const id1 = generateAutoId('Servicio');
  const id2 = generateAutoId('Servicio');
  assert.match(id1, /^servicio-[a-z0-9]+-[a-z0-9]+$/);
  assert.notEqual(id1, id2);

  const item = createDefaultItem(alternativeSchema.sections[1]);
  assert.match(item.id, /^servicio-/);
  assert.equal(item.area, 'Civil');
  assert.equal(item.tarifa, 0);
  assert.equal(item.activo, true);

  item.nombre = 'Asesoría Contractual';
  const payload = {
    meta: { version: 1, updatedAt: new Date().toISOString() },
    sections: {
      despacho: { nombre: 'Estudio Legal Andino', portada: '/uploads/despacho.webp' },
      servicios: [item]
    }
  };
  assert.equal(validateContent(payload, alternativeSchema).valid, true);
});

test('validateFieldValue aplica validaciones en español para los tipos del esquema', () => {
  const textField = { key: 'nombre', label: 'Servicio', type: 'text', required: true, maxLength: 10 };
  assert.match(validateFieldValue('', textField), /obligatorio/);
  assert.match(validateFieldValue('Nombre demasiado largo', textField), /máximo de 10/);
  assert.match(validateFieldValue('<img src=x onerror=alert(1)>', textField), /no permitido/);
  assert.equal(validateFieldValue('Contrato', textField), null);
});

test('ningún módulo JS de public/admin/ utiliza innerHTML', () => {
  const adminJsDir = path.resolve('public/admin/js');
  const files = fs.readdirSync(adminJsDir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 6);

  for (const file of files) {
    const content = fs.readFileSync(path.join(adminJsDir, file), 'utf8');
    assert.equal(
      content.includes('innerHTML'),
      false,
      `El archivo public/admin/js/${file} no debe usar innerHTML.`
    );
  }
});
