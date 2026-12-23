// node test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from './logic.mjs';
const t = L.createTree(JSON.parse(readFileSync(import.meta.dirname + '/tree/data.json', 'utf8')));
const mk = (c, a) => L.normalize(t, { class: c, ascendancy: a }).build;

for (const c of t.classes) for (const a of c.ascendancies) {
  const b = mk(c.name, a.name);
  assert.equal(b.ascendancy, a.id);
  assert.equal(L.startsOf(t, b).length, 2, a.name + ' needs a class and an ascendancy start');
  let reach = 0;
  for (const [id, n] of t.nodes) {
    if (!n.isKeystone && !(n.ascendancyId && n.isNotable) || !L.visible(t, b, id)) continue;
    const path = L.findPath(t, b, id);
    if (n.unlockConstraint) { assert.equal(path, null, 'locked ' + n.name); continue; }
    assert.ok(path?.length, `${a.name} cannot reach ${n.name}`);
    reach++;
    const got = L.allocate(t, b, id);
    assert.equal(got.nodes.length, path.length);
    for (const x of path) assert.ok(!t.nodes.get(x).classStartIndex && !t.nodes.get(x).isMastery);
    // Removing the first step must drop the whole branch.
    assert.equal(L.deallocate(t, got, path[0]).nodes.length, 0);
  }
  assert.ok(reach > 10);
}
{ // Oracle's hidden nodes open with their unlock node and close with it.
  const hidden = [...t.nodes].find(([, n]) => n.unlockConstraint?.ascendancy === 'Druid1' && !n.isMastery)[0];
  let b = mk('Druid', 'Oracle');
  assert.equal(L.findPath(t, b, hidden), null);
  b = L.allocate(t, L.allocate(t, b, '5571'), hidden);
  assert.ok(b.nodes.includes(hidden));
  assert.ok(!L.deallocate(t, b, '5571').nodes.includes(hidden));
  assert.ok(!L.visible(t, mk('Druid', 'Shaman'), hidden));
}
{ // Choosing a second option replaces the first, and options cost nothing.
  let b = L.allocate(t, mk('Duelist', 'Master at Arms'), '1718');
  const cost = L.usage(t, b).asc;
  b = L.allocate(t, b, '37');
  assert.ok(b.nodes.includes('37') && !b.nodes.includes('1718'));
  assert.equal(L.usage(t, b).asc, cost);
}
{ // Attribute choice counts, class swaps apply, junk is dropped.
  let b = mk('Witch', 'Lich');
  const attr = L.search(t, b, 'any attribute')[0].id;
  b = L.allocate(t, b, attr, 'int');
  assert.ok(L.attributes(t, b).int >= 20);
  assert.notDeepEqual(L.resolve(t, b, '4739').stats, L.resolve(t, mk('Sorceress'), '4739').stats);
  const far = [...t.nodes].find(([, n]) => n.isKeystone)[0];
  const r = L.normalize(t, { ...b, nodes: [...b.nodes, 'nope', far] });
  assert.deepEqual(r.build.nodes, b.nodes);
  assert.equal(r.dropped.length, 2);
  assert.equal(L.normalize(t, null).build.nodes.length, 0);
}
assert.equal(L.plain('[Hit|Hits] deal [Fire] damage'), 'Hits deal Fire damage');
assert.equal(L.plain('Grants Skill: <underline>{Elemental Storm}'), 'Grants Skill: Elemental Storm');
{ // 6% + 6% + 15% penetration adds up to one line.
  const b = L.allocate(t, mk('Sorceress', 'Stormweaver'), '61338');
  assert.ok(L.statTotals(t, b).includes('Damage Penetrates 27% Lightning Resistance'));
}
{ // Storage: trees are isolated, names never overwrite, deletes are recoverable. Uses a temp folder.
  const { mkdtempSync, readdirSync, rmSync } = await import('node:fs'), { spawn, execFileSync } = await import('node:child_process'), { tmpdir } = await import('node:os');
  const dir = mkdtempSync(tmpdir() + '/poe2-'), env = { ...process.env, PORT: '4899', BUILDS_DIR: dir }, here = import.meta.dirname;
  const server = spawn(process.execPath, [here + '/server.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', no); });
    const cli = (...a) => execFileSync(process.execPath, [here + '/cli.mjs', ...a], { env, encoding: 'utf8' });
    const at = id => 'http://localhost:4899/builds/' + id.split('/').map(encodeURIComponent).join('/');
    const get = async id => { const r = await fetch(at(id)); return { status: r.status, tag: r.headers.get('etag'), text: await r.text() }; };
    const put = (id, tag, b) => fetch(at(id), { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': tag }, body: JSON.stringify(b) }).then(r => r.status);
    cli('new', 'zap/main', 'Sorceress', 'Stormweaver'); cli('add', 'zap/main', '61338');
    const before = await get('zap/main');
    cli('copy', 'zap/main', 'Crit', 'test'); cli('remove', 'zap/crit-test', '61338'); cli('add', 'zap/crit-test', '55708');
    assert.equal((await get('zap/main')).text, before.text, 'editing a copy must not touch the original');
    assert.notEqual((await get('zap/crit-test')).text, before.text);
    assert.throws(() => cli('copy', 'zap/main', 'crit test'));
    assert.equal(await put('zap/main', 'new', {}), 409);
    assert.equal(await put(L.toSlug('ตัวละคร ที่ 1') + '/main', 'new', { name: 'x' }), 200);
    assert.equal((await fetch('http://localhost:4899/builds').then(r => r.json())).length, 2);
    for (const bad of ['../x/y', '.trash/x', 'a/..', 'a']) assert.ok([400, 404].includes((await fetch('http://localhost:4899/builds/' + encodeURIComponent(bad).replace('%2F', '/'))).status), bad);
    assert.equal((await fetch(at('zap/main'), { method: 'DELETE', headers: { 'If-Match': 'old' } })).status, 409);
    assert.equal((await fetch(at('zap/main'), { method: 'DELETE', headers: { 'If-Match': before.tag } })).status, 200);
    assert.equal((await get('zap/main')).status, 404);
    const trash = readdirSync(dir + '/.trash'); assert.equal(trash.length, 1);
    assert.equal(readFileSync(dir + '/.trash/' + trash[0], 'utf8'), before.text);
  } finally { server.kill(); rmSync(dir, { recursive: true }); }
}
{ // Hulking Form: 10% small passive becomes 15%; its own ascendancy passives and attributes do not grow.
  const plainB = L.allocate(t, mk('Warrior', 'Titan'), '3936'), hulk = L.allocate(t, plainB, '30115');
  assert.ok(L.statTotals(t, plainB).includes('10% increased Melee Damage'));
  assert.ok(L.statTotals(t, hulk).includes('15% increased Melee Damage'));
  assert.ok(L.statTotals(t, hulk).includes('8% increased Strength'));
}
console.log('ok');
