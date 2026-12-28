{
const $ = id => document.getElementById(id);
async function send(form, path, body) {
  const b = form.querySelector('button'); $('err').textContent = ''; b.disabled = true;
  try { const r = await fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}), v = await r.json().catch(() => ({})); if (!r.ok) throw new Error(v.error || 'Something went wrong. Try again.'); return true }
  catch (e) { $('err').textContent = e instanceof TypeError ? 'No connection. Check your internet and try again.' : e.message } finally { b.disabled = false }
}
const email = () => $('email').value.trim();
const potato = document.querySelector('main').hasAttribute('data-potato'), start = p => { $('go').hidden = !p; $('f1').hidden = p; $('f2').hidden = true; if (!p) $('email').focus() };
if (potato) { start(true); $('mail').onclick = () => { $('err').textContent = ''; start(false) } }
const problem = new URLSearchParams(location.search).get('problem');
if (problem) { $('err').textContent = problem === 'address' ? 'That account is not a Coditas email address. Sign in with your @coditas.com account.' : 'Potato sign-in did not finish. Try again, or get a code by email.'; history.replaceState(null, '', '/') }
$('f1').onsubmit = async e => { e.preventDefault(); if (await send(e.target, '/api/login', {email: email()})) { $('f1').hidden = true; $('f2').hidden = false; $('sent').textContent = `We sent a code to ${email()}. It works for 10 minutes. Check spam if you don't see it.`; $('code').focus() } };
$('f2').onsubmit = async e => { e.preventDefault(); if (await send(e.target, '/api/verify', {email: email(), code: $('code').value})) location.reload() };
$('again').onclick = () => { $('code').value = ''; $('err').textContent = ''; start(potato) };
}
