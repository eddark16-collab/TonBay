let member={stars:[],bids:[]},onlyFavorites=false,hubSeq=0,rankSeq=0;
const filterKeys=['collection','model','backdrop','symbol'];
const favoriteChanges=new Map();
function marketCardItems(){return [...offers,...ownMarket];}
function favoriteOn(id){return favoriteChanges.get(id)?.desired??member.stars.includes(id);}
function paintFavorite(id){
 for(const heart of document.querySelectorAll('#gift-grid .heart[data-favorite-id]')){
  if(heart.dataset.favoriteId!==id)continue;
  const on=favoriteOn(id);heart.textContent=on?'♥':'♡';heart.setAttribute('aria-pressed',String(on));
 }
}
async function toggleFavorite(id){
 let state=favoriteChanges.get(id);
 if(!state){const on=member.stars.includes(id);state={confirmed:on,desired:on,busy:false};favoriteChanges.set(id,state);}
 state.desired=!state.desired;paintFavorite(id);
 if(state.busy)return;
 state.busy=true;
 try{
  while(state.desired!==state.confirmed){
   const on=state.desired;
   const data=await giftRequest({action:'favoriteFast',id,on});
   if(data.saved!==true||data.on!==on)throw Error('Favorite could not be saved.');
   state.confirmed=on;
   member.stars=member.stars.filter(x=>x!==id);if(on)member.stars.push(id);
  }
 }catch(e){state.desired=state.confirmed;alert(e.message||'Favorite could not be saved.');}
 finally{state.busy=false;paintFavorite(id);if(onlyFavorites)renderGifts();}
}
function tonPriceIcon(){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.classList.add('gb-ton-mark');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M5 4.5h14a2 2 0 0 1 1.7 3.05L12 21 3.3 7.55A2 2 0 0 1 5 4.5Z M12 4.5V21');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.8');path.setAttribute('stroke-linejoin','round');svg.append(path);return svg;
}
function trait(g,k){return g.traits?.[k] || (k==='collection'?g.slug.split('-')[0]:'')}
let catalog=[],catalogTraits={},catalogRequest=0,catalogLoaded=false;
const normGift=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
function collectionKey(g){return normGift(g.slug.split('-')[0])}
function controls(){
 const chosen=byId('by-collection').value;
 for(const key of filterKeys){
  const el=byId('by-'+key),last=el.value;
  const local=marketCardItems().filter(g=>!chosen||collectionKey(g)===chosen);
  const options=new Map();
  if(key==='collection'){
   for(const c of catalog)options.set(c.slug,c.name);
   for(const g of marketCardItems())options.set(collectionKey(g),trait(g,key));
  }else{
   for(const g of local){const t=trait(g,key);if(t)options.set(t,t)}
   for(const t of catalogTraits[chosen]?.[key]||[])options.set(t,t);
  }
  if(last&&!options.has(last))options.set(last,last);
  el.length=1;
  for(const [v,t] of [...options].sort((a,b)=>a[1].localeCompare(b[1])))el.add(new Option(t,v));
  el.value=last;
 }
}
let catalogPending=null;
function loadCatalog(){
 if(catalogLoaded)return Promise.resolve();
 if(!catalogPending)catalogPending=fetchCatalog().finally(()=>{catalogPending=null;});
 return catalogPending;
}
async function fetchCatalog(){
 try{
  const r=await fetch('/gift-catalog.json');if(!r.ok)throw Error();
  catalog=await r.json();catalogLoaded=true;controls();
  byId('catalog-status').textContent=catalog.length+' catalog collections · Select a collection for attributes';
 }catch{byId('catalog-status').textContent='Catalog unavailable · Local listings still work'}
}
const catalogAttributeCache=new Map(),catalogAttributePending=new Map();
async function changeCollection(){
 const key=byId('by-collection').value,seq=++catalogRequest;
 for(const k of filterKeys.slice(1))byId('by-'+k).value='';
 controls();renderGifts();
 if(!key)return;
 const c=catalog.find(x=>x.slug===key);
 if(!c)return;
 byId('catalog-status').textContent='Loading collection attributes…';
 try{
  let data;
  const cached=catalogAttributeCache.get(key);
  if(cached&&Date.now()-cached.time<300000)data=cached.data;
  else{
   let pending=catalogAttributePending.get(key);
   if(!pending){pending=(async()=>{const r=await fetch('/api/gifts?catalog='+encodeURIComponent(key));if(!r.ok)throw Error();const data=await r.json();catalogAttributeCache.set(key,{data,time:Date.now()});return data;})().finally(()=>catalogAttributePending.delete(key));catalogAttributePending.set(key,pending);}
   data=await pending;
  }
  catalogTraits[key]=data;
  if(seq!==catalogRequest)return;
  controls();byId('catalog-status').textContent='Catalog attributes · Only listed gifts can be bought';
 }catch{if(seq===catalogRequest)byId('catalog-status').textContent='External attributes unavailable · Showing local attributes'}
}
function advancedActive(){return ['by-min','by-max','by-rarity','by-number','by-color'].some(k=>byId(k)?.value)}
function colorFamily(v){
 if(!Number.isInteger(v)||v<0||v>16777215)return '';
 const r=v>>16,g=v>>8&255,b=v&255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
 if(max<65)return 'Black';if(d<35)return max>210?'White':'Gray';
 let h=(max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d)*60;h=(h+360)%360;
 return h<15||h>=345?'Red':h<45?'Orange':h<70?'Yellow':h<165?'Green':h<200?'Cyan':h<255?'Blue':h<290?'Purple':'Pink';
}
const promotionRequests=new Map();
function promoted(g){return Number.isFinite(Date.parse(g.promotedUntil))&&Date.parse(g.promotedUntil)>Date.now();}
async function promoteListing(g){
 if(trading||!promotionReady||!ownMarket.some(x=>x.id===g.id&&x.offer===g.offer)||promoted(g))return;
 if(!confirm('Promote '+g.slug+' for 2 TON?\n\nOne-time charge from your available GemBay balance. Featured first in Recommended for 24 hours. Selling, unlisting or changing the price ends the promotion early. No automatic renewal.'))return;
 trading=true;
 try{
  let key=promotionRequests.get(g.offer);if(!key){key=crypto.randomUUID();promotionRequests.set(g.offer,key);}
  const data=await giftRequest({action:'promoteListing',id:g.id,offer:g.offer,requestKey:key,confirmed:true});
  if(data.result==='ok'||data.result==='already'){
   if(!Number.isFinite(Date.parse(data.expiresAt)))throw Error('Promotion status unavailable. Refresh before retrying.');
   g.promotedUntil=data.expiresAt;promotionRequests.delete(g.offer);
   window.tonbaySuccess?.(data.result==='already'?'Already promoted':'Promotion active',g.slug);
   renderGifts();
  }else{
   if(['insufficient','stale','invalid','paused'].includes(data.result))promotionRequests.delete(g.offer);
   alert(({insufficient:'Insufficient available TON. Promotion costs 2 TON.',stale:'Listing changed. Refresh before promoting.',paused:'Trading is paused. No charge was made.',invalid:'Invalid promotion request.'})[data.result]||'Promotion status unavailable. Refresh before retrying.');
  }
 }catch(e){alert('Could not confirm promotion. Refresh balance and Market before retrying.');}
 finally{await Promise.allSettled([refreshBalance(),refreshGifts()]);trading=false;}
}
function selectGifts(){
 controls();
 const val=k=>byId(k)?.value||'';
 const filtered=marketCardItems().filter(g=>(!onlyFavorites||favoriteOn(g.id))&&filterKeys.every(k=>!val('by-'+k)||(k==='collection'?collectionKey(g):trait(g,k))===val('by-'+k))&&
 (!val('by-min')||Number(g.price)/1e9>=Number(val('by-min')))&&(!val('by-max')||Number(g.price)/1e9<=Number(val('by-max')))&&
 (!val('by-rarity')||(g.traits?.rarity!=null&&g.traits.rarity<=Number(val('by-rarity'))))&&
 (!val('by-number')||g.slug.split('-').at(-1)===val('by-number'))&&(!val('by-color')||colorFamily(g.traits?.color)===val('by-color')));
 const sort=byId('gift-sort').value;
 const rarity=g=>g.traits?.rarity??Infinity;
 if(sort==='rare')filtered.sort((a,b)=>rarity(a)-rarity(b));
 else if(sort==='recommended')filtered.sort((a,b)=>Number(promoted(b))-Number(promoted(a))||a.price-b.price);
 else filtered.sort((a,b)=>sort==='desc'?b.price-a.price:a.price-b.price);
 return filtered;
}
function resetFilters(){
 ++catalogRequest;
 for(const k of [...filterKeys,'min','max','rarity','number','color'])byId('by-'+k).value='';
 byId('search').value='';
 byId('gift-sort').value='recommended';
 onlyFavorites=false;
 byId('fav-toggle').setAttribute('aria-pressed','false');
 renderGifts();
}
function marketTab(name){
 for(const key of ['browse','bids','board']){
  byId('market-'+key).hidden=key!==name;
  byId('switch-'+key).setAttribute('aria-pressed',String(key===name));
 }
 if(name==='board') ranks();
 if(name==='bids') syncMember();
 if(name==='browse') refreshGifts();
}
async function ranks(){
 const grid=byId('ranked'),version=++rankSeq;
 const side=byId('rank-side').value,period=byId('rank-period').value,xp=side==='xp';
 byId('gb-ranking-title').textContent=xp?'Daily mission XP · UTC':'Completed trade volume · UTC';
 grid.textContent='Loading leaderboard…';
 try{
  const data=await giftRequest({action:'studio',op:'leaders',period,side});
  if(version!==rankSeq)return;
  grid.replaceChildren();
  if(!data.rows.length){grid.textContent='No activity for this period yet.';return}
  adminNode(grid,'div',data.position?'Your rank · #'+data.position+' of '+data.total:'You are not ranked in this period.').id='gb-rank-me';
  for(const r of data.rows){
   const line=adminNode(grid,'div','');
   line.className='gb-line'+(r.mine?' gb-me':'');
   const tag=adminNode(line,'span',(['','🥇','🥈','🥉'][r.rank]||'#'+r.rank)+'  '+(r.mine?'You':'Trader '+r.tag));
   adminNode(tag,'small',r.count+(xp?' missions':' trades'));
   adminNode(line,'strong',xp?r.score+' XP':formatTon(r.score));
  }
 }catch(e){if(version===rankSeq)grid.textContent='Leaderboard unavailable. Try again.'}
}
async function syncMember(action='hub',opts={}){
 if(!window.Telegram?.WebApp?.initData)return;
 const version=++hubSeq;
 try{
  const data=await giftRequest({action,...opts});
  if(version!==hubSeq)return;
  if(!Array.isArray(data.bids))throw Error('Reopen GemBay in Telegram.');
  member=data;
  if(!Array.isArray(member.stars))member.stars=[];
  for(const [id,state] of favoriteChanges){const on=member.stars.includes(id);if(!state.busy&&on===state.confirmed&&state.desired===state.confirmed){favoriteChanges.delete(id);continue;}member.stars=member.stars.filter(x=>x!==id);if(state.confirmed)member.stars.push(id);}
  window.memberFeeBps=Number(data.feeBps);window.renderMemberTier?.(data.volume);
  byId('invite-stats').textContent=data.friends+' joined · '+formatTon(data.earned)+' earned';
  byId('invite-copy').disabled=!data.link;
  byId('invite-share').disabled=!data.link;
  byId('alert-switch').textContent=data.alerts?'On':'Off';
  byId('alert-switch').setAttribute('aria-pressed',String(data.alerts));
  byId('switch-bids').textContent='Offers'+(member.bids.length?' ('+member.bids.length+')':'');
  byId('bid-hold').textContent=formatTon(data.held)+' reserved · Offers expire after 24 hours';
  byId('bid-list').textContent=data.bids.length?'':'No active offers.';
  for(const b of data.bids){
   const row=adminNode(byId('bid-list'),'article','');
   adminNode(row,'small',b.incoming?'RECEIVED':'SENT');
   adminNode(row,'strong',b.slug+' · '+formatTon(b.amount));
   adminNode(row,'p','Expires '+new Date(b.expires).toLocaleString());
   if(b.incoming){
    adminNode(row,'button','Accept',()=>bidAction('acceptBid',b));
    adminNode(row,'button','Decline',()=>bidAction('declineBid',b));
   }else adminNode(row,'button','Cancel offer',()=>bidAction('cancelBid',b));
  }
  if(!byId('market-bids').hidden) await renderMyCollectionOffers(version,data.held,data.bids.length);
  renderGifts();
 }catch(e){byId('bid-list').textContent=e.message;if(action!=='hub')alert(e.message)}
}
function toggleAlerts(){
 const on=!member.alerts;
 if(on&&tg.requestWriteAccess&&tg.isVersionAtLeast?.('6.9')){
  tg.requestWriteAccess(allowed=>allowed?syncMember('alerts',{on}):alert('Allow bot messages to turn alerts on.'));
 }else syncMember('alerts',{on});
}
async function copyInvite(){
 try{await navigator.clipboard.writeText(member.link);byId('invite-copy').textContent='Copied ✓'}
 catch{prompt('Copy invite link',member.link)}
}
function shareInvite(){
 const link='https://t.me/share/url?url='+encodeURIComponent(member.link);
 if(tg?.openTelegramLink)tg.openTelegramLink(link);else window.open(link,'_blank','noopener');
}
async function quickSell(g){
 if(trading)return;
 const d=byId('quick-sell-dialog'),submit=byId('quick-sell-confirm'),status=byId('quick-sell-status');
 if(d.open)return;
 giftArtwork(g,byId('quick-sell-art'));byId('quick-sell-name').textContent=g.slug;
 for(const id of ['quick-sell-amount','quick-sell-fee','quick-sell-net'])byId(id).textContent='—';
 submit.disabled=true;status.textContent='Checking active offers…';byId('quick-sell-form').onsubmit=e=>e.preventDefault();d.showModal();
 try{
 const collection=String(g.traits?.collection||g.slug.split('-')[0]).trim().toLowerCase();
 const [data,collections]=await Promise.all([giftRequest({action:'hub'}),giftRequest({action:'collectionOfferList',collection}).catch(()=>null)]);
 if(!d.open)return;
 const individual=(data.bids||[]).filter(b=>b.incoming&&b.item===g.id&&Date.parse(b.expires)>Date.now());
 const matching=g.delivery==='stored'?(collections?.offers||[]).filter(b=>!b.mine&&Date.parse(b.expires)>Date.now()).map(b=>({...b,collectionOffer:true,item:g.id,slug:g.slug})):[];
 const best=[...individual,...matching].sort((a,b)=>BigInt(a.amount)>BigInt(b.amount)?-1:BigInt(a.amount)<BigInt(b.amount)?1:0)[0];
 if(!best){status.textContent='No active offers for this gift.';return;}
 const amount=BigInt(best.amount),rate=Number(data.feeBps);
 byId('quick-sell-amount').textContent=formatTon(amount);
 if([120,140,160,180,190,200].includes(rate)){const fee=amount*BigInt(rate)/10000n;byId('quick-sell-fee').textContent=formatTon(fee)+' ('+rate/100+'%)';byId('quick-sell-net').textContent=formatTon(amount-fee);}
 status.textContent=(best.collectionOffer?'Collection offer':'Individual offer')+' · Expires '+new Date(best.expires).toLocaleString()+'. Final fee is calculated at sale.';
 submit.disabled=false;
 byId('quick-sell-form').onsubmit=e=>{e.preventDefault();if(trading||Date.parse(best.expires)<=Date.now()){status.textContent='Offer expired or trade in progress. Reopen to refresh.';submit.disabled=true;return;}d.close();if(best.collectionOffer)acceptQuickCollection(best);else bidAction('acceptBid',best,true);};
 }catch{status.textContent='Could not verify offers. Reopen to retry.';}
}
async function bidAction(action,b,confirmed=false){
 if(trading)return;
 let nano=String(b.amount);
 if(action==='bid'){
  const input=await GemSheets.amount({title:'Make an offer',gift:b,below:b.price,label:'Offer in TON',action:'Review offer',
    description:'Listed for '+formatTon(b.price)+'. Offer less than the listing price. TON is reserved for up to 24 hours after confirmation.'});
  if(input===null||trading)return;
  const parts=input.trim().replace(',','.').match(/^(\d{1,5})(?:\.(\d{1,9}))?$/);
  if(!parts)return alert('Enter a valid amount.');
  nano=BigInt(parts[1]+(parts[2]||'').padEnd(9,'0')).toString();
  if(+nano<=0||+nano>=b.price)return alert('Enter a positive offer below the list price.');
 }
 const rate=window.memberFeeBps;
 const label=action==='acceptBid'?'Sell '+b.slug+' for '+formatTon(nano)+'? '+([120,140,160,180,190,200].includes(rate)?'Estimated proceeds '+formatTon(BigInt(nano)-BigInt(nano)*BigInt(rate)/10000n):'Your current tier fee applies.') :
 action==='bid'?'Reserve '+formatTon(nano)+' for up to 24 hours? If accepted, you buy '+b.slug+' in Storage. Gift delivery is manual.':
 (action==='cancelBid'?'Cancel':'Decline')+' offer for '+b.slug+'?';
 if(!confirmed&&!confirm(label))return;
 trading=true;
 try{
  const r=await giftRequest({action,id:b.item||b.id,ref:b.offer||b.id,nano});
  if(r.result!=='ok')alert(({duplicate:'You already have an offer. Cancel it before replacing it.',limit:'Offer limit reached. Try later.',insufficient:'Insufficient available TON.'})[r.result]||'Offer unavailable. Refreshing…');
  else {window.tonbaySuccess?.(({acceptBid:'Sale successful',bid:'Offer submitted',cancelBid:'Offer cancelled',declineBid:'Offer declined'})[action]||'Done',b.slug);if(action==='bid')marketTab('bids');}
 }catch(e){alert(e.message)}
 finally{await Promise.allSettled([refreshBalance(),refreshGifts(),syncMember()]);trading=false}
}
const giftColor=(v,fallback)=>Number.isInteger(v)&&v>=0&&v<=16777215?'#'+v.toString(16).padStart(6,'0'):fallback;
function giftArtwork(g,art){
 art.textContent='🎁';
 const t=g.traits||{};
 art.style.background='radial-gradient(circle,'+giftColor(t.color,'#275686')+','+giftColor(t.edge,'#0d223c')+')';
 const sources=[];
 if(/^[A-Za-z0-9_]+-\d+$/.test(g.slug||''))sources.push('https://nft.fragment.com/gift/'+g.slug.toLowerCase()+'.webp');
 if(t.preview)sources.push('/api/gifts?media='+g.id+'&kind=thumb');
 if(!sources.length)return;
 const img=new Image();
 img.loading='lazy';img.decoding='async';img.alt=g.slug;img.className='gift-model';
 let index=0;
 img.onerror=()=>{index++;if(index<sources.length)img.src=sources[index];else{img.remove();art.prepend('🎁');}};
 art.replaceChildren(img);img.src=sources[0];
}
function sapphireModelRarity(value){
 if(value==null||typeof value==='boolean'||(typeof value!=='number'&&typeof value!=='string')||String(value).trim()==='')return null;
 const n=Number(value);
 return Number.isFinite(n)&&n>0&&n<=1000?n/10:null;
}
function sapphireRarityBadge(g,card,art){
 const percent=sapphireModelRarity(g.traits?.rarity);
 if(percent===null||percent>2)return;
 const badge=document.createElement('span');
 badge.className='gb-sapphire-rarity';
 badge.textContent=percent+'% model';
 badge.title='Model rarity: '+percent+'%';
 badge.setAttribute('aria-label',badge.title);
 card.dataset.gbRarity=percent<=0.5?'exceptional':'rare';
 art.append(badge);
}
function sapphireLowestVisible(g,list,key){
 const nano=value=>{
   if(typeof value==='number'&&(!Number.isSafeInteger(value)||value<=0))return null;
   if((typeof value!=='string'&&typeof value!=='number')||!/^\d+$/.test(String(value)))return null;
   const n=BigInt(value);return n>0n?n:null;
 };
 const current=nano(g.price),group=key(g);
 if(current===null||!group||!g.offer)return false;
 const peers=list.filter(x=>x.offer&&key(x)===group);
 if(!peers.some(x=>x.id===g.id)||new Set(peers.map(x=>x.id)).size<2)return false;
 const prices=peers.map(x=>nano(x.price));
 return prices.every(p=>p!==null&&p>=current);
}
// Small static SVG controls: no icon-library redraw needed when cards refresh.
function previewCardIcon(button,kind){
 const paths={crown:'M2 8l5 4 5-8 5 8 5-4-3 12H5L2 8Z',edit:'M4 20l4-.8L21 6l-3-3L5 16l-1 4ZM15 6l3 3',cart:'M2 3h3l3 12h11l3-9H6M9 20h.01M19 20h.01',offer:'M12 2v4M8 5h8M5 13c0-3 3-5 7-5s7 2 7 5v5H5v-5ZM9 13h6',more:'M5 12h.01M12 12h.01M19 12h.01'};
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[kind]);path.setAttribute('fill',kind==='crown'?'currentColor':'none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.8');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);button.prepend(svg);
}
function previewPromote(g,row){
 const live=ownMarket.find(x=>x.id===g.id&&x.offer&&x.offer===g.offer);
 const active=!!live&&promoted(live);
 const button=adminNode(row,'button','',()=>{const current=ownMarket.find(x=>x.id===g.id&&x.offer&&x.offer===g.offer);if(current&&promotionReady&&!promoted(current))promoteListing(current);});
 button.className='gb-promote-preview gb-card-crown';
 button.disabled=!live||!promotionReady||active;
 button.title=active?'Promoted until '+new Date(live.promotedUntil).toLocaleString():!live?'List your gift first to promote it':!promotionReady?'Promotion unavailable':'Promote for 24 hours · 2 TON';
 button.setAttribute('aria-label',button.title);previewCardIcon(button,'crown');
 return button;
}
function previewListedActions(g,row){
 row.replaceChildren();row.classList.add('gb-card-listed-actions');
 const cancel=adminNode(row,'button','Cancel',()=>tradeGift(g,'cancel'));cancel.className='gb-card-cancel';cancel.setAttribute('aria-label','Cancel sale of '+g.slug);
 const edit=adminNode(row,'button','',()=>tradeGift(g,'edit'));edit.className='gb-card-edit';edit.title='Edit price';edit.setAttribute('aria-label','Edit price of '+g.slug);previewCardIcon(edit,'edit');
 previewPromote(g,row);
}
function previewListingPrice(g,title,open){
 const price=adminNode(title,'button',formatTon(g.price),open);price.className='gb-card-listing-price';price.prepend(tonPriceIcon());price.setAttribute('aria-label','View listing '+g.slug+' for '+formatTon(g.price));
}
function decorateGift(g,card,own=false){
 card.classList.add('gb-compact-market-card','gb-nft-preview-card');
 const art=card.querySelector('.gift-art');
 giftArtwork(g,art);
 const open=()=>giftDetails(g,own);
 art.onclick=e=>{if(!e.target.closest('button'))open()};
 const title=card.querySelector('.gift-name');title.replaceChildren();
 const name=adminNode(title,'button',trait(g,'collection'),open);
 name.title=g.slug;name.setAttribute('aria-label','View '+g.slug);
 adminNode(title,'span','#'+g.slug.split('-').at(-1)).className='serial';
 if(own){card.classList.add('gb-card-owner');previewListingPrice(g,title,open);}
 if(promoted(g)){const badge=adminNode(art,'span','Promoted');badge.className='gb-promoted-badge';}
 card.querySelector('.gift-label').remove();
 const bottom=card.querySelector('.gift-bottom'),price=bottom.querySelector('.buy-button');
 bottom.querySelector('.gift-price').remove();
 if(own)previewListedActions(g,bottom);
 else{
   price.classList.add('gb-ton-price');price.textContent=formatTon(g.price);
   price.prepend(tonPriceIcon());price.setAttribute('aria-label','Buy '+g.slug+' for '+formatTon(g.price));
   const cart=adminNode(bottom,'button','',()=>tradeGift(g,'buy'));cart.className='gb-card-cart';cart.title='Buy gift';cart.setAttribute('aria-label','Buy '+g.slug);previewCardIcon(cart,'cart');
   const offer=adminNode(art,'button','',()=>bidAction('bid',g));offer.className='make-offer gb-card-offer';offer.title='Make offer';offer.setAttribute('aria-label','Make offer for '+g.slug);previewCardIcon(offer,'offer');
 }
 const heart=adminNode(art,'button',favoriteOn(g.id)?'♥':'♡',()=>toggleFavorite(g.id));
 heart.className='heart';heart.dataset.favoriteId=g.id;heart.ariaLabel='Favorite';heart.setAttribute('aria-pressed',String(favoriteOn(g.id)));
}
function dispatchAlerts(){giftRequest({action:'flush'}).catch(()=>{})}

