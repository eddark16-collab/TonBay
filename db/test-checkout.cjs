const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const fs=require('node:fs');

(async()=>{
 const db=new PGlite();
 const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0]?.r;
 await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create table tonbay_users(telegram_id bigint, username text); grant select on tonbay_users to service_role');
 for(const file of ['ton','market','delivery','admin','exchange','insights','manual-transfer','price-watch']) await db.exec(fs.readFileSync('db/'+file+'.sql','utf8'));
 await db.exec(fs.readFileSync('db/current-trading.sql','utf8'));
 const migration=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_marketplace.sql'));
 await db.exec(fs.readFileSync('supabase/migrations/'+migration,'utf8'));
 await db.exec(`insert into tb_members(uid,alerts) values(1,true),(2,true),(3,false);
 insert into tonbay_topups(telegram_id,recipient,memo,amount_nano,after_lt,confirmed_at,tx_hash)
 values(1,'a','b',1000000000,'1',now(),repeat('a',64)),(3,'a','c',1000000000,'1',now(),repeat('c',64));
 insert into tonbay_gifts(slug,receipt,owner_id) values('Test-1','a',2),('Test-2','b',2),('Test-3','c',2);
 set role service_role;`);
 const gifts=(await db.query("select id from tonbay_gifts order by slug")).rows;
 const [a,b,c]=gifts.map(g=>g.id);
 const list=async id=>assert.equal(await one("select tonbay_trade(2,$1,'list',null,600000000) r",[id]),'ok');
 const cart=async()=>(await db.query("select id,offer,price::text nano from tonbay_gifts where offer is not null order by slug")).rows;
 const buy=(user,items)=>one('select tb_checkout($1,$2) r',[user,JSON.stringify(items)]);
 const count=()=>one('select count(*)::int r from tonbay_trades');
 const pulse=()=>one('select tb_pulse() r');
 await list(a);await list(b);
 const old=await cart();
 assert.equal((await pulse()).floors[0].change,null);
 await db.exec("reset role;update tb_quotes set recorded=now()-interval '25 hours';set role service_role;");
 assert.equal(await buy(1,old),'insufficient');
 assert.equal(await buy(2,old),'stale');
 assert.equal(await buy(1,[old[0],old[0]]),'invalid');
 assert.equal(await count(),0);
 assert.equal(await one("select tb_watch(1,'Test',500000000) r"),'ok');
 assert.equal(await one('select tb_watch_price(1,$1,420000000) r',[a]),'ok');
 assert.equal(await one("select tb_watch(3,'Test',500000000) r"),'disabled');
 assert.equal(await one("select tb_bid(3,$1,'bid',$2,550000000) r",[a,old[0].offer]),'ok');
 const reprice=uid=>one("select tonbay_trade($1,$2,'edit',$3,300000000) r",[uid,a,old[0].offer]);
 assert.notEqual(await reprice(3),'ok');
 assert.equal(await reprice(2),'ok');
 assert.equal(await reprice(2),'stale');
 assert.notEqual((await cart())[0].offer,old[0].offer);
 assert.equal((await pulse()).floors[0].change,-50);
 assert.equal(await one('select state r from tb_bids'),'closed');
 assert.equal(await one("select count(*)::int r from tb_alerts where body like 'Price alert · %'"),1);
 assert.equal(await one("select count(*)::int r from tb_alerts where body like 'Price alert:%'"),1);
 assert.equal(await buy(1,old),'stale');
 assert.equal(await count(),0);
 const current=await cart();
 assert.equal(await buy(1,current),'ok');
 assert.equal(await buy(1,current),'stale');
 assert.equal(await count(),2);
 assert.equal(await one('select tonbay_available(1)::int r'),100000000);
 assert.equal(await one('select tonbay_available(2)::int r'),882000000);
 assert.equal((await pulse()).trending.length,2);
 assert.equal((await pulse()).events.filter(x=>x.kind==='sold').length,2);
 // A late failure must roll the entire cart back, even after the first sale trigger ran.
 await db.exec(`reset role;
 insert into tonbay_gifts(slug,receipt,owner_id,offer,price) values
   ('Rollback-1','r1',2,gen_random_uuid(),1000),('Rollback-2','r2',2,gen_random_uuid(),1000);
 create function fail_second() returns trigger language plpgsql as $$begin
   if (select count(*) from public.tonbay_trades)>2 then raise exception 'Second item failed'; end if;
   return new;
 end $$;
 create trigger fail_sale before insert on tonbay_trades for each row execute function fail_second();
 set role service_role`);
 const before=await cart();
 await assert.rejects(buy(1,before),/Second item failed/);
 assert.deepEqual(await cart(),before);
 assert.equal(await count(),2);
 assert.equal(await one('select tonbay_available(1)::int r'),100000000);
 await db.exec('reset role;drop trigger fail_sale on tonbay_trades;set role service_role');
 const inspect=(date,ready)=>one("select tb_inspected($1,2,$2,$3,'{}') r",[c,date,ready]);
 assert.equal(await inspect(2500000000,false),true);
 assert.equal(await inspect(null,true),false);
 await db.exec("update tonbay_gifts set inspect_at=now() where slug='Test-3'");
 assert.equal(await inspect(null,true),true);
 assert.equal(await inspect(null,true),false);
 assert.equal(await one("select count(*)::int r from tb_alerts where body like '%Transfer unlocked%'"),1);
 await db.exec("reset role;insert into tb_ticks values('00000000-0000-0000-0000-000000000001',now()+interval '1 minute');set role service_role");
 const take=()=>one("select tb_take_tick('00000000-0000-0000-0000-000000000001') r");
 assert.equal(await take(),true);assert.equal(await take(),false);
 for(const role of ['authenticated','anon']){
   await db.exec('reset role;set role '+role);
   await assert.rejects(buy(1,current),/permission denied/);
   await assert.rejects(pulse(),/permission denied/);
   await assert.rejects(db.query('select * from tb_watches'),/permission denied/);
 }
 // Exercise the cron query locally with a stand-in for pg_net, never an HTTP request.
 const schedule=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_alert_schedule.sql'));
 const tick=fs.readFileSync('supabase/migrations/'+schedule,'utf8').split('$job$')[1];
 await db.exec(`reset role; create schema net;
   create function net.http_post(url text,body jsonb,timeout_milliseconds int)
   returns jsonb language sql as $$select body$$;`);
 const issued=(await db.query(tick)).rows[0].http_post;
 assert.equal(issued.action,'alertTick');
 assert.equal(await one('select tb_take_tick($1) r',[issued.ticket]),true);
 await db.exec('update tb_alerts set sent=now();update tonbay_gifts set inspect_at=null');
 assert.equal((await db.query(tick)).rows.length,0);
 await db.close();
 console.log('Checkout, reprice, history and alerts passed');
})().catch(e=>{console.error(e.stack?.slice(0,350),e.detail,e.where);process.exit(1)});
