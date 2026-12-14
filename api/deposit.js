const {randomBytes} = require('node:crypto');
const {Address,amount,comment,db,history,decode,endpoint} = require('../lib/ton');

const configured = 'UQA_4SHKe8pIALeQZU7K8LF5LdlU2c8Wc8Q0wYpZfA4vxGhc';
const wallet = Address.parse(configured);

async function readiness(state) {
  if (state.receiver !== configured || !process.env.TONAPI_KEY ||
      process.env.TONBAY_DEPOSITS_ENABLED === 'false') return null;
  const [latest] = await history(wallet,'limit=1&sort_order=desc');
  if (latest?.end_status !== 'active') return null;
  const tx = decode(latest);
  if (tx.endStatus !== 'active' || tx.address !== BigInt('0x'+wallet.hash.toString('hex'))) return null;
  return tx;
}

const handle = endpoint(async (body,uid,res) => {
  const state = await db('rpc/tonbay_topup_state','POST',{uid});
  const latest = await readiness(state).catch(()=>null);
  const enabled = Boolean(latest);
  if (body.action === 'state') return res.json({nano:state.nano,pending:state.pending,enabled});
  if (!enabled) return res.status(503).json({error:'Receiving wallet or deposits not active.'});
  const nano = amount(body.amount);
  if (!nano) return res.status(400).json({error:'Enter 0.1–10000 TON, up to 9 decimals.'});
  if (state.pending.some(p=>Date.parse(p.created_at)>Date.now()-15000))
    return res.status(429).json({error:'Check your last payment before trying again.'});
  const memo = 'TONBAY-'+randomBytes(16).toString('hex');
  const [row] = await db('tonbay_topups','POST',{
    telegram_id:uid,amount_nano:nano,recipient:wallet.toRawString(),
    after_lt:latest.lt.toString(),memo
  });
  if (!row?.id || row.memo !== memo) throw Error('Request not saved');
  res.json({id:row.id,message:{address:wallet.toString({bounceable:false}),
    amount:nano,payload:comment(memo).toBoc().toString('base64')}});
});

// Public availability only. No account, key or balance is exposed.
module.exports = async (req,res) => {
  if (req.method !== 'GET') return handle(req,res);
  res.setHeader('Cache-Control','public, s-maxage=60');
  try {
    const state = await db('rpc/tonbay_topup_state','POST',{uid:0});
    const active = Boolean(await readiness(state).catch(()=>null)) && Boolean(process.env.TELEGRAM_BOT_TOKEN);
    res.json({ledger:state.receiver === configured,active});
  } catch {
    res.json({ledger:false,active:false});
  }
};
