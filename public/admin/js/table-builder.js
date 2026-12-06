import { clearNode, createDefaultItem, el, formatCurrency } from './dom-utils.js';
import { openItemModal } from './item-dialog.js';

function detectDisplayFields(section) {
  const fields = section.fields || [];
  const titleField = fields.find((f) => f.key === 'nombre' || f.key === 'titulo')
    || fields.find((f) => f.type === 'text' && !f.autoId)
    || fields[0];
  const selectField = fields.find((f) => f.type === 'select');
  const priceField = fields.find((f) => f.type === 'number');
  const imageField = fields.find((f) => f.type === 'image');
  const boolField = fields.find((f) => f.type === 'boolean');
  return { titleField, selectField, priceField, imageField, boolField };
}

/**
 * Construye dinámicamente una sección de tipo collection (búsqueda, filtro, orden, CRUD).
 */
export function renderCollectionSection(section, itemsList, ctx) {
  const items = Array.isArray(itemsList) ? itemsList : [];
  const { titleField, selectField, priceField, imageField, boolField } = detectDisplayFields(section);
  const itemLabel = section.itemLabel || 'Elemento';

  let searchQuery = '';
  let categoryFilter = '';

  const listContainer = el('div', { className: 'collection-list' });
  const searchInput = el('input', {
    type: 'search',
    className: 'field-input',
    placeholder: `Buscar ${itemLabel.toLowerCase()}…`,
    ariaLabel: `Buscar en ${section.label}`,
    onInput: (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      paintRows();
    }
  });

  const toolbarChildren = [searchInput];
  if (selectField && Array.isArray(selectField.options)) {
    const filterSelect = el('select', {
      className: 'field-select',
      ariaLabel: `Filtrar por ${selectField.label}`,
      onChange: (e) => {
        categoryFilter = e.target.value;
        paintRows();
      }
    }, [
      el('option', { value: '', textContent: `Todas (${selectField.label})` }),
      ...selectField.options.map((opt) => el('option', { value: opt, textContent: opt }))
    ]);
    toolbarChildren.push(filterSelect);
  }

  const addBtn = el('button', {
    type: 'button',
    className: 'btn btn--primary',
    textContent: `+ Añadir ${itemLabel}`,
    disabled: typeof section.maxItems === 'number' && items.length >= section.maxItems,
    onClick: () => {
      const freshItem = createDefaultItem(section);
      openItemModal({
        section,
        initialItem: freshItem,
        isNew: true,
        ctx,
        onSave: (created) => {
          ctx.onReplaceCollection(section.id, [...items, created]);
        }
      });
    }
  });

  function paintRows() {
    clearNode(listContainer);
    const filtered = items
      .map((item, realIndex) => ({ item, realIndex }))
      .filter(({ item }) => {
        if (categoryFilter && selectField && item[selectField.key] !== categoryFilter) {
          return false;
        }
        if (!searchQuery) return true;
        return (section.fields || []).some((f) => {
          if (f.type !== 'text' && f.type !== 'textarea' && f.type !== 'select') return false;
          return String(item[f.key] || '').toLowerCase().includes(searchQuery);
        });
      });

    if (filtered.length === 0) {
      listContainer.appendChild(
        el('p', { className: 'field-hint', textContent: 'No hay elementos para mostrar con este filtro.' })
      );
      return;
    }

    for (const { item, realIndex } of filtered) {
      const thumbPath = imageField ? item[imageField.key] : '';
      const thumbNode = thumbPath
        ? el('img', {
            className: 'collection-card__thumb',
            src: ctx.resolvePreviewUrl(thumbPath),
            alt: String(titleField ? item[titleField.key] || '' : ''),
            width: 64,
            height: 64
          })
        : el('div', { className: 'collection-card__thumb', ariaHidden: 'true' });

      const metaParts = [];
      if (selectField && item[selectField.key]) metaParts.push(item[selectField.key]);
      if (priceField && typeof item[priceField.key] === 'number') {
        metaParts.push(formatCurrency(item[priceField.key], ctx.project));
      }
      if (boolField) {
        metaParts.push(item[boolField.key] ? 'Visible' : 'Oculto');
      }

      const actions = [];
      if (boolField) {
        actions.push(
          el('button', {
            type: 'button',
            className: 'btn btn--ghost btn--sm',
            textContent: item[boolField.key] ? 'Ocultar' : 'Activar',
            onClick: () => {
              const next = items.map((row, idx) =>
                idx === realIndex ? { ...row, [boolField.key]: !row[boolField.key] } : row
              );
              ctx.onReplaceCollection(section.id, next);
            }
          })
        );
      }

      actions.push(
        el('button', {
          type: 'button',
          className: 'btn-icon',
          ariaLabel: 'Subir elemento',
          textContent: '↑',
          disabled: realIndex === 0,
          onClick: () => {
            const next = [...items];
            [next[realIndex - 1], next[realIndex]] = [next[realIndex], next[realIndex - 1]];
            ctx.onReplaceCollection(section.id, next);
          }
        }),
        el('button', {
          type: 'button',
          className: 'btn-icon',
          ariaLabel: 'Bajar elemento',
          textContent: '↓',
          disabled: realIndex === items.length - 1,
          onClick: () => {
            const next = [...items];
            [next[realIndex + 1], next[realIndex]] = [next[realIndex], next[realIndex + 1]];
            ctx.onReplaceCollection(section.id, next);
          }
        }),
        el('button', {
          type: 'button',
          className: 'btn btn--ghost btn--sm',
          textContent: 'Editar',
          onClick: () => {
            openItemModal({
              section,
              initialItem: item,
              isNew: false,
              ctx,
              onSave: (updated) => {
                const next = items.map((row, idx) => (idx === realIndex ? updated : row));
                ctx.onReplaceCollection(section.id, next);
              }
            });
          }
        }),
        el('button', {
          type: 'button',
          className: 'btn btn--danger btn--sm',
          textContent: 'Eliminar',
          onClick: async () => {
            const name = titleField ? item[titleField.key] || itemLabel : itemLabel;
            const confirmed = await ctx.confirmAction({
              title: `Eliminar ${itemLabel}`,
              message: `¿Seguro que deseas quitar "${name}" del borrador? Este cambio aplicará en la web al publicar.`,
              okLabel: 'Eliminar'
            });
            if (!confirmed) return;
            const next = items.filter((_, idx) => idx !== realIndex);
            ctx.onReplaceCollection(section.id, next);
          }
        })
      );

      listContainer.appendChild(
        el('article', { className: 'collection-card' }, [
          thumbNode,
          el('div', { className: 'collection-card__info' }, [
            el('h3', {
              className: 'collection-card__title',
              textContent: titleField ? String(item[titleField.key] || 'Sin nombre') : itemLabel
            }),
            el('p', { className: 'collection-card__meta', textContent: metaParts.join(' · ') })
          ]),
          el('div', { className: 'collection-card__actions' }, actions)
        ])
      );
    }
  }

  paintRows();

  return el('section', { className: 'section-panel', ariaLabel: section.label }, [
    el('header', { className: 'section-panel__header' }, [
      el('h2', { className: 'section-panel__title', textContent: `${section.label} (${items.length})` }),
      addBtn
    ]),
    el('div', { className: 'collection-toolbar' }, toolbarChildren),
    listContainer
  ]);
}
