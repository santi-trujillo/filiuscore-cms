import {
  fetchSchema,
  getContent,
  login,
  logout,
  publishContent,
  uploadMedia
} from './api-client.js';
import { clearNode, el, formatDateTime } from './dom-utils.js';
import { renderSingletonSection } from './form-builder.js';
import {
  applyBrandTheme,
  buildPublishFeedback,
  confirmAction,
  countPendingChanges,
  validateEntireDraft
} from './state-helpers.js';
import { renderCollectionSection } from './table-builder.js';

const state = {
  schema: null,
  baseSha: '',
  publishedContent: null,
  draftContent: null,
  activeSectionId: null,
  isPublishing: false,
  objectUrls: new Map()
};

const dom = {
  loginView: document.getElementById('login-view'),
  loginForm: document.getElementById('login-form'),
  loginPassword: document.getElementById('login-password'),
  loginError: document.getElementById('login-error'),
  loginSubmit: document.getElementById('login-submit'),
  loginBrandName: document.getElementById('login-brand-name'),
  adminView: document.getElementById('admin-view'),
  projectTitle: document.getElementById('project-title'),
  lastUpdatedText: document.getElementById('last-updated-text'),
  draftCounter: document.getElementById('draft-counter'),
  btnSyncSheets: document.getElementById('btn-sync-sheets'),
  btnPublish: document.getElementById('btn-publish'),
  btnLogout: document.getElementById('btn-logout'),
  sectionTabs: document.getElementById('section-tabs'),
  statusBanner: document.getElementById('status-banner'),
  sectionsContainer: document.getElementById('sections-container')
};

let bannerTimerId = null;

function hideBanner() {
  if (bannerTimerId !== null) {
    clearTimeout(bannerTimerId);
    bannerTimerId = null;
  }
  dom.statusBanner.hidden = true;
  clearNode(dom.statusBanner);
}

function showBanner(message, variant = 'success') {
  hideBanner();
  dom.statusBanner.className = `status-banner status-banner--${variant}`;
  const textEl = el('span', { className: 'status-banner__text', textContent: message });
  const closeBtn = el('button', {
    type: 'button',
    className: 'status-banner__close',
    ariaLabel: 'Cerrar aviso',
    textContent: '×',
    onClick: hideBanner
  });
  dom.statusBanner.append(textEl, closeBtn);
  dom.statusBanner.hidden = false;

  if (variant !== 'error') {
    bannerTimerId = setTimeout(hideBanner, 4500);
  }
}

function registerPreviewUrl(uploadPath, objectUrl) {
  const previous = state.objectUrls.get(uploadPath);
  if (previous && previous !== objectUrl) {
    URL.revokeObjectURL(previous);
  }
  state.objectUrls.set(uploadPath, objectUrl);
}

function resolvePreviewUrl(uploadPath) {
  if (!uploadPath) return '';
  return state.objectUrls.get(uploadPath) || uploadPath;
}

function updateDraftStatusUI() {
  const count = countPendingChanges(state.publishedContent, state.draftContent, state.schema);
  if (count === 0) {
    dom.draftCounter.textContent = 'Sin cambios pendientes';
    dom.draftCounter.className = 'draft-pill';
    dom.btnPublish.disabled = true;
  } else {
    dom.draftCounter.textContent = count === 1 ? '1 cambio sin publicar' : `${count} cambios sin publicar`;
    dom.draftCounter.className = 'draft-pill draft-pill--dirty';
    dom.btnPublish.disabled = state.isPublishing;
  }
}

function renderWorkspace() {
  if (!state.schema || !state.draftContent) return;

  const sections = state.schema.sections || [];
  if (!state.activeSectionId && sections.length > 0) {
    state.activeSectionId = sections[0].id;
  }

  clearNode(dom.sectionTabs);
  for (const section of sections) {
    const isSelected = section.id === state.activeSectionId;
    dom.sectionTabs.appendChild(
      el('button', {
        type: 'button',
        className: 'tab-btn',
        role: 'tab',
        ariaSelected: String(isSelected),
        textContent: section.label,
        onClick: () => {
          state.activeSectionId = section.id;
          renderWorkspace();
        }
      })
    );
  }

  clearNode(dom.sectionsContainer);
  const activeSection = sections.find((s) => s.id === state.activeSectionId) || sections[0];
  if (!activeSection) return;

  const ctx = {
    project: state.schema.project || {},
    uploadMedia,
    registerPreviewUrl,
    resolvePreviewUrl,
    confirmAction,
    onUpdateField: (sectionId, fieldKey, newValue) => {
      state.draftContent.sections[sectionId][fieldKey] = newValue;
      updateDraftStatusUI();
    },
    onReplaceCollection: (sectionId, nextArray) => {
      state.draftContent.sections[sectionId] = nextArray;
      updateDraftStatusUI();
      renderWorkspace();
    }
  };

  const sectionData = state.draftContent.sections?.[activeSection.id];
  const panel = activeSection.type === 'collection'
    ? renderCollectionSection(activeSection, sectionData, ctx)
    : renderSingletonSection(activeSection, sectionData, ctx);

  dom.sectionsContainer.appendChild(panel);
  updateDraftStatusUI();
}

