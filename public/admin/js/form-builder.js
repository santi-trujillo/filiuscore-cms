import { el } from './dom-utils.js';
import { renderField } from './field-renderer.js';

/**
 * Construye dinámicamente una sección de tipo singleton desde schema.json.
 */
export function renderSingletonSection(section, sectionData, ctx) {
  const record = sectionData && typeof sectionData === 'object' ? sectionData : {};

  const fieldsGrid = el('div', { className: 'fields-grid' });
  for (const field of section.fields || []) {
    const fieldNode = renderField(
      field,
      record[field.key],
      {
        ...ctx,
        prefix: section.id,
        slugHint: () => record.nombre || record.titular || field.key
      },
      (newValue) => {
        ctx.onUpdateField(section.id, field.key, newValue);
      }
    );
    fieldsGrid.appendChild(fieldNode);
  }

  return el('section', { className: 'section-panel', ariaLabel: section.label }, [
    el('header', { className: 'section-panel__header' }, [
      el('h2', { className: 'section-panel__title', textContent: section.label })
    ]),
    fieldsGrid
  ]);
}
