// Parameter inspector generated from a type's parameter schema (domain-agnostic).
// number/integer fields parse through `numbers.parse` (domain formatter, e.g. SPICE suffixes) when provided;
// enum -> <select>; boolean -> checkbox; string -> text. Apply commits all changed fields in ONE undoable transaction.
import {EditorError, checkParamValue, checkLabelName, displayOf, LABEL_POSITIONS} from '../document.js?v=1.1.136';

const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) e.append(c);
  return e;
};

/** Validate raw field text against a schema entry. Returns {ok:true, value} | {ok:false, key, params}. */
export function parseField(schema, raw, numbers) {
  switch (schema.type) {
    case 'number': case 'integer': {
      const text = String(raw).trim();
      if (text === '') return {ok: false, key: 'inspector.required'};
      let v;
      try { v = numbers?.parse ? numbers.parse(text) : Number(text); } catch { return {ok: false, key: 'inspector.invalidNumber'}; }
      if (typeof v !== 'number' || !Number.isFinite(v)) return {ok: false, key: 'inspector.invalidNumber'};
      if (schema.type === 'integer' && !Number.isInteger(v)) return {ok: false, key: 'inspector.notInteger'};
      if (schema.min !== undefined && v < schema.min) return {ok: false, key: 'inspector.belowMin', params: {min: fmt(numbers, schema.min, schema.unit)}};
      if (schema.max !== undefined && v > schema.max) return {ok: false, key: 'inspector.aboveMax', params: {max: fmt(numbers, schema.max, schema.unit)}};
      return {ok: true, value: v};
    }
    case 'boolean': return {ok: true, value: raw === true || raw === 'true'};
    default: return {ok: true, value: String(raw)};
  }
}
function fmt(numbers, v, unit) {
  let s; try { s = numbers?.format ? numbers.format(v) : String(v); } catch { s = String(v); }
  return unit ? `${s} ${unit}` : s;
}

/**
 * createInspector(container, {doc, stack, registry, i18n, numbers?, paramActive?, onMessage?, onRename?})
 * -> {show(componentId), hide(), focus(), destroy(), get componentId, get applying}
 * Fields: Name (the component id, applied with renameComponent; net labels have no id field: their `name` parameter IS the
 * label text and is listed first), the type's parameters and "Show name" / "Show value" (setDisplay). Apply commits everything
 * in ONE undoable transaction. onRename(from, to) is called right before a rename and onRename(null) when it is over, so the
 * host can keep its selection on the renamed component.
 */
