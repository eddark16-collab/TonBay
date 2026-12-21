const {db}=require('../lib/ton');
const verify=require('../lib/telegram');
const {account,inventory,availability,enabled,custody,findGift,storageDates}=require('../lib/gifts');

function transferError(gift, manuallyVerified) {
  if (!gift) return 'Gift could not be verified in the @Gembaybot inventory.';
  if (gift.next_transfer_date > Date.now()/1000) {
    const date = new Date(gift.next_transfer_date * 1000).toISOString().slice(0,16).replace('T',' ');
    return 'Telegram transfer cooldown. Try again after '+date+' UTC.';
  }
  if (!gift.can_be_transferred && !manuallyVerified) return 'Telegram has not confirmed this gift can be transferred. Check Transfer on @Gembaybot.';
  return null;
}

module.exports=async(req,res)=>{
  if (req.method==='GET') {
    if(req.query?.report==='sales'){
      const page=req.query.page||'0';
      if(typeof page!=='string'||!/^\d{1,5}$/.test(page))return res.status(400).json({error:'Invalid page.'});
      try{
        const data=await db('rpc/tb_market_report','POST',{page_no:Number(page)});
        const {sales,volume,daySales,dayVolume,listed}=data;
        res.setHeader('Cache-Control','public, s-maxage=30, stale-while-revalidate=30');
        return res.json({sales,volume,daySales,dayVolume,listed,history:data.history.map(({slug,nano,at})=>({slug,nano,at}))});
      }catch{return res.status(503).json({error:'Sales data unavailable.'})}
    }
    if(req.query?.catalog){
      const key=req.query.catalog;
      const c=typeof key==='string'&&require('../gift-catalog.json').find(x=>x.slug===key);
      if(!c)return res.status(400).json({error:'Unknown collection'});
      try{
        const name=c.name.replace(/s$/i,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
        let data, resolved;
        for(const slug of [...new Set([key,name])]){
          const r=await fetch('https://api.changes.tg/gift/'+encodeURIComponent(slug),{signal:AbortSignal.timeout(3500)});
          if(r.ok){data=await r.json();resolved=slug;break}
        }
        if(!data)throw Error();
        const result={visuals:{model:{},backdrop:{},symbol:{}}};
        for(const [k,p] of [['model','models'],['backdrop','backdrops'],['symbol','symbols']]){
          if(!Array.isArray(data[p]))throw Error();
          for(const x of data[p]){
            if(!x||typeof x!=='object')continue;
            const label=x.telegramName||x.name;
            if(typeof label!=='string'||typeof x.name!=='string')continue;
            const v={rarity:Number.isFinite(x.rarityPermille)?x.rarityPermille:null};
            if(k!=='backdrop')v.image='https://api.changes.tg/'+k+'/'+encodeURIComponent(resolved)+'/'+encodeURIComponent(x.name)+'.png?size=128';
            else v.colors=x.colors||x;
            if(!Object.hasOwn(result.visuals[k],label))Object.defineProperty(result.visuals[k],label,{value:v,enumerable:true});
          }
          result[k]=[...new Set(data[p].map(x=>typeof x==='string'?x:x.telegramName||x.name).filter(x=>typeof x==='string'&&x.length<=150))];
        }
        res.setHeader('Cache-Control','public, s-maxage=3600, stale-while-revalidate=86400');
        return res.json(result);
      }catch{return res.status(503).json({error:'Catalog source unavailable'})}
    }
    if(req.query?.media) return require('../lib/media')(req,res);
    res.setHeader('Cache-Control','public, s-maxage=120');
    return res.json(await availability());
  }
  res.setHeader('Cache-Control','no-store');
  if (req.method!=='POST') return res.status(405).end();

  const {initData,action,id,offer,nano,ref}=req.body || {};
  if(action==='reserveTick')return require('../lib/trust').reserveTick(req.body.ticket,res);
  if(action==='inviteOnce')return require('../lib/trust').postInvite(null,req.body.ticket,res);
  if(action==='alertTick') return require('../lib/marketplace').alertTick(req.body.ticket,res,transferError);
  const uid=verify(initData)?.id;
  if (!Number.isSafeInteger(uid) || uid<=0) return res.status(401).json({error:'Reopen in Telegram.'});
  try {
    if(action==='turnkeyCost'){
      if(String(uid)!==account)return res.status(403).json({error:'Custodian only.'});
      const budget=req.body.budgetCents;
      if(budget!==undefined&&(!Number.isInteger(budget)||budget<100||budget>100000))return res.status(400).json({error:'Budget must be $1–$1000.'});
      return res.json(await db('rpc/gb_turnkey_report','POST',{person:uid,new_budget:budget??null}));
    }
    if(action==='opsReview'){
      if(String(uid)!==account)return res.status(403).json({error:'Custodian only.'});
      return res.json(await db('rpc/gb_ops_report','POST',{person:uid}));
    }
    if(action==='protectionReview'){
      if(String(uid)!==account)return res.status(403).json({error:'Custodian only.'});
      const {from,to}=req.body;
      if(!require('../lib/protection').validPeriod(from,to))return res.status(400).json({error:'Choose a valid UTC period (up to 90 days).'});
      return res.json(await db('rpc/gb_protection_report','POST',{person:uid,from_day:from,to_day:to}));
    }
    if(['read','hub'].includes(action)&&!await require('../lib/protection').admit(db,uid,action==='read'?'gift-read':'member-hub',res))return;
    if(action==='studio')return await require('../lib/studio')(req.body,uid,res);
    const {community,flush}=require('../lib/community');
    if(action==='tradingControl'){
      if(String(uid)!==account)return res.status(403).json({error:'Custodian only.'});
      if(req.body.paused!==undefined){
        if(typeof req.body.paused!=='boolean')return res.status(400).json({error:'Invalid state'});
        await db('rpc/tb_set_trading_pause','POST',{actor:uid,stop:req.body.paused});
      }
      const [control]=await db('tb_trading_control?singleton=eq.true&select=paused,changed_at');
      if(!control)return res.status(503).json({error:'Trading control unavailable'});
      return res.json(control);
    }
    if(action==='securityReview'){
      if(String(uid)!==account)return res.status(403).json({error:'Custodian only.'});
      const since=new Date(Date.now()-30*86400000).toISOString();
      const rows=await db('tonbay_trades?select=offer,gift_id,buyer,seller,sold_at&sold_at=gte.'+encodeURIComponent(since)+'&order=sold_at.desc,offer.desc&limit=500');
      const seen=new Map(),flags=[];
      for(const t of rows){
        const key=t.gift_id+':'+t.buyer+':'+t.seller,reverse=t.gift_id+':'+t.seller+':'+t.buyer;
        const later=seen.get(reverse);
        if(later&&t.buyer!==t.seller&&Date.parse(later.sold_at)-Date.parse(t.sold_at)<=86400000)flags.push({gift:t.gift_id,buyer:String(t.buyer),seller:String(t.seller),date:t.sold_at});
        seen.set(key,t);
      }
      let referral=null;
      try{
        const rewards=await db('tb_rewards?select=sale,recipient,earned&earned=gte.'+encodeURIComponent(since)+'&order=earned.desc,sale.desc&limit=500');
        const trades=new Map(rows.map(t=>[t.offer,t]));
        const matched=rewards.filter(r=>trades.has(r.sale));
        referral={checked:matched.length,unmatched:rewards.length-matched.length,limited:rewards.length===500,flags:matched.filter(r=>{const t=trades.get(r.sale);return String(r.recipient)===String(t.buyer)||String(r.recipient)===String(t.seller)}).slice(0,50).map(r=>({sale:r.sale,recipient:String(r.recipient),date:r.earned}))};
      }catch{}
      return res.json({checked:rows.length,limited:rows.length===500,flags:flags.slice(0,50),referral,database:'reachable'});
    }
    if(action==='priceWatchList')return res.json({watches:await db('tb_price_watch?uid=eq.'+uid+'&select=gift,target,tonbay_gifts(slug)')});
    if(action==='priceWatch'){
      if(!require('../lib/community').uuid(id)||typeof nano!=='string'||!/^(0|[1-9]\d{0,13})$/.test(nano)||BigInt(nano)>10000000000000n)return res.status(400).json({error:'Invalid alert'});
      return res.json({result:await db('rpc/tb_watch_price','POST',{person:uid,item:id,nano})});
    }
    if(action==='portfolioHistory'){
      const rows=await db('tonbay_trades?select=offer,gift_id,buyer,seller,price,fee,sold_at,tonbay_gifts(slug)&or=(buyer.eq.'+uid+',seller.eq.'+uid+')&order=sold_at.desc,offer.desc&limit=50');
      return res.json({trades:rows.map(r=>({slug:r.tonbay_gifts?.slug||'Collectible gift',side:String(r.seller)===String(uid)?'sell':'buy',price:String(r.price),fee:String(r.seller)===String(uid)?String(r.fee):'0',sold_at:r.sold_at}))});
    }
    if(action==='activity'){
      const rows=await db('tonbay_trades?select=offer,gift_id,price,sold_at,tonbay_gifts(slug,traits)&order=sold_at.desc,offer.desc&limit=20');
      return res.json({sales:rows.map(r=>({id:r.gift_id,slug:r.tonbay_gifts?.slug||'Collectible gift',traits:r.tonbay_gifts?.traits||{},price:String(r.price),sold_at:r.sold_at}))});
    }
    if(action==='overview')return res.json(await db('rpc/tb_overview','POST',{person:uid}));
    if(action==='prices'){
      if(!require('../lib/community').uuid(id))return res.status(400).json({error:'Invalid gift.'});
      const prices=await db('rpc/tb_prices','POST',{person:uid,item:id});
      return prices?res.json(prices):res.status(404).json({error:'Gift unavailable. Refresh the market.'});
    }
    if(['hub','board','alerts','favorite','favoriteFast'].includes(action)) return await community(req.body,uid,res);
    if(action==='flush'){await flush();return res.json({ok:true})}
    if(action==='trust')return await require('../lib/trust').trust(req.body,uid,res);
    if(action==='club')return await require('../lib/club')(req.body,uid,res,transferError);
    if(['pulse','watch','unwatch','watches'].includes(action))
      return await require('../lib/marketplace').marketAction(req.body,uid,res,transferError);
    if (!enabled) return res.json({enabled:false});
    const admin=String(uid)===account;
    if (action==='read') {
      const fields='select=id,slug,price,offer,delivery,request_id,traits';
      const storage=req.body.storage===true;
      const [live,rows,market,queue,verification,deals,verified,prizes,ownOpen,priceStates]=await Promise.all([
        custody(),
        db('tonbay_gifts?delivery=neq.delivered&owner_id=eq.'+uid+'&'+fields+(storage?',receipt':'')),
        db('gb_open_listings?owner_id=neq.'+uid+'&'+fields),
        admin?db('tonbay_gifts?delivery=in.(requested,approved)&select=id,slug,owner_id,delivery,request_id,requested_at&order=requested_at'):[],
        admin?db('tonbay_gifts?delivery=eq.stored&select=id,slug,manual_transfer_verified_at&order=slug&limit=100'):[],
        db('tb_live_deals?seller=eq.'+uid+'&select=item,kind'),
        db('rpc/tb_verified_offers','POST',{}).catch(()=>({})),
        db('tb_held_prizes?sponsor=eq.'+uid+'&select=item'),
        db('gb_open_listings?owner_id=eq.'+uid+'&select=id,offer'),
        db('gb_price_edit_state?payer=eq.'+uid+'&select=item,last_price,changes').catch(()=>null)
      ]);
      if(storage) await storageDates(live.id,rows);
      else await inventory(live.id);
      for(const g of market)if(verified?.[g.offer])g.sellerBadge=verified[g.offer];
      const mine=rows.map(({receipt,...gift})=>({...gift,deal:prizes.some(h=>h.item===gift.id)?'giveaway':deals.find(d=>d.item===gift.id)?.kind}));
      if(Array.isArray(priceStates)){
        const byItem=new Map(priceStates.map(x=>[x.item,x]));
        for(const g of mine){const state=byItem.get(g.id);g.priceChanges=state?.changes??0;g.lastListPrice=state?String(state.last_price):null;}
      }
      const ownOffers=new Set(ownOpen.map(g=>g.id+':'+g.offer));
      const ownMarket=mine.filter(g=>g.offer&&ownOffers.has(g.id+':'+g.offer));
      let promotionReady=false;
      try{
        const listings=[...market,...ownMarket];
        const active=await db('gb_listing_promotions?select=listing,expires_at&expires_at=gt.'+encodeURIComponent(new Date().toISOString())+'&order=expires_at.desc&limit=1000');
        if(!Array.isArray(active))throw Error('Promotion data unavailable');
        const byOffer=new Map(active.map(x=>[x.listing,x.expires_at]));
        for(const g of listings)if(byOffer.has(g.offer))g.promotedUntil=byOffer.get(g.offer);
        promotionReady=true;
      }catch{}
      return res.json({enabled:true,mine,market,ownMarket,admin,queue,verification,promotionReady});
    }
    const uuid=require('../lib/community').uuid;
    if(action==='promoteListing'){
      const key=req.body.requestKey;
      if(!uuid(id)||!uuid(offer)||!uuid(key)||req.body.confirmed!==true)return res.status(400).json({error:'Confirm a 2 TON promotion.'});
      const result=await db('rpc/gb_promote_listing','POST',{person:uid,item_id:id,expected:offer,request_key:key});
      return res.json(result);
    }
    const validNano=x=>typeof x==='string' && /^[1-9]\d{0,13}$/.test(x) && BigInt(x)<=10000000000000n;
    if(action==='bulkBuyStatus'||action==='bulkBuy'){
      const flag=process.env.TONBAY_BULK_BUY_ENABLED;
      const available=flag!=='false' && (admin || (await db('tb_beta?uid=eq.'+uid+'&select=admitted'))[0]?.admitted===true);
      if(action==='bulkBuyStatus')return res.json({enabled:available});
      if(!available)return res.status(403).json({error:'Batch checkout is in closed beta.'});
      const items=req.body.items;
      if(!Array.isArray(items)||items.length>10)return res.status(400).json({error:'Invalid cart.'});
      return await require('../lib/marketplace').marketAction({action,items:items.map(x=>({id:x?.id,offer:x?.offer,nano:x?.price}))},uid,res,transferError);
    }
    if(action==='bulkOffersStatus')return res.json({enabled:process.env.TONBAY_BULK_OFFERS_ENABLED==='true'});
    if(action==='bulkOffers'){
      if(process.env.TONBAY_BULK_OFFERS_ENABLED!=='true')
        return res.status(503).json({error:'Bulk offers are not enabled yet.'});
      const items=req.body.items;
      if(!Array.isArray(items)||items.length<1||items.length>10||
         items.some(x=>!x||!uuid(x.id)||!uuid(x.offer)||!validNano(x.amount))||
         new Set(items.map(x=>x.id)).size!==items.length)
        return res.status(400).json({error:'Invalid offer batch.'});
      const rows=await db('tonbay_gifts?id=in.('+items.map(x=>x.id).join(',')+')');
      if(!Array.isArray(rows)||rows.length!==items.length)return res.status(409).json({error:'Listings changed.'});
      const live=await custody();
      for(const item of items){
        const g=rows.find(x=>x.id===item.id);
        if(!g||g.delivery!=='stored'||String(g.owner_id)===String(uid)||g.offer!==item.offer||BigInt(item.amount)>=BigInt(g.price))
          return res.status(409).json({error:'Listings or offer amounts changed.'});
        const error=transferError(await findGift(live.id,g.receipt,g.slug),g.manual_transfer_verified_at);
        if(error)return res.status(409).json({error});
      }
      const result=await db('rpc/tb_bulk_offers','POST',{person:uid,items:items.map(({id,offer,amount})=>({id,offer,amount}))});
      return res.json({enabled:true,result});
    }
    if (['collectionOfferMine','collectionOfferList','collectionOfferCreate','collectionOfferCancel','collectionOfferAccept'].includes(action)) {
      if(process.env.TONBAY_COLLECTION_OFFERS_ENABLED!=='true')
        return res.status(503).json({error:'Collection offers are not enabled yet.'});
      const fail=()=>res.status(400).json({error:'Invalid collection offer.'});
      const collection=typeof req.body.collection==='string'?req.body.collection.trim().toLowerCase():null;
      const validCollection=collection&&collection.length<=150&&!/[\x00-\x1f\x7f]/.test(collection);
      if(action==='collectionOfferMine'){
        const rows=await db('tb_collection_offers?select=id,amount,expires,collection&bidder=eq.'+uid+'&state=eq.open&expires=gt.'+encodeURIComponent(new Date().toISOString())+'&order=created.desc&limit=20');
        return res.json({enabled:true,offers:rows.map(row=>({id:row.id,amount:String(row.amount),expires:row.expires,collection:row.collection})),held:rows.reduce((sum,row)=>sum+BigInt(row.amount),0n).toString()});
      }
      if(action==='collectionOfferList'){
        if(!validCollection)return fail();
        const rows=await db('tb_collection_offers?select=id,bidder,amount,expires,collection&collection=eq.'+encodeURIComponent('"'+collection.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"')+'&state=eq.open&expires=gt.'+encodeURIComponent(new Date().toISOString())+'&order=amount.desc,created.asc&limit=100');
        return res.json({enabled:true,offers:rows.map(row=>({id:row.id,amount:String(row.amount),expires:row.expires,collection:row.collection,mine:String(row.bidder)===String(uid)}))});
      }
      let op,token=null,item=null,amount=null;
      if(action==='collectionOfferCreate'){
        if(!validCollection||!validNano(nano))return fail();
        op='create';amount=nano;
      }else if(action==='collectionOfferCancel'){
        if(!uuid(ref))return fail();
        op='cancel';token=ref;
      }else{
        if(!uuid(ref)||!uuid(id)||!validNano(nano))return fail();
        const [g]=await db('tonbay_gifts?id=eq.'+id+'&delivery=eq.stored');
        if(!g||String(g.owner_id)!==String(uid))return res.status(409).json({error:'Gift unavailable.'});
        const live=await custody();
        const gift=await findGift(live.id,g.receipt,g.slug);
        const error=transferError(gift,g.manual_transfer_verified_at);
        if(error)return res.status(409).json({error});
        op='accept';token=ref;item=id;amount=nano;
      }
      const result=await db('rpc/tb_collection_action','POST',{person:uid,op,collection_name:op==='create'?collection:null,token,item,nano:amount});
      return res.json({enabled:true,result});
    }
    if (action==='verifyManualTransfer') {
      if (!admin) return res.status(403).json({error:'Custodian only.'});
      if (!uuid(id)) return res.status(400).json({error:'Invalid gift.'});
      const path='tonbay_gifts?id=eq.'+id+'&delivery=eq.stored';
      const [row]=await db(path);
      if (!row) return res.status(409).json({error:'Gift is no longer in storage.'});
      const live=await custody();
      const gift=await findGift(live.id,row.receipt,row.slug);
      const error=transferError(gift,true);
      if(error) return res.status(409).json({error});
      const [saved]=await db(path,'PATCH',{manual_transfer_verified_at:new Date().toISOString()});
      if(!saved) return res.status(409).json({error:'Gift changed. Refresh Storage.'});
      return res.json({result:'ok'});
    }
    if (['bid','cancelBid','acceptBid','declineBid'].includes(action)){
      if(!uuid(id)||!uuid(ref)||!validNano(nano))
        return res.status(400).json({error:'Invalid offer.'});
      if(action==='bid'||action==='acceptBid'){
        const [g]=await db('tonbay_gifts?id=eq.'+id);
        if(!g?.offer || (action==='acceptBid'&&String(g.owner_id)!==String(uid)))return res.status(409).json({error:'Listing changed.'});
        const live=await custody();
        const gift=await findGift(live.id,g.receipt,g.slug);
        const error=transferError(gift, g.manual_transfer_verified_at);
        if(error) return res.status(409).json({error});
      }
      const result=await db('rpc/tb_bid','POST',{person:uid,item_id:id,op:action,token:ref,price_nano:nano});
      return res.json({enabled:true,result});
    }
    if (['request','undo','approve','decline','finish'].includes(action)) {
      if (!uuid(id) || (action!=='request'&&!uuid(ref))) return res.status(400).json({error:'Invalid request.'});
      if (!admin && !['request','undo'].includes(action)) return res.status(403).json({error:'Custodian only.'});
      if (['approve','finish','request'].includes(action)) {
        const [g]=await db('tonbay_gifts?id=eq.'+id);
        if (!g || (!admin && g.owner_id!==uid)) return res.status(409).json({error:'Gift unavailable.'});
        const live=await custody();
        const gift=await findGift(live.id,g.receipt,g.slug);
        const error=action==='finish'
          ? (gift ? 'Gift still in inventory. Verify delivery before closing.' : null)
          : transferError(gift, g.manual_transfer_verified_at);
        if(error) return res.status(409).json({error});
      }
      const result=await db('rpc/tonbay_delivery','POST',{uid,item:id,op:action,ref:action==='request'?null:ref});
      return res.json({enabled:true,result});
    }
    if (!uuid(id) || !['list','buy','cancel','edit'].includes(action) ||
        (action!=='list' && !uuid(offer)) ||
        (action!=='cancel' && (!validNano(nano))))
      return res.status(400).json({error:'Invalid listing.'});
    if (action!=='cancel') {
      const [g]=await db('tonbay_gifts?id=eq.'+id);
      if (!g || (['list','edit'].includes(action) && String(g.owner_id)!==String(uid)) ||
          (action==='buy' && (offer!==g.offer || nano!==String(g.price))))
        return res.status(409).json({error:'Listing changed.'});
      const live=await custody();
      const gift=await findGift(live.id,g.receipt,g.slug);
      const error=transferError(gift, g.manual_transfer_verified_at);
      if(error) return res.status(409).json({error});
    }
    const approved=req.body.priceChangeFee;
    let result;
    if(['list','edit'].includes(action)&&approved!==undefined){
      if(approved!=='100000000'||req.body.confirmedPriceFee!==true||!uuid(req.body.requestKey))return res.status(400).json({error:'Confirm the 0.1 TON price change fee.'});
      result=await db('rpc/gb_set_listing_price','POST',{person:uid,item_id:id,op:action,expected:action==='list'?null:offer,new_price:nano,approved_fee:approved,request_key:req.body.requestKey});
    }else{
      result=await db('rpc/tonbay_trade','POST',{
        uid,item:id,operation:action,expected:action==='list'?null:offer,nano:action==='cancel'?null:nano
      });
    }
    return res.json({enabled:true,result,...(result==='fee_required'?{feeNano:'100000000'}:{})});
  } catch (error) {
    if(error.code==='GB423')return res.status(423).json({error:error.message});
    return res.status(503).json({error:'Check Storage and balance before retrying.'});
  }
};
