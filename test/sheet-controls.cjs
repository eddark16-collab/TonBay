'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../sheet-controls.js'),'utf8');
test('static and dynamic sheet actions retain handlers, disabled states and existing icons',()=>{
 let observer; const buttons=[];
 function make(label,opts={}){
  const b={textContent:label,nodeType:1,icons:opts.icon?[{}]:[],disabled:!!opts.disabled,handler:()=>label,
   closest(q){return q==='button'?this:opts.outside?null:{}},
   matches(q){if(q==='button')return true;if(q.includes('.sheet-close'))return !!opts.close;return !!opts.excluded},
   querySelector(q){return q.startsWith(':scope')?this.icons.find(x=>x.attrs?.class==='gb-sheet-action-icon')??null:this.icons[0]??null},
   querySelectorAll(){return[]},prepend(x){x.remove=()=>{this.icons=this.icons.filter(i=>i!==x)};this.icons.unshift(x)}};
  buttons.push(b);return b;
 }
 const body={nodeType:1,matches:()=>false,querySelectorAll:()=>buttons};
 const a=make('Open Storage'),b=make('Withdraw TON',{disabled:true}),c=make('Close',{close:true}),d=make('Refresh',{icon:true}),e=make('Deposit',{outside:true}),f=make('Unknown text'),g=make('Confirm purchase'),h=make('Buy selected gifts'),i=make('Submit offers'),j=make('Buy gift',{excluded:true});
 const document={body,createElementNS(){return {attrs:{},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]}}}};
 new Function('document','MutationObserver',source)(document,class{constructor(fn){observer=fn}observe(){}});
 assert.equal(a.icons[0].attrs['aria-hidden'],'true');assert.equal(a.handler(),'Open Storage');
 assert.equal(b.disabled,true);assert.equal(b.icons[0].attrs['data-gb-icon'],'send');
 assert.equal(c.icons.length,0);assert.equal(d.icons.length,1);assert.equal(e.icons.length,0);assert.equal(f.icons.length,0);assert.equal(j.icons.length,0);
 assert.equal(g.icons[0].attrs['data-gb-icon'],'check');assert.equal(h.icons[0].attrs['data-gb-icon'],'cart');assert.equal(i.icons[0].attrs['data-gb-icon'],'offer');
 const k=make('Pause');observer([{addedNodes:[k],target:body}]);assert.equal(k.icons[0].attrs['data-gb-icon'],'pause');
 k.textContent='Resume';observer([{addedNodes:[],target:{nodeType:3,parentElement:k}}]);assert.equal(k.icons[0].attrs['data-gb-icon'],'play');assert.equal(k.icons.length,1);
 k.textContent='Unknown';observer([{addedNodes:[],target:k}]);assert.equal(k.icons.length,0);
});
