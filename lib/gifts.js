const {db} = require('./ton');
const account = process.env.TONBAY_GIFT_ACCOUNT_ID;
const enabled = Number.isSafeInteger(Number(account)) && Number(account)>0 && process.env.TONBAY_MARKET_ENABLED === 'true';

async function telegram(method, body) {
  const r = await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+method,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    signal:AbortSignal.timeout(6000)
  });
  if (!r.ok) throw Error('Telegram unavailable');
  const data = await r.json();
  if (!data.ok) throw Error('Telegram verification failed');
  return data.result;
}

async function connection(id) {
  const live = await telegram('getBusinessConnection',{business_connection_id:id});
  if (!live.is_enabled || String(live.user.id)!==account ||
      !live.rights?.can_view_gifts_and_stars || !live.rights?.can_transfer_and_upgrade_gifts)
    throw Error('Custody account unavailable');
  return live;
}

async function findGift(id, receipt, slug) {
  let offset='';
  do {
    const page=await telegram('getBusinessAccountGifts',{
      business_connection_id:id,offset,limit:100,exclude_from_blockchain:true,
      exclude_unlimited:true,exclude_limited_upgradable:true,exclude_limited_non_upgradable:true
    });
    const item=page.gifts.find(g=>g.type==='unique' && g.owned_gift_id===receipt && g.gift.name===slug);
    if (item) return item;
    offset=page.next_offset;
  } while (offset);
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
  // Ignore webhook retries. Never restore the original owner after a resale.
  await db('tonbay_gifts','POST',{slug,receipt:info.owned_gift_id,owner_id:sender},'resolution=ignore-duplicates,return=representation');
}

async function custody() {
  const rows=await db('tonbay_business_connections?telegram_user_id=eq.'+account+'&is_enabled=eq.true&select=id&order=updated_at.desc&limit=1');
  return connection(rows[0]?.id);
}
module.exports={enabled,receive,findGift,custody};
