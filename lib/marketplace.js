const {db}=require('./ton');
const {uuid,flush}=require('./community');
const {custody,uniqueGifts,rarities,enabled}=require('./gifts');

const validNano=n=>typeof n==='string' && /^[1-9]\d{0,13}$/.test(n) && BigInt(n)<=10000000000000n;
const error=(res,status,message)=>res.status(status).json({error:message});
const changed=res=>error(res,409,'A listing changed. Refresh and review the current price.');

// One custody scan for the entire cart. SQL rechecks each quote under row locks.
async function checkInventory(rows,visit){
  if(!rows.length) return;
  const pending=new Map(rows.map(g=>[g.receipt,g]));
  const live=await custody();
  for await(const gift of uniqueGifts(live.id)){
    const row=pending.get(gift.owned_gift_id);
    if(!row || row.slug!==gift.gift.name) continue;
    await visit(row,gift);
    pending.delete(row.receipt);
    if(!pending.size) break;
  }
  for(const row of pending.values()) await visit(row,null);
}

async function marketAction(body,uid,res,transferError){
  const {action,collection,nano}=body;
  if(action==='pulse') return res.json(await db('rpc/tb_pulse','POST',{}));
  if(action==='watch' || action==='unwatch' || action==='watches'){
    if(action!=='watches'){
      if(typeof collection!=='string'||!collection.trim()||collection.length>120||
         (action==='watch'&&!validNano(nano))) return error(res,400,'Invalid collection or price.');
      const result=await db('rpc/tb_watch','POST',{who:uid,label:collection,ceiling:action==='watch'?nano:null});
      if(result!=='ok') return error(res,409,({
        limit:'Remove an alert first. You can track 25 collections.',
        disabled:'Enable Telegram alerts first.',
        floor:'Choose a price below the current floor of an active collection.'
      })[result]||'Alert unavailable.');
    }
    const watches=await db('tb_watches?person=eq.'+uid+'&select=collection,target&order=collection');
    return res.json({watches});
  }
  const items=body.items;
  if(!Array.isArray(items)||!items.length||items.length>10||
     items.some(x=>!uuid(x?.id)||!uuid(x.offer)||!validNano(x.nano))||
     new Set(items.map(x=>x.id)).size!==items.length) return error(res,400,'Invalid items or prices.');
  const rows=await db('tonbay_gifts?select=id,owner_id,offer,price,receipt,slug,manual_transfer_verified_at&delivery=eq.stored&id=in.('+items.map(x=>x.id).join(',')+')');
  if(rows.length!==items.length || items.some(x=>!rows.some(r=>r.id===x.id && r.offer===x.offer &&
     String(r.price)===x.nano && String(r.owner_id)!==String(uid)))) return changed(res);
  let issue;
  await checkInventory(rows,(row,gift)=>{
    const reason=transferError(gift,row.manual_transfer_verified_at);
    if(reason) issue=row.slug+' · '+reason;
  });
  if(issue) return error(res,409,issue);
  const result=await db('rpc/tb_checkout','POST',{person:uid,items:items.map(({id,offer,nano})=>({id,offer,nano}))});
  return res.json({enabled:true,result});
}

async function inspectDue(transferError){
  const rows=await db('tonbay_gifts?select=id,owner_id,receipt,slug,manual_transfer_verified_at&delivery=eq.stored&offer=is.null&inspect_at=lte.now&order=inspect_at,id&limit=10');
  await checkInventory(rows,async(row,gift)=>{
    if(!gift){
      // A missing receipt is never evidence of an unlock. Retry later.
      await db('tonbay_gifts?id=eq.'+row.id+'&inspect_at=lte.now','PATCH',{inspect_at:new Date(Date.now()+3600000).toISOString()});
      return;
    }
    await db('rpc/tb_inspected','POST',{item:row.id,person:row.owner_id,next_date:gift.next_transfer_date||null,
      transferable:!transferError(gift,row.manual_transfer_verified_at),rarities:rarities(gift.gift)});
  });
}

async function alertTick(ticket,res,transferError){
  try {
    if(!uuid(ticket) || !await db('rpc/tb_take_tick','POST',{ticket})) return res.status(401).end();
    await Promise.all([flush(),enabled?inspectDue(transferError):null]);
    return res.json({ok:true});
  } catch {
    return error(res,503,'Alert processing unavailable.');
  }
}
module.exports={marketAction,alertTick,checkInventory};
