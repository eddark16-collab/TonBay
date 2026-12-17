'use strict';
const {test:check}=require('node:test');
const fs=require('node:fs');
function test(source){
const buttons=[];let observer;
function make(label,opts={}){
const b={textContent:label,nodeType:1,icons:opts.icon?[{}]:[],handler:()=>label,disabled:!!opts.disabled,closest:()=>opts.outside?null:{},matches(q){if(q==='button')return true;if(q.includes('.sheet-close'))return !!opts.close;return !opts.unstyled},querySelector(){return this.icons[0]??null},querySelectorAll(){return[]},prepend(x){this.icons.unshift(x)}};
buttons.push(b);return b;
}
const body={nodeType:1,matches:()=>false,querySelectorAll:()=>buttons};
const a=make("Open Storage"),b=make("Withdraw TON",{disabled:true}),c=make("Close",{close:true}),d=make("Refresh",{icon:true}),e=make("Deposit",{outside:true}),f=make("Unknown text"),g=make("Confirm purchase",{unstyled:true});
const document={body,createElementNS(){return {attrs:{},setAttribute(k,v){this.attrs[k]=v}}}};
new Function("document","MutationObserver",source)(document,class{constructor(fn){observer=fn}observe(){}});
function assert(v,m){if(!v)throw Error(m)}
assert(a.icons.length===1&&a.icons[0].attrs["aria-hidden"]==="true","storage icon");assert(a.handler()==="Open Storage","handler retained");assert(b.disabled&&b.icons.length===1,"disabled state retained");assert(c.icons.length===0&&d.icons.length===1&&e.icons.length===0&&f.icons.length===0&&g.icons.length===0,"excluded targets");
const h=make("History");observer([{addedNodes:[h],target:body}]);assert(h.icons.length===1,"dynamic icon");observer([{addedNodes:[],target:h}]);assert(h.icons.length===1,"no duplicate");
return "7 UI checks passed";
}
check('sheet action icons preserve interaction and avoid duplicates',()=>test(fs.readFileSync(require('node:path').join(__dirname,'../sheet-controls.js'),'utf8')));
