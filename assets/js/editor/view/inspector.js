// Parameter inspector generated from a type's parameter schema (domain-agnostic).
// number/integer fields parse through `numbers.parse` (domain formatter, e.g. SPICE suffixes) when provided;
// enum -> <select>; boolean -> checkbox; string -> text. Apply commits all changed fields in ONE undoable transaction.
import {EditorError, checkParamValue} from '../document.js';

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
 * createInspector(container, {doc, stack, registry, i18n, numbers?, paramActive?, onMessage?})
 * -> {show(componentId), hide(), focus(), destroy(), get componentId}
 */
export function createInspector(container, {doc, stack, registry, i18n, numbers, paramActive, onMessage = () => {}}) {
  const t = (k, p) => i18n.t(k, p);
  const root = h('section', {class: 'eev-inspector', 'aria-label': t('inspector.title'), hidden: true});
  container.append(root);
  let current = null, fields = new Map();

  function render() {
    root.replaceChildren();
    fields = new Map();
    const comp = current && doc.getComponent(current);
    if (!comp) { root.hidden = true; current = null; return; }
    root.hidden = false;
    const d = registry.getType(comp.type);
    const form = h('form', {class: 'eev-inspector-form', novalidate: true});
    form.append(h('h2', {class: 'eev-inspector-title', text: `${comp.id} · ${d.label}`}));
    // Every field is built; visibility follows the CURRENT (unapplied) selector values, so
    // switching e.g. a source mode immediately shows that mode's fields.
    const names = Object.keys(d.params);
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
      const row = h('div', {class: 'eev-field'}, label, input, err);
      form.append(row);
      fields.set(name, {s, input, err, row, original: value, active: true});
      input.addEventListener('input', () => validateOne(name));
      if (s.type === 'enum' || s.type === 'boolean') input.addEventListener('change', updateVisibility);
    }
    const apply = h('button', {type: 'submit', class: 'eev-btn eev-primary', text: t('inspector.apply')});
    const close = h('button', {type: 'button', class: 'eev-btn', text: t('inspector.close')});
    close.addEventListener('click', () => { hide(); onMessage(null); container.dispatchEvent(new CustomEvent('eev-inspector-close', {bubbles: true})); });
    form.append(h('div', {class: 'eev-actions'}, apply, close));
    form.addEventListener('submit', (e) => { e.preventDefault(); applyAll(); });
    root.append(form);
    updateVisibility();
  }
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
  const rawOf = (f) => f.s.type === 'boolean' ? f.input.checked : f.input.value;
  function validateOne(name) {
    const f = fields.get(name), r = parseField(f.s, rawOf(f), numbers);
    f.err.textContent = r.ok ? '' : t(r.key, r.params);
    f.input.setAttribute('aria-invalid', r.ok ? 'false' : 'true');
    return r;
  }
  function applyAll() {
    const comp = doc.getComponent(current);
    if (!comp) return false;
    const changes = [];
    let bad = null;
    for (const [name, f] of fields) {
      if (!f.active) continue;
      const r = validateOne(name);
      if (!r.ok) { bad ??= name; continue; }
      if (r.value !== comp.params[name]) changes.push([name, r.value]);
    }
    if (bad) { fields.get(bad).input.focus(); onMessage(t('inspector.fix'), 'error'); return false; }
    if (!changes.length) { onMessage(t('inspector.nochange')); return true; }
    try {
      stack.transaction(t('inspector.undoLabel', {id: comp.id}), (s) => { for (const [n, v] of changes) s.setParam(comp.id, n, v); });
    } catch (e) {
      if (e instanceof EditorError) { onMessage(e.message, 'error'); return false; }
      throw e;
    }
    render();
    root.querySelector('button[type=submit]')?.focus();
    onMessage(t('inspector.applied', {id: comp.id}));
    return true;
  }
  function show(id) { current = id; render(); }
  function hide() { current = null; render(); }
  function focus() { root.querySelector('input,select')?.focus(); }
  return {show, hide, focus, apply: applyAll, destroy() { root.remove(); }, get componentId() { return current; }, get element() { return root; },
    /** Re-render with fresh values (call on document changes while visible). */
    refresh() { if (current && !root.contains(document.activeElement)) render(); else if (current && !doc.getComponent(current)) hide(); }};
}
export {checkParamValue};
