// Shared presentation for the app's own sheets. Keep wallet provider dialogs independent.
window.GemSheets=(()=>{
 const find=id=>document.getElementById(id);
 function el(tag,cls='',text){
   const node=document.createElement(tag);
   if(cls)node.className=cls;
   if(text!=null)node.textContent=text;
   return node;
 }
 function icon(name){
   const lib=window.lucide;
   const shape=lib?.icons?.[name];
   if(shape&&lib.createElement){
     const svg=lib.createElement(shape);
     svg.setAttribute('aria-hidden','true');
     return svg;
   }
   return el('span','',name==='X'?'×':name==='ChevronRight'?'›':'✦');
 }
 function badge(name){
   const b=el('span','gem-symbol');
   b.setAttribute('aria-hidden','true');
   b.dataset.icon=name;
   if(['Sapphire','Present'].includes(name)){
     const img=new Image();img.alt='';
     img.src=({Sapphire:'/gembay-sapphire.webp',Present:'/gembay-gift.webp'})[name];
     b.append(img);
   }else b.append(icon(name));
   return b;
 }
 function heading(node,name){
   node.classList.add('gem-heading');
   node.prepend(badge(name));
   return node;
 }
 function banner(face){
   const panel=el('div','deposit-hero gem-banner');
   face.classList.add('deposit-route');
   panel.append(face);
   return panel;
 }
 function route(from,source,to,target){
   const face=el('div','gem-route');
   for(const [name,label] of [[from,source],[to,target]]){
     const side=el('div');
     side.append(badge(name),el('span','',label));
     if(face.firstChild)face.append(icon('ChevronRight'));
     face.append(side);
   }
   return banner(face);
 }
 function metric(image,label,value,subtitle){
   const face=el('section','gem-metric');
   const text=el('div','gem-caption');
   text.append(el('small','',label),value instanceof Node?value:el('strong','',value));
   if(subtitle)text.append(el('span','',subtitle));
   face.append(typeof image==='string'?badge(image):image,text);
   const panel=banner(face);
   return {panel,text};
 }
 // The same dismissal rules as Add to Storage, including native cancel handlers.
 function gestures(sheet,head,close,backdrop=sheet){
   let start;
   head.addEventListener('pointerdown',e=>{
     if(!e.isPrimary||e.button!==0||e.target.closest('button'))return;
     head.setPointerCapture(e.pointerId);
     start=e.clientY;
   });
   head.addEventListener('pointerup',e=>{
     if(head.hasPointerCapture(e.pointerId)&&e.clientY-start>56)close();
   });
   const outside=e=>{
     if(e.target!==backdrop)return false;
     const rect=sheet.getBoundingClientRect();
     return e.clientY<rect.top||e.clientX<rect.left||e.clientX>rect.right;
   };
   let beganOutside=false;
   backdrop.addEventListener('pointerdown',e=>{beganOutside=outside(e)});
   backdrop.addEventListener('click',e=>{if(beganOutside&&outside(e))close();beganOutside=false});
 }
 function mount(sheet){
   const head=sheet.querySelector('header,.picker-head');
   const exit=head.querySelector('button');
   const wallet=sheet.id==='ton-sheet';
   sheet.classList.add('storage-sheet','gem-sheet');
   head.classList.add('sheet-head');
   exit.classList.add('sheet-close');
   if(!exit.hasAttribute('aria-label'))exit.setAttribute('aria-label','Close');
   exit.replaceChildren(icon('X'));
   function dismiss(){
     if(exit.disabled)return;
     if(wallet){closeDeposit();return}
     if(sheet.open&&sheet.dispatchEvent(new Event('cancel',{cancelable:true})))exit.click();
   }
   gestures(sheet,head,dismiss,wallet?find('deposit-modal'):sheet);
   if(!wallet)sheet.addEventListener('close',()=>{sheet.scrollTop=0});
 }
 function dialog(title){
   const box=el('dialog','gem-detail');
   box.setAttribute('aria-label',title);
   const head=el('header'),exit=el('button');
   exit.type='button';exit.onclick=()=>box.close();
   head.append(el('h2','',title),exit);box.append(head);mount(box);
   return box;
 }
 function detail(expand,title,hero){
   const box=dialog(title);
   const content=el('div','gem-detail-body');
   // Move the existing controls, retaining their listeners and live values.
   content.append(...Array.from(expand.children).slice(1));
   box.append(hero,content);expand.append(box);
   const toggle=()=>{
     if(expand.open&&box.isConnected&&!box.open)box.showModal();
     if(!expand.open&&box.open)box.close();
   };
   expand.addEventListener('toggle',toggle);
   box.addEventListener('close',()=>{expand.open=false});
   if(expand.open)toggle();
 }
 function leaders(side){
   const board=find('market-board'),origin=board.parentElement,after=board.nextSibling;
   if(origin.tagName==='DIALOG')return;
   const hidden=board.hidden;
   const box=dialog('Leaderboard');
   const restore=()=>{
     origin.insertBefore(board,after);
     board.hidden=hidden;
     box.remove();
   };
   box.addEventListener('close',restore,{once:true});
   document.body.append(box);box.append(board);board.hidden=false;
   if(side)find('rank-side').value=side;
   box.showModal();ranks();
 }
 // Keep the submit button outside the scrolling area without moving it out of its form.
 function footer(button){
   const parent=button.parentElement;
   const head=parent.querySelector('.sheet-head');
   const content=el('div','sheet-scroll gem-form-body');
   const foot=el('div','sheet-foot');
   while(head.nextElementSibling&&head.nextElementSibling!==button)content.append(head.nextElementSibling);
   foot.append(button);
   parent.append(content,foot);
   const box=parent.closest('dialog');
   box.classList.add('gem-fixed');
   box.addEventListener('close',()=>{content.scrollTop=0});
 }
 // This collects a price only. Callers keep the existing eligibility and confirmation checks.
 function amount({title,gift,name,description,label,action,below,walletRequest=false}){
   const box=dialog(title);
   box.classList.add('gem-amount');
   const form=el('form');
   const art=el('span','gem-symbol gift-art');
   if(gift)giftArtwork(gift,art);
   const image=gift?art:badge('Present');
   const field=el('label','gem-amount-field',label);
   const input=el('input');
   input.inputMode='decimal';input.autocomplete='off';input.placeholder='0.00';
   field.append(input);
   const hint=el('p','gb-note',description);
   const error=el('p','gem-amount-error');
   error.setAttribute('role','status');
   const submit=el('button','buy-button',action);submit.type='submit';
   form.append(box.firstElementChild,metric(image,gift?'Collectible':'GemBay',gift?.slug||name).panel,field,hint,error,submit);
   box.append(form);
   footer(submit);
   let value=null;
   function update(){
     const raw=input.value.trim().replace(',','.');
     if(walletRequest){
       const valid=/^\d+(?:\.\d{1,9})?$/.test(raw)&&Number.isFinite(Number(raw))&&Number(raw)>0;
       error.textContent=!raw||valid?'':'Enter a positive TON amount with up to 9 decimal places.';
     }else{
       const nano=GemMath.parse(raw);
       error.textContent=!raw?'':!nano?'Enter a positive TON amount up to 10,000.':
         below!=null&&nano>=BigInt(below)?'Enter less than '+formatTon(below)+'.':'';
     }
     submit.disabled=!raw||!!error.textContent;
     return raw;
   }
   input.oninput=update;update();
   form.onsubmit=e=>{
     e.preventDefault();
     const raw=update();
     if(submit.disabled)return;
     value=raw;box.close();
   };
   return new Promise(resolve=>{
     box.addEventListener('close',()=>{box.remove();resolve(value)},{once:true});
     document.body.append(box);
     box.showModal();
   });
 }
 function init(){
   for(const id of ['ton-sheet','club','tb-panel','tier-dialog','gift-inspector','gb-studio',
     'filter-picker','bulk-offers-dialog','bulk-buy-preview','quick-sell-dialog','bulk-dialog','sell-price-dialog','profile-listings'])mount(find(id));
   const balance=find('wallet-total'),ton=balance.parentElement;
   const coin=ton.querySelector('svg');
   ton.replaceWith(metric(coin,'Available balance',balance).panel);
   const sell=document.querySelector('.sell-price-gift');
   const form=sell.parentElement;form.querySelector('header').after(banner(sell));
   const quick=find('quick-sell-art'),name=find('quick-sell-name');
   const slot=el('div');
   quick.before(slot);slot.replaceWith(metric(quick,'Best offer',name).panel);
   for(const [id,...pair] of [
     ['bulk-title','Layers','Gifts','Tag','Listings'],
     ['bulk-buy-title','ShoppingBag','Gifts','Package','Storage'],
     ['bulk-offers-title','Wallet','TON','HandCoins','Offers'],
     ['profile-listings-title','Present','NFTs','Store','Listings']
   ])find(id).closest('header').after(route(...pair));
   for(const id of ['quick-sell-confirm','sell-price-submit','bulk-submit','bulk-offers-confirm','bulk-buy-confirm'])footer(find(id));
   find('market-board').prepend(route('ChartNoAxesCombined','Activity','Trophy','Top 100'));
   detail(find('invite-info'),'Referral rewards',route('Users','Friends','Coins','Rewards'));
   detail(find('price-watch-list').closest('details'),'Price alerts',route('Tag','Price','Bell','Alert'));
   detail(find('settings').querySelector('details:last-child'),'GemBay guide',route('Present','Gift','Sapphire','GemBay'));
   find('settings').querySelector('.settings-heading').after(route('UserRound','Account','Settings2','Settings'));
 }
 return {init,gestures,route,banner,metric,badge,heading,leaders,detail,amount};
})();
