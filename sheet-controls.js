(()=>{
'use strict';
const scope='dialog.storage-sheet,dialog.gem-sheet,#ton-sheet';
const paths={
 gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9M12 8H7.5A2.5 2.5 0 1 1 10 5.5L12 8Zm0 0h4.5A2.5 2.5 0 1 0 14 5.5L12 8Z"/>',
 wallet:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M21 10h-5a2 2 0 0 0 0 4h5M16 12h.01"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
 send:'<path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>',
 history:'<path d="M3 12a9 9 0 1 0 3-7M3 3v6h6m3-3v6l4 2"/>',
 refresh:'<path d="M20 11a8 8 0 0 0-14-5L3 9m0-6v6h6m-5 4a8 8 0 0 0 14 5l3-3m0 6v-6h-6"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 tag:'<path d="M20 13 13 20 3 10V3h7l10 10ZM7 7h.01"/>',
 lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
 back:'<path d="M20 12H4m6-6-6 6 6 6"/>'
};
function kind(label){
 const rules=[[/^deposit\b|^connect wallet|^open wallet/i,'wallet'],[/^withdraw\b|^send\b|^share\b/i,'send'],[/^history\b|^view transactions/i,'history'],[/^refresh\b|^reload\b|^retry\b/i,'refresh'],[/^add gift|^add\b/i,'plus'],[/^open storage|^my gifts|^storage\b/i,'gift'],[/^confirm\b|^accept\b|^approve\b|^verify\b|^check\b/i,'check'],[/^cancel\b|^decline\b|^remove\b/i,'close'],[/^lock\b/i,'lock'],[/^sell\b|^list\b|^bulk sell/i,'tag'],[/^search\b/i,'search'],[/^previous\b|^back\b/i,'back'],[/^open\b|^view\b|^continue\b|^next\b|^more\b|^buy\b|^explore\b/i,'arrow']];
 return rules.find(([re])=>re.test(label))?.[1]||null;
}
function decorate(button){
 if(!button.closest(scope)||button.matches('.sheet-close,[aria-label="Close"]')||!button.matches('.buy-button,.category,.deposit-action,.gb-wide,.gb-switch>button,.sheet-foot>button'))return;
 if(button.querySelector('svg,i[data-lucide],img'))return;
 const name=kind(button.textContent.trim());
 if(!name)return;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','gb-sheet-action-icon');
 svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
 svg.setAttribute('stroke-width','1.9');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
 // All icon paths are fixed constants, never user input.
 svg.innerHTML=paths[name];button.prepend(svg);
}
function scan(root){if(root.nodeType!==1)return;if(root.matches('button'))decorate(root);root.querySelectorAll('button').forEach(decorate);}
scan(document.body);
new MutationObserver(records=>{for(const record of records){for(const node of record.addedNodes)scan(node);if(record.target.matches?.('button'))decorate(record.target)}}).observe(document.body,{childList:true,subtree:true});
})();