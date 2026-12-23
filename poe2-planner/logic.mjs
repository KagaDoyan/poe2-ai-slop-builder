// Tree rules shared by the browser, the CLI and the tests.
export const MAX_POINTS = 123; // 99 levels + 24 quest points (same as Path of Building)
export const MAX_ASC = 8;
export const ATTRS = { str: '26297', dex: '14927', int: '57022' };

// Trees are stored as builds/<profile>/<tree>.json. Slugs keep letters of any language.
export const SLUG = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}-]{0,63}$/u;
export const toSlug = s => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^[-\p{M}]+/u, '').slice(0, 60).replace(/-+$/, '');

export const plain = s => s.replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2').replace(/<\w+>\{([^}]*)\}/g, '$1');

export function createTree(data) {
  const nodes = new Map(), adj = new Map(), edges = [];
  for (const [id, n] of Object.entries(data.nodes)) if (id !== 'root') { nodes.set(id, n); adj.set(id, new Set()); }
  const curves = new Map();
  for (const [id, n] of nodes) for (const c of n.connections ?? []) { curves.set(id + '>' + c.to, c); curves.set(c.to + '>' + id, c); }
  for (const [id, n] of nodes) {
    for (const to of n.out) {
      if (!nodes.has(to) || adj.get(id).has(to)) continue;
      adj.get(id).add(to); adj.get(to).add(id);
      edges.push({ a: id, b: to, curve: curves.get(id + '>' + to) });
    }
  }
  // Classes with no named ascendancy (Marauder, Templar) are placeholders in the export.
  const classes = data.classes
    .map((c, i) => ({ ...c, index: i, ascendancies: c.ascendancies.map((a, j) => ({ ...a, art: j + 1 })).filter(a => a.name) }))
    .filter(c => c.ascendancies.length);
  const starts = {};
  for (const [id, n] of nodes) for (const i of n.classStartIndex ?? []) starts[i] = id;
  return { data, nodes, adj, edges, classes, starts };
}

export const classOf = (t, b) => t.classes.find(c => c.name === b.class);
export const ascOf = (t, b) => classOf(t, b)?.ascendancies.find(a => a.id === b.ascendancy);
// Variants such as Witch3b (Abyssal Lich) reuse the base ascendancy's nodes with overrides.
export const ascNodesId = id => id?.replace(/b$/, '');

export function startsOf(t, b) {
  const out = [t.starts[classOf(t, b).index]];
  if (b.ascendancy) for (const [id, n] of t.nodes)
    if (n.isAscendancyStart && n.ascendancyId === ascNodesId(b.ascendancy)) out.push(id);
  return out;
}

export const optionsOf = n => n.isGenericAttribute ? ['str', 'dex', 'int'] : n.variantEffects ? n.variantEffects.map((_, i) => String(i)) : null;

// The node as this build sees it: class/ascendancy swaps, then attribute or variant choice.
export function resolve(t, b, id) {
  const n = t.nodes.get(id), over = t.data.skillOverrides;
  const swap = ascOf(t, b)?.overridePairs?.[id] ?? classOf(t, b)?.overridePairs?.[id];
  let r = swap && over[swap] ? { ...n, ...over[swap] } : n;
  const pick = b.choices[id];
  if (pick != null && n.isGenericAttribute) r = { ...r, ...over[ATTRS[pick]] };
  else if (pick != null && n.variantEffects) r = { ...r, stats: [...r.stats, ...(n.variantEffects[pick].stats ?? [])] };
  return r;
}

// Could this node ever be used by this class + ascendancy?
export function visible(t, b, id) {
  const n = t.nodes.get(id), asc = ascNodesId(b.ascendancy), need = n.unlockConstraint?.ascendancy;
  if (n.ascendancyId && n.ascendancyId !== asc) return false;
  if (need && need !== asc) return false;
  return t.adj.get(id).size > 0;
}
const unlocked = (n, have) => (n.unlockConstraint?.nodes ?? []).every(x => have.has(String(x)));
const walkable = (t, b, id, have) => {
  const n = t.nodes.get(id);
  return visible(t, b, id) && !n.isMastery && !n.classStartIndex && !n.isAscendancyStart && unlocked(n, have);
};

