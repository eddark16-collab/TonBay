'use strict';
const {test}=require('node:test');
const fs=require('node:fs');
function run(source){
 function setup(){
   let closed=0,clock=0,blocked=false;
   const tasks=new Map();let next=0;
   function node(parent=null){
     const events={};
     return {parentElement:parent,events,scrollTop:0,scrollHeight:200,clientHeight:200,overflowY:'visible',dataset:{},style:{setProperty(){},removeProperty(){}},classList:{add(){},remove(){},contains(k){return k==='wallet-confirming'&&blocked}},contains(target){for(let n=target;n;n=n.parentElement)if(n===this)return true;return false},closest(){return null},addEventListener(k,fn){(events[k]??=[]).push(fn)},emit(k,e){for(const fn of events[k]||[])fn(e)}};
   }
   const body=node(),sheet=node(),head=node(sheet),content=node(sheet),button=node(content);
   sheet.tagName='DIALOG';sheet.open=true;sheet.offsetHeight=600;sheet.isConnected=true;
   const window={};
   new Function('window','document','MutationObserver','performance','getComputedStyle','requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout','matchMedia',source)(
     window,{body,getElementById:()=>null},class{observe(){}},{now:()=>clock},n=>({overflowY:n.overflowY}),
     fn=>{const id=++next;tasks.set(id,fn);return id},id=>tasks.delete(id),
     fn=>{const id=++next;tasks.set(id,fn);return id},id=>tasks.delete(id),()=>({matches:false}));
   window.GemSheets.gestures(sheet,head,()=>{closed++;sheet.open=false});
   function touch(type,target,x,y,count=1){clock+=40;const t={clientX:x,clientY:y,identifier:1};const e={target,touches:type==='touchend'||type==='touchcancel'?[]:Array(count).fill(t),cancelable:true,prevented:false,preventDefault(){this.prevented=true}};sheet.emit(type,e);return e.prevented;}
   function flush(){for(const [id,fn] of [...tasks]){tasks.delete(id);fn()}}
   return {sheet,head,content,button,touch,flush,closed:()=>closed,block:()=>{blocked=true}};
 }
 function assert(ok,name){if(!ok)throw Error(name)}
 const results=[];
 for(const [name,fn] of [
  ['swipe anywhere in content dismisses',m=>{m.touch('touchstart',m.content,20,100);assert(m.touch('touchmove',m.content,22,260),'move not captured');m.touch('touchend',m.content,22,260);m.flush();assert(m.closed()===1,'not closed')}],
  ['button swipe suppresses click',m=>{m.touch('touchstart',m.button,20,100);m.touch('touchmove',m.button,20,260);let stopped=false;m.sheet.emit('click',{detail:1,preventDefault(){},stopImmediatePropagation(){stopped=true}});assert(stopped,'click not suppressed');m.touch('touchend',m.button,20,260);m.flush();assert(m.closed()===1,'not closed')}],
  ['normal tap remains usable',m=>{assert(!m.touch('touchstart',m.button,20,100),'tap blocked');assert(!m.touch('touchend',m.button,20,100),'tap end blocked');m.flush();assert(m.closed()===0,'tap closed')}],
  ['scrolled content scrolls natively',m=>{m.content.scrollTop=40;m.content.scrollHeight=500;m.content.overflowY='auto';m.touch('touchstart',m.content,20,100);assert(!m.touch('touchmove',m.content,20,260),'scroll blocked');m.touch('touchend',m.content,20,260);m.flush();assert(m.closed()===0,'scrolled content closed')}],
  ['horizontal or upward swipe does not close',m=>{m.touch('touchstart',m.content,20,100);assert(!m.touch('touchmove',m.content,160,130),'horizontal blocked');m.touch('touchend',m.content,160,130);m.touch('touchstart',m.content,20,200);assert(!m.touch('touchmove',m.content,20,50),'upward blocked');m.touch('touchend',m.content,20,50);m.flush();assert(m.closed()===0,'unexpected close')}],
  ['payment protection prevents closing',m=>{m.block();m.touch('touchstart',m.content,20,100);assert(!m.touch('touchmove',m.content,20,260),'payment gesture captured');m.touch('touchend',m.content,20,260);m.flush();assert(m.closed()===0,'payment closed')}],
  ['editable fields are excluded',m=>{m.button.closest=()=>m.button;m.touch('touchstart',m.button,20,100);assert(!m.touch('touchmove',m.button,20,260),'input blocked');m.touch('touchend',m.button,20,260);m.flush();assert(m.closed()===0,'input closed')}],
  ['cancelled touch returns to rest',m=>{m.touch('touchstart',m.content,20,100);m.touch('touchmove',m.content,20,260);m.touch('touchcancel',m.content,20,260);m.flush();assert(m.closed()===0,'cancel closed')}]
 ]){fn(setup());results.push(name)}
 return results;
}
test('full sheet swipe dismissal and safety guards',()=>run(fs.readFileSync(require('node:path').join(__dirname,'../panels.js'),'utf8')));
