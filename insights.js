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
  adminNode(body,'small',stats.priced+' of '+stats.count+' gifts priced · Includes your listings');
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
  adminNode(body,'small','After seller fees. '+(stats.unknown?stats.unknown+' sales excluded from profit. ':'')+'Profit uses known GemBay purchase prices only.');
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
function plotSales(container,points){
 container.replaceChildren();
 if(!points.length){adminNode(container,'p','No GemBay sales recorded yet.');return}
 const values=points.map(p=>p[1]);
 const times=points.map(p=>Date.parse(p[0]));
 const low=Math.min(...values),high=Math.max(...values);
 const range=times.at(-1)-times[0];
 const coords=points.map((p,i)=>[points.length===1?150:10+280*(range?(times[i]-times[0])/range:i/(points.length-1)),high===low?57:100-86*(p[1]-low)/(high-low)]);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 300 115');
 svg.setAttribute('role','img');
 svg.setAttribute('aria-label',points.length+' sales from '+formatTon(low)+' to '+formatTon(high));
 function shape(tag,attrs){
  const el=document.createElementNS(svg.namespaceURI,tag);
  for(const k in attrs)el.setAttribute(k,attrs[k]);
  svg.append(el);return el;
 }
 for(const y of [14,57,100])shape('line',{x1:0,x2:300,y1:y,y2:y,stroke:'#234361','stroke-dasharray':'4 4'});
 if(points.length>1){
  shape('polygon',{points:'10,110 '+coords.join(' ')+' 290,110',fill:'#13b9ff1c'});
  shape('polyline',{points:coords.join(' '),fill:'none',stroke:'#48d9ff','stroke-linejoin':'round','stroke-width':2.5});
 }
 coords.forEach(([cx,cy],i)=>shape('circle',{cx,cy,r:i===points.length-1?4:2,fill:'#8df4ff'}));
 const readout=adminNode(container,'p','');
 function show(i){readout.textContent=formatTon(values[i])+' · '+new Date(times[i]).toLocaleString()}
 show(values.length-1);
 container.append(svg);
 if(values.length>1){
  const slider=adminNode(container,'input','');
  slider.type='range';slider.min=0;slider.max=values.length-1;slider.value=slider.max;
  slider.setAttribute('aria-label','Select sale');
  const highlight=shape('circle',{r:5,stroke:'#fff',fill:'#109cff'});
  slider.oninput=()=>{
   const i=Number(slider.value);
   show(i);highlight.setAttribute('cx',coords[i][0]);highlight.setAttribute('cy',coords[i][1]);
  };
  slider.oninput();
 }
 adminNode(container,'small',values.length+' latest sales · Low '+formatTon(low)+' · High '+formatTon(high));
}
// Extend the existing composite artwork by reflecting only its outer strips.
// Drawing a remote image for display is allowed even when pixel reads are not.
// Keep the original image, dimensions and alt text; never read or export pixels.
function paintInspectorBackdrop(ctx,img,w,h,iw,ih){
 const sw=img.naturalWidth,sh=img.naturalHeight;
 if(!(sw>0&&sh>0&&w>0&&h>0&&iw>0&&ih>0))return;
 const scale=Math.min(iw/sw,ih/sh,w/sw,h/sh);
 const dw=sw*scale,dh=sh*scale,x=(w-dw)/2,y=(h-dh)/2;
 const edge=Math.max(1,Math.floor(sw*.12)),tile=edge*scale;
 if(tile<1||w/tile>160)return;
 const band=(dy,hh,sy,srcH)=>{
   if(hh<=0)return;
   ctx.drawImage(img,0,sy,sw,srcH,x,dy,dw,hh);
   const side=(right)=>{
     const extent=right?w-x-dw:x;
     for(let offset=0,index=0;offset<extent;offset+=tile,index++){
       const dx=right?x+dw+offset:x-offset-tile;
       ctx.save();
       if(index%2===0){ctx.translate(dx+tile,0);ctx.scale(-1,1);}
       else ctx.translate(dx,0);
       ctx.drawImage(img,right?sw-edge:0,sy,edge,srcH,0,dy,tile,hh);
       ctx.restore();
     }
   };
   side(false);side(true);
 };
 const strip=Math.min(Math.max(1,Math.floor(sh*.12)),Math.max(1,y/scale));
 band(0,y,0,strip);
 band(y,dh,0,sh);
 band(y+dh,h-y-dh,sh-strip,strip);
}
let inspectorBackdropCleanup=null;
function extendInspectorBackdrop(art,dialog){
 const img=art.querySelector('img.gift-model');
 if(!img)return;
 const canvas=document.createElement('canvas');
 canvas.className='gift-backdrop-extension';canvas.setAttribute('aria-hidden','true');
 canvas.hidden=true;
 art.prepend(canvas);
 const draw=()=>{
   // Only Fragment's complete collectible image contains the original backdrop.
   // Telegram sticker/thumbnail fallbacks keep their existing gradient.
   if(!dialog.open||!img.isConnected||!img.complete||!img.naturalWidth||
      !/^https:\/\/nft\.fragment\.com\/gift\//.test(img.currentSrc||img.src)){
     canvas.hidden=true;return;
   }
   const w=art.clientWidth,h=art.clientHeight;
   const iw=img.clientWidth,ih=img.clientHeight;
   if(!w||!h||!iw||!ih)return;
   const dpr=Math.min(window.devicePixelRatio||1,2);
   try{
     canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
     const ctx=canvas.getContext('2d');
     if(!ctx)return;
     ctx.scale(dpr,dpr);
     paintInspectorBackdrop(ctx,img,w,h,iw,ih);
     canvas.hidden=false;
   }catch{canvas.hidden=true}
 };
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(draw):null;
 observer?.observe(art);
 img.addEventListener('load',draw);
 img.addEventListener('error',draw);
 window.addEventListener('resize',draw);
 const cleanup=()=>{
   observer?.disconnect();
   img.removeEventListener('load',draw);
   img.removeEventListener('error',draw);
   window.removeEventListener('resize',draw);
   dialog.removeEventListener('close',cleanup);
   canvas.remove();
   if(inspectorBackdropCleanup===cleanup)inspectorBackdropCleanup=null;
 };
 inspectorBackdropCleanup=cleanup;
 dialog.addEventListener('close',cleanup,{once:true});
 draw();
}

