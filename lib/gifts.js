const {db} = require('./ton');
const handle = 'Gembaybot';
const account = '8176178257';
const enabled = process.env.TONBAY_MARKET_ENABLED !== 'false' &&
  (!process.env.TONBAY_GIFT_ACCOUNT_ID || process.env.TONBAY_GIFT_ACCOUNT_ID===account);

async function telegram(method, body) {
  const upload=method==='sendVideo'&&body.video instanceof Blob;
  let payload=body;
  if(upload){
    payload=new FormData();
    for(const [key,value] of Object.entries(body)){
      if(key==='video')payload.append(key,value,'GemBay-Velvet.mp4');
      else payload.append(key,typeof value==='object'?JSON.stringify(value):String(value));
    }
  }
  const r = await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+method,{
    method:'POST',...(upload?{body:payload,redirect:'error'}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),
    signal:AbortSignal.timeout(upload?16000:6000)
  });
  if (!r.ok) throw Object.assign(Error('Telegram unavailable'),{status:r.status});
  const data = await r.json();
  if (!data.ok) throw Error('Telegram verification failed');
  return data.result;
}

function matches(live) {
  return live?.is_enabled === true &&
    live.user?.username?.toLowerCase() === handle.toLowerCase();
}

async function availability() {
  const state = {connected:null, permissions:false, pinned:false, webhook:null, market:null, enabled:false};
  const [webhook,market,records] = await Promise.allSettled([
    telegram('getWebhookInfo',{}),
    db('tonbay_gifts?select=id&limit=0'),
    db('tonbay_business_connections?is_enabled=eq.true&select=id&order=updated_at.desc&limit=5')
  ]);
  if (webhook.status==='fulfilled') {
    const {url,allowed_updates:updates}=webhook.value;
    state.webhook = url==='https://tonbay.vercel.app/api/telegram-webhook' &&
      (!updates?.length || ['business_connection','business_message'].every(k=>updates.includes(k)));
  }
  state.market = market.status==='fulfilled';
  if (records.status!=='fulfilled') return state;
  const results=await Promise.allSettled(records.value.map(row=>
    telegram('getBusinessConnection',{business_connection_id:row.id})));
  const live=results.find(r=>matches(r.value))?.value;
  if (!live) {
    if (results.length<5 && results.every(r=>r.status==='fulfilled')) state.connected=false;
    return state;
  }
  state.connected=true;
  state.permissions=Boolean(live.rights?.can_view_gifts_and_stars);
  state.pinned=String(live.user.id)===account;
  state.manual=true;
  state.inventory=false;
  if (state.permissions && state.pinned) {
    try { await inventory(live.id); state.inventory=true; } catch {}
  }
  state.enabled=Boolean(state.inventory && enabled && state.pinned && state.permissions && state.webhook && state.market);
  return state;
}

async function connection(id) {
  const live = await telegram('getBusinessConnection',{business_connection_id:id});
  if (!matches(live) || String(live.user.id)!==account ||
      !live.rights?.can_view_gifts_and_stars)
    throw Error('Custody account unavailable');
  return live;
}

const inventoryPending=new Map();
function inventory(id) {
  if(inventoryPending.has(id)) return inventoryPending.get(id);
  const request=(async()=>{
    const page=await telegram('getBusinessAccountGifts',{business_connection_id:id,limit:1});
    if (!Array.isArray(page.gifts)) throw Error('Missing inventory');
  })().finally(()=>inventoryPending.delete(id));
  inventoryPending.set(id,request);
  return request;
}
async function* uniqueGifts(id) {
  let offset='';
  do {
    const page=await telegram('getBusinessAccountGifts',{
      business_connection_id:id,offset,limit:100,exclude_from_blockchain:true,
      exclude_unlimited:true,exclude_limited_upgradable:true,exclude_limited_non_upgradable:true
    });
    for(const g of page.gifts) if(g.type==='unique') yield g;
    offset=page.next_offset;
  } while (offset);
}
async function findGift(id, receipt, slug) {
  for await(const gift of uniqueGifts(id)) {
    if(gift.owned_gift_id===receipt && gift.gift.name===slug) return gift;
  }
}