async function renderMyCollectionOffers(version,individualHeld,individualCount){
 const list=byId('collection-bid-list');if(!list)return;
 list.hidden=true;list.replaceChildren();
 try{
  const data=await giftRequest({action:'collectionOfferMine'});
  if(version!==hubSeq||!Array.isArray(data.offers))return;
  list.hidden=false;
  adminNode(list,'h3','Collection Offers');
  const total=BigInt(individualHeld||0)+BigInt(data.held||0);
  byId('bid-hold').textContent=formatTon(total.toString())+' reserved · Offers expire after 24 hours';
  const count=individualCount+data.offers.length;
  byId('switch-bids').textContent='Offers'+(count?' ('+count+')':'');
  if(!data.offers.length)adminNode(list,'p','No active collection offers.');
  for(const offer of data.offers){
   const row=adminNode(list,'article','');row.className='panel';
   adminNode(row,'small','COLLECTION · SENT');
   adminNode(row,'strong',offer.collection+' · '+formatTon(offer.amount));
   adminNode(row,'p','Expires '+new Date(offer.expires).toLocaleString());
   const button=adminNode(row,'button','Cancel offer',async()=>{
    if(button.disabled||!confirm('Release '+formatTon(offer.amount)+' from this offer?'))return;
    button.disabled=true;
    try{
     const result=await giftRequest({action:'collectionOfferCancel',ref:offer.id});
     if(result.result!=='ok')throw Error('Offer changed. Refresh before trying again.');
     await syncMember();await refreshBalance().catch(()=>{});
    }catch(e){alert(e.message)}
    finally{button.disabled=false;}
   });
  }
 }catch(e){if(version===hubSeq)list.hidden=true;}
}

async function acceptQuickCollection(best){
 if(trading)return;
 trading=true;
 try{
  const result=await giftRequest({action:'collectionOfferAccept',id:best.item,ref:best.id,nano:String(best.amount)});
  if(result.result!=='ok')throw Error('Offer unavailable. Refresh and verify balance before retrying.');
  window.tonbaySuccess?.('Sale successful',best.slug);
 }catch(e){alert(e.message)}
 finally{await Promise.allSettled([refreshBalance(),refreshGifts(),syncMember()]);trading=false}
}
