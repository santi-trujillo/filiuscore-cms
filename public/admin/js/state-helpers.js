import { validateFieldValue } from './field-renderer.js';

/**
 * Aplica el color principal del proyecto (brandColor) al tema CSS de /admin.
 */
export function applyBrandTheme(schema, dom) {
  const brandColor = schema?.project?.brandColor;
  if (typeof brandColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(brandColor)) {
    document.documentElement.style.setProperty('--brand', brandColor);
  }
  const projectName = schema?.project?.name || 'FiliusCore CMS';
  dom.loginBrandName.textContent = projectName;
  dom.projectTitle.textContent = projectName;
  document.title = `Panel — ${projectName}`;
}

/**
 * Abre el modal nativo <dialog id="confirm-dialog"> y devuelve una promesa booleana.
 */
export function confirmAction({ title, message, okLabel = 'Confirmar' }) {
  const dialog = document.getElementById('confirm-dialog');
  const titleEl = document.getElementById('confirm-dialog-title');
  const msgEl = document.getElementById('confirm-dialog-message');
  const cancelBtn = document.getElementById('confirm-dialog-cancel');
  const okBtn = document.getElementById('confirm-dialog-ok');

  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = okLabel;

  return new Promise((resolve) => {
    const cleanup = (answer) => {
      dialog.close();
      cancelBtn.onclick = null;
      okBtn.onclick = null;
      dialog.oncancel = null;
      resolve(answer);
    };
    cancelBtn.onclick = () => cleanup(false);
    okBtn.onclick = () => cleanup(true);
    dialog.oncancel = (e) => {
      e.preventDefault();
      cleanup(false);
    };
    dialog.showModal();
  });
}

/**
 * Calcula cuántos campos o ítems cambiaron entre la versión publicada y el borrador.
 */
export function countPendingChanges(publishedContent, draftContent, schema) {
  if (!publishedContent || !draftContent || !schema) return 0;
  let changes = 0;

  for (const section of schema.sections || []) {
    const pubSec = publishedContent.sections?.[section.id];
    const draftSec = draftContent.sections?.[section.id];

    if (section.type === 'singleton') {
      for (const field of section.fields || []) {
        if (JSON.stringify(pubSec?.[field.key]) !== JSON.stringify(draftSec?.[field.key])) {
          changes += 1;
        }
      }
      continue;
    }

    const pubArr = Array.isArray(pubSec) ? pubSec : [];
    const draftArr = Array.isArray(draftSec) ? draftSec : [];
    if (JSON.stringify(pubArr) !== JSON.stringify(draftArr)) {
      const maxLen = Math.max(pubArr.length, draftArr.length);
      let itemDiffs = 0;
      for (let i = 0; i < maxLen; i += 1) {
        if (JSON.stringify(pubArr[i]) !== JSON.stringify(draftArr[i])) {
          itemDiffs += 1;
        }
      }
      changes += Math.max(1, itemDiffs);
    }
  }
  return changes;
}

/**
 * Valida todo el borrador antes de enviarlo al servidor.
 */
export function validateEntireDraft(draftContent, schema) {
  for (const section of schema.sections || []) {
    const secVal = draftContent.sections?.[section.id];
    if (section.type === 'singleton') {
      for (const field of section.fields || []) {
        const err = validateFieldValue(secVal?.[field.key], field);
        if (err) return `${section.label}: ${err}`;
      }
    } else if (Array.isArray(secVal)) {
      for (let idx = 0; idx < secVal.length; idx += 1) {
        for (const field of section.fields || []) {
          const err = validateFieldValue(secVal[idx]?.[field.key], field);
          if (err) return `${section.label} (#${idx + 1}): ${err}`;
        }
      }
    }
  }
  return null;
}

/**
 * Construye el mensaje final tras publicar considerando el estado de Google Sheets.
 */
export function buildPublishFeedback(res) {
  const base = 'Cambios publicados. La web pública se actualizará en unos 20–30 segundos.';
  if (res?.sheetsSync?.warning && !res.sheetsSync.skipped) {
    return `${base} Aviso de Sheets: ${res.sheetsSync.warning}`;
  }
  return base;
}
