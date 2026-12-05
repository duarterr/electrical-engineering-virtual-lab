// Simulation panel of the circuit editor (Simulink-style): a type list (operating point, AC, transient), the settings of the chosen type
// (total time, steps, UIC / sweep, points, frequencies) and a Play button. The settings are stored in the document (meta.analysis, one undo
// entry) and therefore appear as the SPICE cards .ac/.tran in the netlist text, and the other way round. The solve runs in the analysis
// Worker; the figure is drawn by the Script Studio's own figure view (Plotly, datatips, grid/legend toggles, PNG), loaded on first use.
// No eval, no innerHTML.
import {acBodeSpec, tranWaveformSpec} from '../../assets/js/circuits/analysis-figures.js';
import {parseSpiceNumber, formatSpiceNumber} from '../../assets/js/editor/domains/analog.js?v=1.1.112';
import {analysisLines} from '../../assets/js/editor/domains/analog-sync.js?v=1.1.112';
import {validateTran} from '../../assets/js/circuits/linear-transient.js';
import {acFrequencyGrid} from '../../assets/js/circuits/linear-ac.js';

export const SIM_TYPES = Object.freeze(['op', 'ac', 'tran']);
export const SIM_DEFAULTS = Object.freeze({tran: {tstop: '10m', tstep: '', tstart: '0', tmax: '0', uic: false}, ac: {sweep: 'dec', points: '20', fstart: '10', fstop: '1meg'}});
const AUTO_STEPS = 500; // an empty "output step" means total time / 500

/** Parse a settings form ({field: text}) of `kind`; returns {ok, value?, errors:{field:code}} (codes: number, positive, integer, order, start, sweep). */
export function parseSettings(kind, form) {
  const errors = {};
  const num = (k, {allowEmpty = false} = {}) => {
    const raw = String(form[k] ?? '').trim();
    if (raw === '') { if (!allowEmpty) errors[k] = 'number'; return undefined; }
    try { const v = parseSpiceNumber(raw); if (Number.isFinite(v)) return v; } catch { /* below */ }
    errors[k] = 'number'; return undefined;
  };
  if (kind === 'tran') {
    const tstop = num('tstop'), tstepIn = num('tstep', {allowEmpty: true}), tstart = num('tstart', {allowEmpty: true}) ?? 0, tmax = num('tmax', {allowEmpty: true}) ?? 0;
    if (tstop !== undefined && !(tstop > 0)) errors.tstop = 'positive';
    if (tstepIn !== undefined && !(tstepIn > 0)) errors.tstep = 'positive';
    if (tstart < 0) errors.tstart = 'positive';
    if (tmax < 0) errors.tmax = 'positive';
    if (!errors.tstop && !errors.tstart && tstart >= tstop) errors.tstart = 'start';
    if (Object.keys(errors).length) return {ok: false, errors};
    const value = {tstep: tstepIn ?? tstop / AUTO_STEPS, tstop, ...(tstart ? {tstart} : {}), ...(tmax ? {tmax} : {}), ...(form.uic ? {uic: true} : {})};
    try { validateTran(value); } catch { return {ok: false, errors: {tstop: 'positive'}}; }
    return {ok: true, value};
  }
  if (kind === 'ac') {
    const sweep = String(form.sweep ?? 'dec');
    if (!['dec', 'oct', 'lin'].includes(sweep)) errors.sweep = 'sweep';
    const points = num('points'), fstart = num('fstart'), fstop = num('fstop');
    if (points !== undefined && !(Number.isSafeInteger(points) && points >= 1)) errors.points = 'integer';
    if (fstart !== undefined && !(fstart > 0)) errors.fstart = 'positive';
    if (fstop !== undefined && !(fstop > 0)) errors.fstop = 'positive';
    if (!errors.fstart && !errors.fstop && fstop < fstart) errors.fstop = 'order';
    if (Object.keys(errors).length) return {ok: false, errors};
    try { acFrequencyGrid({sweep, points, fstart, fstop}); } catch { return {ok: false, errors: {points: 'integer'}}; }
    return {ok: true, value: {sweep, points, fstart, fstop}};
  }
  return {ok: true, value: true};
}
/** Two stored cards are the same when every field agrees to a relative 1e-9 (the SPICE-suffix parser is not exact to the last bit). */
export function sameSettings(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => k in b && (typeof a[k] === 'number' && typeof b[k] === 'number' ? Math.abs(a[k] - b[k]) <= 1e-9 * Math.max(Math.abs(a[k]), Math.abs(b[k])) : a[k] === b[k]));
}
/** Form texts of a stored card (the inverse of parseSettings, with SPICE-suffix numbers). */
export function settingsToForm(kind, value) {
  if (kind === 'tran') return {tstop: formatSpiceNumber(value.tstop), tstep: formatSpiceNumber(value.tstep), tstart: formatSpiceNumber(value.tstart ?? 0), tmax: formatSpiceNumber(value.tmax ?? 0), uic: Boolean(value.uic)};
  if (kind === 'ac') return {sweep: value.sweep, points: String(value.points), fstart: formatSpiceNumber(value.fstart), fstop: formatSpiceNumber(value.fstop)};
  return {};
}

