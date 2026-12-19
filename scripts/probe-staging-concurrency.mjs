#!/usr/bin/env node
/**
 * Hosted concurrency probe for HP-006 and HP-007 — STAGING ONLY.
 *
 * Runs the ledger RPCs from many simultaneous database sessions against a
 * synthetic user, checks the outcome, and deletes the user (everything it owns
 * cascades). It proves what PGlite cannot: real parallel transactions on the
 * hosted PostgreSQL.
 *
 *   DATABASE_URL=<staging pooler url> PROBE_EXPECT_REF=<staging ref> \
 *     node scripts/probe-staging-concurrency.mjs
 *
 * Refuses to run unless the connection user names PROBE_EXPECT_REF, and refuses
 * outright when that ref equals PRODUCTION_SUPABASE_PROJECT_REF or the
 * production ref in .env (NEXT_PUBLIC_SUPABASE_URL). Never point it at
 * production: it writes.
 */

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const url = process.env.DATABASE_URL;
const expected = process.env.PROBE_EXPECT_REF;
if (!url || !expected) throw new Error('DATABASE_URL and PROBE_EXPECT_REF are required.');
const user = decodeURIComponent(new URL(url).username);
if (!user.endsWith(`.${expected}`))
  throw new Error('DATABASE_URL is not the expected project.');
const productionRefs = new Set(
  [process.env.PRODUCTION_SUPABASE_PROJECT_REF].filter(Boolean),
);
if (existsSync('.env')) {
  const line = readFileSync('.env', 'utf8')
    .split('\n')
    .find((l) => l.startsWith('NEXT_PUBLIC_SUPABASE_URL='));
  const host = line && new URL(line.split('=')[1].replace(/^"|"$/g, '')).hostname;
  if (host) productionRefs.add(host.split('.')[0]);
}
if (productionRefs.has(expected))
  throw new Error('Refusing: that is the production project.');

const psql = (sql) =>
  new Promise((resolve) => {
    const child = spawn('psql', ['-X', '-tA', '-v', 'ON_ERROR_STOP=1', url, '-c', sql]);
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
const one = async (sql) => {
  const r = await psql(sql);
  if (r.code !== 0) throw new Error(r.err.split('\n')[0]);
  return r.out;
};

const userId = randomUUID();
const tx = (requestId, amount) =>
  `select public.create_transaction_idempotent('${userId}','${requestId}','expense',${amount},'PHP',current_date,'${'ACCOUNT'}',null,null,null,'probe',null,null,null)`;

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name} — ${detail}`);
};

try {
  await one(
    `insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
     values ('${userId}','00000000-0000-0000-0000-000000000000','authenticated','authenticated',
             'probe-${userId.slice(0, 8)}@example.test', now(), now())`,
  );
  const account = await one(
    `select public.create_account('${userId}','Probe wallet','cash','asset','PHP',1000.00,null)`,
  );
  const call = (requestId, amount) =>
    psql(tx(requestId, amount).replace('ACCOUNT', account));

  // HP-006: one request id, 12 simultaneous sessions, one ledger row.
  const key = randomUUID();
  const same = await Promise.all(Array.from({ length: 12 }, () => call(key, '100.00')));
  const ids = new Set(same.filter((r) => r.code === 0).map((r) => r.out));
  // create_account records the opening balance as its own entry; count only
  // the probe's entries.
  const rows = await one(
    `select count(*) from public.transactions where user_id='${userId}' and merchant_name='probe'`,
  );
  record(
    'HP-006 concurrent replay creates one entry',
    rows === '1' && ids.size === 1,
    `${same.filter((r) => r.code === 0).length}/12 calls returned, ${ids.size} distinct id, ${rows} row`,
  );

  // HP-006: same key, different payload, is refused.
  const mismatch = await call(key, '999.00');
  record(
    'HP-006 mismatched payload on a used key is refused',
    mismatch.code !== 0,
    mismatch.code !== 0
      ? mismatch.err.split('\n')[0].replace(/^ERROR:\s*/, '')
      : 'accepted',
  );

  // HP-007: 12 distinct entries at once (the session pooler allows 15 clients); the stored balance must equal the
  // ledger (no lost update in recalculate_account_balance).
  const distinct = await Promise.all(
    Array.from({ length: 12 }, () => call(randomUUID(), '10.25')),
  );
  const okCount = distinct.filter((r) => r.code === 0).length;
  const errors = [
    ...new Set(distinct.filter((r) => r.code !== 0).map((r) => r.err.split('\n')[0])),
  ];
  if (errors.length) console.log('  distinct-key errors:', errors.join(' | '));
  const balance = await one(
    `select current_balance::text from public.accounts where id='${account}'`,
  );
  const derived = await one(`select public.derive_account_balance('${account}')::text`);
  const expectedBalance = (1000 - 100 - okCount * 10.25).toFixed(2);
  record(
    'HP-007 concurrent writes leave stored balance equal to the ledger',
    okCount === 12 &&
      Number(balance) === Number(expectedBalance) &&
      Number(derived) === Number(balance),
    `${okCount}/12 ok, stored ${balance}, derived ${derived}, expected ${expectedBalance}`,
  );

  // HP-045: refunds of one purchase raced from 6 sessions. Each asks for
  // 30.00 of a 100.00 purchase, so at most 3 can succeed.
  const purchase = await one(
    `select public.create_transaction('${userId}','expense',100.00,'PHP',current_date,'${account}')`,
  );
  const refunds = await Promise.all(
    Array.from({ length: 6 }, () =>
      psql(
        `select public.create_transaction('${userId}','refund',30.00,'PHP',current_date,null,'${account}',null,null,null,null,null,'${purchase}')`,
      ),
    ),
  );
  const refunded = await one(
    `select coalesce(sum(amount),0)::text from public.transactions where refund_of_transaction_id='${purchase}'`,
  );
  const refusedOk = refunds
    .filter((r) => r.code !== 0)
    .every((r) => r.err.includes('REFUND_EXCEEDS_ORIGINAL'));
  record(
    'HP-045 concurrent refunds never exceed the purchase',
    Number(refunded) === 90 && refusedOk,
    `${refunds.filter((r) => r.code === 0).length}/6 accepted, refunded ${refunded} of 100.00`,
  );
} finally {
  const cleanup = await psql(`delete from auth.users where id='${userId}'`);
  const left = await psql(
    `select count(*) from public.accounts where user_id='${userId}'`,
  );
  console.log(
    `cleanup: ${cleanup.code === 0 ? 'user deleted' : cleanup.err.split('\n')[0]}; accounts left ${left.out}`,
  );
}

assert.ok(results.length === 4 && results.every((r) => r.ok), 'probe failed');