export function createInspector(container, {doc, stack, registry, i18n, numbers, paramActive, thumbnail, onMessage = () => {}, onRename = () => {}, onLabelName = () => {}}) {
  const t = (k, p) => i18n.t(k, p);
  const root = h('section', {class: 'eev-inspector', 'aria-label': t('inspector.title'), hidden: true});
  container.append(root);
  let current = null, fields = new Map(), nameField = null, showName = null, showValue = null, posField = null, applying = false, rendered = null;

  const signature = (c) => JSON.stringify([c.id, c.type, c.params, displayOf(c)]);
  function render() {
    root.replaceChildren();
    fields = new Map(); nameField = null; showName = null; showValue = null; posField = null;
    const comp = current && doc.getComponent(current);
    if (!comp) { root.hidden = true; current = null; rendered = null; return; }
    rendered = {id: comp.id, sig: signature(comp), disp: displayOf(comp)};
    root.hidden = false;
    const d = registry.getType(comp.type);
    const form = h('form', {class: 'eev-inspector-form', novalidate: true});
    const typeLabel = t('type.' + comp.type) === 'type.' + comp.type ? d.label : t('type.' + comp.type);
    // A net label's id (LBLn) is internal bookkeeping: it is never shown, the label text is its name.
    // Title bar (the host may turn the inspector into a window: the bar is its drag handle) with a close button.
    const x = h('button', {type: 'button', class: 'eev-inspector-x', 'aria-label': t('inspector.close'), title: t('inspector.close'), text: '×'});
    x.addEventListener('click', () => closeInspector());
    form.append(h('div', {class: 'eev-inspector-head'}, h('h2', {class: 'eev-inspector-title', text: (d.netLabel || d.annotation) ? typeLabel : `${comp.id} · ${typeLabel}`}), x));
    if (!d.netLabel && !d.annotation) {
      const nid = `eev-name-${comp.id}`, errId = nid + '-err';
      const input = h('input', {id: nid, type: 'text', autocomplete: 'off', spellcheck: 'false', value: comp.id, 'aria-describedby': errId});
      input.dataset.field = 'designator';
      const err = h('div', {class: 'eev-field-error', id: errId, role: 'alert'});
      const line = h('div', {class: 'eev-input-line'}, input);
      if (!d.fixedLabel) {   // the checkbox that shows the name sits beside the name
        showName = h('input', {type: 'checkbox', class: 'eev-show-param', checked: displayOf(comp).name, title: t('inspector.showName'), 'aria-label': t('inspector.showName')});
        showName.dataset.field = 'show-name';
        line.append(showName);
      }
      form.append(h('div', {class: 'eev-field'}, h('label', {for: nid, text: t('inspector.name')}), line, err));
      nameField = {input, err};
      input.addEventListener('input', () => { err.textContent = ''; input.setAttribute('aria-invalid', 'false'); });
    }
    if (d.variants) {   // sibling types in one list (e.g. the number of windings of a transformer): choosing one converts the component, keeping its wires where the ports remain
      const vid = `eev-variant-${comp.id}`, sel = h('select', {id: vid});
      for (const o of d.variants.options) sel.append(h('option', {value: o.type, text: o.value, selected: o.type === comp.type}));
      sel.dataset.field = 'variant';
      sel.addEventListener('change', () => {
        try { stack.convertComponentType(comp.id, sel.value); } catch (e) { onMessage(e.message, 'error'); sel.value = comp.type; }
      });
      const vfield = h('div', {class: 'eev-field'}, h('label', {for: vid, text: t('inspector.' + d.variants.param)}), sel);
      if (thumbnail) {   // a miniature of each option: buttons drive the (hidden) list, which stays the one source of truth
        const group = h('div', {class: 'eev-variants', role: 'radiogroup', 'aria-label': t('inspector.' + d.variants.param)});
        for (const o of d.variants.options) {
          const b = h('button', {type: 'button', class: 'eev-variant', role: 'radio', 'aria-checked': String(o.type === comp.type), title: o.value, 'data-variant': o.type});
          try { b.append(thumbnail(o.type)); } catch { /* no miniature: the number alone */ }
          b.append(h('span', {class: 'eev-variant-n', text: o.value}));
          b.addEventListener('click', () => { if (sel.value !== o.type) { sel.value = o.type; sel.dispatchEvent(new Event('change')); } });
          group.append(b);
        }
        const split = d.variants.split;   // the same component as separate ones (transformer -> 2, 3 or 4 coupled inductors)
        if (split) for (const n of split.counts) {
          const b = h('button', {type: 'button', class: 'eev-variant eev-variant-split', role: 'radio', 'aria-checked': 'false', title: t('inspector.splitTitle', {n}), 'data-split': String(n)});
          try { b.append(thumbnail(split.type, n)); } catch { /* text only */ }
          b.append(h('span', {class: 'eev-variant-n', text: t('inspector.splitLabel', {n})}));
          b.addEventListener('click', () => {
            try { stack.splitIntoSeparate(comp.id, n); hide(); onMessage(t('inspector.splitDone', {n})); } catch (e) { onMessage(e.message, 'error'); }
          });
          group.append(b);
        }
        if (split && d.variants.split.type === 'cinductor' && d.ports.length === 4) {   // preset: common-mode choke from two separate windings with a Z
          const b = h('button', {type: 'button', class: 'eev-variant eev-variant-split', role: 'radio', 'aria-checked': 'false', title: t('inspector.chokeTitle'), 'data-split': 'choke'});
          b.append(h('span', {class: 'eev-variant-n', text: t('inspector.chokeLabel')}));
          b.addEventListener('click', () => { try { stack.splitIntoSeparate(comp.id, 2, 'choke'); hide(); onMessage(t('inspector.chokeDone')); } catch (e) { onMessage(e.message, 'error'); } });
          group.append(b);
        }
        sel.hidden = true;
        vfield.append(group);
      }
      form.append(vfield);
    }
    // Every field is built; visibility follows the CURRENT (unapplied) selector values, so
    // switching e.g. a source mode immediately shows that mode's fields.
    const names = Object.keys(d.params);
    // the checkbox that shows the value sits beside the main parameter (the value of R/C/L, the DC level of a source, gm, gain...)
    const primary = d.netLabel || d.annotation || d.fixedLabel ? null : ['value', 'dc', 'gm', 'gain', 'r', 'l1', 'vt', 'w', 'is', 'bv'].find((n) => n in d.params && !['enum', 'boolean'].includes(d.params[n].type)) ?? names.find((n) => !['enum', 'boolean'].includes(d.params[n].type));
    if (!names.length) form.append(h('p', {class: 'eev-inspector-empty', text: t('inspector.noParams')}));
    for (const name of names) {
      const s = d.params[name], id = `eev-p-${comp.id}-${name}`, errId = id + '-err';
      const label = h('label', {for: id, text: t('param.' + name) === 'param.' + name ? name : t('param.' + name)});
      if (s.unit) label.append(h('span', {class: 'eev-unit', text: ` (${s.unit})`}));
      let input;
      const value = comp.params[name];
      if (s.type === 'enum') {
        input = h('select', {id});
        for (const o of s.options) input.append(h('option', {value: o, text: t('opt.' + o) === 'opt.' + o ? o : t('opt.' + o), selected: o === value}));
      } else if (s.type === 'boolean') {
        input = h('input', {id, type: 'checkbox', checked: value === true});
      } else {
        input = h('input', {id, type: 'text', autocomplete: 'off', spellcheck: 'false', inputmode: s.type === 'string' ? 'text' : 'text',
          value: s.type === 'string' ? value : (() => { try { return numbers?.format ? numbers.format(value) : String(value); } catch { return String(value); } })()});
      }
      input.dataset.param = name;
      input.setAttribute('aria-describedby', errId);
      const err = h('div', {class: 'eev-field-error', id: errId, role: 'alert'});
      let row, showParam = null;
      if (s.type === 'boolean') {
        // same layout as "Show name" / "Show value": checkbox first, text after, aligned with the inputs
        row = h('div', {class: 'eev-field eev-check'}, input, label, err);
      } else {
        // PSIM style: a small checkbox beside each parameter shows it next to the symbol
        const line = h('div', {class: 'eev-input-line'}, input);
        if (!d.netLabel && !d.annotation) {
          const isValue = name === primary;
          showParam = h('input', {type: 'checkbox', class: 'eev-show-param', checked: isValue ? displayOf(comp).value : displayOf(comp).params[name] === true, title: t(isValue ? 'inspector.showValue' : 'inspector.showParam'), 'aria-label': t(isValue ? 'inspector.showValue' : 'inspector.showParam') + ': ' + label.textContent});
          showParam.dataset.field = isValue ? 'show-value' : 'show-param-' + name;
          line.append(showParam);
          if (isValue) { showValue = showParam; showParam = null; }
        }
        row = h('div', {class: 'eev-field'}, label, line, err);
      }
      form.append(row);
      fields.set(name, {s, input, err, row, showParam, original: value, active: true, shown: s.type === 'boolean' ? input.checked : input.value});
      input.addEventListener('input', () => { if (validateOne(name).ok) linkFields(name); });
      if (name === d.netLabel?.param) label.textContent = t('inspector.name');
      if (s.type === 'enum' || s.type === 'boolean') input.addEventListener('change', () => { updateVisibility(); linkFields(name); });
    }
    if (!d.netLabel && !d.annotation && !d.fixedLabel) {   // where the name / value / shown parameters go
      const pid = `eev-labelpos-${comp.id}`, sel = h('select', {id: pid});
      for (const o of LABEL_POSITIONS) sel.append(h('option', {value: o, text: t('inspector.pos.' + o), selected: o === displayOf(comp).pos}));
      sel.dataset.field = 'label-pos';
      posField = sel;
      form.append(h('div', {class: 'eev-field'}, h('label', {for: pid, text: t('inspector.labelPos')}), sel));
    }
    const apply = h('button', {type: 'submit', class: 'eev-btn eev-primary', text: t('inspector.apply')});
    const close = h('button', {type: 'button', class: 'eev-btn', text: t('inspector.close')});
    close.addEventListener('click', () => closeInspector());
    form.append(h('div', {class: 'eev-actions'}, apply, close));
    form.addEventListener('submit', (e) => { e.preventDefault(); applyAll(); });
    root.append(form);
    updateVisibility();
  }
  function closeInspector() { hide(); onMessage(null); container.dispatchEvent(new CustomEvent('eev-inspector-close', {bubbles: true})); }
  /** Component as it would be with the selectors' current values (not yet applied). */
  function draftComponent() {
    const comp = doc.getComponent(current);
    const params = {...comp.params};
    for (const [name, f] of fields) if (f.s.type === 'enum' || f.s.type === 'boolean') params[name] = rawOf(f);
    return {...comp, params};
  }
  function updateVisibility() {
    if (!current || !paramActive) return;
    const draft = draftComponent();
    for (const [name, f] of fields) {
      f.active = paramActive(draft, name);
      f.row.hidden = !f.active;
      if (!f.active) { f.err.textContent = ''; f.input.setAttribute('aria-invalid', 'false'); }
    }
  }
  /** Linked parameters of the type (descriptor.derive): the fields that follow the one just edited are filled in right away, before Apply. */
  function linkFields(changed) {
    const comp = current && doc.getComponent(current), d = comp && registry.getType(comp.type);
    if (!d?.derive) return;
    const draft = {...comp.params};
    for (const [name, f] of fields) {
      if (f.s.type === 'enum' || f.s.type === 'boolean') { draft[name] = rawOf(f); continue; }
      if (f.s.type === 'string') continue;
      const r = parseField(f.s, rawOf(f), numbers);
      if (r.ok) draft[name] = r.value;
    }
    const out = d.derive(draft, changed) ?? {};
    const own = fields.get(changed);
    if (out.error) { if (own) fieldError(own, out.error); return; }
    for (const [name, v] of Object.entries(out.set ?? {})) {
      const f = fields.get(name);
      if (!f || name === changed) continue;
      f.input.value = (() => { try { return numbers?.format ? numbers.format(v) : String(v); } catch { return String(v); } })();
      fieldError(f, '');
    }
  }
  const rawOf = (f) => f.s.type === 'boolean' ? f.input.checked : f.input.value;
  function validateOne(name) {
    const f = fields.get(name), r = parseField(f.s, rawOf(f), numbers);
    f.err.textContent = r.ok ? '' : t(r.key, r.params);
    f.input.setAttribute('aria-invalid', r.ok ? 'false' : 'true');
    return r;
  }
  function fieldError(f, text) { f.err.textContent = text; f.input.setAttribute('aria-invalid', text ? 'true' : 'false'); }
  /** Translated, explicit message for a refused rename / name; falls back to the model's own text. */
  function refusal(e, comp, d, name) {
    const key = 'inspector.err.' + e.code;
    const typeLabel = t('type.' + comp.type) === 'type.' + comp.type ? d.label : t('type.' + comp.type);
    const text = t(key, {name: e.details?.name ?? e.details?.id ?? name ?? '', type: typeLabel, existing: e.details?.existing ?? ''});
    return text === key ? e.message : text;
  }
  function applyAll() {
    const comp = doc.getComponent(current);
    if (!comp) return false;
    const d = registry.getType(comp.type);
    const changes = [];
    let bad = null;
    for (const [name, f] of fields) {
      if (!f.active) continue;
      const r = validateOne(name);
      if (r.ok && d.netLabel?.param === name) {
        try { checkLabelName(d, r.value); } catch (e) { if (!(e instanceof EditorError)) throw e; fieldError(f, refusal(e, comp, d, r.value)); bad ??= f; continue; }
      }
      if (!r.ok) { bad ??= f; continue; }
      if (r.value !== comp.params[name]) changes.push([name, r.value]);
    }
    let newId = null;
    if (nameField) {
      const v = nameField.input.value.trim();
      if (!v) { fieldError(nameField, t('inspector.required')); bad ??= nameField; } else { fieldError(nameField, ''); if (v !== comp.id) newId = v; }
    }
    const disp = displayOf(comp), flags = {};
    if (showName && showName.checked !== disp.name) flags.name = showName.checked;
    if (showValue && showValue.checked !== disp.value) flags.value = showValue.checked;
    if (posField && posField.value !== disp.pos) flags.pos = posField.value;
    const shownParams = {};
    for (const [name, f] of fields) if (f.showParam && f.showParam.checked !== (disp.params[name] === true)) shownParams[name] = f.showParam.checked;
    if (Object.keys(shownParams).length) flags.params = shownParams;
    if (bad) { bad.input.focus(); onMessage(t('inspector.fix'), 'error'); return false; }
    if (!changes.length && newId === null && !Object.keys(flags).length) { onMessage(t('inspector.nochange')); return true; }
    const was = comp.id;
    applying = true;
    try {
      stack.transaction(t('inspector.undoLabel', {id: d.netLabel ? (comp.params[d.netLabel.param] ?? was) : was}), (s) => {
        let id = was;
        if (newId !== null) { onRename(was, newId); current = newId; s.renameComponent(was, newId); id = newId; }
        for (const [n, v] of changes) s.setParam(id, n, v);
        if (Object.keys(flags).length) s.setDisplay(id, flags);
      });
    } catch (e) {
      current = was; onRename(null); applying = false;
      if (e instanceof EditorError) {
        const f = e.code === 'invalid-label-name' ? fields.get(d.netLabel?.param) : ['invalid-designator', 'duplicate-id', 'invalid-id'].includes(e.code) ? nameField : null;
        const msg = refusal(e, comp, d, e.code === 'invalid-label-name' ? changes.find(([n]) => n === d.netLabel?.param)?.[1] : newId);
        if (f) { fieldError(f, msg); f.input.focus(); }
        onMessage(msg, 'error');
        return false;
      }
      throw e;
    }
    onRename(null); applying = false;
    if (d.netLabel) { const nm = doc.getComponent(current)?.params[d.netLabel.param]; if (typeof nm === 'string' && nm) onLabelName(nm); }
    render();
    root.querySelector('button[type=submit]')?.focus();
    onMessage(t('inspector.applied', {id: d.netLabel ? (doc.getComponent(current)?.params[d.netLabel.param] ?? current) : current}));
    return true;
  }
  function show(id) { current = id; render(); }
  function hide() { current = null; render(); }
  function focus() { const f = root.querySelector('input[type=text],select'); f?.focus(); f?.select?.(); }
  return {show, hide, focus, apply: applyAll, destroy() { root.remove(); }, get componentId() { return current; }, get applying() { return applying; }, get element() { return root; },
    /**
     * Call on every document change (undo / redo included). When the inspected component changed (id, parameters or display
     * flags) the form is rebuilt with fresh values even if focus is inside it; the focused field (and caret) is restored, and
     * unapplied edits in fields whose underlying value did not change are kept. Changes that do not affect the component
     * leave the form untouched.
     */
    refresh() {
      if (applying || !current) return;
      const comp = doc.getComponent(current);
      if (!comp) { hide(); return; }
      if (rendered && signature(comp) === rendered.sig) return;
      const ae = document.activeElement, inside = root.contains(ae) ? ae : null;
      const focusKey = inside ? (inside.dataset.param ? 'param:' + inside.dataset.param : inside.dataset.field ? 'field:' + inside.dataset.field : null) : null;
      const caret = inside && typeof inside.selectionStart === 'number' ? [inside.selectionStart, inside.selectionEnd] : null;
      const kept = [];   // unapplied edits whose underlying value did not change
      const prev = rendered ?? {id: comp.id, disp: displayOf(comp)};
      for (const [name, f] of fields) {
        const typed = rawOf(f);
        if (f.active && typed !== f.shown && f.original === comp.params[name]) kept.push(['param:' + name, typed]);
      }
      if (nameField && nameField.input.value !== prev.id && comp.id === prev.id) kept.push(['field:designator', nameField.input.value]);
      const nd = displayOf(comp);
      if (showName && showName.checked !== prev.disp.name && nd.name === prev.disp.name) kept.push(['field:show-name', showName.checked]);
      if (showValue && showValue.checked !== prev.disp.value && nd.value === prev.disp.value) kept.push(['field:show-value', showValue.checked]);
      if (posField && posField.value !== prev.disp.pos && nd.pos === prev.disp.pos) kept.push(['field:label-pos', posField.value]);
      render();
      const find = (key) => root.querySelector(key.startsWith('param:') ? `[data-param="${key.slice(6)}"]` : `[data-field="${key.slice(6)}"]`);
      for (const [key, v] of kept) { const el = find(key); if (!el) continue; if (el.type === 'checkbox') el.checked = v === true; else el.value = v; }
      updateVisibility();
      if (focusKey) {
        const el = find(focusKey);
        if (el) { el.focus({preventScroll: true}); if (caret && typeof el.setSelectionRange === 'function' && el.type === 'text') { try { el.setSelectionRange(caret[0], caret[1]); } catch { /* not selectable */ } } }
      }
    }};
}
export {checkParamValue};
