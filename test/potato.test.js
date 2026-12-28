// Potato sign-in against a stand-in login service. Needs a throwaway DATABASE_URL.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {generateKeyPair, exportJWK, SignJWT} from 'jose';

const skip = !process.env.DATABASE_URL && 'no DATABASE_URL';
let base, server, idp, pool, keys, other, claims, tweak, seen;
const get = (path, cookie) => fetch(base + path, {redirect: 'manual', headers: cookie ? {Cookie: cookie} : {}});
async function trip(change = {}, opt = {}) { // goes to Potato and comes back
  tweak = opt; const r = await get('/auth/login'), to = new URL(r.headers.get('location')), memo = r.headers.get('set-cookie').split(';')[0]; seen = to.searchParams;
  claims = {email: 'some.person@coditas.com', nonce: seen.get('nonce'), ...change};
  return get('/auth/callback?code=abc&state=' + (opt.state ?? seen.get('state')), opt.noCookie ? '' : memo);
}
before(async () => {
  if (skip) return; keys = await generateKeyPair('RS256'); other = await generateKeyPair('RS256'); const jwk = {...await exportJWK(keys.publicKey), kid: 'k', alg: 'RS256'};
  idp = http.createServer(async (q, s) => {
    const me = 'http://127.0.0.1:' + idp.address().port, json = (v, c = 200) => { s.statusCode = c; s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify(v)) };
    if (q.url.endsWith('openid-configuration')) return json({issuer: me, authorization_endpoint: me + '/authorize', token_endpoint: me + '/token', jwks_uri: me + '/jwks'});
    if (q.url === '/jwks') return json({keys: [jwk]});
    let b = ''; for await (const p of q) b += p; const f = new URLSearchParams(b);
    if (q.headers.authorization !== 'Basic ' + Buffer.from('cid:shh').toString('base64') || createHash('sha256').update(f.get('code_verifier')).digest('base64url') !== seen.get('code_challenge')) return json({error: 'invalid_grant'}, 400);
    json({access_token: 'x', id_token: await new SignJWT(claims).setProtectedHeader({alg: 'RS256', kid: 'k'}).setSubject('1').setIssuer(tweak.iss || me).setAudience(tweak.aud || 'cid').setExpirationTime(tweak.exp || '5m').sign((tweak.badKey ? other : keys).privateKey)});
  });
  await new Promise(r => idp.listen(0, '127.0.0.1', r)); const d = await import('../server/db.js'); pool = d.pool; await pool.query(d.TABLES);
  const {createApp} = await import('../server/app.js'); server = createApp(); await new Promise(r => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => { if (skip) return; for (const s of [server, idp]) { s.close(); s.closeAllConnections() } await pool.end() });

test('without a client, there is no Potato button', {skip}, async () => { assert.doesNotMatch(await (await get('/')).text(), /<main data-potato>/); assert.equal((await get('/auth/login')).status, 404) });
test('a Coditas person gets in', {skip}, async () => {
  Object.assign(process.env, {POTATO_ISSUER: 'http://127.0.0.1:' + idp.address().port, POTATO_CLIENT_ID: 'cid', POTATO_CLIENT_SECRET: 'shh', LAB_URL: base});
  assert.match(await (await get('/')).text(), /<main data-potato>/); const r = await trip(); assert.equal(r.headers.get('location'), '/'); assert.equal(seen.get('redirect_uri'), base + '/auth/callback');
  const c = r.headers.getSetCookie().find(x => x.startsWith('seat_session=')).split(';')[0]; const s = await (await get('/api/state', c)).json(); assert.equal(s.me.email, 'some.person@coditas.com'); assert.equal(s.me.canEdit, false);
});
test('a token without a nonce is accepted', {skip}, async () => { assert.equal((await trip({nonce: undefined})).headers.get('location'), '/') });
test('everyone else is refused', {skip}, async () => {
  const cases = {gmail: [{email: 'a@gmail.com'}], lookalike: [{email: 'a@coditas.com.evil.com'}], unverified: [{email_verified: false}], 'no email': [{email: undefined}], nonce: [{nonce: 'x'}], state: [{}, {state: 'x'}], 'other browser': [{}, {noCookie: true}], audience: [{}, {aud: 'z'}], issuer: [{}, {iss: 'https://evil'}], signature: [{}, {badKey: true}], expired: [{}, {exp: '-5m'}]};
  for (const [n, a] of Object.entries(cases)) { const r = await trip(...a); assert.match(r.headers.get('location'), /^\/\?problem=/, n); assert.ok(!r.headers.getSetCookie().some(x => x.startsWith('seat_session=')), n) }
});
