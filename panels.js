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
 // Disable Telegram's vertical minimize gesture while an app-owned sheet is open.
 const swipeSheets=new Set();
 let swipesLocked=false,previousSwipes=true,swipeObserver;
 function syncSwipes(){
   const app=window.Telegram?.WebApp;
   if(!app?.disableVerticalSwipes||!app?.enableVerticalSwipes)return;
   const open=[...swipeSheets].some(s=>s.isConnected&&(s.tagName==='DIALOG'?s.open:find('deposit-modal')?.style.display==='flex'));
   if(open&&!swipesLocked){previousSwipes=app.isVerticalSwipesEnabled!==false;try{app.disableVerticalSwipes();swipesLocked=true}catch{}}
   else if(!open&&swipesLocked){try{if(previousSwipes)app.enableVerticalSwipes()}catch{}swipesLocked=false}
   for(const s of swipeSheets)if(!s.isConnected)swipeSheets.delete(s);
 }
 function gestures(sheet,head,close,backdrop=sheet){
   if(sheet.dataset.gbGesture==='1')return;
   sheet.dataset.gbGesture='1';
   swipeSheets.add(sheet);
   if(!swipeObserver){swipeObserver=new MutationObserver(syncSwipes);swipeObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','style']})}
   head.classList.add('gb-drag-handle');
   let drag=null,settling=false,timer,frame=0,touch=null,suppressClick=false;
   const blocked=()=>document.body.classList.contains('wallet-confirming')||
     (typeof sending!=='undefined'&&sending)||(typeof paying!=='undefined'&&paying)||
     (typeof trading!=='undefined'&&trading)||(typeof checking!=='undefined'&&checking);
   const editable=target=>target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
   function atTop(target){
     for(let node=target;node;node=node.parentElement){
       if(node.scrollTop>1&&node.scrollHeight>node.clientHeight+1&&/auto|scroll|overlay/.test(getComputedStyle(node).overflowY))return false;
       if(node===sheet)return true;
     }
     return false;
   }
   const paint=y=>{sheet.style.setProperty('--gb-sheet-y',y+'px');sheet.style.setProperty('--gb-sheet-dim',String(Math.max(0,1-y/Math.max(1,sheet.offsetHeight))))};
   const reset=()=>{
     clearTimeout(timer);cancelAnimationFrame(frame);frame=0;drag=null;settling=false;
     sheet.classList.remove('gb-sheet-dragging','gb-sheet-settling');
     sheet.style.removeProperty('--gb-sheet-y');sheet.style.removeProperty('--gb-sheet-dim');sheet.style.removeProperty('--gb-sheet-duration');
   };
   const opened=()=>sheet.tagName==='DIALOG'?sheet.open:backdrop.style.display==='flex';
   function begin(x,y,id){
     if(settling||!opened()||blocked())return false;
     drag={x,y,id,dy:0,velocity:0,lastY:y,lastTime:performance.now(),started:performance.now()};
     sheet.classList.add('gb-sheet-dragging');
     paint(0);
     return true;
   }
   function move(x,y){
     if(!drag)return;
     const now=performance.now(),dt=Math.max(1,now-drag.lastTime);
     drag.velocity=.65*drag.velocity+.35*(y-drag.lastY)/dt;
     drag.lastY=y;drag.lastTime=now;
     const distance=y-drag.y;
     drag.dy=distance>=0?distance:Math.max(-18,distance*.15);
     if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(drag)paint(drag.dy)});
   }
   function finish(cancel=false){
     if(!drag)return;
     const {dy,velocity,lastTime}=drag;drag=null;
     cancelAnimationFrame(frame);frame=0;paint(dy);
     const speed=performance.now()-lastTime<100?Math.max(0,velocity):0;
     const dismiss=!cancel&&!blocked()&&(dy>Math.min(110,sheet.offsetHeight*.25)||dy>32&&speed>.55);
     const duration=dismiss?Math.round(Math.max(180,Math.min(340,(sheet.offsetHeight-dy)/Math.max(1.6,speed)))):320;
     settling=true;
     sheet.classList.remove('gb-sheet-dragging');
     sheet.classList.add('gb-sheet-settling');
     sheet.style.setProperty('--gb-sheet-duration',duration+'ms');
     void sheet.offsetWidth;
     paint(dismiss?sheet.offsetHeight+32:0);
     const done=()=>{if(dismiss&&opened()&&!blocked())close();reset()};
     timer=setTimeout(done,matchMedia('(prefers-reduced-motion: reduce)').matches?0:duration+25);
   }
   head.addEventListener('pointerdown',e=>{
     if(e.pointerType==='touch'||!e.isPrimary||e.button!==0||e.target.closest('button,input,a,select,textarea'))return;
     if(begin(e.clientX,e.clientY,e.pointerId)){try{head.setPointerCapture(e.pointerId)}catch{}}
   });
   head.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)move(e.clientX,e.clientY)});
   head.addEventListener('pointerup',e=>{if(drag?.id===e.pointerId)finish()});
   head.addEventListener('pointercancel',e=>{if(drag?.id===e.pointerId)finish(true)});
   // Observe the entire sheet, but yield to native scrolling until a fresh
   // downward gesture starts at the top of its scrollable content.
   sheet.addEventListener('touchstart',e=>{
     suppressClick=false;
     if(e.touches.length!==1||settling||!opened()||blocked()||!sheet.contains(e.target)||editable(e.target)){
       touch=null;if(drag?.id==='touch')finish(true);return;
     }
     const t=e.touches[0];
     touch={x:t.clientX,y:t.clientY,id:t.identifier,eligible:head.contains(e.target)||atTop(e.target)};
   },{passive:true});
   sheet.addEventListener('touchmove',e=>{
     if(!touch)return;
     if(e.touches.length!==1||blocked()||!opened()){
       touch=null;if(drag?.id==='touch')finish(true);return;
     }
     const t=e.touches[0];
     if(t.identifier!==touch.id)return;
     if(drag?.id==='touch'){
       if(e.cancelable)e.preventDefault();
       move(t.clientX,t.clientY);return;
     }
     const dx=t.clientX-touch.x,dy=t.clientY-touch.y;
     if(Math.max(Math.abs(dx),Math.abs(dy))<9)return;
     if(!touch.eligible||dy<9||dy<Math.abs(dx)*1.35||!e.cancelable){
       touch=null;return;
     }
     if(begin(touch.x,touch.y,'touch')){
       suppressClick=true;e.preventDefault();syncSwipes();move(t.clientX,t.clientY);
     }
   },{passive:false});
   sheet.addEventListener('touchend',e=>{
     if(drag?.id==='touch'){
       if(e.cancelable)e.preventDefault();
       finish(e.touches.length>0);
     }
     touch=null;
   },{passive:false});
   sheet.addEventListener('touchcancel',()=>{touch=null;if(drag?.id==='touch')finish(true)});
   // Prevent a swipe that started on a button from also activating the button.
   sheet.addEventListener('pointerdown',()=>{suppressClick=false},true);
   sheet.addEventListener('click',e=>{
     if(suppressClick&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();suppressClick=false}
   },true);
   sheet.addEventListener('close',()=>{touch=null;reset();syncSwipes()});
   const outside=e=>{
     if(e.target!==backdrop)return false;
     const rect=sheet.getBoundingClientRect();
     return e.clientY<rect.top||e.clientX<rect.left||e.clientX>rect.right;
   };
   let beganOutside=false;
   backdrop.addEventListener('pointerdown',e=>{beganOutside=outside(e)});
   backdrop.addEventListener('click',e=>{if(beganOutside&&outside(e)&&!settling)close();beganOutside=false});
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
 function gifts(){
   if(document.querySelector('dialog.gem-profile-gifts[open]'))return;
   const box=dialog('My gifts');
   box.classList.add('gem-profile-gifts');
   const body=el('div','gem-profile-gifts-body');
   box.append(body);
   const render=()=>{
     body.replaceChildren();
     const ready=typeof tbFirstGiftRead!=='undefined'&&tbFirstGiftRead&&marketReady;
     const count=storedGifts.length;
     const listed=storedGifts.filter(g=>giftState(g)==='listed').length;
     body.append(metric('Gift','Total gifts',ready?String(count):'—',ready?'Your GemBay Storage':'Storage status').panel);
     const summary=el('div','gem-gift-summary');
     if(ready){
       for(const [label,value] of [['Unlisted',count-listed],['Listed',listed]]){
         const item=el('div');item.append(el('small','',label),el('strong','',String(value)));summary.append(item);
       }
       body.append(summary);
     }
     const empty=ready&&count===0;
     const note=el('section','gem-gift-note');
     note.append(el('strong','',empty?'No gifts yet':ready?'Your collection':'Storage unavailable'),el('p','',empty?'Add your first Telegram collectible to GemBay Storage.':ready?'View, manage or list your gifts in Storage.':'Open Storage to refresh your gift inventory.'));
     body.append(note);
     if(ready&&count){
       const grid=el('div','gem-owned-grid');
       const states={listed:'Listed',stored:'Unlisted',locked:'Transfer locked',pending:'Pending',deal:'Reserved'};
       for(const g of storedGifts){
         const card=el('article','gem-owned-card');
         const art=el('div','gift-art');
         giftArtwork(g,art);
         const title=el('button','gem-owned-name',trait(g,'collection')||g.slug);
         title.type='button';
         title.onclick=()=>{box.close();giftDetails(g,true)};
         const serial=el('small','gem-owned-serial','#'+String(g.slug).split('-').pop());
         const state=giftState(g);
         const status=el('span','gem-owned-state',states[state]||'Unlisted');
         status.dataset.state=state;
         card.append(art,title,serial,status);
         grid.append(card);
       }
       body.append(grid);
     }
     const action=el('button','buy-button',empty?'Add gift':'Open Storage');action.type='button';
     action.onclick=()=>{
       box.close();
       find('storage-tab').click();
       storageView('gifts');storageListing(false,true);
       if(empty)toggleGiftHelp(true);
     };
     body.append(action);
   };
   box.addEventListener('close',()=>box.remove(),{once:true});
   document.body.append(box);render();box.showModal();
   Promise.resolve(refreshGifts()).then(()=>{if(box.open)render()}).catch(()=>{});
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
   const coinBadge=el('span','gem-symbol gem-ton-symbol');
   coinBadge.dataset.icon='Ton';
   coinBadge.setAttribute('aria-hidden','true');
   coinBadge.append(coin);
   ton.replaceWith(metric(coinBadge,'Available balance',balance).panel);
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
 return {init,gestures,route,banner,metric,badge,heading,leaders,detail,amount,gifts};
})();
