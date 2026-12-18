(()=>{
 const iconSelector='[data-gb-icon="refresh"],.lucide-refresh-cw,.lucide-refresh-ccw,.gb-refresh-icon,[data-lucide="refresh-cw"],[data-lucide="refresh-ccw"]';
 const timers=new WeakMap();
 function isRefresh(button){return !!button.querySelector(iconSelector)||/^(refresh|reload)\b/i.test((button.textContent||'').trim())||/^(refresh|reload)\b/i.test(button.getAttribute('aria-label')||'')}
 function addIcon(button){
   if(!isRefresh(button))return;
   button.classList.add('gb-refresh-control');
   if(button.querySelector(iconSelector))return;
   const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
   svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','gb-refresh-icon');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','2');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
   for(const d of ['M20 11a8 8 0 0 0-14-5L3 9','M3 3v6h6','M4 13a8 8 0 0 0 14 5l3-3','M21 21v-6h-6']){const p=document.createElementNS(ns,'path');p.setAttribute('d',d);svg.append(p)}
   button.prepend(svg,document.createTextNode(' '));
 }
 function scan(root){if(root.nodeType!==1)return;if(root.matches('button'))addIcon(root);root.querySelectorAll('button').forEach(addIcon)}
 scan(document.body);
 new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)scan(node)}).observe(document.body,{childList:true,subtree:true});
 document.addEventListener('click',e=>{
   const button=e.target.closest?.('button');if(!button||button.disabled||!isRefresh(button))return;
   addIcon(button);clearTimeout(timers.get(button));button.classList.remove('gb-refresh-running');void button.offsetWidth;button.classList.add('gb-refresh-running');
   timers.set(button,setTimeout(()=>button.classList.remove('gb-refresh-running'),700));
 },true);
})();