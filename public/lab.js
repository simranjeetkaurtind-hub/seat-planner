// Gives app.js its database, sign-in and downloads from this app's own server.
{
const subs = {}, tell = (p, v) => (subs[p] || []).forEach(f => f(v)), on = (p, f, now) => { (subs[p] ??= []).push(f); if (now) setTimeout(() => f(now()), 0) };
const snap = data => ({exists: data !== undefined, metadata: {fromCache: false}, data: () => data, docs: []});
let S = null, me = null, started, failures = 0;
async function call(path, body) {
  const r = await fetch(path, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {cache: 'no-store'}), v = await r.json().catch(() => ({}));
  if (r.status === 401) { location.reload(); await new Promise(() => {}) }
  if (!r.ok) throw Object.assign(new Error(v.error || 'Failed'), {status: r.status, body: v}); return v;
}
const read = p => p.startsWith('seats/') ? (Object.keys(S.seats[p.slice(6)] || {}).length ? {s: S.seats[p.slice(6)]} : undefined) : p === 'rooms/all' ? {r: S.rooms} : undefined;
const logs = () => ({docs: [snap({e: Object.fromEntries(S.log.map(x => [x.id, x]))})]});
async function pull() {
  const v = await call('/api/state' + (S ? '?rev=' + S.rev : '')); me = v.me; failures = 0;
  if (!v.same) { S = v; for (const p of ['seats/n1', 'seats/n2', 'rooms/all']) tell(p, snap(read(p))); tell('log', logs()) }
}
const loop = async () => { if (!document.hidden) await pull().catch(() => { failures++ }); setTimeout(loop, failures ? Math.min(60000, 4000 * 2 ** failures) : 4000) };
const start = () => started ??= (async () => { for (;;) { try { await pull(); break } catch { await new Promise(r => setTimeout(r, 3000)) } } setTimeout(loop, 4000); return true })();
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) pull().catch(() => {}) });

const list = {orderBy: () => list, limit: () => list, onSnapshot: f => on('log', f, logs)};
const db = {
  noEdit: 'You can view seats but not change them. Ask Simranjeet for access to edit.',
  doc: p => ({get: async () => snap(read(p)), onSnapshot: f => on(p, f, () => snap(read(p)))}),
  collection: () => list,
  // one all-or-nothing save: the server refuses it if any of the seats changed in the meantime
  saveSeats: async (changes, text) => {
    try { await call('/api/seats', {changes, text}) }
    catch (e) { if (e.status === 409) { await pull().catch(() => {}); throw {clash: e.body.clash} } if (e.status === 403) throw {code: 'invalid_argument'}; throw e }
    await pull().catch(() => {});
  },
  saveRoom: async (name, who) => { await call('/api/room', {name, who}); await pull().catch(() => {}) }
};
const nice = e => e.split('@')[0].split(/[._]/).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const user = {id: async () => me.email, can: async () => me.canEdit, profiles: async ids => Object.fromEntries(ids.map(i => [i, {name: nice(i)}]))};
const downloads = {save: async ({filename, data}) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], {type: 'text/csv'})); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) }};
window.claude = {use: async n => n === 'sample' ? null : (await start(), {db, user, downloads}[n] || null)};

// ---------- account menu: who is signed in, who may edit, sign out
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e };
start().then(() => {
  const box = document.getElementById('acct'), open = el('button', {className: 'face', type: 'button', textContent: nice(me.email).split(' ').map(w => w[0]).slice(0, 2).join('')}); open.setAttribute('aria-label', 'Account'); open.setAttribute('aria-expanded', 'false');
  const menu = el('div', {id: 'menu', hidden: true}), show = v => { menu.hidden = !v; open.setAttribute('aria-expanded', v) };
  const out = el('button', {className: 'btn', type: 'button', textContent: 'Sign out', onclick: async () => { await call('/api/logout', {}); location.reload() }});
  menu.append(el('p', {}, el('b', {textContent: nice(me.email)}), el('span', {className: 'mute', textContent: me.admin ? 'You can change seats and choose who else can.' : me.canEdit ? 'You can change seats.' : 'You can view seats.'})));
  if (me.admin) {
    const people = el('ul', {className: 'list'}), msg = el('p', {className: 'err'}), inp = el('input', {id: 'newed', type: 'email', placeholder: 'name@coditas.com', autocomplete: 'off'});
    const draw = v => people.replaceChildren(...v.editors.map(e => el('li', {}, el('span', {textContent: e}), el('button', {type: 'button', className: 'btn', textContent: 'Remove', onclick: () => send({email: e, remove: true})}))));
    const send = async b => { msg.textContent = ''; try { draw(await call('/api/editors', b)); return true } catch (e) { msg.textContent = e.message } };
    menu.append(el('form', {onsubmit: async e => { e.preventDefault(); if (await send({email: inp.value})) inp.value = '' }}, el('label', {htmlFor: 'newed', textContent: 'Let someone change seats'}), inp, el('button', {className: 'btn pri', textContent: 'Add person'})), msg, people);
    open.addEventListener('click', () => send(null), {once: true});
  }
  menu.append(out); box.append(open, menu); open.onclick = () => show(menu.hidden);
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#acct')) show(false) }); box.addEventListener('keydown', e => { if (e.key === 'Escape') { show(false); open.focus() } });
});
}
