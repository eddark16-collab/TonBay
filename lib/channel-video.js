'use strict';
// Triggered only by the authenticated dispatch worker. No caller-supplied URL or caption.
const caption='20 seconds inside GemBay 💎\n\nBrowse the market, explore Storage and try Smart Trading. Demo gifts and example prices only. Estimates don’t guarantee a sale or profit.';
async function videoPost(row,me,target,db,telegram){
 const [claimed]=await db('gb_queue?id=eq.'+row.id+'&kind=eq.video&state=eq.sending&select=state,ref,recipient');
 if(!claimed||claimed.ref!==row.ref||claimed.recipient!==0)throw Error('Unclaimed campaign');
 if(row.kind!=='video'||row.recipient!==0||row.ref!=='launch-velvet-01'||
    !Number.isSafeInteger(target)||target>=0||!me.has_main_web_app||!/^[a-z0-9_]+$/i.test(me.username))throw Error('Invalid campaign');
 const bytes=require('node:fs').readFileSync(require('node:path').join(process.cwd(),'media','GemBay-Velvet.mp4'));
 if(require('node:crypto').createHash('sha256').update(bytes).digest('hex')!=='75129eadde86682a272ccdf3478ee2ad78efad8e8256d4551996053ccfcb33e5')throw Error('Invalid video');
 const [receipt]=await db('gb_video_posts','POST',{campaign:row.ref,job_id:row.id});
 if(receipt?.job_id!==row.id)throw Error('No receipt');
 const msg=await telegram('sendVideo',{chat_id:target,video:new Blob([bytes],{type:'video/mp4'}),supports_streaming:true,caption,
   reply_markup:{inline_keyboard:[[{text:'Open GemBay',url:'https://t.me/'+me.username+'?startapp=beta'}]]}});
 if(msg?.chat?.id!==target||!msg.video||!Number.isSafeInteger(msg.message_id))throw Error('Verify delivery manually');
 await db('gb_video_posts?job_id=eq.'+row.id+'&message_id=is.null','PATCH',{message_id:msg.message_id});
 return msg.message_id;
}
module.exports={videoPost};
