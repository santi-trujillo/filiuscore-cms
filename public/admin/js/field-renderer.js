import { el } from './dom-utils.js';
import { compressImageToWebP } from './image-compress.js';

const HTML_TAG_PATTERN = /<[a-zA-Z!?/]/;
const EVENT_HANDLER_PATTERN = /\bon[a-z]+\s*=/i;

/**
 * Valida un campo individual en cliente con mensajes claros en español.
 */
export function validateFieldValue(rawValue, field) {
  const label = field.label || field.key;

  if (field.type === 'boolean') {
    return typeof rawValue === 'boolean' ? null : `El campo "${label}" debe ser verdadero o falso.`;
  }

  if (field.type === 'number') {
    if (rawValue === '' || rawValue === null || rawValue === undefined) {
      return field.required ? `El campo "${label}" es obligatorio.` : null;
    }
    const num = Number(rawValue);
    if (!Number.isFinite(num)) {
      return `El campo "${label}" debe ser un número válido.`;
    }
    if (typeof field.min === 'number' && num < field.min) {
      return `El campo "${label}" debe ser mayor o igual a ${field.min}.`;
    }
    if (typeof field.max === 'number' && num > field.max) {
      return `El campo "${label}" debe ser menor o igual a ${field.max}.`;
    }
    return null;
  }

  const text = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!text) {
    return field.required ? `El campo "${label}" es obligatorio.` : null;
  }

  if (HTML_TAG_PATTERN.test(text) || EVENT_HANDLER_PATTERN.test(text)) {
    return `El campo "${label}" contiene etiquetas o código no permitido.`;
  }

  if (typeof field.maxLength === 'number' && text.length > field.maxLength) {
    return `El campo "${label}" supera el máximo de ${field.maxLength} caracteres.`;
  }

  if (typeof field.pattern === 'string') {
    const regex = new RegExp(field.pattern);
    if (!regex.test(text)) {
      return `El formato de "${label}" no es válido.`;
    }
  }

  if (field.type === 'select' && (!Array.isArray(field.options) || !field.options.includes(text))) {
    return `Selecciona una opción válida para "${label}".`;
  }

  return null;
}

function renderImageControl(field, currentValue, ctx, onValueChange, setError) {
  let activePath = typeof currentValue === 'string' ? currentValue : '';
  const previewImg = el('img', {
    alt: `Vista previa de ${field.label || field.key}`,
    src: ctx.resolvePreviewUrl(activePath) || ''
  });
  const previewBox = el('div', { className: 'image-preview-box', hidden: !activePath }, [previewImg]);
  const statusHint = el('span', { className: 'field-hint' });

  const fileInput = el('input', {
    type: 'file',
    accept: 'image/webp,image/png,image/jpeg',
    hidden: true,
    onChange: async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;

      setError(null);
      statusHint.textContent = 'Optimizando y subiendo foto…';
      uploadBtn.disabled = true;

      try {
        const compressed = await compressImageToWebP(file);
        const objectUrl = URL.createObjectURL(compressed.blob);
        const slugBase = ctx.slugHint ? ctx.slugHint() : field.key;
        const uploaded = await ctx.uploadMedia(compressed.blob, slugBase);

        ctx.registerPreviewUrl(uploaded.path, objectUrl);
        activePath = uploaded.path;
        previewImg.src = objectUrl;
        previewBox.hidden = false;
        clearBtn.hidden = Boolean(field.required);
        statusHint.textContent = `Foto lista (${Math.round(compressed.sizeBytes / 1024)} KB WebP).`;
        onValueChange(uploaded.path);
      } catch (err) {
        statusHint.textContent = '';
        setError(err.message || 'No se pudo subir la imagen.');
      } finally {
        uploadBtn.disabled = false;
      }
    }
  });

  const uploadBtn = el('button', {
    type: 'button',
    className: 'btn btn--ghost btn--sm',
    textContent: activePath ? 'Cambiar foto' : 'Subir foto',
    onClick: () => fileInput.click()
  });

  const clearBtn = el('button', {
    type: 'button',
    className: 'btn btn--danger btn--sm',
    textContent: 'Quitar',
    hidden: Boolean(field.required) || !activePath,
    onClick: () => {
      activePath = '';
      previewImg.removeAttribute('src');
      previewBox.hidden = true;
      clearBtn.hidden = true;
      statusHint.textContent = '';
      onValueChange('');
      setError(validateFieldValue('', field));
    }
  });

  return el('div', { className: 'image-field' }, [
    previewBox,
    el('div', { className: 'image-controls' }, [fileInput, uploadBtn, clearBtn, statusHint])
  ]);
}

