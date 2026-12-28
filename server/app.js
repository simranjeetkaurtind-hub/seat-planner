// Serves the page and its API. Everything with seat data needs a signed-in @coditas.com address.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash, createHmac, randomBytes, randomInt, timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {pool, tx} from './db.js';
import {sendCode} from './mail.js';
import {begin, finish, potatoOn} from './potato.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = {html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2'};
const OPEN = new Set(['login.html', 'login.js', 'fonts.css', 'dark.png', 'lite.png', 'hero.webp']), PAGES = new Set([...OPEN, 'app.js', 'scene.js', 'layout.js', 'suggest.js', 'lab.js', 'vendor/three.min.js']);
const STATUS = ['taken', 'vacant', 'held', 'blocked'], DAYS = 30, COOKIE = 'seat_session';
const ADMINS = () => (process.env.ADMIN_EMAIL || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const pepper = randomBytes(32); // codes last 10 minutes, so losing this on a restart only means asking for a new one

class Refuse extends Error { constructor(status, body) { super(body.error || 'refused'); this.status = status; this.body = body } }
const refuse = (status, error, more) => { throw new Refuse(status, {error, ...more}) };
const hash = s => createHash('sha256').update(s).digest('hex'), codeHash = (email, code) => createHmac('sha256', pepper).update(email + ':' + code).digest('hex');
const text = (v, max = 120) => typeof v === 'string' && v.length <= max ? v.trim() : refuse(400, 'That text is missing or too long.');
const address = v => { const e = text(v, 100).toLowerCase(); return /^[a-z0-9][a-z0-9._+-]*@coditas\.com$/.test(e) ? e : refuse(400, 'Use your @coditas.com email address.') };

// ---------- limits, kept in memory
const hits = new Map();
function limit(key, max, minutes) {
  const now = Date.now(), l = (hits.get(key) || []).filter(t => now - t < minutes * 6e4);
  if (l.length >= max) refuse(429, 'Too many tries. Wait a while and try again.');
  l.push(now); hits.set(key, l);
}
setInterval(() => { const old = Date.now() - 36e5; for (const [k, l] of hits) if (l[l.length - 1] < old) hits.delete(k) }, 6e5).unref();

async function body(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) refuse(415, 'Send JSON.'); // also stops other sites posting forms here
  const parts = []; let n = 0;
  for await (const p of req) { n += p.length; if (n > 3e5) refuse(413, 'That is too large.'); parts.push(p) }
  let v; try { v = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { refuse(400, 'That was not valid JSON.') }
  return v && typeof v === 'object' && !Array.isArray(v) ? v : refuse(400, 'Send a JSON object.');
}

const read = (req, name) => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1), token = req => read(req, COOKIE);
async function who(req) {
  const t = token(req); if (!t) return null;
  const email = (await pool.query('select email from session where token_hash = $1 and expires > now()', [hash(t)])).rows[0]?.email; if (!email) return null;
  const admin = ADMINS().includes(email);
  return {email, admin, canEdit: admin || (await pool.query('select 1 from editor where email = $1', [email])).rowCount > 0};
}
const cookie = (value, age, name = COOKIE, path = '/') => `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.LAB_ENV ? '; Secure' : ''}`;
async function newSession(email) {
  const t = randomBytes(32).toString('base64url');
  await pool.query('delete from session where expires < now()'); await pool.query(`insert into session values ($1,$2, now() + $3 * interval '1 day')`, [hash(t), email, DAYS]);
  return cookie(t, DAYS * 86400);
}
const go = (res, to, cookies) => { res.statusCode = 302; res.setHeader('Cache-Control', 'no-store'); if (cookies) res.setHeader('Set-Cookie', cookies); res.setHeader('Location', to); res.end() };
const TRIP = ['seat_potato', '/auth/'];
const bump = async c => Number((await c.query('update meta set rev = rev + 1 where id = 1 returning rev')).rows[0].rev);

const record = v => {
  const r = {p: text(v?.p), t: text(v?.t), s: STATUS.includes(v?.s) ? v.s : refuse(400, 'Unknown seat status.')};
  if (r.s === 'taken' && !r.p && !r.t) refuse(400, 'An occupied seat needs a person or a team.');
  return r.s === 'vacant' ? {p: '', t: '', s: 'vacant'} : r;
};

