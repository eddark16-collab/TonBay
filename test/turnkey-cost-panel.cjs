const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
test('HTML inline scripts compile and no duplicated page tail',()=>{
 const html=fs.readFileSync('index.html','utf8');
 for(const tag of ['body','html'])assert.equal((html.match(new RegExp('</'+tag+'>','gi'))||[]).length,1);
 assert.equal((html.match(/id="turnkey-cost-panel"/g)||[]).length,1);
 assert.equal((html.match(/async function loadOpsReview\(/g)||[]).length,1);
 assert.equal((html.match(/async function loadTurnkeyCosts\(/g)||[]).length,0);
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(/\bsrc\s*=|type\s*=\s*["'](?:application\/|module)/i.test(m[1]))continue;
  assert.doesNotThrow(()=>new vm.Script(m[2]));
 }
});
test('budget accepts dot and comma, validates exact cents, and binds controls once',()=>{
 const code=fs.readFileSync('admin.js','utf8');
 const listeners={};const panel={dataset:{},open:false,addEventListener:(n,f)=>{listeners[n]=f}};
 const controls={'turnkey-cost-panel':panel,'turnkey-save':{addEventListener:(n,f)=>{listeners.save=f}},'turnkey-refresh':{addEventListener:(n,f)=>{listeners.refresh=f}}};
 const sandbox={document:{readyState:'complete'},byId:id=>controls[id]};
 vm.createContext(sandbox);vm.runInContext(code,sandbox);
 for(const [x,n] of [['5',500],['5,50',550],['5.5',550],['1000',100000],['1',100],['5,',null],['0',null],['1000.01',null],['5.555',null],['1e2',null]])assert.equal(sandbox.parseTurnkeyBudget(x),n);
 assert.equal(typeof listeners.toggle,'function');assert.equal(typeof listeners.save,'function');assert.equal(typeof listeners.refresh,'function');
});
