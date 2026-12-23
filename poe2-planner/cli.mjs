// Claude's side of the planner. Writes the same files the app has open.
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import * as L from './logic.mjs';
const [cmd, where, ...args] = process.argv.slice(2);
const here = import.meta.dirname, t = L.createTree(JSON.parse(readFileSync(here + '/tree/data.json', 'utf8')));
const die = m => { console.error(m); process.exit(1); };
const USAGE = `A build is <profile>/<tree>. Copy before experimenting so the original stays as it was.
node cli.mjs list
node cli.mjs new <build> <Class> [Ascendancy]
node cli.mjs copy <build> <new tree name...>   prints the copy's id
node cli.mjs show <build>
node cli.mjs search <build> <words...>      ids, stats and point cost from the current tree
node cli.mjs add <build> <id[=str|dex|int|variant]...>   allocates the shortest path
node cli.mjs remove <build> <id...>
node cli.mjs note <build> < file.txt        replaces the build's notes`;
const root = process.env.BUILDS_DIR || here + '/builds';
if (cmd === 'list') {
  for (const p of readdirSync(root).filter(p => L.SLUG.test(p.normalize('NFC')))) for (const f of readdirSync(`${root}/${p}`).filter(f => f.endsWith('.json'))) {
    const { build: x } = L.normalize(t, JSON.parse(readFileSync(`${root}/${p}/${f}`, 'utf8'))), u = L.usage(t, x);
    console.log(`${p}/${f.slice(0, -5)}  "${x.name}"  ${x.class} / ${L.ascOf(t, x)?.name ?? 'none'}  ${u.passive}+${u.asc} points`);
  }
  process.exit();
}
if (!cmd || !where) die(USAGE);
const [profile, tree, extra] = where.split('/');
if (extra !== undefined || ![profile, tree].every(s => s && L.SLUG.test(s))) die('build must look like my-witch/endgame');
let file = `${root}/${profile}/${tree}.json`;
const save = b => { mkdirSync(`${root}/${profile}`, { recursive: true }); writeFileSync(file + '.tmp', JSON.stringify(b, null, 2) + '\n'); renameSync(file + '.tmp', file); };
const line = (b, id) => { const n = L.resolve(t, b, id); return `${id}  ${L.plain(n.name)}${n.isKeystone ? ' [keystone]' : n.isNotable ? ' [notable]' : ''}: ${n.stats.map(L.plain).join(' / ')}`; };

let b;
if (cmd === 'new') {
  if (existsSync(file)) die('already exists');
  if (!t.classes.some(c => c.name === args[0])) die('classes: ' + t.classes.map(c => `${c.name} (${c.ascendancies.map(a => a.name).join(', ')})`).join('; '));
  b = L.normalize(t, { name: tree, class: args[0], ascendancy: args.slice(1).join(' ') }).build;
  if (args[1] && !b.ascendancy) die('unknown ascendancy');
  save(b);
} else {
  if (!existsSync(file)) die('no such build: ' + where);
  const r = L.normalize(t, JSON.parse(readFileSync(file, 'utf8'))); b = r.build;
  if (r.dropped.length) console.log('ignored (disconnected or unknown):', r.dropped.join(' '));
}
if (cmd === 'copy') {
  const name = args.join(' '), id = L.toSlug(name); if (!id) die(USAGE);
  file = `${root}/${profile}/${id}.json`; if (existsSync(file)) die('already exists: ' + id);
  b = { ...b, name }; save(b); console.log(`Copied to ${profile}/${id}`);
}
if (cmd === 'search') {
  for (const { id } of L.search(t, b, args.join(' ')).slice(0, 40)) console.log(`cost ${L.findPath(t, b, id)?.length ?? 'locked'}  ${line(b, id)}`);
  process.exit();
}
if (cmd === 'add') for (const a of args) {
  const [id, pick] = a.split('='), path = L.findPath(t, b, id);
  if (path === null) die(`cannot reach ${id}; nothing saved`);
  b = L.allocate(t, b, id, ['str', 'dex', 'int'].includes(pick) ? pick : 'str');
  if (pick && L.optionsOf(t.nodes.get(id))?.includes(pick)) b.choices[id] = pick;
} else if (cmd === 'remove') for (const id of args) b = L.deallocate(t, b, id);
else if (cmd === 'note') b = { ...b, notes: readFileSync(0, 'utf8').trim() };
else if (!['new', 'show', 'copy'].includes(cmd)) die(USAGE);
if (['add', 'remove', 'note'].includes(cmd)) save(b);

const u = L.usage(t, b), at = L.attributes(t, b);
console.log(`${b.name}: ${b.class} / ${L.ascOf(t, b)?.name ?? 'no ascendancy'}  passives ${u.passive}/${u.max}  ascendancy ${u.asc}/${u.maxAsc}  str ${at.str} dex ${at.dex} int ${at.int}`);
for (const id of b.nodes) { const n = t.nodes.get(id); if (n.isNotable || n.isKeystone || n.isJewelSocket || n.ascendancyId) console.log('  ' + line(b, id)); }
console.log('Totals:'); for (const s of L.statTotals(t, b)) console.log('  ' + s);
if (b.notes) console.log('Notes:', b.notes);
