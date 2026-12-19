const {test}=require('node:test');const assert=require('node:assert/strict');const {fetchAvatar,validId}=require('../lib/admin-avatar');
test('avatar uses only latest accessible photo and returns JPEG bytes, never token or file URL',async()=>{
 const calls=[];const bytes=Buffer.from([255,216,1,2,255,217]);
 const fetch=async(url,opts)=>{calls.push([url,opts]);assert.equal(opts.redirect,'error');
 if(url.endsWith('/getUserProfilePhotos')){assert.deepEqual(JSON.parse(opts.body),{user_id:123,limit:1});return Response.json({ok:true,result:{photos:[[{file_id:'small',width:160,height:160,file_size:6},{file_id:'large',width:640,height:640,file_size:50000}]]}})}
 if(url.endsWith('/getFile')){assert.deepEqual(JSON.parse(opts.body),{file_id:'small'});return Response.json({ok:true,result:{file_path:'photos/file_1.jpg',file_size:6}})}
 assert.equal(url,'https://api.telegram.org/file/botfixture/photos/file_1.jpg');return new Response(bytes);
 };
 assert.equal(await fetchAvatar('123',{token:'fixture',fetch}),bytes.toString('base64'));assert.equal(calls.length,3);
 assert.equal(validId('123&select=*'),false);assert.equal(validId('9999999999999999'),false);
 assert.equal(await fetchAvatar('0',{token:'fixture',fetch}),null);
});
test('unavailable photos and unexpected file paths fall back to initials',async()=>{
 assert.equal(await fetchAvatar('123',{token:'fixture',fetch:async()=>Response.json({ok:true,result:{photos:[]}})}),null);
 let calls=0;const fetch=async()=>Response.json({ok:true,result:++calls===1?{photos:[[{file_id:'x',width:100,height:100}]]}:{file_path:'../secret.jpg'}});
 assert.equal(await fetchAvatar('123',{token:'fixture',fetch}),null);assert.equal(calls,2);
});
