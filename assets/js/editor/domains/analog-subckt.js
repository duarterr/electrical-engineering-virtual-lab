// `.subckt <name> <port>... / .ends` definitions and `X<name> <node>... <subckt>` instances, expanded into plain cards BEFORE the
// netlist text is parsed into the diagram: the diagram keeps the flattened circuit (an instance X1 of a subcircuit becomes its cards,
// renamed `<card>_X1`, with internal nodes `X1_<node>`; nested instances flatten recursively). Pure text work on lexed cards
// ({line, column, text, raw}); diagnostics go through D(line, severity, code, message, column). No parameters (`PARAMS:`, `name=value`,
// expressions), no `.global`, no nested definitions: those are reported, never guessed.
const MAX_DEPTH = 8, MAX_CARDS = 600;
const lc = (s) => s.toLowerCase();
const words = (text) => text.trim().split(/\s+/);
const NODE_COUNT = {R: 2, C: 2, L: 2, V: 2, I: 2, D: 2, E: 4, G: 4, F: 2, H: 2, M: 4, Q: 3};

/** Rename one body card for instance `inst`: ports -> actual nodes, other nodes -> `<inst>_<node>`, element names -> `<name>_<inst>`. */
function renameCard(card, inst, nodeMap) {
  const w = words(card.text), head = w[0], letter = head[0].toUpperCase();
  const node = (n) => (n === '0' ? '0' : nodeMap.get(lc(n)) ?? `${inst}_${n}`);
  const name = (n) => `${n}_${inst}`.replace(/__+/g, '_');
  const out = [name(head)];
  if (letter === 'K') out.push(name(w[1]), name(w[2]), ...w.slice(3));
  else if (letter === 'X') out.push(...w.slice(1, -1).map(node), w.at(-1));
  else {
    const n = NODE_COUNT[letter];
    if (n === undefined) return null;
    out.push(...w.slice(1, 1 + n).map(node));
    if (letter === 'F' || letter === 'H') out.push(name(w[3]), ...w.slice(4));
    else out.push(...w.slice(1 + n));
  }
  const text = out.join(' ');
  return {...card, text, raw: text};
}

export function expandSubcircuits(cards, D) {
  const isHead = (c, word) => lc(words(c.text)[0]) === word;
  if (!cards.some((c) => isHead(c, '.subckt') || isHead(c, '.ends') || /^x/i.test(c.text))) return cards;
  const defs = new Map(), top = [];
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (isHead(c, '.ends')) { D(c.line, 'error', 'unexpected-ends', '.ends without a .subckt.', c.column); continue; }
    if (!isHead(c, '.subckt')) { top.push(c); continue; }
    const w = words(c.text);
    const body = [];
    let j = i + 1, closed = false;
    for (; j < cards.length; j++) {
      if (isHead(cards[j], '.ends')) { closed = true; break; }
      if (isHead(cards[j], '.subckt')) { D(cards[j].line, 'error', 'nested-subckt', 'Nested .subckt definitions are not supported; define it at the top level.', cards[j].column); continue; }
      body.push(cards[j]);
    }
    if (!closed) D(c.line, 'error', 'unterminated-subckt', '.subckt without .ends.', c.column);
    i = j;
    const ok = w.length >= 2 && !w.slice(2).some((t) => /=|^params:?$/i.test(t));
    if (!ok) { D(c.line, 'error', 'subckt-params', w.length < 2 ? 'Expected .subckt <name> <port>...' : 'Subcircuit parameters (PARAMS:, name=value) are not supported.', c.column); continue; }
    if (defs.has(lc(w[1]))) { D(c.line, 'error', 'duplicate-subckt', `Duplicate subcircuit "${w[1]}".`, c.column); continue; }
    if (new Set(w.slice(2).map(lc)).size !== w.length - 2) { D(c.line, 'error', 'subckt-ports', `Subcircuit "${w[1]}" repeats a port name.`, c.column); continue; }
    defs.set(lc(w[1]), {name: w[1], ports: w.slice(2), body, line: c.line});
  }
  const hoisted = [], seenModels = new Map();
  let produced = 0;
  const instantiate = (x, inst, stack, line) => {
    const w = words(x.text), subName = w.at(-1), def = defs.get(lc(subName));
    const bad = (code, msg) => { D(line, 'error', code, msg, x.column); return []; };
    if (w.length < 2 || /=|^params:?$/i.test(subName)) return bad('subckt-instance', `Expected ${w[0]} <node>... <subcircuit>.`);
    if (!def) return bad('unknown-subckt', `Unknown subcircuit "${subName}".`);
    if (stack.includes(lc(subName))) return bad('recursive-subckt', `Subcircuit "${subName}" instantiates itself.`);
    if (stack.length >= MAX_DEPTH) return bad('subckt-depth', 'Subcircuits are nested too deeply.');
    const actual = w.slice(1, -1);
    if (actual.length !== def.ports.length) return bad('subckt-node-count', `${w[0]} gives ${actual.length} nodes but subcircuit "${def.name}" has ${def.ports.length} ports.`);
    const nodeMap = new Map(def.ports.map((p, k) => [lc(p), actual[k]]));
    const out = [];
    for (const c of def.body) {
      if (produced > MAX_CARDS) return bad('subckt-size', `Subcircuit expansion exceeds ${MAX_CARDS} cards.`);
      const head = words(c.text)[0];
      if (head[0] === '.') {
        if (lc(head) === '.model') {   // models are global: hoisted once; the same name with another text is a conflict
          const key = lc(words(c.text)[1] ?? ''), prev = seenModels.get(key);
          if (prev === undefined) { seenModels.set(key, c.text); hoisted.push({...c, line}); } else if (prev !== c.text) D(line, 'error', 'model-conflict', `.model ${words(c.text)[1]} is defined twice with different parameters.`, x.column);
        } else D(line, 'error', 'unsupported-directive', `Unsupported directive ${head} inside subcircuit "${def.name}".`, x.column);
        continue;
      }
      const r = renameCard({...c, line}, inst, nodeMap);
      if (!r) { D(line, 'error', 'unsupported-card', `Unsupported card "${head}" inside subcircuit "${def.name}".`, x.column); continue; }
      if (head[0].toUpperCase() === 'X') out.push(...instantiate(r, r.text.split(/\s+/)[0], [...stack, lc(subName)], line));
      else { out.push(r); produced++; }
    }
    return out;
  };
  const result = [];
  for (const c of top) {
    if (/^x/i.test(c.text)) {
      const cards2 = instantiate(c, words(c.text)[0], [], c.line);
      if (cards2.length) D(c.line, 'warning', 'subckt-flattened', `${words(c.text)[0]} (${words(c.text).at(-1)}) is expanded into ${cards2.length} cards; the diagram keeps the flat circuit.`, c.column);
      result.push(...cards2);
    } else result.push(c);
  }
  return [...hoisted, ...result];
}
