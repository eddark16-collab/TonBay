const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Address,amount,comment,matches} = require('../lib/ton');
const deposit = require('../api/deposit');
const check = require('../api/check-ton-deposit');
const {createHmac} = require('node:crypto');

test('exact nanoTON and limits',()=>{
  assert.equal(amount('0.100000001'),'100000001');
  assert.equal(amount('10000'),'10000000000000');
  for (const value of ['0.09','10000.000000001','0.1000000001','1e1','-2',1,null])
    assert.equal(amount(value),null);
});

test('only the exact successful inbound payment qualifies',()=>{
  const recipient='0:'+'1'.repeat(64);
  const request={recipient,memo:'TONBAY-test',after_lt:'100',amount_nano:100000001};
  const info={dest:Address.parse(recipient),type:'internal',bounced:false,value:{coins:100000001n}};
  const tx={lt:101n,description:{type:'generic',aborted:false},endStatus:'active',
    inMessage:{info,body:comment(request.memo)}};
  assert.ok(matches(tx,request));
  for (const changes of [{after_lt:'101'},{recipient:'another'},{memo:'different'},{amount_nano:100000000}])
    assert.ok(!matches(tx,{...request,...changes}));
  tx.inMessage.info.bounced=true;
  assert.ok(!matches(tx,request));
  info.bounced=false;
  tx.description.aborted=true;
  assert.ok(!matches(tx,request));
});

test('reject unsigned requests and inactive recipient without creating payment',async t=>{
  process.env.TELEGRAM_BOT_TOKEN='test';
  process.env.TONAPI_KEY='test';
  const res={setHeader(){},status(code){this.code=code;return this},json(body){this.body=body}};
  const req={method:'POST',body:{amount:'1'}};
  for (const endpoint of [deposit,check]) {
    await endpoint(req,res);
    assert.equal(res.code,401);
  }
  const params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:'{"id":1}'});
  const secret=createHmac('sha256','WebAppData').update('test').digest();
  params.set('hash',createHmac('sha256',secret).update([...params].map(pair=>pair.join('=')).join('\n')).digest('hex'));
  req.body.initData=params.toString();
  const calls=[];
  t.mock.method(global,'fetch',async url=>{
    calls.push(url);
    return Response.json(url.includes('rpc/')?
      {pending:[],nano:'0',receiver:'UQA_4SHKe8pIALeQZU7K8LF5LdlU2c8Wc8Q0wYpZfA4vxGhc'}:{transactions:[]});
  });
  await deposit(req,res);
  assert.equal(res.code,503);
  assert.equal(calls.length,2);
  assert.match(res.body.error,/not active/);
});
