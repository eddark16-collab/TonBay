const {db}=require('./ton');
const {account,enabled}=require('./gifts');
const {uuid}=require('./community');
const {checkInventory}=require('./marketplace');
const adminOps=['admit','draw','start','publish'];
const deals=['deals','auction','swap','cancelDeal','raise','win','acceptSwap'];
const club=['read','daily','quiz','apply','feedback','enter',...adminOps];
const validPrice=x=>typeof x==='string' && /^[1-9]\d{0,13}$/.test(x) && BigInt(x)<=10000000000000n;

module.exports=async function clubRequest(body,person,res,transferError){
 const {op,id,nano,text,answer,round,channel,target}=body;
 const fail=(error='Invalid selection.',code=400)=>res.status(code).json({error});
 if(op==='cancelBook'){
   if(!uuid(round))return fail('Refresh Club and select the current giveaway.');
   const result=await db('rpc/tb_cancel_book_giveaway','POST',{person,expected:round});
   if(result.error)return fail(result.error,409);
   return res.json(result);
 }
 if(op==='startBook'||op==='deliverBook'){
   if(!enabled)return fail('Trading unavailable.',503);
   const deliver=op==='deliverBook';
   if(deliver&&(String(person)!==account||!uuid(round)))return fail('Custodian only.',403);
   const [g]=await db('tonbay_gifts?slug=eq.TimelessBook-66007&delivery=eq.stored&offer=is.null&select=id,slug,owner_id,receipt,manual_transfer_verified_at');
   if(!g||(!deliver&&g.owner_id!==person))return fail('Open Club as the Storage owner.',403);
   let problem;
   await checkInventory([g],(row,gift)=>{
     if(deliver||!gift||!(gift.next_transfer_date>Date.now()/1000))problem=transferError(gift,g.manual_transfer_verified_at);
   });
   if(problem)return fail(problem,409);
   const result=await db('rpc/tb_book_prize','POST',{person,op:deliver?'deliver':'start',expected:deliver?round:null});
   if(result.error)return fail(result.error,409);
   return res.json(result);
 }
 if(op==='start'&&typeof text==='string'&&text.toLowerCase().replace(/[^a-z0-9]/g,'').includes('timelessbook66007'))
   return fail('Start this prize in the Storage owner’s Club.');
 const deal=deals.includes(op);
 if(!deal&&!club.includes(op))return fail();
 if(adminOps.includes(op)&&String(person)!==account)return fail('Custodian only.',403);
 if(deal&&!enabled&&op!=='cancelDeal'&&op!=='deals')return fail('Trading unavailable.',503);
 if(['feedback','publish','start'].includes(op)&&(typeof text!=='string'||text.length>600))return fail();
 if(op==='publish'&&typeof channel!=='string')return fail();
 if(op==='admit'&&(!Number.isSafeInteger(target)||target<=0))return fail();
 if(op==='enter'&&!uuid(round))return fail();
 if(op==='quiz'&&answer!=='storage')return fail('Try again. Read the guide under Profile.');
 if(deal&&op!=='deals'&&!uuid(id))return fail();
 if(['auction','raise','win'].includes(op)&&!validPrice(nano))return fail('Invalid amount.');
 const p={id,nano,text,answer,round,channel,target};
 if(['auction','swap','win','acceptSwap'].includes(op)){
   const creating=op==='auction'||op==='swap';
   const changed=()=>fail('Gift unavailable. Check Storage and refresh.',409);
   let item=id,seller=person;
   if(op==='swap'){
     if(typeof body.slug!=='string'||!/^[a-zA-Z0-9_]{1,100}-\d{1,15}$/.test(body.slug))return fail('Use the exact gift slug, e.g. TimelessBook-66007.');
     const [gift]=await db('tonbay_gifts?select=id&slug=eq.'+body.slug+'&delivery=eq.stored&offer=is.null');
     if(!gift)return changed();
     p.wanted=gift.id;
   }
   if(!creating){
     const [d]=await db('tb_live_deals?select=item,seller,kind,leader,wanted,amount&id=eq.'+id);
     if(!d||d.seller===person||!uuid(d.item))return changed();
     if(op==='win'&&(d.kind!=='auction'||d.leader!==person||String(d.amount)!==nano))return changed();
     if(op==='acceptSwap'){
       if(d.kind!=='swap'||!uuid(body.wanted)||body.wanted!==d.wanted)return changed();
       p.wanted=d.wanted;
     }
     item=d.item;seller=d.seller;
   }
   const ids=op==='acceptSwap'?[item,p.wanted]:[item];
   const rows=await db('tonbay_gifts?select=id,receipt,slug,owner_id,manual_transfer_verified_at&delivery=eq.stored&offer=is.null&id=in.('+ids.join(',')+')');
   if(!ids.every(key=>rows.some(g=>g.id===key&&g.owner_id===(key===item?seller:person))))return changed();
   let issue;
   await checkInventory(rows,(g,gift)=>{const reason=transferError(gift,g.manual_transfer_verified_at);if(reason)issue=g.slug+' · '+reason;});
   if(issue)return fail(issue,409);
 }
 const result=await db('rpc/'+(deal?'tb_deal':'tb_club'),'POST',{person,op,p});
 if(result.error)return fail(result.error,409);
 if(!deal)result.book=await db('rpc/tb_book_prize','POST',{person,op:'status',expected:null}).catch(()=>null);
 if(op==='deals'){
   const holds=await db('tb_held_prizes?sponsor=eq.'+person+'&select=item');
   result.available=result.available.filter(g=>!holds.some(h=>h.item===g.id));
 }
 return res.json(result);
};