// Shortest list of new nodes needed to reach target; [] if already owned, null if unreachable.
export function findPath(t, b, target) {
  const have = new Set(b.nodes);
  if (have.has(target)) return [];
  if (!t.nodes.has(target) || !walkable(t, b, target, have)) return null;
  const prev = new Map(), queue = [...startsOf(t, b), ...b.nodes];
  for (const s of queue) prev.set(s, null);
  for (let i = 0; i < queue.length; i++) {
    for (const next of t.adj.get(queue[i])) {
      if (prev.has(next) || !walkable(t, b, next, have)) continue;
      prev.set(next, queue[i]);
      if (next === target) {
        const path = [];
        for (let x = next; prev.get(x) !== null; x = prev.get(x)) path.unshift(x);
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

// Keep only nodes that are connected to a start and whose unlock conditions still hold.
export function prune(t, b) {
  let have = new Set(b.nodes);
  for (;;) {
    const seen = new Set(startsOf(t, b)), queue = [...seen];
    for (let i = 0; i < queue.length; i++) for (const next of t.adj.get(queue[i]))
      if (!seen.has(next) && have.has(next) && walkable(t, b, next, have)) { seen.add(next); queue.push(next); }
    const kept = new Set([...have].filter(x => seen.has(x)));
    if (kept.size === have.size) break;
    have = kept;
  }
  const nodes = b.nodes.filter(x => have.has(x));
  const choices = Object.fromEntries(Object.entries(b.choices).filter(([id]) => have.has(id)));
  return { ...b, nodes, choices };
}

export function allocate(t, b, target, attr = 'str') {
  const path = findPath(t, b, target);
  if (!path?.length) return b;
  const choices = { ...b.choices };
  let nodes = [...b.nodes];
  for (const id of path) {
    const n = t.nodes.get(id);
    if (n.isGenericAttribute) choices[id] = attr;
    else if (n.variantEffects) choices[id] = '0';
    if (n.isMultipleChoiceOption)
      nodes = nodes.filter(x => t.nodes.get(x).multipleChoiceParent !== n.multipleChoiceParent || !t.nodes.get(x).isMultipleChoiceOption);
    nodes.push(id);
  }
  return prune(t, { ...b, nodes, choices });
}
export const deallocate = (t, b, id) => prune(t, { ...b, nodes: b.nodes.filter(x => x !== id) });

export function usage(t, b) {
  let passive = 0, asc = 0, extra = 0;
  for (const id of b.nodes) {
    const n = t.nodes.get(id);
    extra += n.grantedPassivePoints ?? 0;
    if (n.isFree || n.isMultipleChoiceOption) continue;
    n.ascendancyId ? asc++ : passive++;
  }
  return { passive, asc, max: MAX_POINTS + extra, maxAsc: MAX_ASC };
}

export function attributes(t, b) {
  const c = classOf(t, b), r = { str: c.base_str, dex: c.base_dex, int: c.base_int };
  for (const id of b.nodes) {
    const n = resolve(t, b, id);
    r.str += n.grantedStrength ?? 0; r.dex += n.grantedDexterity ?? 0; r.int += n.grantedIntelligence ?? 0;
  }
  return r;
}

// Adds up additive lines with one number ("12% increased X", "Damage Penetrates 6% X"); everything else is listed with a count.
// ponytail: text matching, not a modifier engine. "more/less" multiply, so they are never summed.
export function statTotals(t, b) {
  const rows = new Map(), lines = id => resolve(t, b, id).stats.flatMap(s => plain(s).split('\n'));
  // Hulking Form: applies to small passives, not attribute or ascendancy ones (same rule as Path of Building).
  const bonus = b.nodes.flatMap(lines).reduce((sum, l) => sum + Number(l.match(/^(\d+)% increased effect of Small Passive Skills$/i)?.[1] ?? 0), 0);
  const small = n => !n.isNotable && !n.isKeystone && !n.isJewelSocket && !n.isGenericAttribute && !n.ascendancyId;
  const grow = v => { const x = Number(v) * (1 + bonus / 100); return String(v.includes('.') ? +x.toFixed(2) : Math.trunc(x)); };
  for (const id of b.nodes) for (const text of lines(id)) {
    const line = bonus && small(t.nodes.get(id)) ? text.replace(/\d+(\.\d+)?/, grow) : text;
    const m = line.match(/^([+-]?|Damage Penetrates |Gain )(\d+(?:\.\d+)?)(%?\D*)$/);
    const sum = m && !/\b(more|less)\b/.test(m[3]) && (!/[a-z]/.test(m[1]) || m[3][0] === '%');
    const key = sum ? m[1] + '#' + m[3] : line;
    const row = rows.get(key) ?? { key, sum, total: 0, count: 0 };
    row.total += sum ? Number(m[2]) : 0; row.count++;
    rows.set(key, row);
  }
  return [...rows.values()].sort((x, y) => y.count - x.count || x.key.localeCompare(y.key))
    .map(r => r.sum ? r.key.replace('#', +r.total.toFixed(2)) : r.count > 1 ? `${r.key} (x${r.count})` : r.key);
}

export function search(t, b, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const rank = n => n.isKeystone ? 0 : n.isNotable ? 1 : 2, hits = [];
  for (const id of t.nodes.keys()) {
    if (!visible(t, b, id)) continue;
    const n = resolve(t, b, id);
    if (n.isMastery || !n.name) continue;
    const text = plain([n.name, ...n.stats].join(' ')).toLowerCase();
    if (words.every(w => text.includes(w))) hits.push({ id, node: n });
  }
  return hits.sort((x, y) => rank(x.node) - rank(y.node) || x.node.name.localeCompare(y.node.name));
}

// Turns any JSON into a legal build and reports what had to be dropped.
export function normalize(t, raw) {
  const cls = t.classes.find(c => c.name === raw?.class) ?? t.classes[0];
  const asc = cls.ascendancies.find(a => a.id === raw?.ascendancy || a.name === raw?.ascendancy);
  const wanted = [...new Set((Array.isArray(raw?.nodes) ? raw.nodes : []).map(String))];
  const nodes = wanted.filter(id => t.nodes.has(id)), choices = {};
  for (const id of nodes) {
    const opts = optionsOf(t.nodes.get(id)), pick = String(raw.choices?.[id]);
    if (opts) choices[id] = opts.includes(pick) ? pick : opts[0];
  }
  const build = prune(t, { name: String(raw?.name ?? 'Untitled').slice(0, 80), class: cls.name, ascendancy: asc?.id ?? null, nodes, choices, notes: String(raw?.notes ?? '') });
  return { build, dropped: wanted.filter(id => !build.nodes.includes(id)) };
}
