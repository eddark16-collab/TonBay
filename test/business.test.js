const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.TONBAY_GIFT_ACCOUNT_ID='123';
process.env.TONBAY_MARKET_ENABLED='true';
const {availability,custody}=require('../lib/gifts');
test('Require both the designated account ID and the verified live handle',async t=>{
  const live={user:{id:123,username:'TonBayGIFTS'},is_enabled:true,
    rights:{can_view_gifts_and_stars:true,can_transfer_and_upgrade_gifts:true}};
  t.mock.method(global,'fetch',async url=>{
    if (url.includes('rest/v1/')) return Response.json([{id:'connection'}]);
    return Response.json({ok:true,result:url.endsWith('getWebhookInfo')?
      {url:'https://tonbay.vercel.app/api/telegram-webhook'}:live});
  });
  assert.equal((await availability()).enabled,true);
  await custody();
  live.user.id=456;
  assert.equal((await availability()).enabled,false);
  await assert.rejects(custody());
  live.user.id=123;
  live.user.username='other';
  await assert.rejects(custody());
  live.user.username='TONBAYGifts';
  live.rights.can_transfer_and_upgrade_gifts=false;
  await assert.rejects(custody());
});