/**
 * Crea el nodo de campo para cualquiera de los 6 tipos del contrato schema.json.
 */
export function renderField(field, value, ctx, onChange) {
  const inputId = `field-${ctx.prefix || 'f'}-${field.key}`;
  const errorEl = el('p', { className: 'form-feedback form-feedback--error', hidden: true });

  const setError = (msg) => {
    if (msg) {
      errorEl.textContent = msg;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
  };

  const labelText = field.required ? `${field.label} *` : field.label;
  const labelEl = el('label', { className: 'field-label', htmlFor: inputId, textContent: labelText });

  let control;
  if (field.type === 'boolean') {
    const checkbox = el('input', {
      id: inputId,
      type: 'checkbox',
      checked: Boolean(value),
      disabled: Boolean(field.readonly),
      onChange: (e) => {
        const nextVal = Boolean(e.target.checked);
        setError(validateFieldValue(nextVal, field));
        onChange(nextVal);
      }
    });
    control = el('label', { className: 'switch-row' }, [
      checkbox,
      el('span', { textContent: value ? 'Sí, activo' : 'No, oculto' })
    ]);
    checkbox.addEventListener('change', () => {
      control.lastChild.textContent = checkbox.checked ? 'Sí, activo' : 'No, oculto';
    });
  } else if (field.type === 'select') {
    const options = (field.options || []).map((opt) =>
      el('option', { value: opt, textContent: opt, selected: opt === value })
    );
    control = el('select', {
      id: inputId,
      className: 'field-select',
      disabled: Boolean(field.readonly),
      onChange: (e) => {
        setError(validateFieldValue(e.target.value, field));
        onChange(e.target.value);
      }
    }, options);
  } else if (field.type === 'textarea') {
    control = el('textarea', {
      id: inputId,
      className: 'field-textarea',
      value: value ?? '',
      readOnly: Boolean(field.readonly),
      maxLength: field.maxLength || 2000,
      onInput: (e) => {
        setError(validateFieldValue(e.target.value, field));
        onChange(e.target.value);
      }
    });
  } else if (field.type === 'number') {
    control = el('input', {
      id: inputId,
      type: 'number',
      className: 'field-input',
      value: value ?? '',
      min: field.min ?? undefined,
      max: field.max ?? undefined,
      readOnly: Boolean(field.readonly),
      onInput: (e) => {
        const raw = e.target.value;
        const parsed = raw === '' ? '' : Number(raw);
        setError(validateFieldValue(parsed, field));
        if (raw !== '' && Number.isFinite(parsed)) {
          onChange(parsed);
        }
      }
    });
  } else if (field.type === 'image') {
    control = renderImageControl(field, value, ctx, onChange, setError);
  } else {
    control = el('input', {
      id: inputId,
      type: 'text',
      className: 'field-input',
      value: value ?? '',
      readOnly: Boolean(field.readonly),
      maxLength: field.maxLength || 500,
      onInput: (e) => {
        setError(validateFieldValue(e.target.value, field));
        onChange(e.target.value);
      }
    });
  }

  return el('div', { className: 'field-group' }, [labelEl, control, errorEl]);
}
