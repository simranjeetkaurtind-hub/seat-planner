// Runs on every deploy. Creates missing tables and, only while there are no seats, loads the encrypted starting data.
import {readFile} from 'node:fs/promises';
import {createDecipheriv} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {pool, tx, TABLES} from './db.js';

const file = fileURLToPath(new URL('./seed.enc', import.meta.url));

async function startingData() {
  if (process.env.SEED_FILE) return JSON.parse(await readFile(process.env.SEED_FILE, 'utf8'));
  const raw = await readFile(file).catch(() => null);
  if (!raw || !process.env.SEED_KEY) return null;
  const d = createDecipheriv('aes-256-gcm', Buffer.from(process.env.SEED_KEY, 'hex'), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
}

await tx(async c => {
  await c.query('select pg_advisory_xact_lock(4021)');
  await c.query(TABLES);
  if ((await c.query('select 1 from seat limit 1')).rowCount) return console.log('Seats are already loaded. Nothing imported.');
  const s = await startingData();
  if (!s) return console.log('No starting data. The planner has no seats yet.');
  for (const x of s.seats) await c.query('insert into seat values ($1,$2,$3,$4,$5)', [x.floor, x.no, x.person, x.team, x.status]);
  for (const r of s.rooms) await c.query('insert into room values ($1,$2,$3,$4,$5)', [r.name, r.floor, r.kind, r.size, r.used_by]);
  for (const a of s.activity || []) await c.query('insert into activity (at, text, changes) values ($1,$2,$3)', [a.at, a.text, a.changes]);
  console.log(`Imported ${s.seats.length} seats, ${s.rooms.length} rooms and ${(s.activity || []).length} activity entries.`);
});
await pool.end();
