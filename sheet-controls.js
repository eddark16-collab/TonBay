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
 cart:'<path d="M3 4h2l2 12h12l2-8H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
 offer:'<path d="M8 10h8m-4-4v8M3 20h18M5 3h14v14H5z"/>',
 shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
 link:'<path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/>',
 copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
 bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
 chart:'<path d="M4 3v17h17M8 15l4-5 4 3 5-7"/>',
 trophy:'<path d="M8 3h8v6a4 4 0 0 1-8 0V3ZM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-4 3h8"/>',
 settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/>',
 pause:'<path d="M9 5v14M15 5v14"/>',
 play:'<path d="m8 5 12 7-12 7z"/>',
 edit:'<path d="m14 5 5 5M4 20l4-1L20 7l-4-4L4 15z"/>',
 swap:'<path d="M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5"/>',
 message:'<path d="M4 4h16v13H9l-5 4zM8 9h8m-8 4h5"/>',
 back:'<path d="M20 12H4m6-6-6 6 6 6"/>'
};
function kind(label){
 const rules=[
 [/^telegram\b/i,'send'],[/^blockchain\b|^copy link\b/i,'link'],
 [/^deposit\b|^connect wallet|^open wallet|^balance\b/i,'wallet'],
 [/^withdraw\b|^send\b|^share\b/i,'send'],
 [/^history\b|^transactions?\b|^view transactions/i,'history'],
 [/^refresh\b|^reload\b|^retry\b/i,'refresh'],
 [/^add gift|^add\b|^create\b|^new\b/i,'plus'],
 [/^open storage|^my gifts|^storage\b|^gifts\b/i,'gift'],
 [/^buy\b|^bulk buy\b|^purchase\b|^checkout\b/i,'cart'],
 [/^submit offers?\b|^make offers?\b|^place bid\b|^offers?\b|^bids?\b|^counter\b/i,'offer'],
 [/^confirm\b|^accept\b|^approve\b|^verify\b|^check\b|^apply\b|^save\b|^select\b|^mark\b/i,'check'],
 [/^cancel\b|^decline\b|^remove\b|^delete\b|^reject\b|^unlist\b|^clear\b|^reset\b/i,'close'],
 [/^lock\b|^locked\b/i,'lock'],[/^security\b|^protect\b|^shield\b/i,'shield'],
 [/^sell\b|^list\b|^listed\b|^unlisted\b|^bulk sell/i,'tag'],
 [/^search\b/i,'search'],[/^previous\b|^back\b/i,'back'],
 [/^copy\b/i,'copy'],[/^notifications?\b|^alerts?\b|^watch\b/i,'bell'],
 [/^statistics\b|^analytics\b|^profit\b|^activity\b|^sales\b/i,'chart'],
 [/^leaderboard\b|^rewards\b|^rankings?\b/i,'trophy'],
 [/^filter\b|^sort\b|^settings\b/i,'settings'],[/^pause\b|^disable\b|^stop\b/i,'pause'],
 [/^resume\b|^enable\b|^start\b/i,'play'],[/^edit\b|^change\b|^update\b/i,'edit'],
 [/^swap\b|^exchange\b|^transfer\b/i,'swap'],[/^support\b|^reply\b|^tickets?\b|^contact\b/i,'message'],
 [/^open\b|^view\b|^continue\b|^next\b|^more\b|^explore\b|^review\b|^submit\b|^show\b/i,'arrow']];
 return rules.find(([re])=>re.test(label))?.[1]||null;
}
function decorate(button){
 if(!button.closest(scope)||button.matches('.sheet-close,[aria-label="Close"]')||button.matches('.gem-owned-name,#filter-picker-list button,.gift-art button,.promo-controls button,[role="option"]'))return;
 const existing=button.querySelector(':scope > .gb-sheet-action-icon');
 const name=kind(button.textContent.trim());
 if(existing){
   if(!name){existing.remove();return;}
   if(existing.getAttribute('data-gb-icon')!==name){existing.setAttribute('data-gb-icon',name);existing.innerHTML=paths[name];}
   return;
 }
 if(!name||button.querySelector('svg,i[data-lucide],img'))return;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','gb-sheet-action-icon');
 svg.setAttribute('data-gb-icon',name);svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
 svg.setAttribute('stroke-width','1.9');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
 // All icon paths are fixed constants, never user input.
 svg.innerHTML=paths[name];button.prepend(svg);
}
function scan(root){if(root.nodeType!==1)return;if(root.matches('button'))decorate(root);root.querySelectorAll('button').forEach(decorate);}
scan(document.body);
new MutationObserver(records=>{for(const record of records){for(const node of record.addedNodes)scan(node);const target=record.target.nodeType===3?record.target.parentElement:record.target;const button=target?.closest?.('button');if(button)decorate(button)}}).observe(document.body,{childList:true,subtree:true,characterData:true});
})();