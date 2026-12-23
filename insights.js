let overviewRequest=0,priceRequest=0,openedLink=false;
const tonValue=n=>n==null?'—':String(n).startsWith('-')?'−'+formatTon(String(n).slice(1)):formatTon(n);
function metric(box,name,value){
 const cell=adminNode(box,'div','');
 adminNode(cell,'small',name);
 adminNode(cell,'strong',value);
}
let insightsPending=null;
function updateInsights(){
 if(insightsPending)return insightsPending;
 insightsPending=fetchInsights().finally(()=>{insightsPending=null;});
 return insightsPending;
}
async function fetchInsights(){
 if(!tg?.initData)return;
 const seq=++overviewRequest;
 const trend=byId('trending'),portfolio=byId('portfolio');
 try{
  const stats=await giftRequest({action:'overview'});
  if(seq!==overviewRequest)return;
  const rail=byId('hot-list');
  rail.replaceChildren();
  trend.hidden=!stats.hot.length;
  stats.hot.forEach((h,i)=>{
   const chip=adminNode(rail,'button','',()=>{
    resetFilters();
    const gift=offers.find(g=>trait(g,'collection')===h.name);
    if(gift){
      byId('by-collection').value=collectionKey(gift);
      byId('more-filters').hidden=false;
      loadCatalog();changeCollection();
      byId('gift-grid').scrollIntoView({block:'start'});
    }else alert('No active listings in '+h.name+'.');
   });
   adminNode(chip,'small','#'+(i+1)+'  ·  '+h.sales+(h.sales===1?' sale':' sales'));
   adminNode(chip,'strong',h.name);
   adminNode(chip,'span',formatTon(h.nano));
  });
  const wasOpen=!!portfolio.querySelector('.portfolio-expand')?.open;
  portfolio.replaceChildren();
  const expand=adminNode(portfolio,'details','');expand.className='portfolio-expand';expand.open=wasOpen;
  const summary=adminNode(expand,'summary','');
  const icon=adminNode(summary,'span','');icon.className='profile-mini-icon';
  adminNode(icon,'i','').setAttribute('data-lucide','wallet');
  const copy=adminNode(summary,'span','');copy.className='profile-mini-copy';
  adminNode(copy,'strong','Portfolio');
  adminNode(copy,'small',stats.count+' gifts · Estimated value');
  const value=adminNode(summary,'strong',stats.count?tonValue(stats.estimate):'0 TON');value.className='portfolio-compact-value';
  const chevron=adminNode(summary,'i','');chevron.className='referral-chevron';chevron.setAttribute('data-lucide','chevron-down');
  const body=adminNode(expand,'div','');body.className='portfolio-expanded-body';
  const top=adminNode(body,'div','');top.className='portfolio-top';
  adminNode(top,'span','Estimated value · GemBay floors');
  adminNode(top,'button',stats.count+' gifts ›',()=>{body.closest('dialog')?.close();byId('storage-tab').click()});
  const sum=adminNode(body,'strong',stats.count?tonValue(stats.estimate):'0 TON');sum.className='portfolio-sum';
  adminNode(body,'small',stats.priced+' / '+stats.count+' valued · Includes your listings');
  const grid=adminNode(body,'div','');
  grid.className='metrics';
  metric(grid,'Net sales',tonValue(stats.proceeds));
  metric(grid,'Resale profit',tonValue(stats.profit));
  metric(grid,'Gifts valued',stats.priced+' / '+stats.count);
  metric(grid,'Unpriced gifts',String(stats.count-stats.priced));
  const history=adminNode(body,'details','');history.className='portfolio-history';
  const historySummary=adminNode(history,'summary','');
  const historyIcon=adminNode(historySummary,'span','');historyIcon.className='profile-mini-icon';
  adminNode(historyIcon,'i','').setAttribute('data-lucide','arrow-right-left');
  const historyCopy=adminNode(historySummary,'span','');historyCopy.className='profile-mini-copy';
  adminNode(historyCopy,'strong','Trading history');adminNode(historyCopy,'small','View your purchases and sales');
  const historyChevron=adminNode(historySummary,'i','');historyChevron.className='referral-chevron';historyChevron.setAttribute('data-lucide','chevron-down');
  window.lucide?.createIcons();
  const historyList=adminNode(history,'div','Open to load your trades.');
  history.addEventListener('toggle',()=>{if(history.open)loadPersonalTrades(historyList)});
  const rules=adminNode(body,'details','');rules.className='gb-compact-more';adminNode(rules,'summary','Calculation details');adminNode(rules,'small','After seller fees. '+(stats.unknown?stats.unknown+' sales excluded from profit. ':'')+'Profit uses known GemBay purchase prices only.');
  GemSheets.detail(expand,'Portfolio',GemSheets.metric('Wallet','Estimated value',sum).panel);
 }catch{
  if(seq!==overviewRequest)return;
  trend.hidden=true;
  portfolio.textContent='Portfolio unavailable. ';
  adminNode(portfolio,'button','Retry',updateInsights);
 }
}
function shareListing(g){
 if(!g.offer||!member.link)return alert('Share link unavailable. Reopen GemBay in Telegram.');
 const url=new URL(member.link);
 url.searchParams.set('startapp','sale_'+g.offer);
 const link='https://t.me/share/url?url='+encodeURIComponent(url.href)+'&text='+encodeURIComponent(g.slug+' · '+formatTon(g.price)+' on GemBay');
 if(tg?.openTelegramLink)tg.openTelegramLink(link);
 else window.open(link,'_blank','noopener');
}
function openShared(){
 if(openedLink)return;
 const param=new URLSearchParams(tg.initData).get('start_param')||'';
 if(!/^sale_[a-f0-9-]{36}$/.test(param))return;
 openedLink=true;
 const offer=param.slice(5);
 const g=[...offers,...storedGifts].find(x=>x.offer===offer);
 if(g)giftDetails(g,storedGifts.includes(g));
 else byId('expired-link').hidden=false;
}
function giftSaleNano(value){
 if(typeof value==='number'&&(!Number.isSafeInteger(value)||value<=0))return null;
 if((typeof value!=='string'&&typeof value!=='number')||!/^\d+$/.test(String(value)))return null;
 const n=BigInt(value);return n>0n?n:null;
}
function giftSalePoints(points,period='all',now=Date.now()){
 const cutoff=period==='7d'?now-7*86400000:period==='30d'?now-30*86400000:-Infinity;
 if(!Array.isArray(points))return [];
 return points.flatMap(p=>{
   if(!Array.isArray(p)||typeof p[0]!=='string')return [];
   const time=Date.parse(p[0]),nano=giftSaleNano(p[1]);
   return Number.isFinite(time)&&time>=cutoff&&time<=now&&nano!==null?[{time,nano}]:[];
 }).sort((a,b)=>a.time-b.time);
}
function giftSaleStats(points){
 if(!points.length)return null;
 let low=points[0].nano,high=low;
 for(const p of points){if(p.nano<low)low=p.nano;if(p.nano>high)high=p.nano;}
 return {low,high,latest:points.at(-1).nano,count:points.length};
}
function giftDetailIcon(parent,name){
 const glyph=document.createElement('i');glyph.setAttribute('data-lucide',name);glyph.setAttribute('aria-hidden','true');parent.prepend(glyph);
}
function plotSales(container,points,period='all'){
 container.replaceChildren();
 const sales=giftSalePoints(points,period),stats=giftSaleStats(sales);
 if(!stats){
   const empty=adminNode(container,'div','');empty.className='gb-sale-empty';giftDetailIcon(empty,'chart-no-axes-combined');
   adminNode(empty,'strong',period==='all'?'No GemBay sales recorded yet.':'No recorded sales in this period.');
   adminNode(empty,'small','A chart appears when actual sales are available.');window.lucide?.createIcons?.();return;
 }
 const summary=adminNode(container,'div','');summary.className='gb-sale-stats';
 for(const [label,value] of [['Latest sale',stats.latest],['Low',stats.low],['High',stats.high]])metric(summary,label,formatTon(value.toString()));
 const first=sales[0].time,last=sales.at(-1).time,range=last-first;
 const coords=sales.map((p,i)=>[sales.length===1?150:10+280*(range?(p.time-first)/range:i/(sales.length-1)),stats.high===stats.low?57:100-86*Number((p.nano-stats.low)*1000000n/(stats.high-stats.low))/1000000]);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 300 115');svg.setAttribute('role','img');
 svg.setAttribute('aria-label',stats.count+' recorded sales from '+formatTon(stats.low.toString())+' to '+formatTon(stats.high.toString()));
 function shape(tag,attrs){
  const el=document.createElementNS(svg.namespaceURI,tag);
  for(const k in attrs)el.setAttribute(k,attrs[k]);
  svg.append(el);return el;
 }
 for(const y of [14,57,100])shape('line',{x1:0,x2:300,y1:y,y2:y,stroke:'#52779866','stroke-dasharray':'4 4'});
 if(sales.length>1){
  shape('polygon',{points:coords[0][0]+',110 '+coords.join(' ')+' '+coords.at(-1)[0]+',110',fill:'#53b7ff20'});
  shape('polyline',{points:coords.join(' '),fill:'none',stroke:'#75cfff','stroke-linejoin':'round','stroke-width':2.5,'stroke-linecap':'round'});
 }
 coords.forEach(([cx,cy],i)=>shape('circle',{cx,cy,r:i===sales.length-1?4:2,fill:'#a5e5ff'}));
 container.append(svg);
 const dates=adminNode(container,'div','');dates.className='gb-sale-dates';
 for(const time of [first,last])adminNode(dates,'span',new Date(time).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}));
 const readout=adminNode(container,'div','');readout.className='gb-sale-readout';
 const amount=adminNode(readout,'strong',''),when=adminNode(readout,'small','');
 function show(i){amount.textContent=formatTon(sales[i].nano.toString());when.textContent=new Date(sales[i].time).toLocaleString()}
 show(sales.length-1);
 if(sales.length>1){
  const slider=adminNode(container,'input','');slider.type='range';slider.min=0;slider.max=sales.length-1;slider.value=slider.max;
  slider.setAttribute('aria-label','Select recorded sale');
  const highlight=shape('circle',{r:5,stroke:'#fff',fill:'#109cff'});
  slider.oninput=()=>{const i=Number(slider.value);show(i);highlight.setAttribute('cx',coords[i][0]);highlight.setAttribute('cy',coords[i][1]);slider.setAttribute('aria-valuetext',amount.textContent+' · '+when.textContent)};
  slider.oninput();
 }
 adminNode(container,'small',stats.count+' recorded '+(stats.count===1?'sale':'sales')+' in selected period · up to 50 latest records');
}
// One original Telegram TGS player at a time, never on the Market grid.
let activeGiftMotion=null;
function stopOriginalGiftMotion(){activeGiftMotion?.();}
async function playOriginalGiftMotion(g,art,dialog){
 stopOriginalGiftMotion();
 if(!window.lottie?.loadAnimation||!dialog.open||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(g.id||''))return;
 const controller=new AbortController();
 const preference=matchMedia('(prefers-reduced-motion: reduce)');
 let player=null,layer=null,stopped=false,watchdog=null;
 const stop=()=>{
   if(stopped)return;stopped=true;
   controller.abort();clearTimeout(watchdog);
   document.removeEventListener('visibilitychange',visibility);
   dialog.removeEventListener('close',closed);
   preference.removeEventListener?.('change',reduced);
   try{player?.destroy();}catch{}
   layer?.remove();art.classList.remove('gb-original-playing');
   if(activeGiftMotion===stop)activeGiftMotion=null;
 };
 const visibility=()=>{if(document.hidden)stop();};
 const closed=()=>{if(!dialog.open)stop();};
 const reduced=()=>{if(preference.matches)stop();};
 activeGiftMotion=stop;
 document.addEventListener('visibilitychange',visibility);
 dialog.addEventListener('close',closed);
 preference.addEventListener?.('change',reduced);
 watchdog=setTimeout(stop,25000);
 try{
   const response=await fetch('/api/gifts?media='+encodeURIComponent(g.id)+'&kind=animation',{signal:controller.signal});
   if(!response.ok)throw Error('Animation unavailable');
   const data=await response.json();
   if(stopped||!dialog.open||!art.isConnected||document.hidden){stop();return;}
   // Accept bounded self-contained Lottie data only; keep the real still as fallback.
   if(!Array.isArray(data.layers)||data.layers.length>150||!Number.isFinite(data.fr)||data.fr<=0||data.fr>120||!Number.isFinite(data.ip)||!Number.isFinite(data.op)||data.op<=data.ip||(data.op-data.ip)/data.fr>30||data.assets?.some(a=>a.p||a.u))throw Error('Unsupported animation');
   layer=document.createElement('div');layer.className='gb-original-motion';layer.setAttribute('aria-hidden','true');art.append(layer);
   player=window.lottie.loadAnimation({container:layer,renderer:'canvas',loop:false,autoplay:false,animationData:data,rendererSettings:{dpr:Math.min(window.devicePixelRatio||1,1.5),clearCanvas:true,preserveAspectRatio:'xMidYMid meet'}});
   player.addEventListener('DOMLoaded',()=>{
     if(stopped||!dialog.open||!art.isConnected||document.hidden){stop();return;}
     clearTimeout(watchdog);watchdog=setTimeout(stop,Math.ceil((data.op-data.ip)/data.fr*1000)+3000);
     art.classList.add('gb-original-playing');
     player.goToAndPlay(0,true);
   });
   player.addEventListener('complete',stop);
   player.addEventListener('data_failed',stop);
   player.addEventListener('error',stop);
 }catch{stop();}
}
// Let the sheet settle before allocating the original animation canvas.
let pendingGiftEntrance=null;
function cancelGiftEntrance(){
 pendingGiftEntrance?.();
}
function scheduleGiftEntrance(g,art,dialog){
 cancelGiftEntrance();
 if(!dialog.open||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 if(typeof requestAnimationFrame!=='function'||typeof dialog.addEventListener!=='function')return;
 let timer,finished=false;
 const cleanup=()=>{
   clearTimeout(timer);dialog.removeEventListener('animationend',onEnd);
   dialog.removeEventListener('close',cancel);
   dialog.classList.remove('gb-gift-opening');
   if(pendingGiftEntrance===cancel)pendingGiftEntrance=null;
 };
 const cancel=()=>{if(finished)return;finished=true;cleanup();};
 const start=()=>{
   if(finished)return;finished=true;cleanup();
   if(dialog.open&&art.isConnected&&window.lottie&&!dialog.classList.contains('gb-sheet-dragging')&&!dialog.classList.contains('gb-sheet-settling'))void playOriginalGiftMotion(g,art,dialog);
 };
 const onEnd=e=>{if(e.target===dialog&&e.animationName==='gb-gift-sheet-enter')start();};
 pendingGiftEntrance=cancel;
 dialog.classList.add('gb-gift-opening');
 dialog.addEventListener('animationend',onEnd);
 dialog.addEventListener('close',cancel);
 // Fallback when an animationend event is suppressed (e.g. an interrupted swipe).
 timer=setTimeout(start,340);
}
async function giftDetails(g,own){
 if(!own){rememberRecentGift(g);renderDiscovery();}
 const seq=++priceRequest;
 const dialog=byId('gift-inspector'),body=byId('inspector-body');
 if(typeof cancelGiftEntrance==='function')cancelGiftEntrance();
 if(window.lottie)stopOriginalGiftMotion();
 body.replaceChildren();
 dialog.classList.add('gb-premium-inspector');
 byId('inspector-title').textContent=g.slug;
 const hero=adminNode(body,'div','');
 hero.className='gift-detail-hero gb-premium-hero';
 const side=adminNode(hero,'div','');side.className='gb-detail-side';
 const telegram=adminNode(side,'a','');telegram.className='gb-detail-icon';telegram.href='https://t.me/nft/'+encodeURIComponent(g.slug);telegram.target='_blank';telegram.rel='noopener';telegram.setAttribute('aria-label','View gift in Telegram');giftDetailIcon(telegram,'send');
 if(g.offer){const share=adminNode(side,'button','',()=>shareListing(g));share.className='gb-detail-icon';share.setAttribute('aria-label','Share gift');share.title='Share gift';giftDetailIcon(share,'share-2');}
 const preview=adminNode(hero,'div','');preview.className='gb-detail-preview';
 const art=adminNode(preview,'div','');art.className='gift-art deposit-hero';
 giftArtwork(g,art);
 if(own){const badge=adminNode(art,'span','Your item');badge.className='gb-detail-owned';}
 const identity=adminNode(preview,'div','');identity.className='gb-detail-identity';
 adminNode(identity,'strong',trait(g,'collection'));adminNode(identity,'small','#'+g.slug.split('-').at(-1));
 const right=adminNode(hero,'div','');right.className='gb-detail-side gb-detail-side-right';
 const info=adminNode(right,'button','');info.className='gb-detail-icon gb-detail-gold';info.setAttribute('aria-label','More gift information');info.title='More gift information';giftDetailIcon(info,'info');
 const rarity=adminNode(body,'div','');rarity.className='gb-detail-attributes';
 if(!own&&g.sellerBadge){
   const badge=adminNode(body,'details','');badge.className='tb-badge-details';
   adminNode(badge,'summary','✓  Verified seller · '+g.sellerBadge.alias.toUpperCase());
   adminNode(badge,'p',g.sellerBadge.sales+' completed sales · Reviewed by GemBay on '+new Date(g.sellerBadge.since).toLocaleDateString()+'. A badge does not guarantee a sale or transfer.');
 }
 const metrics=adminNode(body,'div','');metrics.className='gb-detail-listing-price';
 if(g.offer&&g.price!=null){adminNode(metrics,'span','Listed price');const value=adminNode(metrics,'strong',tonValue(g.price));value.prepend(tonPriceIcon());}else metrics.hidden=true;
 const collectionRow=adminNode(rarity,'div','');collectionRow.className='gb-detail-attribute';
 const collectionLabel=adminNode(collectionRow,'span','Collection');giftDetailIcon(collectionLabel,'layers');
 const collectionValue=adminNode(collectionRow,'div','');collectionValue.className='gb-detail-attribute-value';
 adminNode(collectionValue,'strong',trait(g,'collection'));
 const floor=adminNode(collectionValue,'small','GemBay floor: …');floor.className='gb-detail-floor';
 const rarityKeys={model:'rarity',backdrop:'backdropRarity',symbol:'symbolRarity'};
 const missingRarity=[];
 const validRarity=n=>Number.isInteger(n)&&n>=0&&n<=1000;
 const setRarity=(badge,n)=>{
   badge.hidden=!validRarity(n);
   badge.textContent=validRarity(n)?n/10+'%':'';
   if(validRarity(n)){badge.setAttribute('aria-label',n/10+' percent rarity');badge.dataset.rarityTone=n<=5?'exceptional':n<=20?'rare':'standard';}
 };
 for(const [key,label,icon] of [['model','Model','box'],['backdrop','Backdrop','image'],['symbol','Symbol','sparkles']]){
   const name=trait(g,key);
   if(!name)continue;
   const line=adminNode(rarity,'div','');
   line.className='gb-detail-attribute';
   line.dataset.giftTrait=key;
   const labelNode=adminNode(line,'span',label);giftDetailIcon(labelNode,icon);
   const value=adminNode(line,'div','');value.className='gb-detail-attribute-value';
   const n=rarityKeys[key]?g.traits?.[rarityKeys[key]]:null;
   if(rarityKeys[key]){
     const badge=adminNode(value,'small','');
     badge.className='gift-rarity-rate';
     setRarity(badge,n);
     if(!validRarity(n))missingRarity.push({key,name,badge});
   }
   adminNode(value,'strong',name);
 }
 // Older gifts may lack trait rarities. Read the existing public catalog;
 // do not invent percentages or overwrite known Telegram metadata.

 if(missingRarity.length){
   const key=collectionKey(g);
   if(/^[a-z0-9]+$/.test(key)){
     Promise.resolve().then(async()=>{
       let data=catalogTraits[key];
       if(!data?.visuals){
         const response=await fetch('/api/gifts?catalog='+encodeURIComponent(key),{signal:AbortSignal.timeout(6500)});
         if(!response.ok)return;
         data=await response.json();
       }
       if(seq!==priceRequest||!dialog.open)return;
       for(const item of missingRarity){
         const values=data?.visuals?.[item.key];
         if(!values||!Object.hasOwn(values,item.name))continue;
         const n=values[item.name]?.rarity;
         if(validRarity(n))setRarity(item.badge,n);
       }
     }).catch(()=>{});
   }
 }
 const more=adminNode(body,'details','');more.className='gb-premium-more';
 adminNode(more,'summary','More information & trading tools');
 info.setAttribute('aria-expanded','false');
 more.ontoggle=()=>info.setAttribute('aria-expanded',String(more.open));
 info.onclick=()=>{more.open=!more.open;if(more.open)more.scrollIntoView({block:'nearest',behavior:'auto'});};
 const smart=adminNode(more,'button','Smart Trading',()=>openStudio('smart',{id:g.id}));
 smart.className='category gb-wide gb-detail-smart';giftDetailIcon(smart,'chart-no-axes-combined');
 const history=adminNode(more,'details','');history.className='gb-compact-more gb-compact-history';
 adminNode(history,'summary','Price history');
 const chart=adminNode(history,'div','Loading sales…');
 chart.className='sale-chart gb-detail-chart';chart.setAttribute('aria-live','polite');
 const actions=byId('inspector-actions');
 actions.replaceChildren();
 if(g.offer){
  if(!own){
   adminNode(actions,'button','Price Alert',()=>setPriceWatch(g));
   adminNode(actions,'button','Offer',()=>{dialog.close();bidAction('bid',g)});
   const buy=adminNode(actions,'button',tonValue(g.price),()=>{dialog.close();tradeGift(g,'buy')});buy.className='buy-button gb-detail-buy';buy.prepend(tonPriceIcon());buy.setAttribute('aria-label','Buy '+g.slug+' for '+tonValue(g.price));
  }
 }
 if(own) storageDetails(g,body,actions,dialog);
 addCollectionOfferPanel(g,own,body,dialog);
 const collectionPanel=body.querySelector('.collection-offer-panel');if(collectionPanel)more.append(collectionPanel);
 const listed=own&&giftState(g)==='listed';
 if(listed){
   const all=[...actions.querySelectorAll('button')];
   const quick=all.find(b=>b.textContent==='Quick Sell');if(quick)more.append(quick);
   const unlist=all.find(b=>b.textContent==='Unlist');if(unlist){unlist.textContent='Cancel sale';unlist.classList.add('gb-detail-cancel');actions.prepend(unlist);}
   const edit=all.find(b=>b.textContent==='Edit Price');if(edit){edit.textContent='';edit.classList.add('gb-detail-edit');edit.setAttribute('aria-label','Edit Price');edit.title='Edit price';giftDetailIcon(edit,'pencil');}
   const live=ownMarket.find(x=>x.id===g.id&&x.offer===g.offer);
   const boost=adminNode(actions,'button','',()=>{if(live&&!promoted(live)){dialog.close();promoteListing(live);}});
   boost.className='gb-detail-promote gb-detail-gold';boost.disabled=!live||!promotionReady||promoted(live);
   boost.title=live&&promoted(live)?'Already promoted':'Promote for 2 TON / 24 hours';boost.setAttribute('aria-label',boost.title);giftDetailIcon(boost,'crown');
   const note=adminNode(more,'small',live&&promoted(live)?'Promotion active until '+new Date(live.promotedUntil).toLocaleString():'Promote your sale · 2 TON for 24 hours');note.className='gb-detail-promotion-note';
 }
 actions.hidden=!actions.children.length;
 actions.dataset.layout=listed?'premium-owner':!own&&g.offer?'premium-buyer':'premium-standard';
 for(const button of actions.querySelectorAll('button')){
   const name=button.textContent.trim();
   const glyph=({'Share':'share-2','Price Alert':'bell','Offer':'hand-coins','Buy':'shopping-cart','Quick Sell':'zap','Edit Price':'pencil','Unlist':'x','Sell':'tag','Withdraw gift':'arrow-up-from-line','Cancel request':'x','Manage deal':'settings'})[name];
   if(glyph&&!button.querySelector('svg,i[data-lucide],img'))giftDetailIcon(button,glyph);
 }
 window.lucide?.createIcons?.();
 if(!dialog.open)dialog.showModal();
 body.scrollTop=0;
 if(typeof scheduleGiftEntrance==='function')scheduleGiftEntrance(g,art,dialog);
 try{
  const data=await giftRequest({action:'prices',id:g.id});
  if(seq!==priceRequest||!dialog.open)return;
  floor.textContent='GemBay floor: '+tonValue(data.floor);
  chart.replaceChildren();
  const header=adminNode(chart,'div','');header.className='gb-chart-heading';
  const title=adminNode(header,'strong','Sales');giftDetailIcon(title,'chart-no-axes-combined');
  const range=adminNode(header,'select','');range.setAttribute('aria-label','Price history period');
  for(const [value,label] of [['all','Latest sales'],['7d','Last 7 days'],['30d','Last 30 days']]){
    const option=adminNode(range,'option',label);option.value=value;
  }
  const tabs=adminNode(chart,'div','');tabs.className='chart-tabs gb-switch';
  const plot=adminNode(chart,'div','');plot.className='gb-sale-plot';
  let selected='gift';
  const refreshPlot=()=>plotSales(plot,data[selected],range.value);
  range.onchange=refreshPlot;
  for(const key of ['gift','collection']){
   const button=adminNode(tabs,'button',key==='gift'?'This gift':'Collection',()=>{
    selected=key;for(const child of tabs.children)child.setAttribute('aria-pressed',String(child===button));
    refreshPlot();
   });
  }
  tabs.firstChild.setAttribute('aria-pressed','true');tabs.lastChild.setAttribute('aria-pressed','false');
  refreshPlot();window.lucide?.createIcons?.();
 }catch(e){
  if(seq!==priceRequest||!dialog.open)return;
  floor.textContent='GemBay floor: unavailable';chart.replaceChildren();
  const error=adminNode(chart,'div','');error.className='gb-sale-empty';giftDetailIcon(error,'alert-circle');
  adminNode(error,'strong','Price history unavailable');adminNode(error,'small',e.message);
  window.lucide?.createIcons?.();
 }
}

let activityBusy=false;
async function loadActivity(){
 const panel=byId('live-activity'),list=byId('activity-list');
 if(activityBusy||!panel?.open||!tg?.initData)return;
 activityBusy=true;
 try{
 const data=await fetchPulse();
 list.replaceChildren();
 if(!data.events.length){list.textContent='No listings or sales recorded yet.';return;}
 if(data.trending.length){
   const top=adminNode(list,'details','');
   adminNode(top,'summary','Most traded · 24h');
   for(const [i,g] of data.trending.entries())adminNode(top,'p',(i+1)+'. '+g.slug+' · '+g.sales+' sold · '+formatTon(g.nano));
 }
 for(const sale of data.events){
 const row=adminNode(list,'div','');row.className='activity-row';
 const art=adminNode(row,'div','');art.className='gift-art';giftArtwork(sale,art);
 const copy=adminNode(row,'div','');copy.className='activity-copy';adminNode(copy,'strong',sale.slug);adminNode(copy,'small',({listed:'Listed',updated:'Price changed',sold:'Sold'})[sale.kind]+' · '+new Date(sale.at).toLocaleString());
 adminNode(row,'strong',formatTon(sale.nano)).className='activity-price';
 }
 }catch{list.textContent='Activity unavailable. Tap Refresh to retry.';}
 finally{activityBusy=false;}
}
document.addEventListener('DOMContentLoaded',()=>{
 const panel=byId('live-activity');if(!panel)return;
 panel.addEventListener('toggle',()=>{if(panel.open)loadActivity()});
});

async function setPriceWatch(g){
 const v=await GemSheets.amount({title:'Price alert',gift:g,below:g.price,label:'Target price in TON',action:'Save alert',
   description:'Listed for '+formatTon(g.price)+'. Get a Telegram alert when this gift reaches your target.'});
 if(v===null)return;
 const p=v.trim().replace(',','.').match(/^(\d{1,5})(?:\.(\d{1,9}))?$/);
 if(!p)return alert('Invalid price.');
 const n=BigInt(p[1]+(p[2]||'').padEnd(9,'0'));
 if(n<=0n||n>=BigInt(g.price))return alert('Choose a price below the current listing.');
 try{const r=await giftRequest({action:'priceWatch',id:g.id,nano:n.toString()});if(r.result==='ok')window.tonbaySuccess?.('Price alert saved',g.slug);else alert(r.result==='alerts_off'?'Enable Telegram alerts in Profile first.':r.result==='limit'?'Maximum 20 active alerts.':'Alert unavailable.');}catch(e){alert(e.message)}
}
async function loadPriceWatches(){
 const list=byId('price-watch-list');list.textContent='Loading…';
 try{const r=await giftRequest({action:'priceWatchList'});list.replaceChildren();if(!r.watches.length)list.textContent='No active price alerts.';
 for(const w of r.watches){const row=adminNode(list,'div','');row.className='portfolio-trade';adminNode(row,'strong',(w.tonbay_gifts?.slug||'Gift')+' · '+formatTon(w.target));adminNode(row,'button','Remove',async()=>{try{const result=await giftRequest({action:'priceWatch',id:w.gift,nano:'0'});if(result.result==='ok')loadPriceWatches();else alert('Could not remove alert.');}catch(e){alert(e.message)}});}
 }catch{list.textContent='Alerts unavailable.';}
}

// Session-only browsing history; display only currently available listings.
const recentGiftIds=[];
function rememberRecentGift(g){
 if(!g?.id||!g.offer)return;
 const i=recentGiftIds.indexOf(g.id);if(i>=0)recentGiftIds.splice(i,1);
 recentGiftIds.unshift(g.id);recentGiftIds.splice(12);
}
function renderDiscovery(){
 const recent=byId('recent-gifts'),recommended=byId('recommended-gifts');
 if(!recent||!recommended)return;
 const current=new Map(offers.filter(g=>g.offer).map(g=>[g.id,g]));
 const viewed=recentGiftIds.map(id=>current.get(id)).filter(Boolean);
 const collections=new Set(viewed.map(g=>trait(g,'collection')));
 const suggestions=[...current.values()].filter(g=>!recentGiftIds.includes(g.id)&&collections.has(trait(g,'collection'))).sort((a,b)=>Number(a.price)-Number(b.price)).slice(0,6);
 for(const [panel,items] of [[recent,viewed.slice(0,6)],[recommended,suggestions]]){
  panel.hidden=!items.length;
  const rail=panel.querySelector('.discovery-rail');rail.replaceChildren();
  for(const g of items){
   const button=adminNode(rail,'button','',()=>{const live=offers.find(x=>x.id===g.id&&x.offer);if(live)giftDetails(live,false);else{renderDiscovery();alert('Listing unavailable. Refresh the market.');}});
   button.className='discovery-card';
   const art=adminNode(button,'span','');art.className='gift-art';giftArtwork(g,art);
   adminNode(button,'strong',g.slug);adminNode(button,'small',formatTon(g.price));
  }
 }
}

function addCollectionOfferPanel(g,own,body,dialog){
 if(!tg?.initData||(!own&&!g.offer)|| (own&&g.delivery!=='stored'))return;
 const collection=String(g.traits?.collection||g.slug.split('-')[0]).trim().toLowerCase();
 const panel=adminNode(body,'details','');panel.className='panel collection-offer-panel';panel.hidden=true;
 adminNode(panel,'summary','Collection Offers');
 const content=adminNode(panel,'div','');
 let busy=false;
 const refresh=async()=>{
  if(busy||!panel.isConnected)return;
  busy=true;content.textContent='Loading offers…';
  try{
   const data=await giftRequest({action:'collectionOfferList',collection});
   if(!Array.isArray(data.offers))throw Error('Offers unavailable');
   if(!panel.isConnected)return;
   panel.hidden=false;content.replaceChildren();
   adminNode(content,'small','Offers apply to any eligible gift in this collection. Funds are reserved for up to 24 hours.');
   const run=async(payload)=>{
    if(busy)return;
    busy=true;for(const b of content.querySelectorAll('button'))b.disabled=true;
    try{
     const result=await giftRequest(payload);
     if(result.result!=='ok')throw Error(({insufficient:'Insufficient available balance.',stale:'Offer or gift changed.',limit:'Offer limit reached.',invalid:'Invalid offer.'})[result.result]||'Offer could not be completed.');
     await refreshGifts();await refreshBalance().catch(()=>{});await syncMember();
     if(payload.action==='collectionOfferAccept'){dialog.close();return;}
    }catch(e){alert(e.message)}
    finally{busy=false;await refresh();}
   };
   adminNode(content,'button','Make collection offer',async()=>{
    const value=await GemSheets.amount({title:'Collection offer',name:collection,label:'Offer in TON',action:'Review offer',
      description:'Applies to any eligible gift in this collection. Funds will be reserved for 24 hours after confirmation.'});
    if(value===null)return;
    const p=value.trim().replace(',','.').match(/^(\d{1,5})(?:\.(\d{1,9}))?$/);
    if(!p)return alert('Invalid amount.');
    const n=BigInt(p[1]+(p[2]||'').padEnd(9,'0'));
    if(n<=0n||n>10000000000000n)return alert('Invalid amount.');
    if(confirm('Reserve '+formatTon(n.toString())+' for any eligible gift in '+collection+'?'))run({action:'collectionOfferCreate',collection,nano:n.toString()});
   });
   if(!data.offers.length)adminNode(content,'p','No active offers.');
   for(const offer of data.offers){
    const row=adminNode(content,'div','');row.className='attr-line';
    adminNode(row,'strong',formatTon(offer.amount));adminNode(row,'small',new Date(offer.expires).toLocaleString());
    if(offer.mine)adminNode(row,'button','Cancel',()=>{if(confirm('Cancel and release reserved TON?'))run({action:'collectionOfferCancel',ref:offer.id});});
    else if(own)adminNode(row,'button','Accept',()=>{if(confirm('Sell '+g.slug+' for '+formatTon(offer.amount)+' before your trading fee?'))run({action:'collectionOfferAccept',id:g.id,ref:offer.id,nano:offer.amount});});
   }
  }catch(e){if(!panel.hidden)content.textContent=e.message;}
  finally{busy=false;}
 };
 panel.addEventListener('toggle',()=>{if(panel.open)refresh();});
 refresh();
}

async function loadPersonalTrades(historyList){
  const loading=document.createTextNode('Loading…');
  historyList.replaceChildren(loading);
  try{
    const {trades}=await giftRequest({action:'portfolioHistory'});
    if(!historyList.contains(loading))return;
    const rows=document.createDocumentFragment();
    for(const t of trades){
      const row=adminNode(rows,'div','');
      row.className='portfolio-trade';
      const copy=adminNode(row,'div','');
      adminNode(copy,'strong',t.slug);
      adminNode(copy,'small',new Date(t.sold_at).toLocaleString());
      const sell=t.side==='sell';
      const value=adminNode(row,'div','');
      value.className=sell?'portfolio-positive':'portfolio-negative';
      const amount=BigInt(t.price)-(sell?BigInt(t.fee):0n);
      adminNode(value,'strong',(sell?'+':'−')+formatTon(amount));
      adminNode(value,'small',sell?'Sold · net':'Bought');
    }
    historyList.replaceChildren(trades.length?rows:'No trades yet.');
  }catch{
    if(historyList.contains(loading))historyList.textContent='History unavailable. Reopen to retry.';
  }
}