async function giftDetails(g,own){
 if(!own){rememberRecentGift(g);renderDiscovery();}
 inspectorBackdropCleanup?.();
 const seq=++priceRequest;
 const dialog=byId('gift-inspector'),body=byId('inspector-body');
 body.replaceChildren();
 byId('inspector-title').textContent=g.slug;
 const art=adminNode(body,'div','');
 art.className='gift-art deposit-hero';
 giftArtwork(g,art);
 if(!own&&g.sellerBadge){
   const badge=adminNode(body,'details','');badge.className='tb-badge-details';
   adminNode(badge,'summary','✓  Verified seller · '+g.sellerBadge.alias.toUpperCase());
   adminNode(badge,'p',g.sellerBadge.sales+' completed sales · Reviewed by GemBay on '+new Date(g.sellerBadge.since).toLocaleDateString()+'. A badge does not guarantee a sale or transfer.');
 }
 const metrics=adminNode(body,'div','');
 metrics.className='metrics';
 metric(metrics,'Listed price',tonValue(g.price));
 metric(metrics,'Collection floor','…');
 const floor=metrics.lastChild.lastChild;
 const rarityKeys={model:'rarity',backdrop:'backdropRarity',symbol:'symbolRarity'};
 const missingRarity=[];
 const validRarity=n=>Number.isInteger(n)&&n>=0&&n<=1000;
 const traitText=(name,n)=>name+(validRarity(n)?' · '+n/10+'%':'');
 for(const [key,label] of [['collection','Collection'],['model','Model'],['backdrop','Backdrop'],['symbol','Symbol']]){
   const name=trait(g,key);
   if(!name)continue;
   const line=adminNode(body,'div','');
   line.className='attr-line';
   line.dataset.giftTrait=key;
   adminNode(line,'span',label);
   const n=rarityKeys[key]?g.traits?.[rarityKeys[key]]:null;
   const value=adminNode(line,'strong',traitText(name,n));
   if(rarityKeys[key]&&!validRarity(n))missingRarity.push({key,name,value});
 }
 // Older gifts may lack trait rarities. Read the existing public catalog;
 // do not invent percentages or overwrite known Telegram metadata.
 if(missingRarity.length){
   const key=collectionKey(g);
   if(/^[a-z0-9]+$/.test(key)){
     (async()=>{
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
         if(validRarity(n))item.value.textContent=traitText(item.name,n);
       }
     })().catch(()=>{});
   }
 }
 const smart=adminNode(body,'button','Smart Trading · Profit & statistics',()=>openStudio('smart',{id:g.id}));
 smart.className='category gb-wide';
 const chart=adminNode(body,'div','Loading sales…');
 chart.className='sale-chart';
 const actions=byId('inspector-actions');
 actions.replaceChildren();
 if(g.offer){
  adminNode(actions,'button','Share',()=>shareListing(g));
  if(!own){
   adminNode(actions,'button','Price Alert',()=>setPriceWatch(g));
   adminNode(actions,'button','Offer',()=>{dialog.close();bidAction('bid',g)});
   adminNode(actions,'button','Buy',()=>{dialog.close();tradeGift(g,'buy')}).className='buy-button';
  }
 }
 if(own) storageDetails(g,body,actions,dialog);
 addCollectionOfferPanel(g,own,body,dialog);
 actions.hidden=!actions.children.length;
 if(!dialog.open)dialog.showModal();
 extendInspectorBackdrop(art,dialog);
 body.scrollTop=0;
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)art.querySelector('.play-gift')?.click();
 try{
  const data=await giftRequest({action:'prices',id:g.id});
  if(seq!==priceRequest||!dialog.open)return;
  floor.textContent=tonValue(data.floor);
  chart.replaceChildren();
  adminNode(chart,'strong','Price history');
  const tabs=adminNode(chart,'div','');
  tabs.className='chart-tabs gb-switch';
  const plot=adminNode(chart,'div','');
  for(const key of ['gift','collection']){
   const button=adminNode(tabs,'button',key==='gift'?'This gift':'Collection',()=>{
    for(const child of tabs.children)child.setAttribute('aria-pressed',String(child===button));
    plotSales(plot,data[key]);
   });
  }
  tabs.firstChild.click();
 }catch(e){
  floor.textContent='—';chart.textContent=e.message;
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
