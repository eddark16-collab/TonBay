'use strict';
// This test requires a disposable, fresh PostgreSQL cluster on a private local
// Unix socket. It never accepts a connection string or a remote hostname.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {Client}=require('pg');
const socket=process.env.GB_TEST_PG_SOCKET;
const src='0:'+'a'.repeat(64);
const dest='UQBFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRTUa';
const actor=8176178257;
const clients=[];
async function connect(database){
  const c=new Client({host:socket,user:'postgres',database,port:5432,statement_timeout:10000});
  await c.connect();
  clients.push(c);
  return c;
}
const file=path=>fs.readFileSync(path,'utf8');
async function run(){
  assert(socket?.startsWith('/tmp/') && fs.statSync(socket).uid===process.getuid() && !(fs.statSync(socket).mode&0o077),'Use a private scratch socket');
  const owner=await connect('postgres');
  assert.equal((await owner.query("select current_setting('listen_addresses') as v")).rows[0].v,'');
  const roles=(await owner.query("select rolname from pg_roles where rolname in ('anon','authenticated','service_role')")).rowCount;
  assert(roles===0||roles===3&&fs.existsSync(socket+'/gb-disposable'),'Use a new test cluster');
  if(!roles){
    await owner.query('create role anon;create role authenticated;create role service_role bypassrls');
    fs.writeFileSync(socket+'/gb-disposable','test');
  }
  const name='lab_'+randomUUID().replaceAll('-','');
  await owner.query('create database '+name);
  const db=await connect(name);
  await db.query('create table tonbay_users(telegram_id bigint, username text); grant select on tonbay_users to service_role');
  for(const s of ['ton','market','delivery','admin','exchange','insights','manual-transfer','price-watch','current-trading'])
    await db.query(file('db/'+s+'.sql'));
  for(const suffix of ['marketplace','beta','trust','gembay_bot','protection_support']){
    if(suffix==='protection_support')await db.query(file('db/support-v1.sql'));
    await db.query(file('supabase/migrations/'+fs.readdirSync('supabase/migrations').find(n=>n.endsWith('_'+suffix+'.sql'))));
  }
  await db.query(file('supabase/migrations/20261217074800_gembay_automatic_withdrawals.sql'));
  await db.query(file('db/check-auto-payout.sql'));
  const old=randomUUID();
  await db.query("insert into tonbay_payouts(id,telegram_id,destination,amount) values($1,707,$2,100000000)",[old,dest]);
  await db.query("update gb_auto_payout_config set enabled=true,source_raw=$1",[src]);
  const a=await connect(name),b=await connect(name);
  for(const c of [a,b])await c.query('set role service_role');
  const add=async(uid,amount='100000000')=>{
    const id=randomUUID();
    await a.query('insert into tonbay_payouts(id,telegram_id,destination,amount) values($1,$2,$3,$4)',[id,uid,dest,amount]);
    return id;
  };
  const claim=(c,id)=>c.query('select * from gb_auto_claim($1,$2,100000000000,20000000000,clock_timestamp())',[id,src]);
  const manual=(c,id,op='claimPayout',who=actor)=>c.query('select * from tb_payout($1,$2,$3,null)',[who,id,op]);
  async function race(label,first,second){
    await a.query('begin');
    assert.equal((await first()).rowCount,1);
    const waiting=second();
    let blocked=false;
    for(let n=0;n<80&&!blocked;n++){
      const check=await db.query('select $1::int=any(pg_blocking_pids($2)) as blocked',[a.processID,b.processID]);
      blocked=check.rows[0].blocked;
      if(!blocked)await new Promise(resolve=>setTimeout(resolve,10));
    }
    await a.query('commit');
    assert.equal((await waiting).rowCount,0);
    assert(blocked,'Second session did not contend on the first lock');
    console.log('PASS',label);
  }
  // A new scratch database per run, no cleanup against an existing database.
  await db.query("insert into tonbay_topups(telegram_id,recipient,memo,amount_nano,after_lt,confirmed_at,tx_hash) values(1,'test','test',60000000000,'1',now(),repeat('a',64))");
  const seal=(c,id)=>c.query("select gb_auto_seal($1,$2,$3,100000000,1,repeat('b',64),extract(epoch from clock_timestamp())::bigint+60,100000000000,20000000000,clock_timestamp()) as granted",[id,src,dest]);
  assert.equal((await claim(a,old)).rowCount,0);
  assert.equal((await claim(a,await add(80,'100000001'))).rowCount,0);
  const ticket=randomUUID();
  await db.query("insert into gb_auto_tickets(token,expires) values($1,now()+interval '10 seconds')",[ticket]);
  const consumed=await Promise.all([a,b].map(c=>c.query('select gb_take_auto_ticket($1) ok',[ticket])));
  assert.equal(consumed.filter(r=>r.rows[0].ok).length,1);
  console.log('PASS existing manual queue, amount and single-use scheduler ticket');
  const manualFirst=await add(3);
  await race('manual vs auto',()=>manual(a,manualFirst),()=>claim(b,manualFirst));
  assert.equal((await a.query("select * from tb_payout($1,$2,'checkPayout',repeat('c',64))",[actor,manualFirst])).rowCount,1);
  const cancelled=await add(4);
  await race('cancel vs auto',()=>manual(a,cancelled,'cancelWithdrawal',4),()=>claim(b,cancelled));
  const first=await add(1),second=await add(2);
  for(const [label,compete] of [
    ['auto vs auto for different requests',()=>claim(b,second)],
    ['auto vs manual',()=>manual(b,first)],
    ['auto vs cancel',()=>manual(b,first,'cancelWithdrawal',1)],
    ['same request twice',()=>claim(b,first)]
  ]){
    await race(label,()=>claim(a,first),compete);
    if(label!=='same request twice'){
      await db.query('delete from gb_auto_payout_attempts where payout_id=$1',[first]);
      await db.query("update tonbay_payouts set status='queued',claimed_at=null where id=$1",[first]);
    }
  }
  assert.equal((await a.query("select gb_auto_confirm($1,repeat('f',64)) ok",[first])).rows[0].ok,false);
  const seals=await Promise.all([seal(a,first),seal(b,first)]);
  assert.equal(seals.filter(r=>r.rows[0].granted).length,1);
  console.log('PASS concurrent authorization of one signed message');
  assert((await a.query("select gb_auto_confirm($1,repeat('f',64)) ok",[first])).rows[0].ok);
  const during=await add(9);
  assert.equal((await claim(a,during)).rowCount,0);
  await db.query("update gb_auto_payout_attempts set confirmed_at=now()-interval '25 hours', claimed_at=now()-interval '25 hours'");
  await db.query("update tonbay_payouts set created_at=now()-interval '24 hours' where id=$1",[during]);
  assert.equal((await claim(a,during)).rowCount,0);
  const next=await add(10);
  assert.equal((await claim(a,next)).rowCount,1);
  assert.equal((await seal(a,next)).rows[0].granted,false);
  console.log('PASS global rolling 0.1 TON limit, fresh requests only, no sequence reuse');
}
run().catch(err=>{console.error(err.message,err.where||'');process.exitCode=1})
 .finally(()=>Promise.allSettled(clients.map(c=>c.end())));
