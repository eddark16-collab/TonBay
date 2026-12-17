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
  await db.query(file('db/auto-payout-draft.sql'));
  await db.query(file('db/auto-payout-seal.sql'));
  await db.query(file('db/check-auto-payout.sql'));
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
  let n=0;
  const pay=async(id,auto=true)=>{
    const hash=(++n).toString(16).padStart(64,'0');
    if(auto)assert((await a.query('select gb_auto_confirm($1,$2) as ok',[id,hash])).rows[0].ok);
    else assert.equal((await a.query("select * from tb_payout($1,$2,'checkPayout',$3)",[actor,id,hash])).rowCount,1);
  };
  const first=await add(1),second=await add(2);
  const seal=(c,id)=>c.query("select gb_auto_seal($1,$2,$3,100000000,1,repeat('b',64),extract(epoch from clock_timestamp())::bigint+60,100000000000,20000000000,clock_timestamp()) as granted",[id,src,dest]);
  await race('auto vs auto for different requests',()=>claim(a,first),()=>claim(b,second));
  const seals=await Promise.all([seal(a,first),seal(b,first)]);
  assert.equal(seals.filter(r=>r.rows[0].granted).length,1);
  console.log('PASS concurrent authorization of the same signed message');
  await pay(first);
  await race('auto vs manual',()=>claim(a,second),()=>manual(b,second));
  await pay(second);
  const third=await add(3);
  await race('manual vs auto',()=>manual(a,third),()=>claim(b,third));
  await pay(third,false);
  const fourth=await add(4);
  await race('cancel vs auto',()=>manual(a,fourth,'cancelWithdrawal',4),()=>claim(b,fourth));
  const fifth=await add(5);
  await race('auto vs cancel',()=>claim(a,fifth),()=>manual(b,fifth,'cancelWithdrawal',5));
  await pay(fifth);
  const sixth=await add(6,'10000000000');
  await race('same request twice',()=>claim(a,sixth),()=>claim(b,sixth));
  await pay(sixth);
  assert.equal((await claim(a,await add(6))).rowCount,0);
  for(const i of [7,8,9,10]){
    const id=await add(i,i===10?'9700000000':'10000000000');
    assert.equal((await claim(a,id)).rowCount,1);
    await pay(id);
  }
  assert.equal((await claim(a,await add(11))).rowCount,0);
  console.log('PASS rolling user and global limits at 10 and 50 TON');
}
run().catch(err=>{console.error(err.message,err.where||'');process.exitCode=1})
 .finally(()=>Promise.allSettled(clients.map(c=>c.end())));
