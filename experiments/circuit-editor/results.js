// Results of .ac (Bode) and .tran (waveforms) in the circuit editor. The solve runs in the analysis Worker; the figure is drawn by the
// Script Studio's own figure view (Plotly, datatips, grid/legend toggles, PNG), loaded on first use. No eval, no innerHTML.
import {acBodeSpec, tranWaveformSpec} from '../../assets/js/circuits/analysis-figures.js';

/**
 * @param {{doc:object, tr:(k:string,p?:object)=>string, analysis:{submit:Function}, buildCircuit:()=>string|null, buildCard:(kind:'ac'|'tran')=>string|null,
 *   nodeLabel:(node:string)=>string, root:ParentNode}} o
 */
export function initResults({doc, tr, analysis, buildCircuit, buildCard, nodeLabel, root = document}) {
  const $ = (id) => root.querySelector(id);
  const runAc = $('#run-ac'), runTran = $('#run-tran'), note = $('#an-note'), status = $('#an-status'), box = $('#an-fig');
  let abort = null, view = null, ctx = null, studio = null, figs = null, last = null;

  const hasCard = (kind) => !!doc.state.meta?.analysis?.[kind];
  function refreshButtons() {
    runAc.disabled = !hasCard('ac'); runTran.disabled = !hasCard('tran');
    note.hidden = hasCard('ac') && hasCard('tran');
    note.textContent = tr('anNote');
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

  async function run(kind) {
    const circuit = buildCircuit(), card = buildCard(kind);
    clear();
    if (!circuit || !card) { message(tr('opNoNetlist'), 'ce-err'); return; }
    message(tr('opRunning'));
    abort = new AbortController(); const mine = abort;
    try {
      // The card goes before .end; sources keep their waveform/AC specification.
      const netlist = circuit.replace(/\n\.end\s*$/i, `\n${card}\n.end\n`);
      const {result: r} = await analysis.submit({kind, netlist}, {signal: mine.signal});
      if (mine.signal.aborted) return;
      if (kind === 'tran' && !r.converged) { message(tr('anNotConverged', {reason: r.reason}), 'ce-err'); return; }
      const labels = kind === 'ac'
        ? {freq: tr('anFreq'), mag: tr('anMagDb'), phase: tr('anPhase')}
        : {time: tr('anTime'), volt: tr('anVolt')};
      const out = (kind === 'ac' ? acBodySpecSafe : tranWaveformSpec)(r, {label: nodeLabel, labels});
      last = {kind, ...out};
      await show(out.spec);
      if (mine.signal.aborted) return;
      box.scrollIntoView({block: 'nearest'}); // the dock is narrow: bring the figure into view
      message(out.hidden ? tr('anSignalsHidden', {shown: out.shown.length, total: out.shown.length + out.hidden}) : tr('anDone', {n: out.shown.length}));
      status.dataset.result = JSON.stringify({kind, signals: out.shown, points: kind === 'ac' ? r.frequencies.length : r.time.length});
    } catch (e) {
      if (e?.name === 'AbortError') return;
      message(tr('opError', {message: String(e?.message ?? e)}), 'ce-err');
    }
  }
  const acBodySpecSafe = (r, o) => acBodeSpec(r, o);

  runAc.addEventListener('click', () => run('ac'));
  runTran.addEventListener('click', () => run('tran'));
  refreshButtons();
  return {
    refresh: refreshButtons, clear,
    /** A language or theme change redraws the current figure; the figure itself is not recomputed. */
    redraw: () => { refreshButtons(); if (view) view.draw(); },
    get last() { return last; },
  };
}
