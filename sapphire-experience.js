(()=> {
'use strict';
// Presentation-only: never interpolate, round or replace authoritative wallet values.
const targets=['wallet-total','ton-balance-value','profile-ton-balance'];
const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
for(const id of targets){
 const node=document.getElementById(id);
 if(!node)continue;
 let previous=node.textContent.trim();
 const observer=new MutationObserver(()=>{
   const value=node.textContent.trim();
   if(value===previous)return;
   previous=value;
   if(motion.matches||!node.getClientRects().length||typeof node.animate!=='function')return;
   node.animate([{opacity:.72,filter:'brightness(1.35)'},{opacity:1,filter:'brightness(1)'}],{duration:380,easing:'ease-out'});
 });
 observer.observe(node,{childList:true,characterData:true,subtree:true});
}
// Existing controls.js and Telegram success handlers already provide haptics.
// Do not dispatch clicks, simulate success, or send additional notifications.
})();