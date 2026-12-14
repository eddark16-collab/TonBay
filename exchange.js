let member={stars:[],bids:[]},onlyFavorites=false,hubSeq=0,rankSeq=0;
const filterKeys=['collection','model','backdrop','symbol'];
function trait(g,k){return g.traits?.[k] || (k==='collection'?g.slug.split('-')[0]:'')}
function controls(){
 for(const key of filterKeys){
  const el=byId('by-'+key),last=el.value;
  el.length=1;
  const options=new Set(offers.map(g=>trait(g,key)).filter(Boolean));
  for(const t of [...options].sort()) el.add(new Option(t,t));
  if(options.has(last)) el.value=last;
 }
}
function selectGifts(){
 const filtered=offers.filter(g=>(!onlyFavorites||member.stars.includes(g.id))&&filterKeys.every(k=>!byId('by-'+k).value||trait(g,k)===byId('by-'+k).value));
 const sort=byId('gift-sort').value;
 const rarity=g=>g.traits?.rarity??Infinity;
 if(sort==='rare')filtered.sort((a,b)=>rarity(a)-rarity(b));
 else filtered.sort((a,b)=>sort==='desc'?b.price-a.price:a.price-b.price);
 return filtered;
}
function resetFilters(){
 for(const k of filterKeys)byId('by-'+k).value='';
 byId('search').value='';
 byId('gift-sort').value='asc';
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
 grid.textContent='Loading…';
 try{
  const data=await giftRequest({action:'board',period:byId('rank-period').value,side:byId('rank-side').value});
  if(version!==rankSeq)return;
  grid.textContent=data.length?'':'No sales in this period yet.';
  data.forEach((r,i)=>{
    const row=adminNode(grid,'article','');
    adminNode(row,'strong','#'+(i+1)+'  ·  '+(member.code?.startsWith(r.tag)?'You':r.tag));
    adminNode(row,'span',r.sales+' trades · '+formatTon(r.nano));
  });
 }catch(e){grid.textContent=e.message}
}
async function syncMember(action='hub',opts={}){
 if(!window.Telegram?.WebApp?.initData)return;
 const version=++hubSeq;
 try{
  const data=await giftRequest({action,...opts});
  if(version!==hubSeq)return;
  if(!Array.isArray(data.bids))throw Error('Reopen TonBay in Telegram.');
  member=data;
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
async function bidAction(action,b){
 if(trading)return;
 let nano=String(b.amount);
 if(action==='bid'){
  const input=prompt('Offer below '+formatTon(b.price)+' for '+b.slug+' (TON)');
  if(input===null)return;
  const parts=input.trim().replace(',','.').match(/^(\d{1,5})(?:\.(\d{1,9}))?$/);
  if(!parts)return alert('Enter a valid amount.');
  nano=BigInt(parts[1]+(parts[2]||'').padEnd(9,'0')).toString();
  if(+nano<=0||+nano>=b.price)return alert('Enter a positive offer below the list price.');
 }
 const label=action==='acceptBid'?'Sell '+b.slug+'? After the 2% fee you receive '+formatTon(BigInt(nano)-BigInt(nano)/50n):
 action==='bid'?'Reserve '+formatTon(nano)+' for up to 24 hours? If accepted, you buy '+b.slug+' in Storage. Gift delivery is manual.':
 (action==='cancelBid'?'Cancel':'Decline')+' offer for '+b.slug+'?';
 if(!confirm(label))return;
 trading=true;
 try{
  const r=await giftRequest({action,id:b.item||b.id,ref:b.offer||b.id,nano});
  if(r.result!=='ok')alert(({duplicate:'You already have an offer. Cancel it before replacing it.',limit:'Offer limit reached. Try later.',insufficient:'Insufficient available TON.'})[r.result]||'Offer unavailable. Refreshing…');
  else if(action==='bid')marketTab('bids');
 }catch(e){alert(e.message)}
 finally{await Promise.allSettled([refreshBalance(),refreshGifts(),syncMember()]);trading=false}
}
const giftColor=(v,fallback)=>Number.isInteger(v)&&v>=0&&v<=16777215?'#'+v.toString(16).padStart(6,'0'):fallback;
function giftArtwork(g,art){
 art.textContent='🎁';
 const t=g.traits||{};
 art.style.background='radial-gradient(circle,'+giftColor(t.color,'#275686')+','+giftColor(t.edge,'#0d223c')+')';
 if(t.preview){
  const img=new Image();
  img.loading='lazy';img.alt=g.slug;img.className='gift-model';
  img.onerror=()=>{img.remove();art.prepend('🎁')};
  img.src='/api/gifts?media='+g.id+'&kind=thumb';
  art.replaceChildren(img);
 }
 if(t.animated){
  const play=adminNode(art,'button','▶',()=>{
    if(art.querySelector('iframe'))return;
    const frame=document.createElement('iframe');
    frame.title='Gift animation';
    frame.sandbox='allow-scripts';
    frame.src='/gift-player.html#'+g.id;
    frame.onload=async()=>{
      try{
       const r=await fetch('/api/gifts?media='+g.id+'&kind=animation');
       if(!r.ok)throw Error();
       frame.contentWindow.postMessage(await r.json(),'*');
      }catch{frame.remove();play.disabled=false}
    };
    play.disabled=true;
    art.append(frame);
    setTimeout(()=>{frame.remove();play.disabled=false},5500);
  });
  play.className='play-gift';play.ariaLabel='Play animation';
 }
}
function decorateGift(g,card,own){
 const art=card.querySelector('.gift-art'),t=g.traits||{};
 giftArtwork(g,art);
 const open=()=>giftDetails(g,own);
 art.onclick=e=>{if(!e.target.closest('button'))open()};
 const title=card.querySelector('.gift-name');
 title.replaceChildren();
 adminNode(title,'button',g.slug+'  ›',open);
 if(g.offer)adminNode(card,'button','Share',()=>shareListing(g)).className='listing-share';
 if(!own){
  const liked=member.stars.includes(g.id);
  const heart=adminNode(art,'button',liked?'♥':'♡',()=>syncMember('favorite',{id:g.id,on:!liked}));
  heart.className='heart';heart.ariaLabel='Favorite';heart.setAttribute('aria-pressed',String(liked));
  const bid=adminNode(card,'button','Make offer',()=>bidAction('bid',g));
  bid.className='make-offer';
 }
 const details=[t.model,t.backdrop,t.symbol].filter(Boolean);
 if(t.rarity!=null)details.push('Model '+t.rarity/10+'%');
 const prices=[...offers,...storedGifts].filter(x=>x.price&&trait(x,'collection')===trait(g,'collection')).map(x=>x.price);
 const tag=card.querySelector('.gift-label');
 tag.textContent=trait(g,'collection');
 const note=document.createElement('div');
 note.className='traits';
 note.textContent=details.join(' · ');
 if(prices.length)adminNode(note,'strong','Floor '+formatTon(Math.min(...prices)));
 card.querySelector('.gift-name').after(note);
}
async function reconcile(){
 const box=byId('backing');
 box.textContent='Checking TON reserves…';
 try{
  const r=await depositApi({action:'reserves'});
  box.replaceChildren();
  const delta=r.walletNano==null?null:BigInt(r.walletNano)-BigInt(r.liabilities);
  adminNode(box,'strong',delta===null?'Wallet check unavailable':delta<0?'Shortfall '+formatTon(-delta):'Wallet covers recorded obligations');
  adminNode(box,'p','Wallet '+(r.walletNano==null?'—':formatTon(r.walletNano))+' · Owed incl. holds '+formatTon(r.liabilities));
  adminNode(box,'p','Referral credits '+formatTon(r.rewards)+' · Net fees '+formatTon(r.net));
  const list=adminNode(box,'details','');
  adminNode(list,'summary','Activity log · latest 50');
  for(const x of r.log)adminNode(list,'p',new Date(x.at_time).toLocaleString()+' · '+x.event+' · '+(x.actor||'system')+' → '+x.recipient+(x.amount?' · '+formatTon(x.amount):'')+' · '+x.ref);
 }catch(e){box.textContent=e.message}
}
function dispatchAlerts(){giftRequest({action:'flush'}).catch(()=>{})}
