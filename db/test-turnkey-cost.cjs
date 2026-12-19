const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const {PGlite}=require('@electric-sql/pglite');
test('monthly PAYG baseline, private access, budget warning and deduplication',async()=>{const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create table public.notice(msg text);create function public.tb_alert(bigint,text) returns void language sql as $$insert into public.notice values($2)$$;grant usage on schema public to service_role");
 await db.exec(fs.readFileSync('db/turnkey-cost-monitor.sql','utf8'));
 await db.exec("insert into public.gb_turnkey_usage_month(month_utc,baseline,baseline_observed_at) values((date_trunc('month',now(),'UTC') at time zone 'UTC')::date,29,now())");
 await db.exec('set role service_role');
 const report=async()=> (await db.query("select public.gb_turnkey_report(8176178257) as j")).rows[0].j;
 assert.equal((await report()).estimateCents,40);
 await db.exec('select public.gb_record_turnkey_sign(true);select public.gb_record_turnkey_sign(false)');
 let r=await report();assert.equal(r.attempts,2);assert.equal(r.completed,1);assert.equal(r.uncertain,1);assert.equal(r.estimateCents,60);
 await assert.rejects(db.query('select public.gb_turnkey_report(1)'),/Forbidden/);
 await db.exec('select public.gb_turnkey_report(8176178257,100);select public.gb_record_turnkey_sign(true);select public.gb_record_turnkey_sign(true);reset role');
 assert.equal((await db.query('select public.gb_turnkey_budget_scan() n')).rows[0].n,1);
 assert.equal((await db.query('select public.gb_turnkey_budget_scan() n')).rows[0].n,0);
 await db.exec('set role service_role;select public.gb_record_turnkey_sign(true);select public.gb_record_turnkey_sign(true);reset role');
 assert.equal((await db.query('select public.gb_turnkey_budget_scan() n')).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.notice')).rows[0].n,2);
 await db.exec('set role anon');await assert.rejects(db.query('select public.gb_turnkey_report(8176178257)'),/permission denied/);
 }finally{await db.close()}});
