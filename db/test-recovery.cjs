'use strict';
// Synthetic ledger snapshot/restore only. No real database URL or key is read.
const {test}=require('node:test');const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');const {testLedger}=require('../scripts/test-ledger.cjs');
test('isolated recovery restores balances, queued payout, uniqueness and private grants',async()=>{
 const id=randomUUID(),source='0:'+'1'.repeat(64),destination='0:'+'2'.repeat(64);
 const {pg,query}=await testLedger({source,id,amount:'100000000',destination});
 let snapshot,expected;
 const capture=async db=>(await db.query("select (select count(*)::int from public.tonbay_topups) deposits,(select count(*)::int from public.tonbay_payouts) payouts,public.tonbay_available(7)::text available,(select status from public.tonbay_payouts where id=$1) status,(select enabled from public.gb_auto_payout_config where singleton) enabled",[id])).rows[0];
 try{
  await pg.exec('reset role;update public.gb_auto_payout_config set enabled=false');
  expected=await capture(pg);assert.equal(expected.deposits,1);assert.equal(expected.payouts,1);assert.equal(expected.status,'queued');assert.equal(expected.enabled,false);
  snapshot=await pg.dumpDataDir('none');assert.ok(snapshot.size>0);
 }finally{await pg.close();}
 const restored=await PGlite.create({loadDataDir:snapshot});
 try{
  assert.deepEqual(await capture(restored),expected);
  assert.equal((await restored.query("select has_table_privilege('anon','public.tonbay_topups','SELECT') allowed")).rows[0].allowed,false);
  await assert.rejects(restored.query("insert into public.tonbay_topups(telegram_id,recipient,memo,amount_nano,after_lt,confirmed_at,tx_hash) values(7,'sim','duplicate',1000000000,'1',now(),repeat('e',64))"),/duplicate key/i);
  assert.deepEqual(await capture(restored),expected);
 }finally{await restored.close();}
});