// Read the owner's cooldowns in one inventory scan. Trading still rechecks Telegram.
async function storageDates(id, rows) {
  const pending=new Map(rows.filter(g=>g.delivery==='stored'&&!g.offer).map(g=>[g.receipt,g]));
  if(!pending.size) return inventory(id);
  for await(const gift of uniqueGifts(id)) {
    const row=pending.get(gift.owned_gift_id);
    if(!row || row.slug!==gift.gift.name) continue;
    if(Number.isSafeInteger(gift.next_transfer_date) && gift.next_transfer_date>Date.now()/1000) {
      row.next_transfer_date=gift.next_transfer_date;
    }
    pending.delete(gift.owned_gift_id);
    if(!pending.size) break;
  }
}

function rarities(gift) {
  const result={};
  for(const [trait,key] of [['model','rarity'],['backdrop','backdropRarity'],['symbol','symbolRarity']]){
    const value=gift[trait]?.rarity_per_mille;
    if(Number.isInteger(value)&&value>=0&&value<=1000) result[key]=value;
  }
  return result;
}

async function receive(message) {
  const info=message.unique_gift;
  const sender=message.from?.id;
  if (!enabled || info?.origin!=='transfer' || !info.owned_gift_id ||
      !Number.isSafeInteger(sender) || sender<=0 || String(sender)===account ||
      message.chat?.type!=='private' || message.chat.id!==sender) return;
  const id=message.business_connection_id;
  const records=await db('tonbay_business_connections?telegram_user_id=eq.'+account+'&is_enabled=eq.true&select=id');
  if (!records.some(r=>r.id===id)) return;
  await connection(id);
  const slug=info.gift.name;
  const gift=await findGift(id,info.owned_gift_id,slug);
  if (!gift) throw Error('Receipt not visible yet');
  if (gift.sender_user?.id!==sender || !/^[A-Za-z0-9_]+-\d+$/.test(slug)) return;
  const model=gift.gift.model, bg=gift.gift.backdrop, symbol=gift.gift.symbol;
  const sticker=model?.sticker;
  const traits={collection:gift.gift.base_name||slug.split('-')[0],model:model?.name,
    backdrop:bg?.name,symbol:symbol?.name,color:bg?.colors?.center_color,edge:bg?.colors?.edge_color,
    ...rarities(gift.gift),animated:!!sticker?.is_animated,preview:!!sticker?.thumbnail?.file_id};
  const locked=gift.next_transfer_date>Date.now()/1000;
  const timing=locked?{unlock_time:gift.next_transfer_date,inspect_at:new Date(gift.next_transfer_date*1000).toISOString()}:{inspect_at:null};
  // Ignore webhook retries. Never restore the original owner after a resale.
  const inserted=await db('tonbay_gifts','POST',{slug,receipt:info.owned_gift_id,owner_id:sender,traits,...timing,thumb:sticker?.thumbnail?.file_id,animation:sticker?.is_animated?sticker.file_id:null},'resolution=ignore-duplicates,return=representation');
  if(Array.isArray(inserted)&&inserted.length){
    try{await require('./bot').giftReceipt(sender,slug,locked?gift.next_transfer_date:null,sticker?.file_id)}
    catch{ /* Never apply a gift deposit twice if Telegram cannot reach the sender. */ }
  }
}

async function custody() {
  const rows=await db('tonbay_business_connections?telegram_user_id=eq.'+account+'&is_enabled=eq.true&select=id&order=updated_at.desc&limit=1');
  return connection(rows[0]?.id);
}
module.exports={telegram,account,inventory,availability,enabled,receive,findGift,storageDates,custody,uniqueGifts,rarities};