const API = {
  'POST /api/login': {open: true, async run(req) {
    const email = address((await body(req)).email);
    limit('ip:' + (req.headers['cf-connecting-ip'] || req.socket.remoteAddress), 12, 60); limit('mail:' + email, 4, 60); limit('all', 60, 60);
    const code = String(randomInt(1e6)).padStart(6, '0');
    await pool.query(`insert into login_code (email, code_hash, expires) values ($1,$2, now() + interval '10 minutes') on conflict (email) do update set code_hash = excluded.code_hash, expires = excluded.expires, tries = 0`, [email, codeHash(email, code)]);
    try { await sendCode(email, code) } catch (e) { console.error('code not sent:', e.message); refuse(502, 'The code could not be sent. Try again in a few minutes.') }
    return {ok: true};
  }},
  'POST /api/verify': {open: true, async run(req, res) {
    const b = await body(req), email = address(b.email), code = text(b.code, 12).replace(/\s/g, '');
    limit('try:' + (req.headers['cf-connecting-ip'] || req.socket.remoteAddress), 40, 60);
    const row = (await pool.query('update login_code set tries = tries + 1 where email = $1 and expires > now() and tries < 5 returning code_hash', [email])).rows[0];
    if (!row || !timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(codeHash(email, code)))) refuse(401, 'That code is wrong or has expired. Check it, or ask for a new one.');
    if (!(await pool.query('delete from login_code where email = $1 and code_hash = $2', [email, row.code_hash])).rowCount) refuse(401, 'That code was already used. Ask for a new one.');
    res.setHeader('Set-Cookie', await newSession(email)); return {ok: true};
  }},
  'POST /api/logout': {open: true, async run(req, res) { await body(req); const t = token(req); if (t) await pool.query('delete from session where token_hash = $1', [hash(t)]); res.setHeader('Set-Cookie', cookie('', 0)); return {ok: true} }},

  'GET /api/state': {async run(req, res, me, url) {
    const rev = Number((await pool.query('select rev from meta')).rows[0].rev);
    if (url.searchParams.get('rev') === String(rev)) return {rev, me, same: true};
    const [s, r, l] = await Promise.all([pool.query('select floor, no, person, team, status from seat'), pool.query('select * from room'), pool.query('select * from activity order by id desc limit 200')]);
    const seats = {n1: {}, n2: {}}; for (const x of s.rows) (seats[x.floor] ??= {})[x.no] = {p: x.person, t: x.team, s: x.status};
    return {rev, me, seats, rooms: Object.fromEntries(r.rows.map(x => [x.name, {f: x.floor, kind: x.kind, size: x.size, who: x.used_by}])), log: l.rows.map(x => ({id: x.id, at: x.at, by: x.by_email, text: x.text, ch: x.changes}))};
  }},
  'POST /api/seats': {edit: true, async run(req, res, me) {
    const b = await body(req), note = text(b.text, 400), list = Array.isArray(b.changes) && b.changes.length && b.changes.length <= 600 ? b.changes : refuse(400, 'No changes were sent.');
    const ch = list.map(c => { const m = /^(n[12]):(\d{1,4})$/.exec(c?.k) || refuse(400, 'Unknown seat.'); return {k: c.k, f: m[1], no: +m[2], from: c.from, to: record(c.to)} });
    if (new Set(ch.map(c => c.k)).size !== ch.length) refuse(400, 'The same seat was sent twice.');
    return tx(async c => {
      // lock every seat in one fixed order, then check nobody changed it since the page was drawn
      const now = new Map((await c.query('select floor, no, person, team, status from seat where (floor, no) in (select * from unnest($1::text[], $2::int[])) order by floor, no for update', [ch.map(x => x.f), ch.map(x => x.no)])).rows.map(r => [r.floor + ':' + r.no, {p: r.person, t: r.team, s: r.status}]));
      for (const x of ch) { const cur = now.get(x.k) || refuse(400, 'Unknown seat.'); if (cur.p !== x.from?.p || cur.t !== x.from?.t || cur.s !== x.from?.s) refuse(409, 'That seat was just changed.', {clash: x.k, now: cur}) }
      for (const x of ch) await c.query('update seat set person = $3, team = $4, status = $5 where floor = $1 and no = $2', [x.f, x.no, x.to.p, x.to.t, x.to.s]);
      const say = o => [o.p, o.t, {taken: 'Occupied', vacant: 'Vacant', held: 'Held', blocked: 'Blocked'}[o.s]].filter(Boolean).join(', ');
      await c.query('insert into activity (by_email, text, changes) values ($1,$2,$3)', [me.email, note, Object.fromEntries(ch.map(x => [x.k, [say(now.get(x.k)), say(x.to)]]))]);
      return {rev: await bump(c)};
    });
  }},
  'POST /api/room': {edit: true, async run(req, res, me) {
    const b = await body(req), name = text(b.name), by = text(b.who);
    return tx(async c => { if (!(await c.query('update room set used_by = $2 where name = $1', [name, by])).rowCount) refuse(400, 'Unknown room.');
      await c.query('insert into activity (by_email, text) values ($1,$2)', [me.email, `${name} is now used by ${by || 'nobody'}`]); return {rev: await bump(c)} });
  }},
  'GET /api/editors': {admin: true, async run() { return {admins: ADMINS(), editors: (await pool.query('select email from editor order by email')).rows.map(r => r.email)} }},
  'POST /api/editors': {admin: true, async run(req, res, me) {
    const b = await body(req), email = address(b.email);
    b.remove === true ? await pool.query('delete from editor where email = $1', [email]) : await pool.query('insert into editor (email, added_by) values ($1,$2) on conflict do nothing', [email, me.email]);
    return API['GET /api/editors'].run();
  }}
};

