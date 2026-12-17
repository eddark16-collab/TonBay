'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {sign,keyPairFromSeed}=require('@ton/crypto');
const {WalletContractV5R1,loadMessage}=require('@ton/ton');
const {Blockchain}=require('@ton/sandbox');
const {pair,activation}=require('../scripts/testnet-transfer.cjs');

test('testnet activation has short expiry, separate network id and two active wallets',async()=>{
  const keys=keyPairFromSeed(randomBytes(32));
  const chain=await Blockchain.create();
  const boot=await chain.treasury('funding');
  const {source,recipient}=pair(keys.publicKey);
  const main=WalletContractV5R1.create({publicKey:keys.publicKey,workchain:0});
  assert(!source.address.equals(main.address));
  for(const wallet of [source,recipient]){
    assert.equal(wallet.walletId.networkGlobalId,-3);
    assert.match(wallet.address.toString({testOnly:true,bounceable:false}),/^0Q/);
  }
  const sourceOpen=chain.openContract(source);
  const targetOpen=chain.openContract(recipient);
  await boot.send({to:source.address,value:2000000000n,bounce:false});
  const msg=await activation(source,recipient,async digest=>sign(digest,keys.secretKey));
  const slice=loadMessage(msg.beginParse()).body.beginParse();
  slice.skip(64);
  const ttl=slice.loadUint(32)-Math.floor(Date.now()/1000);
  assert(ttl>=60&&ttl<=75);
  assert.equal(slice.loadUint(32),0);
  await chain.sendMessage(msg);
  assert.equal(await sourceOpen.getSeqno(),1);
  assert.equal(await targetOpen.getSeqno(),0);
  assert(await sourceOpen.getBalance()>1945000000n);
  const dest=await chain.getContract(recipient.address);
  assert.equal(dest.accountState.type,'active');
  assert(await targetOpen.getBalance()>0n);
  const data=(await chain.getContract(source.address)).accountState.state.data.beginParse();
  data.skip(33);
  const init=source.init.data.beginParse();init.skip(33);
  assert(data.asCell().equals(init.asCell()));
});
