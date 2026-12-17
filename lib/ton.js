const {readTon}=require('./ton-read-retry');
const {Address, beginCell, Cell, loadTransaction, toNano} = require('@ton/core');
const verify = require('./telegram');

function amount(value) {
  if (typeof value !== 'string' || !/^\d{1,5}(\.\d{1,9})?$/.test(value)) return null;
  const nano = toNano(value);
  return nano >= 100000000n && nano <= 10000000000000n ? nano.toString() : null;
}

function comment(memo) {
  return beginCell().storeUint(0,32).storeStringTail(memo).endCell();
}

async function db(path, method='GET', body, prefer='return=representation') {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await fetch(process.env.SUPABASE_URL+'/rest/v1/'+path, {
    method, headers: {apikey:key, Authorization:'Bearer '+key,
      'Content-Type':'application/json', Prefer:prefer},
    body:JSON.stringify(body), signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    const detail=await response.json().catch(()=>null);
    if(detail?.code==='GB423')throw Object.assign(Error('Security lock active. Check Profile → Security.'),{code:'GB423'});
    throw Error('Database error '+response.status);
  }
  return response.json();
}

async function history(wallet, query) {
  const address = encodeURIComponent(wallet.toRawString());
  const response = await readTon('https://tonapi.io/v2/blockchain/accounts/'+address+'/transactions?'+query,{
    headers:{Authorization:'Bearer '+process.env.TONAPI_KEY},signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) throw Error('TON API error '+response.status);
  const {transactions} = await response.json();
  if (!Array.isArray(transactions)) throw Error('Invalid history');
  return transactions;
}

function decode(row) {
  const tx = loadTransaction(Cell.fromBoc(Buffer.from(row.raw,'hex'))[0].beginParse());
  if (tx.hash().toString('hex') !== row.hash) throw Error('Transaction hash mismatch');
  return tx;
}

function matches(tx, deposit) {
  const msg = tx.inMessage;
  return tx.lt > BigInt(deposit.after_lt) && tx.description.type === 'generic' &&
    tx.description.aborted === false && !tx.description.bouncePhase &&
    tx.endStatus === 'active' && msg?.info.type === 'internal' && !msg.info.bounced &&
    msg.info.dest.toRawString() === deposit.recipient &&
    msg.info.value.coins === BigInt(deposit.amount_nano) &&
    msg.body.equals(comment(deposit.memo));
}

function endpoint(action) {
  return async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    if (req.method !== 'POST') return res.status(405).json({error:'POST only'});
    const user = verify(req.body?.initData);
    if (!Number.isSafeInteger(user?.id) || user.id<=0)
      return res.status(401).json({error:'Reopen TonBay in Telegram.'});
    try {
      return await action(req.body,user.id,res);
    } catch (err) {
      if(err.code==='GB423')return res.status(423).json({error:err.message});
      console.error('TON deposit unavailable',err.message);
      return res.status(503).json({error:'Cannot verify deposits now. Do not resend a payment.'});
    }
  };
}

module.exports = {Address,amount,comment,db,history,decode,matches,endpoint};