async function page(res, name, cache) {
  const data = await readFile(PUBLIC + name).catch(() => null); if (!data) refuse(404, 'Not found.');
  res.setHeader('Content-Type', TYPES[name.split('.').pop()]); res.setHeader('Cache-Control', cache); res.end(data);
}

// The lab's CDN keeps scripts and images for hours, so every release gives them new addresses.
const VERSION = (process.env.LAB_COMMIT_SHA || '').slice(0, 10) || Date.now().toString(36);
async function html(res, name) {
  let s = await readFile(PUBLIC + name, 'utf8'); if (name === 'login.html' && !potatoOn()) s = s.replace(/<!--potato-->.*?<!--\/potato-->/s, '');
  res.setHeader('Content-Type', TYPES.html); res.setHeader('Cache-Control', 'no-store'); res.end(s.replace(/(src|href)="([\w/.-]+\.(?:js|css|png|webp))"/g, `$1="$2?v=${VERSION}"`));
}

export function createApp() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local'), path = url.pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      if (path === '/health') { await pool.query('select 1'); res.setHeader('Content-Type', 'application/json'); return res.end('{"ok":true}') }
      const route = API[req.method + ' ' + path];
      if (route) {
        const me = route.open ? null : await who(req);
        if (!route.open && !me) refuse(401, 'Sign in again.');
        if (route.edit && !me.canEdit || route.admin && !me.admin) refuse(403, 'You can view seats but not change them.');
        const out = await route.run(req, res, me, url); res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); return res.end(JSON.stringify(out));
      }
      if (path === '/auth/login' && req.method === 'GET' && potatoOn()) {
        try { const s = await begin(); return go(res, s.url, cookie(s.memo, 600, ...TRIP)) } catch (e) { console.error('Potato sign-in not started:', e.message); return go(res, '/?problem=potato') }
      }
      if (path === '/auth/callback' && req.method === 'GET' && potatoOn()) {
        const clear = cookie('', 0, ...TRIP);
        try { return go(res, '/', [await newSession(await finish(url.searchParams, read(req, TRIP[0]))), clear]) } catch (e) { console.error('Potato sign-in refused:', e.message); return go(res, e.notCoditas ? '/?problem=address' : '/?problem=potato', clear) }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD' || path.startsWith('/api/')) refuse(404, 'Not found.');
      const name = path.slice(1);
      if (name === '') return await html(res, await who(req) ? 'index.html' : 'login.html');
      if (/^fonts\/[a-z0-9-]+\.woff2$/.test(name)) return await page(res, name, 'public, max-age=604800');
      if (!PAGES.has(name)) refuse(404, 'Not found.');
      if (!OPEN.has(name) && !await who(req)) refuse(401, 'Sign in again.');
      await page(res, name, OPEN.has(name) ? 'public, max-age=3600' : name.startsWith('vendor/') ? 'private, max-age=604800' : 'private, no-store'); // private: the CDN must never hold what needs a sign-in
    } catch (e) {
      if (!(e instanceof Refuse)) console.error(req.method, path, e.message);
      if (res.headersSent) return res.end();
      res.statusCode = e instanceof Refuse ? e.status : 500; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(e instanceof Refuse ? e.body : {error: 'Something went wrong. Try again.'}));
    }
  });
}
