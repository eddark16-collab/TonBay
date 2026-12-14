const {db}=require('../lib/ton');
const verify=require('../lib/telegram');
const {availability,enabled,custody,findGift}=require('../lib/gifts');

module.exports=async(req,res)=>{
  if (req.method==='GET') {
    res.setHeader('Cache-Control','public, s-maxage=120');
    return res.json(await availability());
  }
  res.setHeader('Cache-Control','no-store');
  if (req.method!=='POST') return res.status(405).end();
  if (!enabled) return res.json({enabled:false});
  const {initData,action,id,offer,nano}=req.body || {};
  const uid=verify(initData)?.id;
  if (!Number.isSafeInteger(uid) || uid<=0) return res.status(401).json({error:'Reopen in Telegram.'});
  try {
    if (action==='read') {
      const fields='select=id,slug,price,offer';
      const [mine,market]=await Promise.all([
        db('tonbay_gifts?owner_id=eq.'+uid+'&'+fields),
        db('tonbay_gifts?offer=not.is.null&owner_id=neq.'+uid+'&'+fields)
      ]);
      return res.json({enabled:true,mine,market});
    }
    const uuid=x=>typeof x==='string' && /^[a-f0-9-]{36}$/.test(x);
    if (!uuid(id) || !['list','buy','cancel'].includes(action) ||
        (action!=='list' && !uuid(offer)) ||
        (action!=='cancel' && (typeof nano!=='string' || !/^[1-9]\d{0,13}$/.test(nano))))
      return res.status(400).json({error:'Invalid listing.'});
    if (action!=='cancel') {
      const [g]=await db('tonbay_gifts?id=eq.'+id);
      if (!g || (action==='list' && g.owner_id!==uid) ||
          (action==='buy' && (offer!==g.offer || nano!==String(g.price))))
        return res.status(409).json({error:'Listing changed.'});
      const live=await custody();
      const gift=await findGift(live.id,g.receipt,g.slug);
      if (!gift?.can_be_transferred || gift.next_transfer_date>Date.now()/1000)
        return res.status(409).json({error:'Gift is not transferable.'});
    }
    const result=await db('rpc/tonbay_trade','POST',{
      uid,item:id,operation:action,expected:action==='list'?null:offer,nano:action==='cancel'?null:nano
    });
    return res.json({enabled:true,result});
  } catch {
    return res.status(503).json({error:'Check Storage and balance before retrying.'});
  }
};
