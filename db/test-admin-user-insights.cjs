const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const {PGlite}=require('@electric-sql/pglite');
test('all-time admin insights use confirmed deposits, paid payouts and exact nanoTON arithmetic',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table public.tonbay_topups(telegram_id bigint, amount_nano bigint,tx_hash text,confirmed_at timestamptz);
 create table public.tonbay_payouts(telegram_id bigint,amount bigint,status text,created_at timestamptz);
 create table public.tonbay_trades(buyer bigint,seller bigint,price bigint,fee bigint,sold_at timestamptz);
 create table public.tb_members(uid bigint,inviter bigint);
 create table public.tb_rewards(recipient bigint,amount bigint,earned timestamptz);
 create table public.tb_beta(uid bigint,admitted boolean);
 grant usage on schema public to service_role;grant select on all tables in schema public to service_role;
 insert into public.tonbay_topups values(123,9007199254740993,'confirmed',now()),(123,50,null,null),(456,80,'other',now());
 insert into public.tonbay_payouts values(123,10,'paid',now()),(123,20,'queued',now()),(123,30,'cancelled',now());
 insert into public.tonbay_trades values(123,456,100,2,now()),(456,123,200,4,now());
 insert into public.tb_members values(123,456),(789,123),(123,123);
 delete from public.tb_members where uid=123 and inviter=123;
 insert into public.tb_rewards values(123,3,now());
 insert into public.tb_beta values(123,true);`);
 await db.exec(fs.readFileSync('db/admin-user-insights.sql','utf8'));
 await db.exec('set role service_role');
 const x=(await db.query('select public.gb_admin_user_insights(8176178257,123) as j')).rows[0].j;
 assert.equal(x.deposited,'9007199254740993');assert.equal(x.withdrawn,'10');assert.equal(x.pendingWithdrawal,'20');assert.equal(x.purchases,1);assert.equal(x.sales,1);assert.equal(x.saleProceeds,'196');assert.equal(x.referrals,1);assert.equal(x.referralEarned,'3');assert.equal(x.betaAdmitted,true);
 assert.equal((await db.query('select public.gb_admin_user_insights(456,123) as j')).rows[0].j,null);
 await db.exec('reset role;set role anon');await assert.rejects(db.query('select public.gb_admin_user_insights(8176178257,123)'),/permission denied/);
 }finally{await db.close()}
});
