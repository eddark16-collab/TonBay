// Run with @electric-sql/pglite installed, against an ephemeral database only.
const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite();
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;');
 for(const file of ['ton','market']) await db.exec(require('fs').readFileSync('db/'+file+'.sql','utf8'));
 await db.exec('set role service_role');
 await db.exec("insert into tonbay_topups(telegram_id,recipient,memo,amount_nano,after_lt,confirmed_at,tx_hash) values(1,'a','b',1000000000,'1',now(),repeat('a',64))");
 const balance=async uid=>(await db.query("select tonbay_topup_state($1)->>'nano' as n",[uid])).rows[0].n;
 const item=(await db.query("insert into tonbay_gifts(slug,receipt,owner_id) values('Gift-1','x',2) returning id")).rows[0].id;
 const trade=async (uid,act,offer=null,price=750000000)=>(await db.query('select tonbay_trade($1,$2,$3,$4,$5) as r',[uid,item,act,offer,price])).rows[0].r;
 const offer=async ()=>(await db.query('select offer from tonbay_gifts')).rows[0].offer;
 assert.equal(await trade(1,'list'),'invalid');
 assert.equal(await trade(2,'list'),'ok');
 const old=await offer();
 assert.equal(await trade(2,'buy',old),'invalid');
 assert.equal(await trade(3,'buy',old),'insufficient');
 assert.equal(await trade(1,'buy',old,1),'invalid');
 assert.equal(await trade(2,'cancel',old),'ok');
 assert.equal(await trade(2,'list'),'ok');
 assert.equal(await trade(1,'buy',old),'stale');
 const current=await offer();
 assert.equal(await trade(1,'buy',current),'ok');
 assert.equal(await trade(1,'buy',current),'stale');
 assert.equal(await balance(1),'250000000');
 assert.equal(await balance(2),'750000000');
 assert.equal(await trade(1,'list'),'ok');
 await db.exec('reset role;set role anon');
 await assert.rejects(trade(2,'buy',current),/permission denied/);
 await db.close();
 console.log('Market SQL OK');
})()
