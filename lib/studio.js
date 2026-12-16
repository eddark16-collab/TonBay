const {db}=require('./ton');
const {account}=require('./gifts');
const {uuid}=require('./community');

module.exports=async function studio(body,person,res){
 const {op,id,days=30,page=0,side,period}=body;
 const rpc=(name,data={})=>db('rpc/'+name,'POST',{person,...data});
 const fail=(message='Invalid selection.',code=400)=>res.status(code).json({error:message});
 switch(op){
 case 'lock':
 case 'security':{
   if(op==='lock'){
     if(body.confirm!==true)return fail('Confirm the 24-hour lock.');
     const age=Date.now()/1000-Number(new URLSearchParams(body.initData).get('auth_date'));
     if(!Number.isFinite(age)||age>300)return fail('Reopen GemBay in Telegram to confirm this lock.',403);
   }
   return res.json(await rpc('gb_security',{activate:op==='lock'}));
 }
 case 'analysis':{
   if(!uuid(id)||![1,7,30,90].includes(days))return fail();
   const data=await rpc('gb_analysis',{item:id,days});
   return data?res.json(data):fail('Gift no longer available.',404);
 }
 case 'pnl':
   if(![0,7,30,90].includes(days)||!Number.isInteger(page)||page<0||page>5000)return fail();
   return res.json(await rpc('gb_pnl',{days,page_no:page}));
 case 'rewards':return res.json(await rpc('gb_rewards'));
 case 'leaders':
   if(!['day','week','month'].includes(period)||!['xp','buyers','sellers','all'].includes(side))return fail();
   return res.json(await rpc('gb_leaders',{period_name:period,side}));
 case 'channel':{
   if(String(person)!==account)return fail('Custodian only.',403);
   if(body.enabled!==undefined){
     if(typeof body.enabled!=='boolean')return fail();
     if(body.enabled){
       const {channelAccess,setAccess}=require('./bot');
       const target=await channelAccess();
       await setAccess(!!target);
       if(!target)return fail('Confirm channel permissions first.',409);
     }
     await db('rpc/gb_admin','POST',{actor:person,op:body.enabled?'channel_on':'channel_off'});
   }
   const [status]=await db('gb_channel?singleton=eq.true&select=enabled,can_post,checked');
   const recent=await db('gb_queue?recipient=eq.0&select=kind,state,created,content&order=created.desc&limit=12');
   return res.json({...status,recent:recent.map(x=>({kind:x.kind,state:x.state,created:x.created,slug:x.content?.slug||x.content?.prize}))});
 }
 default:return fail();
 }
};
