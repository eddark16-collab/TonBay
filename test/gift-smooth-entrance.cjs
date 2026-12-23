'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const js=fs.readFileSync(path.join(__dirname,'../insights.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const code=js.slice(js.indexOf('let pendingGiftEntrance=null;'),js.indexOf('async function giftDetails('));
function fixture(reduced=false){
 const calls=[],timers=new Map();let next=0;
 const classes=new Set(),events=new Map();
 const dialog={open:true,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},addEventListener:(k,f)=>events.set(k,f),removeEventListener:(k,f)=>{if(events.get(k)===f)events.delete(k)}};
 const api=new Function('matchMedia','requestAnimationFrame','setTimeout','clearTimeout','window','playOriginalGiftMotion',code+';return {scheduleGiftEntrance,cancelGiftEntrance}')( ()=>({matches:reduced}),()=>{},fn=>{timers.set(++next,fn);return next},n=>timers.delete(n),{lottie:{}},g=>calls.push(g.id));
 return {api,dialog,classes,calls,events,flush:()=>{for(const fn of [...timers.values()])fn()},art:{isConnected:true},finish:()=>events.get('animationend')?.({target:dialog,animationName:'gb-gift-sheet-enter'})};
}
test('original canvas waits for smooth entrance and starts exactly once',()=>{
 const f=fixture();f.api.scheduleGiftEntrance({id:1},f.art,f.dialog);
 assert.equal(f.calls.length,0);assert.ok(f.classes.has('gb-gift-opening'));
 f.finish();f.flush();assert.deepEqual(f.calls,[1]);assert.equal(f.classes.size,0);
});
test('close, rapid replacement, drag and reduced motion do not start stale canvas',()=>{
 const a=fixture();a.api.scheduleGiftEntrance({id:1},a.art,a.dialog);a.dialog.open=false;a.events.get('close')();a.flush();assert.equal(a.calls.length,0);
 const b=fixture();b.api.scheduleGiftEntrance({id:1},b.art,b.dialog);b.api.scheduleGiftEntrance({id:2},b.art,b.dialog);b.flush();assert.deepEqual(b.calls,[2]);
 const c=fixture();c.api.scheduleGiftEntrance({id:1},c.art,c.dialog);c.classes.add('gb-sheet-dragging');c.flush();assert.equal(c.calls.length,0);
 const d=fixture(true);d.api.scheduleGiftEntrance({id:1},d.art,d.dialog);d.flush();assert.equal(d.calls.length,0);
});
test('entrance animates only transform and opacity and cannot replay after swipe',()=>{
 const block=html.slice(html.indexOf('/* The native dialog opens immediately;'),html.indexOf('</style></body>'));
 assert.match(block,/gb-gift-opening\[open\]:not\(\.gb-sheet-dragging,\.gb-sheet-settling\)/);
 assert.match(block,/300ms cubic-bezier\(\.16,1,\.3,1\)/);
 const frames=block.slice(block.indexOf('@keyframes gb-gift-sheet-enter'),block.indexOf(' body dialog',block.indexOf('@keyframes gb-gift-sheet-enter')));
 assert.match(frames,/translate3d\(0,26px,0\)/);
 assert.doesNotMatch(frames,/filter|shadow|background|width|height|scale/);
 assert.match(block,/prefers-reduced-motion:reduce/);
});
