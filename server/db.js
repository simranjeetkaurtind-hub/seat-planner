import pg from 'pg';

export const pool = new pg.Pool({connectionString: process.env.DATABASE_URL, max: 8});
pool.on('error', e => console.error('database connection lost:', e.message));

export async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r }
  catch (e) { await c.query('rollback').catch(() => {}); throw e }
  finally { c.release() }
}

export const TABLES = `
create table if not exists seat (floor text not null, no int not null, person text not null default '', team text not null default '', status text not null check (status in ('taken','vacant','held','blocked')), primary key (floor, no));
create table if not exists room (name text primary key, floor text not null, kind text not null default '', size text not null default '', used_by text not null default '');
create table if not exists activity (id bigserial primary key, at timestamptz not null default now(), by_email text not null default '', text text not null, changes jsonb not null default '{}');
create table if not exists editor (email text primary key, added_by text not null default '', at timestamptz not null default now());
create table if not exists session (token_hash text primary key, email text not null, expires timestamptz not null);
create table if not exists login_code (email text primary key, code_hash text not null, expires timestamptz not null, tries int not null default 0);
create table if not exists meta (id int primary key check (id = 1), rev bigint not null default 1);
insert into meta (id) values (1) on conflict do nothing;`;
