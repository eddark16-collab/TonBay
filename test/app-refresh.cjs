'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../app-refresh.js'),'utf8');
function setup(){
 const calls=[],events={},nodes={},timers=[];
 function node(id){return nodes[id]??=( {id,style:{},dataset:{},hidden:false,disabled:false,open:false,textContent:'',addEventListener(k,fn){this[k]=fn},setAttribute(){},removeAttribute(){},querySelector(){return null},matches(){return false}})}
 const context={document:{hidden:false,documentElement:{classList:{contains:()=>false}},body:{classList:{contains:()=>false},append(el){nodes[el.id]=el}},activeElement:null,getElementById:node,createElement:()=>node('status'),querySelector(q){if(q==='.page.active')return {id:'market'};return null},addEventListener(k,fn){events[k]=fn}},window:{location:{reload(){calls.push('reload')}}},tg:{initData:'fixture'},sending:false,checking:false,paying:false,trading:false,bulkBuyMode:false,historyOffset:0,Date:{now:()=>100000},confirm:()=>true,setInterval(fn){timers.push(fn)},setTimeout:()=>0,clearTimeout(){},depositApi:async b=>{calls.push(b.action);return{nano:'100000000'}},formatTon:()=>'.1 TON',showHistory:async (offset,opts)=>{assert.equal(offset,0);assert.equal(opts.silent,true);calls.push('history')},refreshBalance:async()=>calls.push('balance'),syncMember:async()=>calls.push('member'),refreshGifts:async()=>calls.push('gifts'),loadMarketplace:async()=>calls.push('market')};
 node('deposit-modal').style.display='none';node('ton-sheet').dataset.view='history';node('storage-activity').hidden=true;
 vm.runInNewContext(source,context);
 return {context,node,calls,timers,events};
}
test('manual refresh reads current page without reload or signing',async()=>{const m=setup();await m.node('gb-app-refresh').click();assert.deepEqual(m.calls,['balance','member','gifts','market'])});
test('reload requires confirmation and never runs during an active payment',()=>{const m=setup();m.context.sending=true;m.node('gb-app-reload').click();assert.deepEqual(m.calls,[]);m.context.sending=false;m.node('gb-app-reload').click();assert.deepEqual(m.calls,['reload'])});
test('wallet polling is read-only and skips hidden page, older history, and active withdrawal',async()=>{const m=setup();m.node('deposit-modal').style.display='flex';m.context.document.hidden=true;m.timers[0]();m.context.document.hidden=false;m.context.historyOffset=20;m.timers[0]();m.context.historyOffset=0;m.context.paying=true;m.timers[0]();assert.deepEqual(m.calls,[]);m.context.paying=false;m.timers[0]();await new Promise(setImmediate);assert.deepEqual(m.calls,['state','history']);assert.equal(m.node('wallet-total').textContent,'.1 TON')});
test('wallet refresh does not apply state or history after user interaction',async()=>{const m=setup();m.node('deposit-modal').style.display='flex';let complete;m.context.depositApi=()=>new Promise(resolve=>complete=resolve);const promise=m.node('gb-wallet-refresh').click();m.events.pointerdown();complete({nano:'100000000'});await promise;assert.deepEqual(m.calls,[]);assert.equal(m.node('wallet-total').textContent,'')});
