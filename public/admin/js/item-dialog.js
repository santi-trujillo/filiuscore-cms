import { clearNode } from './dom-utils.js';
import { renderField, validateFieldValue } from './field-renderer.js';

/**
 * Abre el modal nativo <dialog> para crear o editar un elemento de colección.
 */
export function openItemModal({ section, initialItem, isNew, ctx, onSave }) {
  const dialog = document.getElementById('item-dialog');
  const titleEl = document.getElementById('item-dialog-title');
  const fieldsContainer = document.getElementById('item-dialog-fields');
  const errorEl = document.getElementById('item-dialog-error');
  const formEl = document.getElementById('item-dialog-form');
  const closeBtn = document.getElementById('item-dialog-close');
  const cancelBtn = document.getElementById('item-dialog-cancel');

  const workingItem = structuredClone(initialItem);
  const itemLabel = section.itemLabel || 'Elemento';
  titleEl.textContent = isNew ? `Nuevo ${itemLabel}` : `Editar ${itemLabel}`;
  errorEl.hidden = true;
  clearNode(fieldsContainer);

  for (const field of section.fields || []) {
    if (field.autoId) continue;
    const node = renderField(
      field,
      workingItem[field.key],
      {
        ...ctx,
        prefix: `${section.id}-modal`,
        slugHint: () => workingItem.nombre || workingItem.titulo || itemLabel
      },
      (newVal) => {
        workingItem[field.key] = newVal;
      }
    );
    fieldsContainer.appendChild(node);
  }

  const closeModal = () => dialog.close();
  closeBtn.onclick = closeModal;
  cancelBtn.onclick = closeModal;

  formEl.onsubmit = (e) => {
    e.preventDefault();
    for (const field of section.fields || []) {
      const err = validateFieldValue(workingItem[field.key], field);
      if (err) {
        errorEl.textContent = err;
        errorEl.hidden = false;
        return;
      }
    }
    errorEl.hidden = true;
    dialog.close();
    onSave(workingItem);
  };

  dialog.showModal();
}
