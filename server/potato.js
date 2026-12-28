// Sign-in with Potato, the Coditas login service: OpenID Connect code flow with PKCE.
import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {createRemoteJWKSet, jwtVerify} from 'jose';

const issuer = () => (process.env.POTATO_ISSUER || 'https://potato.coditas.org').replace(/\/$/, '');
const callback = () => `${process.env.LAB_URL}/auth/callback`;
export const potatoOn = () => Boolean(process.env.POTATO_CLIENT_ID && process.env.POTATO_CLIENT_SECRET && process.env.LAB_URL);

let found; // Potato's addresses and keys, read once and again after a failure
const discover = () => found ??= (async () => {
  const r = await fetch(issuer() + '/.well-known/openid-configuration', {signal: AbortSignal.timeout(10000)}); if (!r.ok) throw new Error('discovery answered ' + r.status);
  const c = await r.json(); if (c.issuer.replace(/\/$/, '') !== issuer()) throw new Error('discovery names another issuer: ' + c.issuer);
  return {...c, keys: createRemoteJWKSet(new URL(c.jwks_uri))};
})().catch(e => { found = undefined; throw e });

const rand = () => randomBytes(32).toString('base64url');
export async function begin() {
  const c = await discover(), state = rand(), nonce = rand(), verifier = rand(), u = new URL(c.authorization_endpoint);
  for (const [k, v] of Object.entries({client_id: process.env.POTATO_CLIENT_ID, response_type: 'code', scope: 'openid email profile', redirect_uri: callback(), state, nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'})) u.searchParams.set(k, v);
  return {url: u.href, memo: [state, nonce, verifier].join('.')};
}

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Returns the person's checked @coditas.com address, or throws.
export async function finish(params, memo) {
  const [state, nonce, verifier] = (memo || '').split('.');
  if (!verifier || !same(state, params.get('state') || '')) throw new Error('the sign-in was not started in this browser, or took too long');
  if (params.get('error') || !params.get('code')) throw new Error('Potato answered ' + (params.get('error') || 'without a code'));
  const c = await discover(), id = process.env.POTATO_CLIENT_ID, secret = process.env.POTATO_CLIENT_SECRET, basic = (c.token_endpoint_auth_methods_supported || ['client_secret_basic']).includes('client_secret_basic');
  const form = new URLSearchParams({grant_type: 'authorization_code', code: params.get('code'), redirect_uri: callback(), code_verifier: verifier, ...(basic ? {} : {client_id: id, client_secret: secret})});
  const r = await fetch(c.token_endpoint, {method: 'POST', body: form, signal: AbortSignal.timeout(10000), headers: basic ? {Authorization: 'Basic ' + Buffer.from(encodeURIComponent(id) + ':' + encodeURIComponent(secret)).toString('base64')} : {}});
  const t = await r.json().catch(() => ({})); if (!r.ok || !t.id_token) throw new Error(`token request answered ${r.status} ${t.error || ''}`);
  const {payload} = await jwtVerify(t.id_token, c.keys, {issuer: c.issuer, audience: id, algorithms: ['RS256', 'RS384', 'RS512', 'PS256', 'ES256', 'ES384', 'EdDSA'], clockTolerance: 30, requiredClaims: ['exp', 'sub']});
  // Potato does not list nonce among its claims, so it may be absent. State and PKCE already tie the answer to this browser.
  if (payload.nonce !== undefined && payload.nonce !== nonce) throw new Error('the ID token belongs to another sign-in');
  let who = payload;
  if (!who.email && c.userinfo_endpoint) { const u = await fetch(c.userinfo_endpoint, {headers: {Authorization: 'Bearer ' + t.access_token}, signal: AbortSignal.timeout(10000)}); who = u.ok ? await u.json() : {}; if (who.sub !== payload.sub) throw new Error('user info is for another person') }
  const email = String(who.email || '').toLowerCase();
  if (who.email_verified === false || !/^[a-z0-9][a-z0-9._+-]*@coditas\.com$/.test(email)) throw Object.assign(new Error('not a Coditas address'), {notCoditas: true});
  return email;
}
