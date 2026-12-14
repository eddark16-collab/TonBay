const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.TONBAY_GIFT_ACCOUNT_ID='8176178257';
process.env.TONBAY_MARKET_ENABLED='true';
const {availability,custody}=require('../lib/gifts');
test('Require both the designated account ID and the verified live handle',async t=>{
  const live={user:{id:8176178257,username:'TonBayGIFTS'},is_enabled:true,
    rights:{can_view_gifts_and_stars:true,can_transfer_and_upgrade_gifts:true}};
  t.mock.method(global,'fetch',async url=>{
    if (url.includes('rest/v1/')) return Response.json([{id:'connection'}]);
    if(url.endsWith('getBusinessAccountGifts')) return Response.json({ok:true,result:{gifts:[]}});
    return Response.json({ok:true,result:url.endsWith('getWebhookInfo')?
      {url:'https://tonbay.vercel.app/api/telegram-webhook'}:live});
  });
  assert.equal((await availability()).enabled,true);
  await custody();
  live.user.id=456;
  assert.equal((await availability()).enabled,false);
  await assert.rejects(custody());
  live.user.id=8176178257;
  live.user.username='other';
  await assert.rejects(custody());
  live.user.username='TONBAYGifts';
  live.rights.can_transfer_and_upgrade_gifts=false;
  await custody(); // Delivery is manual. Only read permission is required.
  live.rights.can_view_gifts_and_stars=false;
  await assert.rejects(custody());
});

test('Storage matches both receipt and slug and reads all required pages only once',async t=>{
  const {storageDates,findGift}=require('../lib/gifts');
  const until=Math.ceil(Date.now()/1000)+7200;
  const item=(id,name,date)=>({type:'unique',owned_gift_id:id,gift:{name},next_transfer_date:date});
  const pages=[
    {gifts:[item('a','Wrong-1',until),item('other','Book-1',until)],next_offset:'more'},
    {gifts:[item('a','Book-1',until-8000),item('b','Book-2',until)],next_offset:'unneeded'}
  ];
  const offsets=[];
  t.mock.method(global,'fetch',async (url,params)=>{
    assert.ok(url.endsWith('getBusinessAccountGifts'));
    const {offset}=JSON.parse(params.body);
    offsets.push(offset);
    return Response.json({ok:true,result:pages[offset===''?0:1]});
  });
  const rows=[{receipt:'a',slug:'Book-1',delivery:'stored'},{receipt:'b',slug:'Book-2',delivery:'stored'},
    {receipt:'c',slug:'Book-3',delivery:'requested'}];
  await storageDates('connection',rows);
  assert.deepEqual(offsets,['','more']);
  assert.deepEqual(rows.map(g=>g.next_transfer_date),[undefined,until,undefined]);
  assert.equal((await findGift('connection','b','Book-2')).next_transfer_date,until);
});
