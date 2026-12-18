const assert=require('node:assert/strict');
const {test}=require('node:test');
const {videoPost}=require('../lib/channel-video');
const {telegram}=require('../lib/gifts');
test('only the claimed Velvet campaign can send a single MP4 to the selected channel',async t=>{
 const row={id:'a',kind:'video',ref:'launch-velvet-01',recipient:0};
 let recorded=false,id,claimed=false;
 const db=async(path,method,data)=>{
  if(method==='POST'){if(recorded)throw Error('duplicate');recorded=true;return [data]}
  if(method==='PATCH'){id=data.message_id;return []}
  return claimed?[row]:[];
 };
 const request=t.mock.method(global,'fetch',async(url,opts)=>{
  assert.ok(url.endsWith('/sendVideo'));const b=opts.body;
  assert.equal(b.get('video').type,'video/mp4');
  assert.equal(b.get('chat_id'),'-1005');
  assert.deepEqual(JSON.parse(b.get('reply_markup')).inline_keyboard[0][0],{text:'Open GemBay',url:'https://t.me/TestBot?startapp=beta'});
  return {ok:true,json:async()=>({ok:true,result:{chat:{id:-1005},message_id:123,video:{}}})};
 });
 const send=patch=>videoPost({...row,...patch},{username:'TestBot',has_main_web_app:true},-1005,db,telegram);
 await assert.rejects(send());claimed=true;
 await assert.rejects(send({recipient:2}));await assert.rejects(send({ref:'bad'}));
 assert.equal(request.mock.callCount(),0);
 await send();assert.equal(id,123);
 await assert.rejects(send());assert.equal(request.mock.callCount(),1);
});
