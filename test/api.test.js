// Needs DATABASE_URL pointing at an empty throwaway Postgres database.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const skip = !process.env.DATABASE_URL && 'no DATABASE_URL';
let base, server, pool; const H = {'Content-Type': 'application/json'}, as = {};
const post = (path, body, who, more) => fetch(base + path, {method: 'POST', headers: {...H, ...(who ? {Cookie: 'seat_session=' + as[who]} : {}), ...more}, body: JSON.stringify(body)});
const get = (path, who) => fetch(base + path, {headers: who ? {Cookie: 'seat_session=' + as[who]} : {}});
const V = {p: '', t: '', s: 'vacant'}, seat = async k => { const [f, n] = k.split(':'); return (await (await get('/api/state', 'admin')).json()).seats[f][n] };

before(async () => {
  if (skip) return; process.env.ADMIN_EMAIL = 'admin@coditas.com';
  const d = await import('../server/db.js'); pool = d.pool; await pool.query(d.TABLES); await pool.query('truncate seat, room, activity, editor, session, login_code');
  await pool.query(`insert into seat (floor, no, person, team, status) values ('n1',1,'Asha Test','Atlas','taken'),('n1',2,'','','vacant'),('n1',3,'','','vacant'),('n2',1,'','','vacant')`); await pool.query(`insert into room values ('N-1','n1','Cabin','4','')`);
  for (const w of ['admin', 'editor', 'viewer']) { as[w] = 'token-' + w; await pool.query(`insert into session values ($1,$2, now() + interval '1 day')`, [createHash('sha256').update(as[w]).digest('hex'), w + '@coditas.com']) }
  const {createApp} = await import('../server/app.js'); server = createApp(); await new Promise(r => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => { if (skip) return; server.close(); server.closeAllConnections(); await pool.end() });

test('nothing with names is served without signing in', {skip}, async () => {
  for (const p of ['/api/state', '/api/editors', '/app.js', '/lab.js']) assert.equal((await get(p)).status, 401, p);
  assert.match(await (await get('/')).text(), /Send code/); assert.equal((await post('/api/seats', {changes: []})).status, 401); assert.equal((await get('/health')).status, 200);
  for (const p of ['/../server/app.js', '/%2e%2e/package.json', '/package.json', '/fonts/../../lab.yml']) assert.ok([401, 404].includes((await get(p)).status), p);
});
test('the CDN cannot keep pages that need a sign-in, and releases get new addresses', {skip}, async () => {
  for (const p of ['/app.js', '/layout.js', '/vendor/three.min.js']) assert.match((await get(p, 'viewer')).headers.get('cache-control'), /private/, p);
  for (const w of [undefined, 'viewer']) assert.doesNotMatch(await (await get('/', w)).text(), /(src|href)="[^"]+\.(js|css|png|webp)"/);
});
test('codes: only Coditas addresses, five tries, one use', {skip}, async () => {
  for (const e of ['a@gmail.com', 'a@coditas.com.evil.com', 'x@evil.com,a@coditas.com', 'a b@coditas.com', '"a"@coditas.com', 'a\n@coditas.com']) assert.equal((await post('/api/login', {email: e})).status, 400, e);
  let code; const log = console.log; console.log = s => { code = /: (\d{6})$/.exec(s)?.[1] };
  try {
    await post('/api/login', {email: 'New.Person@coditas.com'}); const good = code, bad = good === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) assert.equal((await post('/api/verify', {email: 'new.person@coditas.com', code: bad})).status, 401);
    assert.equal((await post('/api/verify', {email: 'new.person@coditas.com', code: good})).status, 401, 'locked after five tries');
    await post('/api/login', {email: 'new.person@coditas.com'}); const r = await post('/api/verify', {email: 'new.person@coditas.com', code}); assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
    assert.equal((await post('/api/verify', {email: 'new.person@coditas.com', code})).status, 401, 'one use');
    await post('/api/login', {email: 'new.person@coditas.com'}); await post('/api/login', {email: 'new.person@coditas.com'}); assert.equal((await post('/api/login', {email: 'new.person@coditas.com'})).status, 429);
  } finally { console.log = log }
});
test('viewers cannot change anything, the admin can add editors', {skip}, async () => {
  const c = {changes: [{k: 'n1:2', from: V, to: {p: 'Bo Test', t: '', s: 'taken'}}], text: 'x'};
  assert.equal((await post('/api/seats', c, 'viewer')).status, 403); assert.equal((await post('/api/seats', c, 'editor')).status, 403); assert.equal((await post('/api/editors', {email: 'viewer@coditas.com'}, 'viewer')).status, 403);
  assert.equal((await post('/api/editors', {email: 'editor@coditas.com'}, 'admin')).status, 200); assert.equal((await post('/api/seats', c, 'editor')).status, 200); assert.equal((await seat('n1:2')).p, 'Bo Test');
  assert.equal((await post('/api/seats', c, 'editor', {'Content-Type': 'text/plain'})).status, 415);
});
test('a save is all or nothing and refuses stale seats', {skip}, async () => {
  const r = await post('/api/seats', {text: 'x', changes: [{k: 'n1:3', from: V, to: {p: 'Cy Test', t: '', s: 'taken'}}, {k: 'n1:1', from: V, to: V}]}, 'admin'); assert.equal(r.status, 409); assert.equal((await r.json()).clash, 'n1:1'); assert.equal((await seat('n1:3')).s, 'vacant');
  const same = who => post('/api/seats', {text: who, changes: [{k: 'n2:1', from: V, to: {p: who, t: '', s: 'taken'}}]}, 'admin'); const out = await Promise.all(['A', 'B', 'C', 'D'].map(same)); assert.deepEqual(out.map(x => x.status).sort(), [200, 409, 409, 409]);
  for (const c of [[{k: 'n9:1', from: V, to: V}], [{k: 'n1:999', from: V, to: V}], [{k: 'n1:3', from: V, to: {p: '', t: '', s: 'gone'}}], [{k: 'n1:3', from: V, to: {p: 'x'.repeat(500), t: '', s: 'taken'}}], []]) assert.equal((await post('/api/seats', {text: 'x', changes: c}, 'admin')).status, 400);
});
test('rooms and activity', {skip}, async () => {
  assert.equal((await post('/api/room', {name: 'N-1', who: 'Design'}, 'editor')).status, 200); const s = await (await get('/api/state', 'viewer')).json(); assert.equal(s.rooms['N-1'].who, 'Design'); assert.equal(s.log[0].by, 'editor@coditas.com'); assert.equal((await (await get('/api/state?rev=' + s.rev, 'viewer')).json()).same, true);
});
