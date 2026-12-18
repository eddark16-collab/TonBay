const {Address,db,history,decode,matches,endpoint} = require('../lib/ton');

module.exports = endpoint(async ({depositId},uid,res) => {
  if (typeof depositId !== 'string' || !/^[a-f0-9-]{36}$/i.test(depositId))
    return res.status(400).json({error:'Invalid payment reference.'});
  const path = 'tonbay_topups?id=eq.'+depositId+'&telegram_id=eq.'+uid;
  const [deposit] = await db(path);
  if (!deposit) return res.status(404).json({error:'Payment request not found.'});
  if (deposit.tx_hash) return res.json({status:'confirmed'});
  if(!await require('../lib/protection').admit(db,uid,'ton-check',res))return;
  const wallet = Address.parse(deposit.recipient);
  // Scan forward from the last known transaction, even after a long absence.
  const rows = await history(wallet,'limit=1000&sort_order=asc&after_lt='+deposit.after_lt);
  const paid = rows.find(row => row.success === true && row.aborted === false &&
    row.account?.address?.toLowerCase() === deposit.recipient && row.block && row.utime < Date.now()/1000-30 && matches(decode(row),deposit));
  if (!paid) return res.json({status:'pending'});
  // Concurrent checks can only update an unpaid row once. tx_hash is unique.
  const [updated] = await db(path+'&tx_hash=is.null','PATCH',{
    tx_hash:paid.hash,confirmed_at:new Date().toISOString()
  });
  const saved = updated || (await db(path))[0];
  if (saved?.tx_hash !== paid.hash) throw Error('Credit not recorded');
  res.json({status:'confirmed'});
});
