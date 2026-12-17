const {timingSafeEqual}=require('node:crypto');
const {Address,db,history,decode,matches}=require('../lib/ton');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const secret=process.env.TONBAY_CRON_SECRET;
  const supplied=req.headers.authorization;
  if(req.method!=='POST') return res.status(405).json({error:'POST only'});
  if(req.body?.action==='autoPayoutTick')return require('../lib/auto-payout-job').run(req,res);
  if(!secret || typeof supplied!=='string') return res.status(401).json({error:'Unauthorized'});
  const a=Buffer.from(supplied),b=Buffer.from('Bearer '+secret);
  if(a.length!==b.length || !timingSafeEqual(a,b)) return res.status(401).json({error:'Unauthorized'});
  try {
    const rows=await db('tonbay_topups?tx_hash=is.null&order=created_at.desc,id.asc&limit=3');
    let matched=0,errors=0;
    for(const d of rows){
      try{
        const txs=await history(Address.parse(d.recipient),'limit=1000&sort_order=asc&after_lt='+d.after_lt);
        const paid=txs.find(row=>row.success===true && row.aborted===false &&
          row.account?.address?.toLowerCase()===d.recipient && row.block &&
          row.utime<Date.now()/1000-30 && matches(decode(row),d));
        if(paid) matched++;
      }catch(e){errors++;console.error('Cron deposit scan failed',e.message);}
    }
    // Dry run only until pagination, fairness and live verification are tested.
    return res.status(errors?503:200).json({mode:'dry-run',checked:rows.length,matched,errors});
  }catch(e){console.error('Cron scan failed',e.message);return res.status(503).json({error:'Scan unavailable'});}
};