/**
 * @param {{doc:object, stack:object, tr:(k:string,p?:object)=>string, analysis:{submit:Function}, buildCircuit:()=>string|null,
 *   nodeLabel:(node:string)=>string, runOperatingPoint:()=>Promise<void>, clearOperatingPoint:()=>void, root:ParentNode}} o
 */
export function initSimulation({doc, stack, tr, analysis, buildCircuit, nodeLabel, runOperatingPoint, clearOperatingPoint, root = document}) {
  const $ = (id) => root.querySelector(id);
  const typeSel = $('#sim-type'), play = $('#run-op'), stop = $('#stop-sim'), status = $('#an-status'), box = $('#an-fig');
  const groups = {ac: $('#sim-ac'), tran: $('#sim-tran')};
  let abort = null, view = null, ctx = null, studio = null, figs = null, last = null, running = false;

  const type = () => typeSel.value;
  const input = (kind, k) => $(`#sim-${kind}-${k}`);
  const FIELDS = {tran: ['tstop', 'tstep', 'tstart', 'tmax', 'uic'], ac: ['sweep', 'points', 'fstart', 'fstop']};
  const readForm = (kind) => Object.fromEntries(FIELDS[kind].map((k) => [k, k === 'uic' ? input(kind, k).checked : input(kind, k).value]));
  function writeForm(kind, f) { for (const k of FIELDS[kind]) { const e = input(kind, k); if (k === 'uic') e.checked = Boolean(f[k]); else e.value = f[k] ?? ''; } }
  const stored = (kind) => doc.state.meta?.analysis?.[kind];

  function showErrors(kind, errors) {
    for (const k of FIELDS[kind]) {
      const e = input(kind, k), msg = $(`#sim-${kind}-${k}-err`), code = errors[k];
      if (code) e.setAttribute('aria-invalid', 'true'); else e.removeAttribute('aria-invalid');
      msg.textContent = code ? tr('simErr_' + code) : ''; msg.hidden = !code;
    }
  }
  function syncUi() {
    for (const [k, g] of Object.entries(groups)) g.hidden = type() !== k;
    play.disabled = running; stop.disabled = !running; stop.hidden = type() === 'op' && !running;
    typeSel.disabled = running;
  }
  // The stored cards of the document fill the form (typing .tran in the netlist text updates the fields), unless the user is typing there.
  function syncFromDoc() {
    for (const kind of ['ac', 'tran']) {
      const card = stored(kind);
      if (!card || groups[kind].contains(root.activeElement ?? document.activeElement)) continue;
      const wanted = settingsToForm(kind, card), now = readForm(kind);
      if (kind === 'tran' && !card.tstep) continue;
      const cur = parseSettings(kind, now);
      if (!cur.ok || !sameSettings(cur.value, card)) writeForm(kind, wanted);
    }
  }
  function clear() {
    abort?.abort(); last = null;
    status.replaceChildren(); delete status.dataset.result;
    view?.dispose(); view = null; box.replaceChildren(); box.hidden = true;
  }
  const message = (text, cls) => { const p = document.createElement('p'); if (cls) p.className = cls; p.textContent = text; status.replaceChildren(p); };

  async function loadStudio() {
    if (studio) return studio;
    const [fv, fm, plot] = await Promise.all([import('../script-studio/figure-view.js'), import('../script-studio/figures.js'), import('../script-studio/figures-plot.js')]);
    if (!document.querySelector('link[data-figures-css]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('../script-studio/figures.css', import.meta.url).href + '?v=1.1.57'; l.setAttribute('data-figures-css', ''); document.head.append(l);
    }
    const locales = await fv.loadLocales();
    const live = document.createElement('div'); live.className = 'ce-sr'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); box.after(live);
    let plotly = null;
    ctx = {
      tr: fv.makeTr(() => locales), theme: () => fv.readTheme(plot.DEFAULT_THEME), lang: fv.currentLang, defaults: plot.DEFAULT_THEME, tipMode: () => true,
      num: (v) => new Intl.NumberFormat(fv.currentLang(), {maximumSignificantDigits: 6}).format(v),
      announce: (t) => { live.textContent = ''; live.textContent = t; },
      getPlotly: async () => { if (!plotly) { plotly = await fm.loadPlotly(); fv.registerPlotlyLocales(plotly, locales); } return plotly; },
      onError: (e, kind) => message(tr(kind === 'load' ? 'anPlotLoad' : 'anPlotRender', {message: String(e?.message ?? e)}), 'ce-err'),
      onDrawn: () => { box.dataset.drawn = '1'; }, onExport: () => {},
    };
    figs = {createFigureView: fv.createFigureView, createToolbar: fv.createToolbar};
    studio = true;
    return studio;
  }
  async function show(spec) {
    await loadStudio();
    box.hidden = false; delete box.dataset.drawn;
    if (view) { view.setSpec(spec); await view.draw(); return; }
    const div = document.createElement('div'); div.className = 's-fig-plot ce-an-plot'; box.replaceChildren();
    const tools = figs.createToolbar(ctx, {names: ['grid', 'png'], prefix: 'an-fig-', titles: true, actions: {grid: () => { view.toggleGrid(); tools.refresh({has: true, grid: view.grid()}); }, png: () => { view.exportPng().catch((e) => ctx.onError(e, 'export')); }}});
    tools.retext(); box.append(tools.root, div);
    view = figs.createFigureView(ctx, 1, spec, div);
    await view.draw(); tools.refresh({has: true, grid: view.grid()});
  }

  /** Write the validated settings of `kind` into the document (one undo entry); returns false when the form is invalid. */
  function commit(kind) {
    const r = parseSettings(kind, readForm(kind));
    showErrors(kind, r.ok ? {} : r.errors);
    if (!r.ok) return null;
    if (!sameSettings(stored(kind), r.value)) {
      const st = doc.state, meta = {...(st.meta ?? {}), analysis: {...(st.meta?.analysis ?? {}), [kind]: r.value}};
      stack.applyState({...st, meta}, 'simulação');
    }
    return r.value;
  }

  async function run(kind) {
    const value = commit(kind);
    if (!value) { message(tr('simFixFields'), 'ce-err'); return; }
    const circuit = buildCircuit(), card = analysisLines({[kind]: value})[0] ?? null;
    clear();
    if (!circuit || !card) { message(tr('opNoNetlist'), 'ce-err'); return; }
    message(tr('opRunning'));
    abort = new AbortController(); const mine = abort;
    running = true; syncUi();
    try {
      // The card goes before .end; sources keep their waveform/AC specification.
      const netlist = circuit.replace(/\n\.end\s*$/i, `\n${card}\n.end\n`);
      const {result: r} = await analysis.submit({kind, netlist}, {signal: mine.signal});
      if (mine.signal.aborted) return;
      if (kind === 'tran' && !r.converged) { message(tr('anNotConverged', {reason: r.reason}), 'ce-err'); return; }
      const labels = kind === 'ac'
        ? {freq: tr('anFreq'), mag: tr('anMagDb'), phase: tr('anPhase')}
        : {time: tr('anTime'), volt: tr('anVolt')};
      const out = (kind === 'ac' ? acBodeSpec : tranWaveformSpec)(r, {label: nodeLabel, labels});
      last = {kind, ...out};
      await show(out.spec);
      if (mine.signal.aborted) return;
      box.scrollIntoView({block: 'nearest'}); // the dock is narrow: bring the figure into view
      message(out.hidden ? tr('anSignalsHidden', {shown: out.shown.length, total: out.shown.length + out.hidden}) : tr('anDone', {n: out.shown.length}));
      status.dataset.result = JSON.stringify({kind, signals: out.shown, points: kind === 'ac' ? r.frequencies.length : r.time.length});
    } catch (e) {
      if (e?.name === 'AbortError') return;
      const code = e?.code;
      message(code === 'AC_NO_SOURCE' ? tr('anNoAcSource') : code === 'AC_OP_NOT_CONVERGED' || code === 'TRAN_OP_NOT_CONVERGED' ? tr('anBiasFailed', {message: String(e.message)}) : tr('opError', {message: String(e?.message ?? e)}), 'ce-err');
    } finally {
      if (abort === mine) { running = false; syncUi(); }
    }
  }
  /** Play: the chosen type decides what runs (operating point = the table of node voltages). */
  async function playNow() {
    if (running) return;
    const kind = type();
    if (kind === 'op') { clear(); await runOperatingPoint(); return; }
    clearOperatingPoint();
    await run(kind);
  }
  function stopNow() { if (!running) return; abort?.abort(); running = false; syncUi(); message(tr('simStopped')); }

  typeSel.addEventListener('change', () => {
    clear(); clearOperatingPoint(); syncUi();
    for (const k of ['ac', 'tran']) showErrors(k, {});
    const kind = type(); if (kind !== 'op' && stored(kind)) writeForm(kind, settingsToForm(kind, stored(kind)));
  });
  for (const kind of ['ac', 'tran']) for (const k of FIELDS[kind]) {
    const e = input(kind, k);
    e.addEventListener('change', () => { if (!running) { clear(); commit(kind); } });
    e.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && e.tagName === 'INPUT' && e.type !== 'checkbox') { ev.preventDefault(); e.dispatchEvent(new Event('change', {bubbles: true})); playNow(); } });
  }
  play.addEventListener('click', playNow);
  stop.addEventListener('click', stopNow);
  for (const kind of ['ac', 'tran']) writeForm(kind, SIM_DEFAULTS[kind]);
  syncUi();
  return {
    /** The document changed: the results no longer belong to it. */
    refresh: syncFromDoc, clear,
    /** A language or theme change redraws the current figure; the figure itself is not recomputed. */
    redraw: () => { for (const k of ['ac', 'tran']) { const r = parseSettings(k, readForm(k)); if (!r.ok) showErrors(k, r.errors); } if (view) view.draw(); },
    play: playNow, stop: stopNow, setType: (t) => { if (SIM_TYPES.includes(t)) { typeSel.value = t; typeSel.dispatchEvent(new Event('change')); } },
    get type() { return type(); }, get running() { return running; }, get last() { return last; },
  };
}
