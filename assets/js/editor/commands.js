// Command stack of the generic visual editor (experimental, no app consumer yet). Pure logic, no DOM.
// Every mutation goes through a command: a pure reducer (state) -> {state, result}. History keeps
// immutable before/after snapshots (structurally shared), so undo restores the exact previous state.
import {EditorError, ROTATIONS, checkComponentId, checkConnection, checkParamValue, checkPoint, nextId,
  normalizeEndpoint, resolveParams, WIRE_PREFIX, JUNCTION_PREFIX} from './document.js';

export const DEFAULT_LIMIT = 500;
const fail = (code, message, details) => { throw new EditorError(code, message, details); };
const isInt = Number.isSafeInteger;

function idList(state, ids, what = 'componente') {
  const list = Array.isArray(ids) ? ids : [ids];
  if (!list.length) fail('empty-selection', 'Seleção vazia.');
  const set = new Set();
  for (const id of list) {
    if (!state.components.some((c) => c.id === id)) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
    set.add(id);
  }
  return set;
}
const mapComponents = (state, set, fn) => ({...state, components: state.components.map((c) => set.has(c.id) ? fn(c) : c)});

/**
 * Create a command stack bound to a document.
 * Commands throw EditorError (state and history unchanged) on invalid input; use `doc.checkConnection`
 * for a non-throwing pre-check of wires. Options: {limit=500, onListenerError} (listener exceptions are isolated and reported there).
 */