async function loadWorkspaceContent() {
  const payload = await getContent();
  state.baseSha = payload.sha;
  state.publishedContent = structuredClone(payload.content);
  state.draftContent = structuredClone(payload.content);
  dom.lastUpdatedText.textContent = `Última publicación: ${formatDateTime(payload.updatedAt, state.schema?.project?.locale)}`;
  dom.loginView.hidden = true;
  dom.adminView.hidden = false;
  renderWorkspace();
}

dom.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  dom.loginError.hidden = true;
  dom.loginSubmit.disabled = true;
  dom.loginSubmit.textContent = 'Verificando…';

  try {
    await login(dom.loginPassword.value);
    dom.loginPassword.value = '';
    await loadWorkspaceContent();
  } catch (err) {
    dom.loginError.textContent = err.message || 'No se pudo iniciar sesión.';
    dom.loginError.hidden = false;
  } finally {
    dom.loginSubmit.disabled = false;
    dom.loginSubmit.textContent = 'Entrar al panel';
  }
});

dom.btnLogout.addEventListener('click', async () => {
  await logout().catch(() => null);
  state.baseSha = '';
  state.publishedContent = null;
  state.draftContent = null;
  dom.adminView.hidden = true;
  dom.loginView.hidden = false;
  hideBanner();
});

dom.btnSyncSheets.addEventListener('click', async () => {
  const pending = countPendingChanges(state.publishedContent, state.draftContent, state.schema);
  if (pending > 0) {
    const ok = await confirmAction({
      title: 'Tienes cambios sin publicar',
      message: 'Si traes los últimos cambios desde Google Sheets/repositorio ahora, se descartará tu borrador actual.',
      okLabel: 'Traer cambios'
    });
    if (!ok) return;
  }

  dom.btnSyncSheets.disabled = true;
  try {
    await loadWorkspaceContent();
    showBanner('Contenido sincronizado con la versión publicada más reciente.', 'success');
  } catch (err) {
    showBanner(err.message || 'No se pudo refrescar el contenido.', 'error');
  } finally {
    dom.btnSyncSheets.disabled = false;
  }
});

dom.btnPublish.addEventListener('click', async () => {
  hideBanner();
  const validationError = validateEntireDraft(state.draftContent, state.schema);
  if (validationError) {
    showBanner(validationError, 'error');
    return;
  }

  state.isPublishing = true;
  dom.btnPublish.disabled = true;
  dom.btnPublish.textContent = 'Publicando…';

  try {
    const res = await publishContent(state.baseSha, state.draftContent);
    state.baseSha = res.sha;
    state.publishedContent = structuredClone(res.content);
    state.draftContent = structuredClone(res.content);
    dom.lastUpdatedText.textContent = `Última publicación: ${formatDateTime(res.updatedAt, state.schema?.project?.locale)}`;
    updateDraftStatusUI();
    showBanner(buildPublishFeedback(res), 'success');
  } catch (err) {
    if (err.status === 409) {
      const reloadNow = await confirmAction({
        title: 'Conflicto de edición (409)',
        message: 'Alguien publicó cambios desde Google Sheets u otra ventana mientras editabas. Recarga la versión actual antes de publicar.',
        okLabel: 'Recargar versión actual'
      });
      if (reloadNow) {
        await loadWorkspaceContent();
      }
    } else {
      showBanner(err.message || 'Error al publicar los cambios.', 'error');
    }
  } finally {
    state.isPublishing = false;
    dom.btnPublish.textContent = 'Publicar cambios';
    updateDraftStatusUI();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (countPendingChanges(state.publishedContent, state.draftContent, state.schema) > 0) {
    e.preventDefault();
  }
});

window.addEventListener('pagehide', () => {
  for (const url of state.objectUrls.values()) {
    URL.revokeObjectURL(url);
  }
  state.objectUrls.clear();
});

async function init() {
  try {
    state.schema = await fetchSchema();
    applyBrandTheme(state.schema, dom);
  } catch {
    showBanner('No se pudo cargar la estructura del sitio (schema.json).', 'error');
  }

  try {
    await loadWorkspaceContent();
  } catch (err) {
    if (err.status === 401) {
      dom.loginView.hidden = false;
      dom.adminView.hidden = true;
    } else {
      dom.loginView.hidden = false;
      dom.loginError.textContent = err.message || 'No se pudo conectar con el servidor.';
      dom.loginError.hidden = false;
    }
  }
}

init();
