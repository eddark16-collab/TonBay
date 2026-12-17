'use strict';
// The demo runs actual reservation, claim, seal and confirmation SQL against
// its own in-memory ledger. No user, balance, alert or real payout is touched.
const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const fs=require('node:fs');

async function testLedger({source,id,amount,destination}){
  const pg=new PGlite();
  const execFile=path=>pg.exec(fs.readFileSync(path,'utf8'));
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls; create table tonbay_users(telegram_id bigint,username text); grant select on tonbay_users to service_role;');
  for(const f of ['ton','market','delivery','exchange'])await execFile('db/'+f+'.sql');
  const guards=fs.readFileSync('supabase/migrations/20261216222841_gembay_protection_support.sql','utf8');
  await pg.exec(guards.slice(0,guards.indexOf('create index gb_shield_expiry'))+
    guards.slice(guards.indexOf('create function public.gb_assert_open'),guards.indexOf('create function public.gb_enforce_shield')));
  await execFile('supabase/migrations/20261217074800_gembay_automatic_withdrawals.sql');
  await execFile('db/check-auto-payout.sql');
  const query=async(sql,args=[])=>(await pg.query(sql,args)).rows;
  await query('update gb_auto_payout_config set enabled=true,source_raw=$1',[source]);
  await pg.exec("insert into tb_members(uid,alerts) values(7,true);set role service_role");
  await query("insert into tonbay_topups(telegram_id,recipient,memo,amount_nano,after_lt,confirmed_at,tx_hash) values(7,'sim','sim',1000000000,'1',now(),repeat('e',64))");
  assert.equal((await query('select tonbay_reserve(7,$1,$2,$3) r',[id,destination,amount]))[0].r,'queued');
  const p={id,amount,destination,status:'queued',telegram_id:7};
  const db=async(path,method,params)=>{
    if(path==='rpc/gb_auto_seal'){
      assert.equal(method,'POST');
      const {ref,expected_source,dest,nano,wallet_seqno,message_id,expires,treasury_nano,hot_nano,observed_at}=params;
      return (await query('select gb_auto_seal($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',
        [ref,expected_source,dest,nano,wallet_seqno,message_id,expires,treasury_nano,hot_nano,observed_at]))[0].r;
    }
    if(path==='gb_auto_payout_config?singleton=eq.true')return query('select * from gb_auto_payout_config');
    if(path==='gb_auto_payout_attempts?payout_id=eq.'+id+'&verified_hash=is.null')
      return query('select * from gb_auto_payout_attempts where payout_id=$1 and verified_hash is null',[id]);
    if(path==='tonbay_payouts?id=eq.'+id+'&status=eq.signing')return query("select * from tonbay_payouts where id=$1 and status='signing'",[id]);
    if(path==='gb_auto_dispatch?payout_id=eq.'+id+'&select=payout_id')return query('select payout_id from gb_auto_dispatch where payout_id=$1',[id]);
    throw Error('Unexpected query');
  };
  return {pg,db,query,p};
}
module.exports={testLedger};