export function createCommandStack(doc, {limit = DEFAULT_LIMIT, onListenerError = (e) => console.error(e)} = {}) {
  if (!Number.isInteger(limit) || limit < 1) fail('invalid-limit', 'limit deve ser inteiro >= 1.');
  const registry = doc.registry;
  let undoStack = [], redoStack = [];       // entries: {label, before, after, key}
  let tx = null;                            // {depth, label, before}
  let lastKey = null;                       // coalescing key of the top undo entry (null = closed)
  const listeners = new Set();

  function emit(type, label, prev) {
    const event = Object.freeze({type, label, state: doc.state, previous: prev, inTransaction: tx !== null});
    for (const fn of [...listeners]) { try { fn(event); } catch (e) { onListenerError(e); } }
  }
  function push(entry) {
    undoStack.push(entry);
    if (undoStack.length > limit) undoStack.splice(0, undoStack.length - limit);
  }
  /** Apply reducer; record history unless inside a transaction; no-op results leave no entry. */
  function run(label, reducer, key = null) {
    const before = doc.state;
    const {state, result} = reducer(before);
    if (state === before) return result;
    doc.replaceState(state, {validate: false});
    if (tx) { lastKey = null; emit('do', label, before); return result; }
    const top = undoStack[undoStack.length - 1];
    redoStack = [];
    if (key !== null && key === lastKey && top && top.key === key) top.after = state;
    else { push({label, before, after: state, key}); lastKey = key; }
    if (key === null) lastKey = null;
    emit('do', label, before);
    return result;
  }

  const stack = {
    get doc() { return doc; },
    get state() { return doc.state; },
    get canUndo() { return tx === null && undoStack.length > 0; },
    get canRedo() { return tx === null && redoStack.length > 0; },
    get undoLabel() { return undoStack.length ? undoStack[undoStack.length - 1].label : null; },
    get redoLabel() { return redoStack.length ? redoStack[redoStack.length - 1].label : null; },
    get undoDepth() { return undoStack.length; },
    get redoDepth() { return redoStack.length; },
    get limit() { return limit; },
    get inTransaction() { return tx !== null; },

    /** Subscribe to change events {type:'do'|'undo'|'redo'|'rollback'|'clear', label, state, previous, inTransaction}. Returns unsubscribe. */
    subscribe(fn) {
      if (typeof fn !== 'function') fail('invalid-listener', 'Listener deve ser função.');
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    unsubscribe(fn) { return listeners.delete(fn); },
    /** Close the coalescing run: the next move starts a new history entry. */
    breakCoalescing() { lastKey = null; },

    undo() {
      if (tx) fail('transaction-open', 'undo indisponível dentro de transação.');
      const e = undoStack.pop();
      if (!e) return false;
      const prev = doc.state;
      redoStack.push(e); lastKey = null;
      doc.replaceState(e.before, {validate: false});
      emit('undo', e.label, prev);
      return true;
    },
    redo() {
      if (tx) fail('transaction-open', 'redo indisponível dentro de transação.');
      const e = redoStack.pop();
      if (!e) return false;
      const prev = doc.state;
      undoStack.push(e); lastKey = null;
      doc.replaceState(e.after, {validate: false});
      emit('redo', e.label, prev);
      return true;
    },
    clearHistory() { undoStack = []; redoStack = []; lastKey = null; emit('clear', 'clear', doc.state); },

    /** Group commands into one history entry. Nested begin/commit pairs join the outermost one. */
    begin(label = 'transação') {
      if (tx) { tx.depth++; return; }
      tx = {depth: 1, label, before: doc.state}; lastKey = null;
    },
    commit() {
      if (!tx) fail('no-transaction', 'commit sem begin.');
      if (--tx.depth > 0) return;
      const {label, before} = tx, after = doc.state;
      tx = null;
      if (after !== before) { redoStack = []; push({label, before, after, key: null}); }
      lastKey = null;
    },
    /** Discard everything done since the outermost begin and restore the state (no history entry). */
    rollback() {
      if (!tx) fail('no-transaction', 'rollback sem begin.');
      const {before} = tx, prev = doc.state;
      tx = null; lastKey = null;
      if (prev !== before) { doc.replaceState(before, {validate: false}); emit('rollback', 'rollback', prev); }
    },
    /** begin; fn(stack); commit — rolls back and rethrows if fn throws. */
    transaction(label, fn) {
      stack.begin(label);
      try { const r = fn(stack); stack.commit(); return r; }
      catch (e) { stack.rollback(); throw e; }
    },

    // ----- commands -----
    /** addComponent({type, position, rotation?, mirror?, params?, id?}) -> id. Missing params get schema defaults. */
    addComponent({type, position = {x: 0, y: 0}, rotation = 0, mirror = false, params = {}, id} = {}) {
      return run(`adicionar ${type}`, (s) => {
        const d = registry.getType(type);
        if (s.domain !== null && d.domainId !== s.domain && !d.interface) fail('domain-mismatch', `Tipo ${type} é do domínio "${d.domainId}"; o documento é "${s.domain}".`);
        if (!ROTATIONS.includes(rotation)) fail('invalid-rotation', `Rotação ${rotation} inválida (0, 90, 180, 270).`);
        if (typeof mirror !== 'boolean') fail('invalid-component', 'mirror deve ser booleano.');
        const pos = checkPoint(position, 'position');
        const p = resolveParams(d, params);
        let cid, counters = s.counters;
        if (id !== undefined) {
          checkComponentId(id);
          if (s.components.some((c) => c.id === id)) fail('duplicate-id', `Id "${id}" já existe.`, {id});
          cid = id;
        } else {
          const n = nextId(s, 'component', d.prefix);
          cid = n.id;
          counters = {...s.counters, component: {...s.counters.component, [d.prefix]: n.n}};
        }
        const comp = {id: cid, type, domainId: d.domainId, position: pos, rotation, mirror, params: p};
        return {state: {...s, counters, components: [...s.components, comp]}, result: cid};
      });
    },
    /**
     * removeComponent(id | ids). Policy: every wire attached to a removed component is removed with it
     * (not cut into free ends); junctions stay. All in one history entry.
     */
    removeComponent(ids) {
      return run('remover componente', (s) => {
        const set = idList(s, ids);
        return {state: {...s, components: s.components.filter((c) => !set.has(c.id)),
          wires: s.wires.filter((w) => !set.has(w.from.componentId) && !set.has(w.to.componentId))}, result: [...set]};
      });
    },
    /** moveComponents(ids, dx, dy) by integer grid steps. Consecutive moves of the same set coalesce. */
    moveComponents(ids, dx, dy) {
      if (!isInt(dx) || !isInt(dy)) fail('invalid-point', 'dx e dy devem ser inteiros (grade).');
      let key = null;
      return run('mover', (s) => {
        const set = idList(s, ids);
        key = 'move:' + [...set].sort().join(',');
        if (dx === 0 && dy === 0) return {state: s, result: false};
        return {state: mapComponents(s, set, (c) => ({...c, position: {x: c.position.x + dx, y: c.position.y + dy}})), result: true};
      }, (() => { try { return 'move:' + [...idList(doc.state, ids)].sort().join(','); } catch { return null; } })());
    },
    /** rotate(ids, degrees=90): adds a multiple of 90 (clockwise) to each component about its own origin. */
    rotate(ids, degrees = 90) {
      return run('girar', (s) => {
        if (!isInt(degrees) || degrees % 90 !== 0) fail('invalid-rotation', `Ângulo ${degrees} deve ser múltiplo de 90.`);
        const set = idList(s, ids);
        const delta = ((degrees % 360) + 360) % 360;
        if (delta === 0) return {state: s, result: false};
        return {state: mapComponents(s, set, (c) => ({...c, rotation: (c.rotation + delta) % 360})), result: true};
      });
    },
    /** mirror(ids): toggles the horizontal mirror (x -> -x, applied before rotation). */
    mirror(ids) {
      return run('espelhar', (s) => {
        const set = idList(s, ids);
        return {state: mapComponents(s, set, (c) => ({...c, mirror: !c.mirror})), result: true};
      });
    },
    /** setParam(id, name, value) validated against the type's schema (type, min/max, enum). */
    setParam(id, name, value) {
      return run(`parâmetro ${name}`, (s) => {
        const c = s.components.find((x) => x.id === id);
        if (!c) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        const d = registry.getType(c.type);
        if (!Object.prototype.hasOwnProperty.call(d.params, name)) fail('invalid-param', `Parâmetro desconhecido "${name}" para ${c.type}.`, {name});
        checkParamValue(d.params[name], name, value);
        if (c.params[name] === value) return {state: s, result: false};
        return {state: mapComponents(s, new Set([id]), (x) => ({...x, params: {...x.params, [name]: value}})), result: true};
      });
    },
    /** renameComponent(id, newId): unique, valid ids; wire endpoints follow. */
    renameComponent(id, newId) {
      return run('renomear', (s) => {
        if (!s.components.some((c) => c.id === id)) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        checkComponentId(newId);
        if (newId === id) return {state: s, result: false};
        if (s.components.some((c) => c.id === newId)) fail('duplicate-id', `Id "${newId}" já existe.`, {id: newId});
        const ep = (e) => e.componentId === id ? {...e, componentId: newId} : e;
        return {state: {...s, components: s.components.map((c) => c.id === id ? {...c, id: newId} : c),
          wires: s.wires.map((w) => (w.from.componentId === id || w.to.componentId === id) ? {...w, from: ep(w.from), to: ep(w.to)} : w)}, result: newId};
      });
    },
    /** addJunction({position, id?}) -> id. A junction is a free-standing connection node for wires. */
    addJunction({position, id} = {}) {
      return run('adicionar junção', (s) => {
        const pos = checkPoint(position, 'position');
        let jid = id, counters = s.counters;
        if (jid !== undefined) {
          if (typeof jid !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(jid) || jid.includes('__')) fail('invalid-id', `Id de junção inválido "${jid}".`);
          if (s.junctions.some((j) => j.id === jid)) fail('duplicate-id', `Junção "${jid}" já existe.`, {id: jid});
        } else {
          const n = nextId(s, 'junction', JUNCTION_PREFIX);
          jid = n.id; counters = {...s.counters, junction: n.n};
        }
        return {state: {...s, counters, junctions: [...s.junctions, {id: jid, position: pos}]}, result: jid};
      });
    },
    /** removeJunction(id): also removes attached wires. */
    removeJunction(id) {
      return run('remover junção', (s) => {
        if (!s.junctions.some((j) => j.id === id)) fail('unknown-junction', `Junção "${id}" inexistente.`, {id});
        return {state: {...s, junctions: s.junctions.filter((j) => j.id !== id),
          wires: s.wires.filter((w) => w.from.junctionId !== id && w.to.junctionId !== id)}, result: id};
      });
    },
    /**
     * addWire({from, to, vertices?, id?}) -> id. Endpoints: {componentId,portId} | {junctionId} | {point:{x,y}}.
     * Throws EditorError (code + reason) when the connection is refused; see doc.checkConnection for a pre-check.
     */
    addWire({from, to, vertices = [], id} = {}) {
      return run('adicionar fio', (s) => {
        const a = normalizeEndpoint(s, registry, from), b = normalizeEndpoint(s, registry, to);
        if (!Array.isArray(vertices)) fail('invalid-wire', 'vertices deve ser array.');
        const vs = vertices.map((v, i) => checkPoint(v, `vertices[${i}]`));
        const r = checkConnection(s, registry, a, b);
        if (!r.ok) fail(r.code, r.reason, {from: a, to: b});
        let wid = id, counters = s.counters;
        if (wid !== undefined) {
          if (typeof wid !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(wid) || wid.includes('__')) fail('invalid-id', `Id de fio inválido "${wid}".`);
          if (s.wires.some((w) => w.id === wid)) fail('duplicate-id', `Fio "${wid}" já existe.`, {id: wid});
        } else {
          const n = nextId(s, 'wire', WIRE_PREFIX);
          wid = n.id; counters = {...s.counters, wire: n.n};
        }
        return {state: {...s, counters, wires: [...s.wires, {id: wid, from: a, to: b, vertices: vs}]}, result: wid};
      });
    },
    removeWire(id) {
      return run('remover fio', (s) => {
        if (!s.wires.some((w) => w.id === id)) fail('unknown-wire', `Fio "${id}" inexistente.`, {id});
        return {state: {...s, wires: s.wires.filter((w) => w.id !== id)}, result: id};
      });
    }
  };
  return stack;
}
