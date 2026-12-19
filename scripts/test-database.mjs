import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const db = new PGlite();
try {
  await db.exec(await readFile('tests/database/bootstrap.sql', 'utf8'));
  const files = (await readdir('supabase/migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const apply = async (file) => {
    try {
      await db.exec(await readFile(`supabase/migrations/${file}`, 'utf8'));
    } catch (error) {
      throw new Error(`${file}: ${error.message}`);
    }
  };
  // The 20260923 launch migrations must be safe to re-apply. They are run a
  // second time straight after the first, before later migrations redefine
  // the functions they create, so the re-run cannot undo those later changes.
  const launch = files.filter((f) => f.startsWith('20260923'));
  for (const file of files) {
    await apply(file);
    if (file === launch.at(-1)) for (const again of launch) await apply(again);
  }
  console.log('PASS: all migrations execute on isolated PostgreSQL');
  const scalar = async (sql, params = []) =>
    Object.values((await db.query(sql, params)).rows[0])[0];
  const a = randomUUID(),
    b = randomUUID();
  await db.query(
    "insert into auth.users(id,email) values($1,'a@example.test'),($2,'b@example.test')",
    [a, b],
  );
  const account = await scalar(
    "select public.create_account($1,'Wallet','cash','asset','PHP',1000)",
    [a],
  );
  const other = await scalar(
    "select public.create_account($1,'Other','cash','asset','PHP',1000)",
    [b],
  );
  for (const [kind, table, nameColumn, dateColumn] of [
    ['receivable', 'receivables', 'party_name', 'due_date'],
    ['expected_income', 'expected_income', 'source_name', 'expected_date'],
  ]) {
    const id = await scalar(
      `insert into public.${table}(user_id,${nameColumn},amount,currency_code,${dateColumn}) values($1,'Incoming fixture',10,'PHP','2026-09-23') returning id`,
      [b],
    );
    await scalar(
      "select public.record_obligation_payment($1,$2,$3,$4,10,$5,'2026-09-23')",
      [b, randomUUID(), kind, id, other],
    );
    assert.equal(
      await scalar(`select status from public.${table} where id=$1`, [id]),
      'paid',
    );
  }
  console.log('PASS: receivable and expected-income settlement');
  const bill = await scalar(
    "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Power',100,'PHP','2026-09-23') returning id",
    [a],
  );
  const pay = (key, amount, tx = null, owner = a) =>
    scalar(
      "select public.record_obligation_payment($1,$2,'bill',$3,$4,$5,'2026-09-23',$6)",
      [owner, key, bill, amount, tx ? null : account, tx],
    );
  const key = randomUUID();
  const first = await pay(key, 40);
  assert.deepEqual(await pay(key, 40), first);
  assert.equal(
    await scalar('select current_balance::text from public.accounts where id=$1', [
      account,
    ]),
    '960.00',
  );
  await assert.rejects(pay(key, 41), /REQUEST_ALREADY_USED/);
  const before = await scalar('select count(*)::int from public.transactions');
  await assert.rejects(pay(randomUUID(), 100), /EXCEEDS_OBLIGATION_REMAINING/);
  assert.equal(await scalar('select count(*)::int from public.transactions'), before);
  await assert.rejects(pay(randomUUID(), 1, null, b), /OBLIGATION_NOT_FOUND/);
  console.log(
    'PASS: payment retries, payload mismatch, rollback, and cross-user rejection',
  );
  const income = await scalar(
    "select public.create_transaction($1,'income',20,'PHP','2026-09-23',null,$2)",
    [a, account],
  );
  await assert.rejects(pay(randomUUID(), 20, income), /TRANSACTION_DIRECTION_MISMATCH/);
  const expense = await scalar(
    "select public.create_transaction($1,'expense',60,'PHP','2026-09-23',$2)",
    [a, account],
  );
  await pay(randomUUID(), 60, expense);
  assert.equal(
    await scalar('select status from public.bills where id=$1', [bill]),
    'paid',
  );
  const event = await scalar(
    "insert into public.expected_events(user_id,event_type,name,amount,currency_code,scheduled_date) values($1,'expense','Power',60,'PHP','2026-09-23') returning id",
    [a],
  );
  await assert.rejects(
    db.query('select public.fulfill_expected_event($1,$2,$3)', [a, event, income]),
    /DIRECTION_MISMATCH/,
  );
  await db.query('select public.fulfill_expected_event($1,$2,$3)', [a, event, expense]);
  await db.query('select public.fulfill_expected_event($1,$2,$3)', [a, event, expense]);
  await assert.rejects(
    db.query('select public.fulfill_expected_event($1,$2,$3)', [b, event, expense]),
    /RECORD_NOT_FOUND/,
  );
  await db.query("select public.void_transaction($1,$2,'Correction')", [a, expense]);
  assert.equal(
    await scalar('select status from public.expected_events where id=$1', [event]),
    'scheduled',
  );
  assert.equal(
    await scalar('select status from public.bills where id=$1', [bill]),
    'partially_paid',
  );
  assert.equal(
    await scalar('select current_balance::text from public.accounts where id=$1', [
      account,
    ]),
    '980.00',
  );
  await assert.rejects(
    db.query('select public.fulfill_expected_event($1,$2,$3)', [a, event, expense]),
    /TRANSACTION_NOT_CONFIRMED/,
  );
  const usd = await scalar(
    "select public.create_account($1,'USD','cash','asset','USD',100)",
    [a],
  );
  const usdExpense = await scalar(
    "select public.create_transaction($1,'expense',1,'USD','2026-09-23',$2)",
    [a, usd],
  );
  await assert.rejects(
    db.query('select public.fulfill_expected_event($1,$2,$3)', [a, event, usdExpense]),
    /CURRENCY_MISMATCH/,
  );
  console.log('PASS: settlement, recurring validation, void/reopen, and balances');
  await db.query(
    "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) select $1,'Fixture '||i,1,'PHP','2026-09-23' from generate_series(1,1001) i",
    [a],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [a]);
  await db.exec('set role authenticated');
  const obligations = await scalar("select public.read_obligations('bill')");
  assert.equal(obligations.length, 1002);
  const details = await scalar(
    "select public.read_obligations('bill',true,false,null,null,$1)",
    [bill],
  );
  assert.equal(details.length, 1);
  assert.equal(details[0].bill_payments[0].amount_applied, '40.00');
  const bundle = await scalar('select public.export_financial_snapshot()');
  assert.equal(bundle.bills.length, 1002);
  assert.equal(bundle.bill_payments.length, 1);
  assert.equal(bundle.expected_events.length, 1);
  assert.equal(
    bundle.accounts.some((x) => x.id === other),
    false,
  );
  assert.equal(
    bundle.transactions.every((x) => typeof x.amount === 'string'),
    true,
  );
  for (const fn of [
    'record_obligation_payment',
    'fulfill_expected_event',
    'begin_account_deletion',
  ]) {
    assert.equal(
      await scalar(
        "select bool_and(not has_function_privilege('authenticated',oid,'execute')) from pg_proc where proname=$1",
        [fn],
      ),
      true,
    );
    assert.equal(
      await scalar(
        "select bool_and(not has_function_privilege('anon',oid,'execute')) from pg_proc where proname=$1",
        [fn],
      ),
      true,
    );
  }
  await db.exec('reset role');
  console.log(
    'PASS: complete snapshot export, RLS isolation, exact strings, and RPC grants',
  );
  await db.query(
    "insert into public.deletion_challenges(token_hash,user_id,expires_at,approved_at) values('expired',$1,now()-interval '1 minute',now()),('fresh',$1,now()+interval '5 minutes',now())",
    [a],
  );
  await assert.rejects(
    db.query("select public.begin_account_deletion($1,'expired')", [a]),
    /REAUTHENTICATION_REQUIRED/,
  );
  await db.query("select public.begin_account_deletion($1,'fresh')", [a]);
  await assert.rejects(
    db.query("select public.begin_account_deletion($1,'fresh')", [a]),
    /REAUTHENTICATION_REQUIRED/,
  );
  await assert.rejects(
    db.query(
      "select public.create_transaction($1,'income',1,'PHP','2026-09-23',null,$2)",
      [a, account],
    ),
    /ACCOUNT_DELETION_IN_PROGRESS/,
  );
  await assert.rejects(
    db.query(
      "insert into storage.objects(bucket_id,name) values('hello-pera-documents',$1)",
      [`${a}/2026/09/file`],
    ),
    /ACCOUNT_DELETION_IN_PROGRESS/,
  );
  // HP-035: staged uploads and the tables added after the guard loop.
  await assert.rejects(
    db.query(
      "insert into storage.objects(bucket_id,name) values('hello-pera-documents',$1)",
      [`incoming/${a}/${randomUUID()}`],
    ),
    /ACCOUNT_DELETION_IN_PROGRESS/,
  );
  for (const table of ['loan_details', 'account_details']) {
    await assert.rejects(
      db.query(`insert into public.${table}(account_id,user_id) values($1,$2)`, [
        account,
        a,
      ]),
      /ACCOUNT_DELETION_IN_PROGRESS/,
      table,
    );
  }
  assert.equal(
    await scalar(
      `select count(*)::int from information_schema.columns c
       join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name
       where c.table_schema='public' and c.column_name='user_id' and t.table_type='BASE TABLE'
         and c.table_name not in ('account_deletions','deletion_challenges')
         and not exists (select 1 from pg_trigger g where g.tgname='reject_writes_during_deletion'
           and g.tgrelid=format('public.%I',c.table_name)::regclass)`,
    ),
    0,
    'every user-owned table carries the deletion guard',
  );
  await db.query(
    'insert into public.audit_logs(actor_user_id,target_user_id,event_type,metadata) values($1,$1,\'account_deletion_requested\',\'{"email":"a@example.test"}\')',
    [a],
  );
  await db.query('delete from auth.users where id=$1', [a]);
  assert.equal(
    await scalar('select count(*)::int from public.transactions where user_id=$1', [a]),
    0,
  );
  assert.equal(
    await scalar(
      "select count(*)::int from public.audit_logs where metadata::text like '%a@example.test%'",
    ),
    0,
  );
  assert.equal(
    await scalar(
      "select count(*)::int from public.audit_logs where event_type='account_deleted' and actor_user_id is null and metadata='{}'::jsonb",
    ),
    1,
  );
  console.log(
    'PASS: challenge expiry/replay, deletion freeze, cascade, and audit erasure',
  );
  {
    const c = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'c@example.test')", [c]);
    const req = randomUUID();
    const mk = (r, amt = 10) =>
      db.query(
        "select public.create_account_idempotent($1,$2,'Idem','cash','asset','PHP',$3)",
        [c, r, amt],
      );
    const first = Object.values((await mk(req)).rows[0])[0];
    const replay = Object.values((await mk(req)).rows[0])[0];
    assert.equal(replay, first);
    assert.equal(
      await scalar(
        "select count(*)::int from public.accounts where user_id=$1 and name='Idem'",
        [c],
      ),
      1,
    );
    await assert.rejects(mk(req, 11), /REQUEST_ALREADY_USED/);
    await assert.rejects(
      db.query(
        "select public.create_account_idempotent($1,null,'X','cash','asset','PHP',0)",
        [c],
      ),
      /REQUEST_ID_REQUIRED/,
    );
    const acct = first;
    const tx = (r) =>
      db.query(
        "select public.create_transaction_idempotent($1,$2,'income',5,'PHP','2026-09-23',null,$3)",
        [c, r, acct],
      );
    const treq = randomUUID();
    const before = await scalar(
      'select count(*)::int from public.transactions where user_id=$1',
      [c],
    );
    const t1 = Object.values((await tx(treq)).rows[0])[0];
    assert.equal(Object.values((await tx(treq)).rows[0])[0], t1);
    assert.equal(
      await scalar('select count(*)::int from public.transactions where user_id=$1', [c]),
      before + 1,
    );
    // HP-006: the same key with a different payload is refused, not replayed;
    // distinct keys with the same payload are two real entries; and another
    // user cannot reuse or read back someone else's key.
    await assert.rejects(
      db.query(
        "select public.create_transaction_idempotent($1,$2,'income',6,'PHP','2026-09-23',null,$3)",
        [c, treq, acct],
      ),
      /REQUEST_ALREADY_USED|MISMATCH/,
    );
    // Dated outside September so the analytics check below still sees one.
    const t2 = await scalar(
      "select public.create_transaction_idempotent($1,$2,'income',5,'PHP','2026-10-23',null,$3)",
      [c, randomUUID(), acct],
    );
    assert.notEqual(t2, t1);
    assert.equal(
      await scalar('select count(*)::int from public.transactions where user_id=$1', [c]),
      before + 2,
    );
    const balanceOf = () =>
      scalar('select current_balance::text from public.accounts where id=$1', [acct]);
    const settled = await balanceOf();
    await assert.rejects(
      db.query(
        "select public.create_transaction_idempotent($1,$2,'income',5,'PHP','2026-09-23',null,$3)",
        [a, treq, acct],
      ),
    );
    assert.equal(await balanceOf(), settled);
    // HP-007: PGlite has one connection, so the race cannot run here. Pin
    // the fix instead: the account lock is taken before the balance is
    // derived, so the derivation sees any writer that held the lock.
    const recalc = await scalar(
      "select prosrc from pg_proc where proname='recalculate_account_balance'",
    );
    assert.ok(
      recalc.indexOf('for update') > -1 &&
        recalc.indexOf('for update') < recalc.indexOf('derive_account_balance'),
      'recalculate_account_balance must lock before it derives',
    );
    console.log(
      'PASS: idempotent account/transaction creation replays once and rejects mismatches',
    );

    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [c]);
    assert.equal(
      await scalar(
        "select jsonb_array_length(public.read_analytics_snapshot('2026-09-01','2026-09-30'))",
      ),
      1,
    );
    assert.ok(
      await scalar(
        "select bool_or(e->>'amount'='5.00') from jsonb_array_elements(public.read_analytics_snapshot('2026-09-01','2026-09-30')) e",
      ),
    );
    await assert.rejects(
      db.query("select public.read_analytics_snapshot('2026-09-01','2026-09-30',0)"),
      /INVALID_ANALYTICS_LIMIT/,
    );
    await db.exec('reset role');
    console.log('PASS: analytics snapshot is RLS-scoped, exact, and bounded');

    await db.query(
      "update public.feature_flags set enabled=false where key='financial_writes_enabled'",
    );
    assert.equal(
      await scalar("select public.run_recurring_generation(90,null)->>'reason'"),
      'financial_writes_disabled',
    );
    await db.query(
      "delete from public.feature_flags where key='financial_writes_enabled'",
    );
    await assert.rejects(
      db.query('select public.assert_financial_writes_enabled()'),
      /FINANCIAL_WRITES_DISABLED/,
    );
    // HP-025: the tables refuse writes themselves while the ledger is frozen,
    // whichever path writes. Deletes stay possible.
    await assert.rejects(
      db.query(
        "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Frozen',1,'PHP','2026-09-23')",
        [b],
      ),
      /FINANCIAL_WRITES_DISABLED/,
    );
    await db.query("delete from public.bills where provider_name='never-there'");
    await db.query(
      "insert into public.feature_flags(key,enabled) values('financial_writes_enabled',true)",
    );
    await db.query(
      "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Thawed',1,'PHP','2026-09-23')",
      [b],
    );
    console.log(
      'PASS: scheduled generation fails closed when financial writes are off or unreadable',
    );
  }
  {
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    const admin = randomUUID();
    const victim = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'adm@example.test'),($2,'vic@example.test')",
      [admin, victim],
    );
    await db.query(
      "update public.profiles set role='admin', status='active' where id=$1",
      [admin],
    );
    const apply = (
      event,
      op,
      target,
      args = {},
      reason = 'testing',
      actor = admin,
      entity = null,
    ) =>
      db.query(
        'select public.admin_apply_change($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)',
        [actor, event, op, target, entity, reason, JSON.stringify(args), '{}'],
      );
    const auditCount = (event) =>
      scalar('select count(*)::int from public.audit_logs where event_type=$1', [event]);

    await apply('user_suspended', 'set_status', victim, { status: 'suspended' });
    assert.equal(
      await scalar('select status from public.profiles where id=$1', [victim]),
      'suspended',
    );
    assert.equal(await auditCount('user_suspended'), 1);
    assert.equal(
      await scalar(
        "select metadata->>'reason' from public.audit_logs where event_type='user_suspended'",
      ),
      'testing',
    );

    // Injected audit failure rolls the privileged change back.
    await db.query(
      "alter table public.audit_logs add constraint inject_fail check (event_type <> 'user_reactivated')",
    );
    await assert.rejects(
      apply('user_reactivated', 'set_status', victim, { status: 'active' }),
      /inject_fail/,
    );
    assert.equal(
      await scalar('select status from public.profiles where id=$1', [victim]),
      'suspended',
    );
    await db.query('alter table public.audit_logs drop constraint inject_fail');

    // Refusals: self-target, non-admin actor, suspended admin, short reason, unknown op.
    await assert.rejects(
      apply('role_changed', 'set_role', admin, { role: 'user' }),
      /SELF_TARGET/,
    );
    await assert.rejects(
      apply('role_changed', 'set_role', admin, { role: 'admin' }, 'testing', victim),
      /ADMIN_REQUIRED/,
    );
    await assert.rejects(
      apply('role_changed', 'set_role', victim, { role: 'admin' }, 'x'),
      /REASON_REQUIRED/,
    );
    await assert.rejects(
      apply('role_changed', 'bogus', victim),
      /UNKNOWN_ADMIN_OPERATION/,
    );
    assert.equal(
      await scalar('select role from public.profiles where id=$1', [victim]),
      'user',
    );
    await db.query("update public.profiles set status='suspended' where id=$1", [admin]);
    await assert.rejects(
      apply('role_changed', 'set_role', victim, { role: 'admin' }),
      /ADMIN_REQUIRED/,
    );
    await db.query("update public.profiles set status='active' where id=$1", [admin]);

    // Direct client access is refused.
    await db.exec('set role authenticated');
    await assert.rejects(
      db.query(
        'select public.admin_apply_change($1,$2,$3,$4,null,$5,$6::jsonb,$7::jsonb)',
        [admin, 'role_changed', 'set_role', victim, 'testing', '{"role":"admin"}', '{}'],
      ),
      /permission denied/,
    );
    await db.exec('reset role');
    console.log(
      'PASS: admin change + audit are atomic; self-target, non-admin and direct access refused',
    );
  }
  {
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    const u = randomUUID();
    const v = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'pc@example.test'),($2,'pd@example.test')",
      [u, v],
    );
    const acct = await scalar(
      "select public.create_account($1,'Cand','cash','asset','PHP',100000)",
      [u],
    );
    const vAcct = await scalar(
      "select public.create_account($1,'Other','cash','asset','PHP',100000)",
      [v],
    );
    await db.query(
      "select public.create_transaction($1,'expense',10,'PHP',('2026-01-01'::date + i)::date,$2,null,null,null,null,'Row '||i) from generate_series(1,120) i",
      [u, acct],
    );
    await db.query(
      "select public.create_transaction($1,'expense',10,'PHP','2026-06-01',$2,null,null,null,null,'Foreign')",
      [v, vAcct],
    );
    const bill = await scalar(
      "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Cand bill',500,'PHP','2026-09-23') returning id",
      [u],
    );
    const oldest = await scalar(
      "select id from public.transactions where user_id=$1 and description='Row 1'",
      [u],
    );
    const newest = await scalar(
      "select id from public.transactions where user_id=$1 and description='Row 120'",
      [u],
    );
    // Partly allocate the oldest, fully allocate the newest.
    await db.query(
      "select public.record_obligation_payment($1,$2,'bill',$3,4,null,'2026-09-23',$4)",
      [u, randomUUID(), bill, oldest],
    );
    await db.query(
      "select public.record_obligation_payment($1,$2,'bill',$3,10,null,'2026-09-23',$4)",
      [u, randomUUID(), bill, newest],
    );

    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
    const page = async (args) =>
      (
        await db.query(
          'select * from public.list_payment_candidates($1,$2,$3,$4,$5,$6)',
          args,
        )
      ).rows;
    let seen = [];
    let cursor = [null, null];
    for (;;) {
      const rows = await page(['expense', 'PHP', null, cursor[0], cursor[1], 50]);
      seen.push(...rows);
      if (rows.length < 50) break;
      const last = rows[rows.length - 1];
      cursor = [last.transaction_date, last.id];
    }
    assert.equal(seen.length, 119, 'all but the fully allocated transaction, past 100');
    assert.ok(!seen.some((r) => r.id === newest), 'fully allocated hidden');
    assert.ok(
      seen.some((r) => r.id === oldest && r.remaining === '6.00'),
      'older than 100 selectable with remaining',
    );
    assert.ok(!seen.some((r) => r.description === 'Foreign'), 'other users never leak');
    assert.equal(
      (await page(['expense', 'PHP', 'row 7%', null, null, 50])).length,
      0,
      'wildcards are literal',
    );
    assert.equal((await page(['expense', 'PHP', 'Row 11', null, null, 50])).length, 11);
    assert.equal((await page(['income', 'PHP', null, null, null, 50])).length, 0);
    await db.exec('reset role');
    console.log(
      'PASS: payment candidates paginate past 100, hide allocated, show remaining, stay private',
    );
  }
  {
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    const w = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'agg@example.test')", [w]);
    // Beyond the 1,000-row REST cap.
    await db.query(
      "insert into public.ai_usage_logs(user_id,provider,model,call_type,status,duration_ms) select $1,'p','m','intent',case when i%4=0 then 'failed' else 'succeeded' end,i from generate_series(1,1200) i",
      [w],
    );
    await db.query(
      "insert into public.notifications(user_id,type,channel,delivery_status,dedupe_key,title,message) select $1,'bill_overdue','in_app',case when i%3=0 then 'failed' else 'pending' end,'k'||i,'t','m' from generate_series(1,1500) i",
      [w],
    );
    await db.query(
      "insert into public.job_runs(job_type,status,started_at) values('x','failed',now()),('x','failed',now()-interval '3 days'),('x','succeeded',now())",
    );
    const counts = (
      await db.query(
        "select public.admin_overview_counts(now()-interval '1 day', now()-interval '1 day') r",
      )
    ).rows[0].r;
    assert.equal(counts.ai_today, 1200);
    assert.equal(counts.ai_failed, 300);
    assert.equal(counts.notifications_pending, 1000);
    assert.equal(counts.notifications_failed, 500);
    assert.equal(counts.jobs_failed, 1, 'only failures inside the stated window');
    const ai = (
      await db.query("select public.admin_ai_aggregates(now()-interval '7 days') r")
    ).rows[0].r;
    assert.equal(ai.total, 1200);
    assert.equal(ai.by_call_type[0].count, 1200);
    const n = (await db.query('select public.admin_notification_aggregates() r')).rows[0]
      .r;
    assert.equal(
      n.by_delivery_status.reduce((t, x) => t + x.count, 0),
      1500,
    );
    await db.exec('set role authenticated');
    await assert.rejects(
      db.query('select public.admin_overview_counts(now(),now())'),
      /permission denied/,
    );
    await db.exec('reset role');
    console.log(
      'PASS: admin aggregates are exact beyond 1,000 rows, windowed, and service-only',
    );
  }
  {
    const u = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'loan@example.test')", [
      u,
    ]);
    const req = randomUUID();
    const mk = (r, owed = 5000, remind = true) =>
      db.query(
        "select public.create_loan_account_idempotent($1,$2,'Car loan','PHP',$3,'BDO',450,'monthly','2026-11-01',6000,'2026-01-01',7.5,24,$4)",
        [u, r, owed, remind],
      );
    const id = Object.values((await mk(req)).rows[0])[0];
    assert.equal(
      Object.values((await mk(req)).rows[0])[0],
      id,
      'replay returns same loan',
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.accounts where user_id=$1 and type='loan'",
        [u],
      ),
      1,
    );
    assert.equal(
      await scalar(
        "select nature||':'||current_balance::text from public.accounts where id=$1",
        [id],
      ),
      'liability:5000.00',
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.recurring_rules r join public.loan_details d on d.recurring_rule_id=r.id where d.account_id=$1 and r.rule_type='bill' and r.amount=450 and r.next_occurrence_date='2026-11-01'",
        [id],
      ),
      1,
    );
    await assert.rejects(mk(req, 4000), /REQUEST_ALREADY_USED/);
    await assert.rejects(mk(randomUUID(), 7000), /LOAN_PRINCIPAL_BELOW_BALANCE/);
    await assert.rejects(mk(randomUUID(), 0), /LOAN_BALANCE_REQUIRED/);
    const noRule = Object.values((await mk(randomUUID(), 100, false)).rows[0])[0];
    assert.equal(
      await scalar(
        'select recurring_rule_id is null from public.loan_details where account_id=$1',
        [noRule],
      ),
      true,
    );
    console.log('PASS: loan creation is atomic, idempotent, and validated');
  }
  {
    const u = randomUUID();
    const v = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'edit@example.test'),($2,'edit2@example.test')",
      [u, v],
    );
    const acct = await scalar(
      "select public.create_account($1,'Edit wallet','cash','asset','PHP',1000)",
      [u],
    );
    const tx = await scalar(
      "select public.create_transaction($1,'expense',100,'PHP','2026-10-01',$2,null,null,null,'Cafe','Latte','')",
      [u, acct],
    ).catch(() => null);
    const tid =
      tx ??
      (await scalar(
        "insert into public.transactions(user_id,type,amount,currency_code,transaction_date,source_account_id,status) values($1,'expense',100,'PHP','2026-10-01',$2,'confirmed') returning id",
        [u, acct],
      ));
    await db.query('select public.recalculate_account_balance($1)', [acct]);
    const balance = () =>
      scalar('select current_balance::text from public.accounts where id=$1', [acct]);
    assert.equal(await balance(), '900.00');

    await db.query(
      "select public.update_transaction($1,$2,150,'2026-10-02',null,' Cafe ','Latte','n')",
      [u, tid],
    );
    assert.equal(await balance(), '850.00', 'amount edit recomputes the balance');
    assert.equal(
      await scalar(
        "select merchant_name||'|'||transaction_date::text from public.transactions where id=$1",
        [tid],
      ),
      'Cafe|2026-10-02',
    );
    await assert.rejects(
      db.query("select public.update_transaction($1,$2,10,'2026-10-02')", [v, tid]),
      /TRANSACTION_NOT_FOUND/,
    );
    await assert.rejects(
      db.query("select public.update_transaction($1,$2,0,'2026-10-02')", [u, tid]),
      /AMOUNT_NOT_POSITIVE/,
    );

    // Linked to a bill: text fields stay editable, the amount is locked.
    const bill = await scalar(
      "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Power',150,'PHP','2026-10-05') returning id",
      [u],
    );
    await db.query(
      'insert into public.bill_payments(user_id,bill_id,transaction_id,amount_applied) values($1,$2,$3,150)',
      [u, bill, tid],
    );
    await db.query(
      "select public.update_transaction($1,$2,150,'2026-10-03',null,'Cafe','Latte','changed')",
      [u, tid],
    );
    await assert.rejects(
      db.query("select public.update_transaction($1,$2,160,'2026-10-03')", [u, tid]),
      /TRANSACTION_LINKED/,
    );

    // Obligation amounts cannot drop below what is applied; status follows.
    await assert.rejects(
      db.query("select public.update_obligation($1,'bill',$2,'Power',100,'2026-10-05')", [
        u,
        bill,
      ]),
      /AMOUNT_BELOW_APPLIED/,
    );
    await db.query(
      "select public.update_obligation($1,'bill',$2,'Power Co',400,'2026-10-09','d','n')",
      [u, bill],
    );
    assert.equal(
      await scalar("select status||'|'||provider_name from public.bills where id=$1", [
        bill,
      ]),
      'partially_paid|Power Co',
    );
    await assert.rejects(
      db.query("select public.update_obligation($1,'bill',$2,'x',5,'2026-10-09')", [
        v,
        bill,
      ]),
      /OBLIGATION_NOT_FOUND/,
    );

    await db.query("select public.update_account_details($1,$2,'Renamed',' BPI ')", [
      u,
      acct,
    ]);
    assert.equal(
      await scalar(
        "select name||'|'||institution_name from public.accounts where id=$1",
        [acct],
      ),
      'Renamed|BPI',
    );
    assert.equal(await balance(), '850.00', 'account edit never touches the balance');

    // Loans: the reminder rule follows the schedule.
    const loan = await scalar(
      "select public.create_loan_account_idempotent($1,$2,'Car','PHP',5000,'BDO',450,'monthly','2026-11-01')",
      [u, randomUUID()],
    );
    await assert.rejects(
      db.query(
        "select public.update_account_details($1,$2,'Car','BDO',450,'monthly','2026-11-01',4000)",
        [u, loan],
      ),
      /LOAN_PRINCIPAL_BELOW_BALANCE/,
    );
    // Generated bills follow the schedule. Dates are relative to today because
    // the edit refuses a new schedule that starts in the past.
    const loanRule = await scalar(
      'select recurring_rule_id from public.loan_details where account_id=$1',
      [loan],
    );
    const loanBill = (offset, paid = false) =>
      scalar(
        `insert into public.bills(user_id,provider_name,amount,currency_code,due_date,status,recurring_rule_id,occurrence_date)
         values($1,'BDO',450,'PHP',current_date+$3::int,$4,$2,current_date+$3::int) returning id`,
        [u, loanRule, offset, paid ? 'paid' : 'open'],
      );
    const pastBill = await loanBill(-20);
    const futureBill = await loanBill(10);
    const paidFuture = await loanBill(20, true);
    const billState = async (id) =>
      scalar("select coalesce(max(amount::text),'gone') from public.bills where id=$1", [
        id,
      ]);

    // Amount only: untouched future bills are repriced; past and paid are not.
    await db.query(
      "select public.update_account_details($1,$2,'Car','BDO',475,'monthly','2026-11-01')",
      [u, loan],
    );
    assert.equal(await billState(futureBill), '475.00', 'future open bill repriced');
    assert.equal(await billState(pastBill), '450.00', 'overdue bill keeps its amount');
    assert.equal(await billState(paidFuture), '450.00', 'paid bill keeps its amount');

    await assert.rejects(
      db.query(
        "select public.update_account_details($1,$2,'Car','BDO',475,'weekly',current_date-1)",
        [u, loan],
      ),
      /LOAN_NEXT_DUE_IN_PAST/,
      'a new schedule cannot start in the past',
    );

    // New schedule: re-anchored at the next due date; the old schedule's
    // untouched future bills are removed for the generator to recreate.
    await db.query(
      "select public.update_account_details($1,$2,'Car 2','Metrobank',500,'weekly',current_date+7,6000,7.5,24)",
      [u, loan],
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.recurring_rules r join public.loan_details d on d.recurring_rule_id=r.id where d.account_id=$1 and r.amount=500 and r.frequency='weekly' and r.start_date=current_date+7 and r.next_occurrence_date=current_date+7 and r.provider_name='Metrobank'",
        [loan],
      ),
      1,
    );
    assert.equal(await billState(futureBill), 'gone', 'old schedule bill removed');
    assert.equal(await billState(pastBill), '450.00', 'overdue bill kept');
    assert.equal(await billState(paidFuture), '450.00', 'paid bill kept');
    assert.ok(
      (await scalar(
        "select count(*)::int from public.audit_logs where event_type in ('transaction_updated','obligation_updated','account_updated')",
      )) >= 5,
    );
    // Installment terms: both or neither, monthly within the total.
    const terms = (n, a, c) =>
      db.query(
        "select public.update_obligation($1,'bill',$2,'Power Co',$3,'2026-10-09','d','n',null,$4,$5)",
        [u, bill, n, a, c],
      );
    await terms(400, 100, 4);
    assert.equal(
      await scalar(
        "select installment_amount::text||'x'||installment_count from public.bills where id=$1",
        [bill],
      ),
      '100.00x4',
    );
    // HP-005: money leaves read_obligations as text, installments included.
    const [read] = await scalar(
      "select public.read_obligations('bill',true,false,null,null,$1)",
      [bill],
    );
    assert.equal(read.installment_amount, '100.00');
    assert.equal(read.amount, '400.00');
    assert.equal(
      await scalar("select jsonb_typeof(public.read_obligations('receivable'))"),
      'array',
    );
    await assert.rejects(terms(400, 500, 4), /INSTALLMENT_INVALID/);
    await assert.rejects(terms(400, 100, null), /INSTALLMENT_INVALID/);
    await assert.rejects(terms(400, null, 4), /INSTALLMENT_INVALID/);
    await assert.rejects(terms(400, 100, 1), /INSTALLMENT_INVALID/);
    await db.query(
      "select public.update_obligation($1,'bill',$2,'Power Co',400,'2026-10-09','d','n',null,100,4,1)",
      [u, bill],
    );
    assert.equal(
      await scalar('select installments_prior from public.bills where id=$1', [bill]),
      1,
    );
    await assert.rejects(
      db.query(
        "select public.update_obligation($1,'bill',$2,'Power Co',400,'2026-10-09','d','n',null,100,4,5)",
        [u, bill],
      ),
      /INSTALLMENT_INVALID/,
    );
    await assert.rejects(
      db.query(
        "select public.update_obligation($1,'bill',$2,'Power Co',400,'2026-10-09','d','n',null,null,null,1)",
        [u, bill],
      ),
      /INSTALLMENT_INVALID/,
    );
    await terms(400, null, null);
    assert.equal(
      await scalar('select installment_amount is null from public.bills where id=$1', [
        bill,
      ]),
      true,
      'clearing both returns the bill to one-time',
    );
    await assert.rejects(
      db.query(
        "insert into public.bills(user_id,provider_name,amount,due_date,installment_amount) values($1,'X',100,'2026-10-05',50)",
        [u],
      ),
      /bills_installment_check/,
    );
    const recv = await scalar(
      "insert into public.receivables(user_id,party_name,amount,currency_code,due_date) values($1,'Juan',500,'PHP','2026-11-01') returning id",
      [u],
    );
    await db.query(
      "select public.update_obligation($1,'receivable',$2,'Juan',500,'2026-11-01',null,null,null,null,null,0,'2026-10-01')",
      [u, recv],
    );
    assert.equal(
      await scalar('select borrowed_date::text from public.receivables where id=$1', [
        recv,
      ]),
      '2026-10-01',
    );
    await assert.rejects(
      db.query(
        "select public.update_obligation($1,'receivable',$2,'Juan',500,'2026-09-01',null,null,null,null,null,0,'2026-10-01')",
        [u, recv],
      ),
      /DATE_BEFORE_BORROWED/,
    );
    const bank = await scalar(
      "select public.create_account($1,'BDO ••1234','bank','asset','PHP',0,'BDO')",
      [u],
    );
    await db.query("select public.upsert_bank_details($1,$2,'1234','savings')", [
      u,
      bank,
    ]);
    assert.equal(
      await scalar(
        "select last4||'|'||kind from public.account_details where account_id=$1",
        [bank],
      ),
      '1234|savings',
    );
    await db.query("select public.upsert_bank_details($1,$2,'5678',null)", [u, bank]);
    assert.equal(
      await scalar('select last4 from public.account_details where account_id=$1', [
        bank,
      ]),
      '5678',
    );
    await assert.rejects(
      db.query("select public.upsert_bank_details($1,$2,'12a4',null)", [u, bank]),
      /account_details_last4_check/,
    );
    await assert.rejects(
      db.query("select public.upsert_bank_details($1,$2,'1234',null)", [v, bank]),
      /ACCOUNT_NOT_FOUND/,
    );
    await assert.rejects(
      db.query("select public.upsert_bank_details($1,$2,'1234',null)", [u, acct]),
      /ACCOUNT_NOT_FOUND/,
      'cash accounts take no bank details',
    );
    await db.query('select public.upsert_bank_details($1,$2,null,null)', [u, bank]);
    assert.equal(
      await scalar(
        'select count(*)::int from public.account_details where account_id=$1',
        [bank],
      ),
      0,
      'clearing both removes the row',
    );
    // Delete: only without real history; opening entry and loan reminder go too.
    const del = await scalar(
      "select public.create_account($1,'Mistake','bank','asset','PHP',250)",
      [u],
    );
    await assert.rejects(
      db.query('select public.delete_account($1,$2)', [v, del]),
      /ACCOUNT_NOT_FOUND/,
    );
    await db.query('select public.delete_account($1,$2)', [u, del]);
    assert.equal(
      await scalar(
        'select count(*)::int from public.accounts a where a.id=$1 or exists (select 1 from public.transactions t where t.destination_account_id=$1)',
        [del],
      ),
      0,
    );
    const used = await scalar(
      "select public.create_account($1,'Used','cash','asset','PHP',100)",
      [u],
    );
    await db.query(
      "insert into public.transactions(user_id,type,amount,currency_code,transaction_date,source_account_id,status) values($1,'expense',5,'PHP','2026-10-01',$2,'confirmed')",
      [u, used],
    );
    await assert.rejects(
      db.query('select public.delete_account($1,$2)', [u, used]),
      /ACCOUNT_HAS_HISTORY/,
    );
    const delLoan = await scalar(
      "select public.create_loan_account_idempotent($1,$2,'Temp loan','PHP',900,'BDO',100,'monthly','2026-12-01')",
      [u, randomUUID()],
    );
    const ruleBefore = await scalar(
      'select recurring_rule_id from public.loan_details where account_id=$1',
      [delLoan],
    );
    const delBill = (status) =>
      scalar(
        `insert into public.bills(user_id,provider_name,amount,currency_code,due_date,status,recurring_rule_id,occurrence_date)
         values($1,'BDO',100,'PHP',current_date+$3::int,$4,$2,current_date+$3::int) returning id`,
        [u, ruleBefore, status === 'open' ? 5 : 35, status],
      );
    const openLoanBill = await delBill('open');
    const paidLoanBill = await delBill('paid');
    await db.query('select public.delete_account($1,$2)', [u, delLoan]);
    assert.equal(
      await scalar('select count(*)::int from public.recurring_rules where id=$1', [
        ruleBefore,
      ]),
      0,
      'the loan reminder rule is removed with the loan',
    );
    assert.equal(
      await scalar('select count(*)::int from public.bills where id=$1', [openLoanBill]),
      0,
      "the loan's open bills are removed with it",
    );
    assert.equal(
      await scalar('select count(*)::int from public.bills where id=$1', [paidLoanBill]),
      1,
      'a paid loan bill is history and stays',
    );
    // Multi-record extractions: each draft index is saved once; the extraction
    // is confirmed only when every draft is.
    const docId = await scalar(
      "insert into public.documents(user_id,document_type,original_filename,processing_status) values($1,'receipt','r.jpg','ready') returning id",
      [u],
    );
    {
      const ex = await scalar(
        `insert into public.extraction_results(user_id,document_id,status,structured_data)
         values($1,$2,'pending_review','{"drafts":[{"target":"transaction"},{"target":"bill"},{"target":"transaction"}]}') returning id`,
        [u, docId],
      );
      const draft = (i, who = u, type = 'transaction', entity = tid) =>
        db.query('select public.confirm_extraction_draft($1,$2,$3,$4,$5)', [
          who,
          ex,
          i,
          type,
          entity,
        ]);
      const billFor = (owner) =>
        scalar(
          "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Draft bill',10,'PHP','2026-11-01') returning id",
          [owner],
        );
      const ownBill = await billFor(u);
      const foreignBill = await billFor(v);
      await draft(0);
      await assert.rejects(draft(0), /DRAFT_ALREADY_SAVED/);
      await assert.rejects(draft(1, v), /EXTRACTION_NOT_FOUND/);
      await assert.rejects(draft(3), /DRAFT_NOT_FOUND/);
      await assert.rejects(draft(-1), /DRAFT_NOT_FOUND/);
      await assert.rejects(draft(1, u, 'account'), /UNKNOWN_ENTITY_TYPE/);
      assert.equal(
        await scalar('select status from public.extraction_results where id=$1', [ex]),
        'pending_review',
        'one of three saved: still pending',
      );
      // The linked record must exist, be this user's, and be the claimed type.
      await assert.rejects(draft(1, u, 'bill', tid), /ENTITY_NOT_FOUND/);
      await assert.rejects(draft(1, u, 'bill', foreignBill), /ENTITY_NOT_FOUND/);
      await assert.rejects(draft(1, u, 'bill', randomUUID()), /ENTITY_NOT_FOUND/);
      await draft(1, u, 'bill', ownBill);
      await draft(2);
      assert.equal(
        await scalar('select status from public.extraction_results where id=$1', [ex]),
        'confirmed',
      );
      await assert.rejects(draft(2), /ALREADY_CONFIRMED/);
      assert.equal(
        await scalar(
          'select count(*)::int from public.document_links where document_id=$1',
          [docId],
        ),
        2,
        'one link per distinct record (the same transaction is linked once)',
      );
    }
    // Categories: a record may use a system category or its owner's own.
    {
      const category = (owner) =>
        scalar(
          "insert into public.categories(user_id,name,type) values($1,'Mine','expense') returning id",
          [owner],
        );
      const mine = await category(u);
      const theirs = await category(v);
      const system = await scalar(
        "insert into public.categories(name,type,is_system) values('Shared','expense',true) returning id",
      );
      const bill = (cat) =>
        db.query(
          "insert into public.bills(user_id,provider_name,amount,currency_code,due_date,category_id) values($1,'Cat',1,'PHP','2026-11-01',$2)",
          [u, cat],
        );
      await bill(mine);
      await bill(system);
      await assert.rejects(bill(theirs), /CATEGORY_NOT_FOUND/);
      await assert.rejects(
        db.query(
          "insert into public.expected_income(user_id,source_name,amount,currency_code,expected_date,category_id) values($1,'Cat',1,'PHP','2026-11-01',$2)",
          [u, theirs],
        ),
        /CATEGORY_NOT_FOUND/,
      );
      await assert.rejects(
        db.query(
          "insert into public.recurring_rules(user_id,rule_type,name,amount,currency_code,frequency,interval_count,start_date,next_occurrence_date,provider_name,category_id) values($1,'bill','Cat',1,'PHP','monthly',1,'2026-11-01','2026-11-01','Cat',$2)",
          [u, theirs],
        ),
        /CATEGORY_NOT_FOUND/,
      );
      await assert.rejects(
        db.query('update public.transactions set category_id=$2 where id=$1', [
          tid,
          theirs,
        ]),
        /CATEGORY_NOT_FOUND/,
      );
    }
    console.log('PASS: transactions, obligations and accounts can be edited safely');
  }
  {
    // HP-004: the largest amount the schemas accept round-trips exactly, and
    // one cent more is refused by the column, not rounded.
    const p = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'max-p@example.test')", [
      p,
    ]);
    const big = await scalar(
      "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Max',$2,'PHP','2024-02-29') returning amount::text",
      [p, '9999999999999999.99'],
    );
    assert.equal(big, '9999999999999999.99');
    await assert.rejects(
      db.query(
        "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Over',$2,'PHP','2026-01-01')",
        [p, '10000000000000000.00'],
      ),
      /numeric field overflow/,
    );
    await assert.rejects(
      db.query(
        "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Leap',1,'PHP','2023-02-29')",
        [p],
      ),
      /date/,
    );
    console.log('PASS: money and date limits match the schemas at the column');
  }
  {
    // Deleting a document takes its extraction and links with it, and leaves
    // the records saved from it.
    const d = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'doc-d@example.test')", [
      d,
    ]);
    const doc = await scalar(
      "insert into public.documents(user_id,document_type) values($1,'receipt') returning id",
      [d],
    );
    const saved = await scalar(
      "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'From receipt',5,'PHP','2026-11-20') returning id",
      [d],
    );
    await db.query(
      "insert into public.document_links(user_id,document_id,entity_type,entity_id) values($1,$2,'bill',$3)",
      [d, doc, saved],
    );
    await db.query(
      'insert into public.extraction_results(user_id,document_id) values($1,$2)',
      [d, doc],
    );
    await db.query('delete from public.documents where id=$1', [doc]);
    for (const table of ['document_links', 'extraction_results']) {
      assert.equal(
        await scalar(`select count(*)::int from public.${table} where document_id=$1`, [
          doc,
        ]),
        0,
        table,
      );
    }
    assert.equal(
      await scalar('select count(*)::int from public.bills where id=$1', [saved]),
      1,
    );
    console.log(
      'PASS: deleting a document cascades its extraction and links, not its records',
    );
  }
  {
    // HP-005: integrity findings carry money as text, not a rounded number.
    const z = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'int-z@example.test')", [
      z,
    ]);
    const acct = await scalar(
      "select public.create_account($1,'Drift','cash','asset','PHP',1000.10)",
      [z],
    );
    await db.query('update public.accounts set current_balance=999.90 where id=$1', [
      acct,
    ]);
    const finding = (
      await db.query(
        "select expected, actual, pg_typeof(expected)::text as t from public.check_financial_integrity($1) where check_name='account_balance'",
        [z],
      )
    ).rows[0];
    assert.deepEqual(finding, { expected: '1000.10', actual: '999.90', t: 'text' });
    assert.equal(
      await scalar(
        "select has_function_privilege('authenticated','public.check_financial_integrity(uuid)','execute')",
      ),
      false,
    );
    assert.equal(
      await scalar(
        "select has_function_privilege('authenticated','public.financial_integrity_findings(uuid)','execute')",
      ),
      false,
    );
    console.log('PASS: integrity findings and obligation reads carry money as text');
  }
  {
    // HP-038: the first edit of a loan that predates loan_details creates its
    // details and payment rule, instead of changing nothing.
    const l = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'legacy-l@example.test')",
      [l],
    );
    const legacy = await scalar(
      "select public.create_account($1,'Old loan','loan','liability','PHP',3000)",
      [l],
    );
    assert.equal(
      await scalar('select count(*)::int from public.loan_details where account_id=$1', [
        legacy,
      ]),
      0,
    );
    await db.query(
      "select public.update_account_details($1,$2,'Old loan','Bank',300,'monthly',current_date+7,null,null,null)",
      [l, legacy],
    );
    assert.equal(
      await scalar(
        'select payment_amount::text from public.loan_details where account_id=$1',
        [legacy],
      ),
      '300.00',
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.recurring_rules r join public.loan_details d on d.recurring_rule_id=r.id where d.account_id=$1 and r.rule_type='bill' and r.amount=300",
        [legacy],
      ),
      1,
    );
    console.log('PASS: editing a legacy loan creates its details and payment rule');
  }
  {
    // HP-034: edits cannot misfile an entry, move a linked entry's amount, or
    // touch an archived account.
    const w = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'edit-w@example.test')", [
      w,
    ]);
    const acct = await scalar(
      "select public.create_account($1,'Wallet','cash','asset','PHP',1000)",
      [w],
    );
    const tid = await scalar(
      "insert into public.transactions(user_id,type,amount,currency_code,transaction_date,source_account_id,status) values($1,'expense',100,'PHP','2026-10-01',$2,'confirmed') returning id",
      [w, acct],
    );
    await db.query('select public.recalculate_account_balance($1)', [acct]);
    const cat = (type) =>
      scalar(
        'insert into public.categories(user_id,name,type) values($1,$2,$3) returning id',
        [w, `Edit ${type}`, type],
      );
    const [incomeCat, expenseCat, bothCat] = [
      await cat('income'),
      await cat('expense'),
      await cat('both'),
    ];
    const edit = (amount, category = null, notes = '') =>
      db.query(
        "select public.update_transaction($1,$2,$3,'2026-10-01',$4,null,null,$5)",
        [w, tid, amount, category, notes],
      );
    await assert.rejects(edit(100, incomeCat), /CATEGORY_TYPE_MISMATCH/);
    await edit(100, expenseCat);
    await edit(100, bothCat);

    const event = await scalar(
      "insert into public.expected_events(user_id,event_type,name,amount,currency_code,scheduled_date,status,actual_transaction_id) values($1,'expense','Planned',100,'PHP','2026-10-01','fulfilled',$2) returning id",
      [w, tid],
    );
    await assert.rejects(edit(120, bothCat), /TRANSACTION_LINKED/);
    await edit(100, bothCat, 'notes only');
    await db.query('delete from public.expected_events where id=$1', [event]);

    await db.query('update public.accounts set is_archived=true where id=$1', [acct]);
    await assert.rejects(edit(120, bothCat), /ACCOUNT_ARCHIVED/);
    await edit(100, bothCat, 'still describable');
    assert.equal(
      await scalar('select current_balance::text from public.accounts where id=$1', [
        acct,
      ]),
      '900.00',
    );
    await assert.rejects(
      db.query("select public.update_account_details($1,$2,'Renamed')", [w, acct]),
      /ACCOUNT_ARCHIVED/,
    );
    const bank = await scalar(
      "select public.create_account($1,'Bank','bank','asset','PHP',0)",
      [w],
    );
    await db.query("select public.upsert_bank_details($1,$2,'1234','savings')", [
      w,
      bank,
    ]);
    await db.query('update public.accounts set is_archived=true where id=$1', [bank]);
    await assert.rejects(
      db.query("select public.upsert_bank_details($1,$2,'9999','savings')", [w, bank]),
      /ACCOUNT_ARCHIVED/,
    );
    console.log(
      'PASS: edits refuse mismatched categories, linked amounts and archived accounts',
    );
  }
  {
    // HP-033: "this and all later" changes the rule, its untouched later pay
    // dates and the audit log together, and leaves edited dates alone.
    const [u, v] = [randomUUID(), randomUUID()];
    await db.query(
      "insert into auth.users(id,email) values($1,'inc-u@example.test'),($2,'inc-v@example.test')",
      [u, v],
    );
    const rule = await scalar(
      "insert into public.recurring_rules(user_id,rule_type,name,source_name,amount,currency_code,frequency,interval_count,start_date,next_occurrence_date) values($1,'expected_income','Salary','Salary',1000,'PHP','monthly',1,'2026-01-15','2026-01-15') returning id",
      [u],
    );
    const row = (date, extra = {}) =>
      scalar(
        `insert into public.expected_income(user_id,source_name,amount,currency_code,expected_date,status,recurring_rule_id,occurrence_date)
         values($1,$2,$3,'PHP',$4,$5,$6,$4) returning id`,
        [
          u,
          extra.name ?? 'Salary',
          extra.amount ?? 1000,
          date,
          extra.status ?? 'open',
          rule,
        ],
      );
    const earlier = await row('2026-01-15');
    const later = await row('2026-02-15');
    const edited = await row('2026-03-15', { amount: 1500 });
    const received = await row('2026-04-15', { status: 'paid' });
    const call = (amount, owner = u) =>
      db.query(
        "select public.update_future_expected_income($1,$2,'2026-01-15','Salary+',$3,'net','00000000-0000-4000-8000-000000000000'::uuid) as n",
        [owner, rule, amount],
      );
    // A category that does not exist fails the FK after the row updates ran:
    // the whole call must roll back.
    await assert.rejects(call(1200));
    const amountOf = (id) =>
      scalar('select amount::text from public.expected_income where id=$1', [id]);
    assert.equal(await amountOf(later), '1000.00');
    assert.equal(
      await scalar('select amount::text from public.recurring_rules where id=$1', [rule]),
      '1000.00',
    );
    await assert.rejects(call(0), /AMOUNT_INVALID/);
    await assert.rejects(call(1200, v), /RULE_NOT_FOUND/);

    const ok = (owner = u) =>
      db.query(
        "select public.update_future_expected_income($1,$2,'2026-01-15','Salary+',1200,'net',null) as n",
        [owner, rule],
      );
    assert.equal((await ok()).rows[0].n, 1);
    assert.equal(await amountOf(earlier), '1000.00');
    assert.equal(await amountOf(later), '1200.00');
    assert.equal(await amountOf(edited), '1500.00');
    assert.equal(await amountOf(received), '1000.00');
    assert.equal(
      await scalar('select source_name from public.expected_income where id=$1', [later]),
      'Salary+',
    );
    // Replaying the same edit changes nothing more and stays consistent.
    assert.equal((await ok()).rows[0].n, 1);
    assert.equal(await amountOf(later), '1200.00');
    assert.equal(
      await scalar(
        "select count(*)::int from public.audit_logs where entity_id=$1 and event_type='recurring_rule_updated'",
        [rule],
      ),
      2,
    );
    await db.query(
      "update public.feature_flags set enabled=false where key='financial_writes_enabled'",
    );
    await assert.rejects(ok(), /FINANCIAL_WRITES_DISABLED/);
    await db.query(
      "update public.feature_flags set enabled=true where key='financial_writes_enabled'",
    );
    console.log(
      'PASS: later pay dates follow the rule atomically and keep their own edits',
    );
  }
  {
    // HP-031: storage usage counts stored and staged objects of one user only.
    const [u, v] = [randomUUID(), randomUUID()];
    await db.query(
      "insert into auth.users(id,email) values($1,'quota-u@example.test'),($2,'quota-v@example.test')",
      [u, v],
    );
    const put = (name, size, bucket = 'hello-pera-documents') =>
      db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)', [
        bucket,
        name,
        JSON.stringify({ size }),
      ]);
    await put(`${u}/2026/11/doc/original.jpg`, 1000);
    await put(`${u}/2026/11/doc/display.webp`, 200);
    await put(`incoming/${u}/staged`, 30);
    await put(`${v}/2026/11/doc/original.jpg`, 5000);
    await put(`incoming/${v}/staged`, 7);
    await put(`${u}/elsewhere`, 9999, 'other-bucket');
    const used = async (id) =>
      Number(await scalar('select public.user_storage_bytes($1)', [id]));
    assert.equal(await used(u), 1230);
    assert.equal(await used(v), 5007);
    assert.equal(await used(randomUUID()), 0);
    assert.equal(
      await scalar(
        "select has_function_privilege('authenticated','public.user_storage_bytes(uuid)','execute')",
      ),
      false,
    );
    console.log('PASS: document storage usage is per user and service-only');
  }
  {
    // HP-008: behavioural isolation as a signed-in browser. Two users each
    // hold a loan with details and a bank account with details. Signed in as
    // one, every user-owned table shows only that user's rows; the other's
    // ids read as nothing; and claiming another user's role in the JWT, or no
    // session at all, changes nothing.
    const [x, y] = [randomUUID(), randomUUID()];
    await db.query(
      "insert into auth.users(id,email) values($1,'iso-x@example.test'),($2,'iso-y@example.test')",
      [x, y],
    );
    const seed = async (u) => {
      const loan = await scalar(
        "select public.create_account($1,'Loan','loan','liability','PHP',1000)",
        [u],
      );
      await db.query(
        "insert into public.loan_details(account_id,user_id,payment_amount,payment_frequency,next_due_date) values($1,$2,100,'monthly','2026-12-01')",
        [loan, u],
      );
      const bank = await scalar(
        "select public.create_account($1,'Bank','bank','asset','PHP',50)",
        [u],
      );
      await db.query("select public.upsert_bank_details($1,$2,'4321','savings')", [
        u,
        bank,
      ]);
      return { loan, bank };
    };
    await seed(x);
    const theirs = await seed(y);

    // HP-038: the export carries loan terms and bank extras, money as text.
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [x]);
    await db.exec('set role authenticated');
    const exported = await scalar('select public.export_financial_snapshot()');
    await db.exec('reset role');
    assert.equal(exported.loan_details.length, 1);
    assert.equal(exported.loan_details[0].payment_amount, '100.00');
    assert.deepEqual(
      exported.account_details.map((d) => [d.last4, d.kind]),
      [['4321', 'savings']],
    );

    const owned = (
      await db.query(
        `select c.table_name from information_schema.columns c
         join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name
         where c.table_schema='public' and c.column_name='user_id' and t.table_type='BASE TABLE'
         order by 1`,
      )
    ).rows.map((r) => r.table_name);
    assert.ok(owned.includes('loan_details') && owned.includes('account_details'));

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [x]);
    await db.exec('set role authenticated');
    try {
      for (const table of owned) {
        const foreign = await scalar(
          `select count(*)::int from public.${table} where user_id <> $1`,
          [x],
        ).catch((error) => {
          // A table the browser cannot read at all is isolated too.
          if (/permission denied/.test(error.message)) return 0;
          throw error;
        });
        assert.equal(foreign, 0, `${table} shows another user's rows`);
      }
      for (const [table, key] of [
        ['accounts', 'id'],
        ['loan_details', 'account_id'],
        ['account_details', 'account_id'],
      ]) {
        for (const id of [theirs.loan, theirs.bank]) {
          assert.equal(
            await scalar(`select count(*)::int from public.${table} where ${key}=$1`, [
              id,
            ]),
            0,
            `${table} returns a foreign id`,
          );
        }
      }
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ sub: x, role: 'service_role' }),
      ]);
      assert.equal(
        await scalar('select count(*)::int from public.accounts where user_id=$1', [y]),
        0,
        'a role claim does not lift RLS',
      );
      await db.query("select set_config('request.jwt.claim.sub','',false)");
      assert.equal(await scalar('select count(*)::int from public.accounts'), 0);
    } finally {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims','',false)");
      await db.query("select set_config('request.jwt.claim.sub','',false)");
    }
    console.log(
      'PASS: signed-in users see only their own rows in every user-owned table',
    );
  }
  {
    // HP-045: the financial acceptance matrix (to do/12-financial-correctness.md).
    // One synthetic user, real RPCs, balances checked after every scenario.
    const u = randomUUID();
    const other = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'matrix@example.test'),($2,'matrix-b@example.test')",
      [u, other],
    );
    const acct = (name, type, nature, opening = 0) =>
      scalar('select public.create_account($1,$2,$3,$4,$5,$6)', [
        u,
        name,
        type,
        nature,
        'PHP',
        opening,
      ]);
    const tx = (type, amount, src, dst, opts = {}) =>
      scalar(
        `select public.create_transaction($1,$2,$3,'PHP','2026-12-19',$4,$5,null,$6,$7,null,null,$8)`,
        [
          u,
          type,
          amount,
          src,
          dst,
          opts.direction ?? null,
          opts.merchant ?? null,
          opts.refundOf ?? null,
        ],
      );
    const bal = async (id) =>
      String(
        await scalar('select current_balance::text from public.accounts where id=$1', [
          id,
        ]),
      );
    const fails = async (sql, params, code) => {
      await assert.rejects(db.query(sql, params), (e) => e.message.includes(code), code);
    };

    // Opening balance: an opening_balance entry, never income.
    const bank = await acct('Matrix bank', 'bank', 'asset', 10000);
    const gcash = await acct('Matrix GCash', 'gcash', 'asset');
    const cash = await acct('Matrix cash', 'cash', 'asset');
    const card = await acct('Matrix card', 'credit_card', 'liability');
    const loan = await acct('Matrix loan', 'loan', 'liability');
    assert.equal(
      await scalar(
        "select string_agg(type,',') from public.transactions where user_id=$1 and destination_account_id=$2",
        [u, bank],
      ),
      'opening_balance',
    );
    assert.equal(await bal(bank), '10000.00');

    // Bank to e-wallet with a fee; ATM withdrawal. Transfers move assets; the
    // fee is its own expense; nothing is counted as income.
    await tx('transfer', '1000.00', bank, gcash);
    await tx('expense', '15.00', bank, null, { merchant: 'Transfer fee' });
    await tx('transfer', '2000.00', bank, cash);
    assert.deepEqual(
      [await bal(bank), await bal(gcash), await bal(cash)],
      ['6985.00', '1000.00', '2000.00'],
    );

    // Credit card: a purchase raises the liability and is spending; the
    // repayment is a transfer that lowers both sides; interest is separate.
    const purchase = await tx('expense', '500.00', card, null, { merchant: 'Groceries' });
    await tx('transfer', '500.00', bank, card);
    await tx('expense', '30.00', card, null, { merchant: 'Card interest' });
    assert.deepEqual([await bal(card), await bal(bank)], ['30.00', '6485.00']);

    // Loan: proceeds raise asset and liability; principal lowers both;
    // interest is an expense from the paying account.
    await tx('transfer', '20000.00', loan, bank);
    await tx('transfer', '1500.00', bank, loan);
    await tx('expense', '200.00', bank, null, { merchant: 'Loan interest' });
    assert.deepEqual([await bal(loan), await bal(bank)], ['18500.00', '24785.00']);

    // Income cannot land in a liability (it would read as debt reduction).
    await fails(
      `select public.create_transaction($1,'income',100,'PHP','2026-12-19',null,$2)`,
      [u, card],
      'INCOME',
    );

    // Refunds: linked to this user's confirmed expense, capped at the original,
    // and a card refund lowers the liability.
    await tx('refund', '150.00', null, card, { refundOf: purchase });
    assert.equal(await bal(card), '-120.00');
    await fails(
      `select public.create_transaction($1,'refund',360.01,'PHP','2026-12-19',null,$2,null,null,null,null,null,$3)`,
      [u, card, purchase],
      'REFUND_EXCEEDS_ORIGINAL',
    );
    await tx('refund', '350.00', null, card, { refundOf: purchase });
    await fails(
      `select public.create_transaction($1,'refund',0.01,'PHP','2026-12-19',null,$2,null,null,null,null,null,$3)`,
      [u, card, purchase],
      'REFUND_EXCEEDS_ORIGINAL',
    );
    const salary = await tx('income', '5000.00', null, bank);
    await fails(
      `select public.create_transaction($1,'refund',1,'PHP','2026-12-19',null,$2,null,null,null,null,null,$3)`,
      [u, bank, salary],
      'REFUND_ORIGINAL_NOT_REFUNDABLE',
    );
    await fails(
      `select public.create_transaction($1,'expense',1,'PHP','2026-12-19',$2,null,null,null,null,null,null,$3)`,
      [u, bank, purchase],
      'REFUND_LINK_REQUIRES_REFUND',
    );
    const theirAccount = await scalar(
      "select public.create_account($1,'B wallet','cash','asset','PHP',100)",
      [other],
    );
    const theirs = await scalar(
      `select public.create_transaction($1,'expense',50,'PHP','2026-12-19',$2)`,
      [other, theirAccount],
    );
    await fails(
      `select public.create_transaction($1,'refund',1,'PHP','2026-12-19',null,$2,null,null,null,null,null,$3)`,
      [u, bank, theirs],
      'REFUND_ORIGINAL_NOT_FOUND',
    );

    // Void restores balances, and a voided expense cannot be refunded.
    const fee = await scalar(
      "select id from public.transactions where user_id=$1 and merchant_name='Transfer fee'",
      [u],
    );
    const before = Number(await bal(bank));
    await db.query("select public.void_transaction($1,$2,'matrix')", [u, fee]);
    assert.equal(Number(await bal(bank)), before + 15);
    await fails(
      `select public.create_transaction($1,'refund',1,'PHP','2026-12-19',null,$2,null,null,null,null,null,$3)`,
      [u, bank, fee],
      'REFUND_ORIGINAL_NOT_REFUNDABLE',
    );

    // Bills and expected income are not cash until settled; a partial
    // receivable collection keeps the remainder outstanding.
    const beforeBill = await bal(bank);
    const bill = await scalar(
      "insert into public.bills(user_id,provider_name,amount,currency_code,due_date) values($1,'Meralco',2400,'PHP','2026-12-28') returning id",
      [u],
    );
    assert.equal(await bal(bank), beforeBill, 'an unpaid bill moves no cash');
    await db.query(
      "select public.record_obligation_payment($1,$2,'bill',$3,1000,$4,'2026-12-19')",
      [u, randomUUID(), bill, bank],
    );
    assert.equal(
      await scalar('select status from public.bills where id=$1', [bill]),
      'partially_paid',
    );
    assert.equal(Number(await bal(bank)), Number(beforeBill) - 1000);
    const lent = await scalar(
      "insert into public.receivables(user_id,party_name,amount,currency_code,due_date) values($1,'Utang ni Ben',3000,'PHP','2027-01-15') returning id",
      [u],
    );
    await db.query(
      "select public.record_obligation_payment($1,$2,'receivable',$3,1200,$4,'2026-12-19')",
      [u, randomUUID(), lent, cash],
    );
    assert.equal(
      await scalar('select status from public.receivables where id=$1', [lent]),
      'partially_paid',
    );
    assert.equal(await bal(cash), '3200.00');

    // Archived accounts refuse new entries; history stays.
    await db.query('update public.accounts set is_archived=true where id=$1', [gcash]);
    await fails(
      `select public.create_transaction($1,'expense',1,'PHP','2026-12-19',$2)`,
      [u, gcash],
      'ACCOUNT_ARCHIVED',
    );
    assert.equal(await bal(gcash), '1000.00');

    // Every cached balance equals the ledger, and the integrity checks agree.
    assert.equal(
      await scalar(
        'select count(*)::int from public.check_balance_integrity($1) where cached is distinct from derived',
        [u],
      ),
      0,
      'cached balances match derived balances',
    );
    assert.equal(
      await scalar('select count(*)::int from public.financial_integrity_findings($1)', [
        u,
      ]),
      0,
      'no integrity findings for the matrix user',
    );
    console.log(
      'PASS: financial acceptance matrix: transfers, credit, loans, refunds, settlement, archive (HP-045)',
    );
  }
  {
    // HP-046: statement reconciliation.
    const u = randomUUID();
    const other = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'recon@example.test'),($2,'recon-b@example.test')",
      [u, other],
    );
    const wallet = await scalar(
      "select public.create_account($1,'Recon wallet','gcash','asset','PHP',1000)",
      [u],
    );
    const card = await scalar(
      "select public.create_account($1,'Recon card','credit_card','liability','PHP',0)",
      [u],
    );
    const spend = (account, amount, offsetDays) =>
      scalar(
        `select public.create_transaction($1,'expense',$2,'PHP',current_date - $3::int,$4)`,
        [u, amount, offsetDays, account],
      );
    const reconcile = (requestId, account, balance, adjust = false, note = null, offset = 0) =>
      db
        .query(
          'select public.reconcile_account($1,$2,$3,current_date - $4::int,$5,$6,$7) as r',
          [u, requestId, account, offset, balance, adjust, note],
        )
        .then((res) => res.rows[0].r);
    const bal = async (id) =>
      String(await scalar('select current_balance::text from public.accounts where id=$1', [id]));
    const fails = (promise, code) =>
      assert.rejects(promise, (e) => e.message.includes(code), code);

    await spend(wallet, '100.00', 0);
    const matched = await reconcile(randomUUID(), wallet, '900.00');
    assert.equal(matched.status, 'matched');
    assert.equal(matched.difference, '0.00');

    // A later entry does not count toward an earlier statement date. The
    // opening balance is dated the day the account was created, so a statement
    // from the day before sees none of today's entries.
    await spend(wallet, '50.00', 0);
    const earlier = await reconcile(randomUUID(), wallet, '0.00', false, null, 1);
    assert.equal(earlier.ledger_balance, '0.00', 'as-of excludes entries after the statement');
    assert.equal(earlier.status, 'matched');

    // A difference is recorded, not applied, unless the user asks with a reason.
    const key = randomUUID();
    const open = await reconcile(key, wallet, '830.00');
    assert.deepEqual([open.status, open.difference, open.ledger_balance], ['unreconciled', '-20.00', '850.00']);
    assert.equal(await bal(wallet), '850.00', 'an unreconciled difference moves nothing');
    const replay = await reconcile(key, wallet, '830.00');
    assert.equal(replay.replayed, true);
    await fails(reconcile(key, wallet, '831.00'), 'REQUEST_ALREADY_USED');
    await fails(reconcile(randomUUID(), wallet, '830.00', true, '  '), 'RECONCILIATION_REASON_REQUIRED');

    const adjustKey = randomUUID();
    const adjusted = await reconcile(adjustKey, wallet, '830.00', true, 'Unrecorded GCash fee');
    assert.equal(adjusted.status, 'adjusted');
    assert.equal(await bal(wallet), '830.00');
    assert.deepEqual(
      (
        await db.query(
          'select type, direction, amount::text as amount from public.transactions where id=$1',
          [adjusted.adjustment_transaction_id],
        )
      ).rows[0],
      { type: 'adjustment', direction: 'decrease', amount: '20.00' },
      'one explicit adjustment, never income',
    );
    const again = await reconcile(adjustKey, wallet, '830.00', true, 'Unrecorded GCash fee');
    assert.equal(again.adjustment_transaction_id, adjusted.adjustment_transaction_id, 'replay posts no second adjustment');

    // A liability statement that shows more owed raises the liability.
    await spend(card, '500.00', 0);
    const cardRecon = await reconcile(randomUUID(), card, '520.00', true, 'Late fee on statement');
    assert.equal(cardRecon.difference, '20.00');
    assert.equal(await bal(card), '520.00');

    // Undo voids the adjustment through the audited void path.
    await db.query("select public.void_reconciliation($1,$2,'Fee was reversed')", [u, adjusted.id]);
    assert.equal(await bal(wallet), '850.00');
    assert.equal(
      await scalar('select status from public.transactions where id=$1', [adjusted.adjustment_transaction_id]),
      'voided',
    );
    await fails(db.query("select public.void_reconciliation($1,$2,'again')", [u, adjusted.id]), 'RECONCILIATION_ALREADY_VOIDED');
    await fails(db.query("select public.void_reconciliation($1,$2,'x')", [other, cardRecon.id]), 'RECONCILIATION_NOT_FOUND');

    // Another user's or an archived account is refused.
    await fails(
      db.query('select public.reconcile_account($1,$2,$3,current_date,0)', [other, randomUUID(), wallet]),
      'ACCOUNT_NOT_FOUND',
    );
    await db.query('update public.accounts set is_archived=true where id=$1', [card]);
    await fails(reconcile(randomUUID(), card, '0.00'), 'ACCOUNT_ARCHIVED');

    // The as-of balance and the cached balance come from the same matrix.
    for (const id of [wallet, card]) {
      assert.equal(
        String(await scalar("select public.derive_account_balance_as_of($1,'9999-12-31')::text", [id])),
        String(await scalar('select public.derive_account_balance($1)::text', [id])),
      );
    }
    assert.equal(
      await scalar(
        'select count(*)::int from public.check_balance_integrity($1) where cached is distinct from derived',
        [u],
      ),
      0,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.audit_logs where target_user_id=$1 and event_type in ('account_reconciled','account_reconciliation_voided')",
        [u],
      ),
      6, // five reconciliations (replays insert nothing) and one void
      'every reconciliation and void is audited',
    );

    // The owner reads and exports their reconciliations; nobody else sees them.
    await db.exec('set role authenticated');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
      const mine = (await db.query('select public.export_financial_snapshot() as e')).rows[0].e;
      assert.equal(mine.account_reconciliations.length, 5);
      assert.equal(typeof mine.account_reconciliations[0].statement_balance, 'string');
      assert.ok('refund_of_transaction_id' in mine.transactions[0], 'export keeps refund links');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
      assert.equal(await scalar('select count(*)::int from public.account_reconciliations'), 0);
      await assert.rejects(
        db.query(
          "insert into public.account_reconciliations(user_id,account_id,request_id,statement_date,statement_balance,ledger_balance,difference,status) values($1,$2,$3,current_date,0,0,0,'matched')",
          [other, wallet, randomUUID()],
        ),
        /permission denied/,
      );
    } finally {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub','',false)");
    }
    console.log('PASS: reconciliation records, adjusts with a reason, replays, undoes, and stays private (HP-046)');
  }
  {
    // HP-048: monthly budgets. Writes only through set_budget.
    const u = randomUUID();
    const other = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'budget@example.test'),($2,'budget-b@example.test')",
      [u, other],
    );
    const sys = await scalar(
      "select id from public.categories where is_system and type in ('expense','both') order by name limit 1",
    );
    const incomeOnly = await scalar(
      "select id from public.categories where is_system and type = 'income' limit 1",
    );
    const theirs = await scalar(
      "insert into public.categories(user_id,name,type) values($1,'Their hobby','expense') returning id",
      [other],
    );
    const set = (cat, month, amount, user = u, currency = 'PHP') =>
      scalar('select public.set_budget($1,$2,$3,$4::date,$5::numeric)', [user, cat, currency, month, amount]);
    const fails = (promise, code) =>
      assert.rejects(promise, (e) => e.message.includes(code), code);

    // Any day of the month lands on the first; a second write is an update.
    const first = await set(sys, '2026-12-17', '5000.00');
    const same = await set(sys, '2026-12-01', '6000.50');
    assert.equal(first, same, 'one row per category, currency and month');
    assert.deepEqual(
      (await db.query('select effective_month::text as m, amount::text as a from public.budgets where id=$1', [first])).rows[0],
      { m: '2026-12-01', a: '6000.50' },
    );
    await set(sys, '2027-02-01', null); // stop from February
    assert.equal(
      await scalar('select count(*)::int from public.budgets where user_id=$1 and amount is null', [u]),
      1,
    );

    await fails(set(sys, '2026-12-01', '0'), 'BUDGET_INVALID_AMOUNT');
    await fails(set(sys, '2026-12-01', '-5'), 'BUDGET_INVALID_AMOUNT');
    await fails(set(sys, '2026-12-01', '1.005'), 'BUDGET_INVALID_AMOUNT');
    await fails(set(sys, '2026-12-01', '10', u, 'php'), 'BUDGET_INVALID_CURRENCY');
    await fails(set(theirs, '2026-12-01', '10'), 'CATEGORY_NOT_FOUND');
    await fails(set(incomeOnly, '2026-12-01', '10'), 'CATEGORY_NOT_FOUND');

    // Browser roles read their own rows and cannot write or call the RPC.
    await db.exec('set role authenticated');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
      assert.equal(await scalar('select count(*)::int from public.budgets'), 2);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
      assert.equal(await scalar('select count(*)::int from public.budgets'), 0);
      await assert.rejects(
        db.query(
          "insert into public.budgets(user_id,category_id,currency_code,effective_month,amount) values($1,$2,'PHP','2026-12-01',1)",
          [other, sys],
        ),
        /permission denied/,
      );
      await assert.rejects(set(sys, '2026-12-01', '10', other), /permission denied/);
    } finally {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub','',false)");
    }

    // The ledger freeze covers budgets too.
    await db.query("update public.feature_flags set enabled=false where key='financial_writes_enabled'");
    try {
      await fails(set(sys, '2027-03-01', '10'), 'FINANCIAL_WRITES_DISABLED');
    } finally {
      await db.query("update public.feature_flags set enabled=true where key='financial_writes_enabled'");
    }
    assert.equal(
      await scalar("select enabled from public.feature_flags where key='budgets_enabled'"),
      true,
    );
    console.log('PASS: budgets upsert per month, validate category and amount, freeze, and stay private (HP-048)');
  }
  {
    // HP-049: savings goals are earmarks of money already in one asset account.
    const u = randomUUID();
    const other = randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'goal@example.test'),($2,'goal-b@example.test')",
      [u, other],
    );
    const bank = await scalar("select public.create_account($1,'Goal bank','bank','asset','PHP',10000)", [u]);
    const card = await scalar("select public.create_account($1,'Goal card','credit_card','liability','PHP',0)", [u]);
    const theirs = await scalar("select public.create_account($1,'Their bank','bank','asset','PHP',500)", [other]);
    const fails = (promise, code) => assert.rejects(promise, (e) => e.message.includes(code), code);
    const goal = (key, account, name, target, user = u) =>
      scalar('select public.create_savings_goal($1,$2,$3,$4,$5::numeric,null)', [user, key, account, name, target]);
    const allocate = (key, goalId, amount, user = u) =>
      db
        .query('select public.allocate_to_goal($1,$2,$3,$4::numeric,null) as r', [user, key, goalId, amount])
        .then((r) => r.rows[0].r);
    const balance = () => scalar('select current_balance::text from public.accounts where id=$1', [bank]);
    const txCount = () => scalar('select count(*)::int from public.transactions where user_id=$1', [u]);

    const key = randomUUID();
    const trip = await goal(key, bank, 'Boracay trip', '8000.00');
    assert.equal(await goal(key, bank, 'Boracay trip', '8000.00'), trip, 'create replays by request id');
    const fund = await goal(randomUUID(), bank, 'Emergency fund', '50000.00');
    await fails(goal(randomUUID(), card, 'Card goal', '10'), 'GOAL_ACCOUNT_NOT_ASSET');
    await fails(goal(randomUUID(), theirs, 'Not mine', '10'), 'ACCOUNT_NOT_FOUND');
    await fails(goal(randomUUID(), bank, '   ', '10'), 'GOAL_INVALID_NAME');
    await fails(goal(randomUUID(), bank, 'Zero', '0'), 'GOAL_INVALID_AMOUNT');

    // Earmarking moves no money and posts nothing.
    const before = [await balance(), await txCount()];
    const a = randomUUID();
    assert.equal((await allocate(a, trip, '6000.00')).allocated, '6000.00');
    assert.equal((await allocate(a, trip, '6000.00')).replayed, true);
    await fails(allocate(a, trip, '6000.01'), 'REQUEST_ALREADY_USED');
    assert.deepEqual([await balance(), await txCount()], before, 'an allocation is not a transaction');

    // The same peso cannot be earmarked twice across goals on one account.
    await fails(allocate(randomUUID(), fund, '4000.01'), 'GOAL_EXCEEDS_AVAILABLE');
    await allocate(randomUUID(), fund, '4000.00');
    await fails(allocate(randomUUID(), trip, '0.01'), 'GOAL_EXCEEDS_AVAILABLE');

    // Withdrawals cannot go below zero; archiving releases the earmark.
    await fails(allocate(randomUUID(), trip, '-6000.01'), 'GOAL_WITHDRAW_EXCEEDS_SAVED');
    assert.equal((await allocate(randomUUID(), trip, '-1000.00')).allocated, '5000.00');
    await scalar('select public.archive_savings_goal($1,$2)', [u, fund]);
    await fails(allocate(randomUUID(), fund, '1'), 'GOAL_ARCHIVED');
    assert.equal((await allocate(randomUUID(), trip, '5000.00')).allocated, '10000.00', 'archived earmarks are released');

    // Spending below the earmarked total is allowed: recorded life wins, the UI shows underfunded.
    await scalar("select public.create_transaction($1,'expense',2500,'PHP',current_date,$2)", [u, bank]);
    assert.equal(await balance(), '7500.00');
    await fails(allocate(randomUUID(), trip, '0.01'), 'GOAL_EXCEEDS_AVAILABLE');

    await scalar("select public.update_savings_goal($1,$2,'Boracay + Siargao',12000,'2027-04-01')", [u, trip]);
    await fails(db.query("select public.update_savings_goal($1,$2,'x',1,null)", [other, trip]), 'GOAL_NOT_FOUND');
    await fails(allocate(randomUUID(), trip, '1', other), 'GOAL_NOT_FOUND');

    // Private to the owner, read-only to the browser, exported.
    await db.exec('set role authenticated');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u]);
      const mine = (await db.query('select public.export_financial_snapshot() as e')).rows[0].e;
      assert.equal(mine.savings_goals.length, 2);
      assert.equal(mine.goal_allocations.length, 4); // replays insert nothing
      assert.equal(typeof mine.goal_allocations[0].amount, 'string');
      assert.ok(Array.isArray(mine.budgets), 'export carries budgets');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
      assert.equal(await scalar('select count(*)::int from public.savings_goals'), 0);
      assert.equal(await scalar('select count(*)::int from public.goal_allocations'), 0);
      await assert.rejects(
        db.query(
          "insert into public.goal_allocations(user_id,goal_id,request_id,amount) values($1,$2,$3,1)",
          [other, trip, randomUUID()],
        ),
        /permission denied/,
      );
      await assert.rejects(allocate(randomUUID(), trip, '1', other), /permission denied/);
    } finally {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub','',false)");
    }

    await db.query("update public.feature_flags set enabled=false where key='financial_writes_enabled'");
    try {
      await fails(allocate(randomUUID(), trip, '-1'), 'FINANCIAL_WRITES_DISABLED');
    } finally {
      await db.query("update public.feature_flags set enabled=true where key='financial_writes_enabled'");
    }
    console.log('PASS: savings goals earmark without moving money, never double-count, release on archive, and stay private (HP-049)');
  }
  {
    // HP-056: the platform total counts every user's current period, service role only.
    const a = randomUUID();
    const b = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'plat-a@example.test'),($2,'plat-b@example.test')", [a, b]);
    const base = Number(await scalar("select public.platform_usage_this_month('ocr_jobs')"));
    const today = "(now() at time zone 'utc')::date";
    await db.query(
      `insert into public.usage_records(user_id,feature_key,period_start,period_end,quantity) values
        ($1,'ocr_jobs',date_trunc('month',${today})::date,(date_trunc('month',${today}) + interval '1 month - 1 day')::date,3),
        ($2,'ocr_jobs',date_trunc('month',${today})::date,(date_trunc('month',${today}) + interval '1 month - 1 day')::date,4),
        ($2,'ocr_jobs',(date_trunc('month',${today}) - interval '1 month')::date,(date_trunc('month',${today}) - interval '1 day')::date,50),
        ($1,'ai_queries',date_trunc('month',${today})::date,(date_trunc('month',${today}) + interval '1 month - 1 day')::date,9)`,
      [a, b],
    );
    assert.equal(Number(await scalar("select public.platform_usage_this_month('ocr_jobs')")), base + 7, 'last month does not count');
    await db.exec('set role authenticated');
    try {
      await assert.rejects(db.query("select public.platform_usage_this_month('ocr_jobs')"), /permission denied/);
    } finally {
      await db.exec('reset role');
    }
    console.log('PASS: platform usage totals the current month for the cost ceiling, service role only (HP-056)');
  }
  {
    // HP-055: product metrics are aggregates of existing records, service role only.
    const before = (await db.query('select public.product_metrics() as m')).rows[0].m;
    const fresh = randomUUID(); // signed up today, one account, one real transaction
    const idle = randomUUID(); // signed up today, account only
    const kept = randomUUID(); // signed up 20 days ago, active on day 8
    const lapsed = randomUUID(); // signed up 20 days ago, never came back
    await db.query(
      "insert into auth.users(id,email) values($1,'m1@example.test'),($2,'m2@example.test'),($3,'m3@example.test'),($4,'m4@example.test')",
      [fresh, idle, kept, lapsed],
    );
    await db.query("update public.profiles set created_at = now() - interval '20 days' where id in ($1,$2)", [kept, lapsed]);
    const acct = await scalar("select public.create_account($1,'M wallet','cash','asset','PHP',100)", [fresh]);
    await scalar("select public.create_account($1,'M idle','cash','asset','PHP',0)", [idle]);
    const keptAcct = await scalar("select public.create_account($1,'M kept','cash','asset','PHP',100)", [kept]);
    await scalar("select public.create_transaction($1,'expense',10,'PHP',current_date,$2)", [fresh, acct]);
    const tx = await scalar("select public.create_transaction($1,'expense',10,'PHP',current_date,$2)", [kept, keptAcct]);
    await db.query("update public.transactions set created_at = now() - interval '12 days' where id = $1", [tx]);

    const m = (await db.query('select public.product_metrics() as m')).rows[0].m;
    const delta = (k) => Number(m[k]) - Number(before[k]);
    assert.equal(delta('signups_30d'), 4);
    assert.equal(delta('activated_account'), 3, 'lapsed never added an account');
    assert.equal(delta('activated_transaction'), 2);
    assert.equal(delta('d7_cohort'), 2);
    assert.equal(delta('d7_retained'), 1, 'active on day 8 counts; never returning does not');
    assert.equal(delta('active_30d'), 2);
    assert.ok(m.median_hours_to_first !== null);
    const text = JSON.stringify(m);
    for (const leak of [fresh, kept, 'M wallet', 'example.test']) assert.ok(!text.includes(leak), 'no identifiers');

    await db.exec('set role authenticated');
    try {
      await assert.rejects(db.query('select public.product_metrics()'), /permission denied/);
    } finally {
      await db.exec('reset role');
    }
    console.log('PASS: product metrics aggregate existing records with defined denominators and no identifiers (HP-055)');
  }
  {
    // Browser roles may only read: no write privilege on any public table or
    // view, and no execute on service-only functions.
    const writable = (
      await db.query(
        `select table_name||':'||grantee||':'||privilege_type as g
         from information_schema.role_table_grants
         where table_schema='public' and grantee in ('anon','authenticated')
           and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')
           and table_name not in ('schema_migrations')`,
      )
    ).rows.map((r) => r.g);
    assert.deepEqual(writable, [], 'browser roles must not hold write privileges');
    // HP-039: nothing in public is callable without signing in, and no
    // SECURITY DEFINER function is callable by a browser role at all.
    const anonExec = (
      await db.query(
        `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and has_function_privilege('anon',p.oid,'execute')
           and p.prokind in ('f','p')`,
      )
    ).rows.map((r) => r.proname);
    assert.deepEqual(anonExec, [], 'anon must not execute any public function');
    const definerExec = (
      await db.query(
        `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.prosecdef
           and has_function_privilege('authenticated',p.oid,'execute')`,
      )
    ).rows.map((r) => r.proname);
    assert.deepEqual(
      definerExec,
      [],
      'authenticated must not execute SECURITY DEFINER functions',
    );
    const unpinned = (
      await db.query(
        `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.prosecdef
           and not coalesce(p.proconfig, '{}') @> array['search_path=""']`,
      )
    ).rows.map((r) => r.proname);
    assert.deepEqual(unpinned, [], 'SECURITY DEFINER functions must pin search_path');
    // Revoking EXECUTE must not break sign-up: the trigger still fires.
    const signup = randomUUID();
    await db.query(
      `insert into auth.users(id,email,raw_user_meta_data)
       values($1,'signup@example.test','{"given_name":"Ana","family_name":"Cruz"}')`,
      [signup],
    );
    assert.equal(
      await scalar('select first_name from public.profiles where id=$1', [signup]),
      'Ana',
      'handle_new_user still creates the profile',
    );
    console.log('PASS: browser roles hold no write privileges on public tables or views');
    console.log(
      'PASS: no public function is anon-callable; definer functions are service-only (HP-039)',
    );
    // HP-041: deny-by-default tables are a documented list, not an accident.
    const SERVER_ONLY = [
      'admin_support_notes',
      'ai_usage_logs',
      'billing_customers',
      'deletion_challenges',
      'entitlement_overrides',
      'feature_flags',
      'financial_write_requests',
      'job_runs',
      'payment_requests',
      'push_subscriptions',
      'rate_limits',
      'schema_migrations',
      'subscription_events',
      'usage_adjustments',
    ];
    const noPolicy = (
      await db.query(
        `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
         where n.nspname='public' and c.relkind='r' and c.relrowsecurity
           and not exists (select 1 from pg_policy p where p.polrelid=c.oid)
         order by c.relname`,
      )
    ).rows.map((r) => r.relname);
    // schema_migrations is created by scripts/db.mjs, so it exists only on a
    // hosted database, not in this harness.
    assert.deepEqual(
      noPolicy,
      SERVER_ONLY.filter((t) => t !== 'schema_migrations' || noPolicy.includes(t)).sort(),
      'server-only tables changed: document the table in DATA-MODEL.md (HP-041)',
    );
    const noRls = (
      await db.query(
        `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
         where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`,
      )
    ).rows.map((r) => r.relname);
    assert.deepEqual(noRls, [], 'every public table has RLS enabled');
    await db.exec('set role authenticated');
    try {
      for (const table of noPolicy) {
        const seen = await scalar(`select count(*)::int from public.${table}`).catch(
          (error) => {
            if (/permission denied/.test(error.message)) return 0;
            throw error;
          },
        );
        assert.equal(seen, 0, `${table} is visible to a signed-in user`);
      }
    } finally {
      await db.exec('reset role');
    }
    console.log(
      'PASS: server-only tables match the documented list and stay hidden (HP-041)',
    );
    // HP-042: every foreign key has a covering index except the accepted
    // admin/billing ones listed in 20261219000200_foreign_key_indexes.sql.
    const ACCEPTED_UNINDEXED = [
      'admin_support_notes.admin_user_id',
      'billing_history.subscription_id',
      'entitlement_overrides.created_by',
      'feature_flags.updated_by',
      'payment_requests.transaction_id',
      'subscription_events.subscription_id',
      'subscriptions.plan_id',
      'usage_adjustments.created_by',
    ];
    const unindexed = (
      await db.query(
        `select c.conrelid::regclass::text || '.' || a.attname as fk
         from pg_constraint c
         join pg_namespace n on n.oid = c.connamespace and n.nspname = 'public'
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
         where c.contype = 'f' and array_length(c.conkey, 1) = 1
           and not exists (
             select 1 from pg_index i
             where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
         order by 1`,
      )
    ).rows.map((r) => r.fk.replace(/^public\./, ''));
    assert.deepEqual(
      unindexed,
      ACCEPTED_UNINDEXED,
      'a foreign key lacks a covering index (HP-042)',
    );
    console.log(
      'PASS: foreign keys are indexed except the accepted admin/billing list (HP-042)',
    );
  }
} finally {
  await db.close();
}
