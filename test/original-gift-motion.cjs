'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../insights.js'),'utf8');
const snippet=source.slice(source.indexOf('let activeGiftMotion=null;'),source.indexOf('async function giftDetails('));
function fixture({reduce=false,available=true,deferred=false}={}){
 const events=()=>{const listeners=new Map();return {addEventListener:(n,f)=>listeners.set(n,f),removeEventListener:(n,f)=>{if(listeners.get(n)===f)listeners.delete(n)},emit:n=>listeners.get(n)?.()};};
 const doc={...events(),hidden:false,createElement:()=>({setAttribute(){},remove(){this.removed=true;}})};
 const dialog={...events(),open:true},classes=new Set(),art={isConnected:true,classList:{add:n=>classes.add(n),remove:n=>classes.delete(n)},append(n){this.layer=n;}};
 const pref={...events(),matches:reduce};
 let requests=0,destroyed=0,played=0,opts,resolveFetch;
 const player={...events(),destroy(){destroyed++;},goToAndPlay(){played++;}};
 const window={devicePixelRatio:3,lottie:{loadAnimation:o=>(opts=o,player)}};
 const fetch=async()=>{requests++;if(deferred)await new Promise(r=>{resolveFetch=r;});return {ok:available,json:async()=>({layers:[],fr:60,ip:0,op:180})};};
 const run=new Function('window','document','matchMedia','fetch','setTimeout','clearTimeout',snippet+';return {playOriginalGiftMotion,stopOriginalGiftMotion}');
 const api=run(window,doc,()=>pref,fetch,()=>1,()=>{});
 const gift={id:'12345678-1234-1234-1234-123456789abc'};
 return {api,doc,dialog,art,classes,player,pref,gift,resolve:()=>resolveFetch?.(),state:()=>({requests,destroyed,played,opts})};
}
test('original gift uses a capped canvas, plays once, and restores still on completion',async()=>{
 const f=fixture();await f.api.playOriginalGiftMotion(f.gift,f.art,f.dialog);
 assert.equal(f.state().opts.renderer,'canvas');assert.equal(f.state().opts.loop,false);assert.equal(f.state().opts.rendererSettings.dpr,1.5);
 assert.equal(f.classes.size,0);f.player.emit('DOMLoaded');assert.ok(f.classes.has('gb-original-playing'));assert.equal(f.state().played,1);
 f.player.emit('complete');assert.equal(f.classes.size,0);assert.equal(f.state().destroyed,1);assert.ok(f.art.layer.removed);
});
test('reduced motion, missing media and close during fetch leave the still visible',async()=>{
 const a=fixture({reduce:true});await a.api.playOriginalGiftMotion(a.gift,a.art,a.dialog);assert.equal(a.state().requests,0);
 const b=fixture({available:false});await b.api.playOriginalGiftMotion(b.gift,b.art,b.dialog);assert.equal(b.classes.size,0);
 const c=fixture({deferred:true});const pending=c.api.playOriginalGiftMotion(c.gift,c.art,c.dialog);c.dialog.open=false;c.dialog.emit('close');c.resolve();await pending;assert.equal(c.state().opts,undefined);
});
test('backgrounding or enabling reduced motion destroys the active player',async()=>{
 const a=fixture();await a.api.playOriginalGiftMotion(a.gift,a.art,a.dialog);a.player.emit('DOMLoaded');a.doc.hidden=true;a.doc.emit('visibilitychange');assert.equal(a.state().destroyed,1);
 const b=fixture();await b.api.playOriginalGiftMotion(b.gift,b.art,b.dialog);b.player.emit('DOMLoaded');b.pref.matches=true;b.pref.emit('change');assert.equal(b.state().destroyed,1);
});
