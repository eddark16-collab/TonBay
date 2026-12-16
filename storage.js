let storageTimer, showTransfers=false;

function storageStatus(message) {
  byId('storage-status').textContent=message;
  for(const id of ['add-gift','gift-storage','storage-count']) byId(id).hidden=!!message;
  if(message) clearTimeout(storageTimer);
}

function toggleGiftHelp(open=!byId('gift-help').open) {
  const dialog=byId('gift-help');
  if(open){if(byId('gift-storage').hidden)return;if(!dialog.open)dialog.showModal();}
  else if(dialog.open)dialog.close();
  dialog.onclose=()=>byId('add-gift').setAttribute('aria-expanded','false');
  byId('add-gift').setAttribute('aria-expanded',String(dialog.open));
}
function openGiftRecipient(){
  if(byId('gift-storage').hidden)return;
  watchGiftDeposit();
  const url='https://t.me/Gembaybot';
  if(window.Telegram?.WebApp?.openTelegramLink)window.Telegram.WebApp.openTelegramLink(url);
  else window.open(url,'_blank','noopener');
}

function openTransfers() {
  showTransfers=true;
  byId('storage-tab').click();
}

function updateStorage() {
  const select=byId('storage-collection'), last=select.value;
  const collections=new Set(storedGifts.map(g=>trait(g,'collection')));
  select.length=1;
  for(const name of [...collections].sort()) select.add(new Option(name,name));
  if(collections.has(last)) select.value=last;
  byId('storage-tools').hidden=!storedGifts.length;
  byId('add-gift').hidden=!storedGifts.length;
  byId('storage-count').textContent=storedGifts.length;
  renderStorage();
  const admin=byId('gift-admin');
  if(showTransfers && !admin.hidden) {
    admin.open=true;
    admin.scrollIntoView({block:'start'});
  }
  showTransfers=false;
}

function giftState(g) {
  if(g.deal) return 'deal';
  if(g.offer) return 'listed';
  if(g.delivery!=='stored') return 'pending';
  return g.next_transfer_date*1000>Date.now()?'locked':'stored';
}

function lockTime(seconds) {
  const minutes=Math.max(1,Math.ceil((seconds*1000-Date.now())/60000));
  const hours=Math.floor(minutes/60);
  if(hours>=24) return Math.floor(hours/24)+'d '+hours%24+'h';
  return (hours?hours+'h ':'')+minutes%60+'m';
}

function clearStorageFilters() {
  for(const id of ['storage-search','storage-sort','storage-collection','storage-state']) byId(id).value='';
  renderStorage();
}

function renderStorage() {
  clearTimeout(storageTimer);
  if(typeof storageSearchTimer!=='undefined')clearTimeout(storageSearchTimer);
  const grid=byId('stored-grid');
  const query=byId('storage-search').value.toLowerCase().replace(/[\s#-]/g,'');
  const collection=byId('storage-collection').value, status=byId('storage-state').value;
  const sort=byId('storage-sort').value;
  for(const select of byId('storage-tools').querySelectorAll('select')) {
    (select.closest('label')||select).classList.toggle('filtered',!!select.value);
  }
  const items=storedGifts.filter(g=>{
    const name=trait(g,'collection');
    return (!collection||name===collection) && (!status||giftState(g)===status) &&
      [g.slug,name].some(s=>s.toLowerCase().replace(/[\s#-]/g,'').includes(query));
  });
  if(sort==='name') items.sort((a,b)=>a.slug.localeCompare(b.slug,undefined,{numeric:true}));
  if(sort==='number') items.sort((a,b)=>a.slug.split('-')[1]-b.slug.split('-')[1]);
  if(sort==='price') items.sort((a,b)=>b.price-a.price);
  if(!storedGifts.length && grid.querySelector('.storage-pepe-empty'))return;
  grid.replaceChildren();
  if(!items.length) {
    const empty=adminNode(grid,'div','');
    empty.className='market-empty';
    if(storedGifts.length) {
      adminNode(empty,'strong','No matching gifts');
      adminNode(empty,'span','Try another name, number or filter.');
      adminNode(empty,'button','Clear filters',clearStorageFilters);
    } else {
      empty.classList.add('storage-pepe-empty');
      const art=adminNode(empty,'div','');art.className='storage-pepe-art';
      const sparkles=adminNode(art,'div','');sparkles.className='pepe-sparkles';sparkles.setAttribute('aria-hidden','true');
      for(let i=0;i<5;i++) adminNode(sparkles,'span','✦');
      const player=adminNode(art,'div','');player.className='pepe-nft-player';
      art.tabIndex=0;art.setAttribute('role','button');art.setAttribute('aria-label','Play with Plush Pepe');
      const bounce=()=>{if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;art.classList.remove('pepe-tapped');void art.offsetWidth;art.classList.add('pepe-tapped');};
      art.addEventListener('click',bounce);
      art.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();bounce();}});
      art.addEventListener('animationend',e=>{if(e.animationName==='pepeTap')art.classList.remove('pepe-tapped');});
      const fallback=document.createElement('img');fallback.onerror=()=>{
        fallback.onerror=null;
        fallback.src='/gembay-sapphire.webp';
        fallback.className='storage-sapphire';
        fallback.alt='';
        art.setAttribute('aria-label','Animate GemBay logo');
      };
      fallback.src='https://cdn.changes.tg/gifts/models/Plush%20Pepe/png/Original.png';fallback.alt='Plush Pepe';player.append(fallback);

      if(window.lottie&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        const animation=window.lottie.loadAnimation({container:player,renderer:'svg',loop:true,autoplay:true,path:'https://cdn.changes.tg/gifts/models/Plush%20Pepe/lottie/Original.json'});
        animation.addEventListener('DOMLoaded',()=>{fallback.onerror=null;fallback.remove();art.setAttribute('aria-label','Play with Plush Pepe')});
        const observer=new MutationObserver(()=>{if(!player.isConnected){animation.destroy();observer.disconnect();}});
        observer.observe(grid,{childList:true});
      }
      adminNode(empty,'strong','Your storage is empty');
      adminNode(empty,'span','Give your first collectible a home!');
      const deposit=adminNode(empty,'button','Deposit Gift',()=>toggleGiftHelp(true));deposit.className='buy-button storage-deposit-cta';
    }
  }
  for(const g of items) storageCard(grid,g);
  // Update labels in place so playing animations and keyboard focus are preserved.
  const locked=items.filter(g=>giftState(g)==='locked');
  if(locked.length) {
    const tick=()=>{
      if(!byId('storage').classList.contains('active')) return;
      if(locked.some(g=>giftState(g)!=='locked')) return renderStorage();
      for(const time of grid.querySelectorAll('time')) time.textContent=lockTime(time.dataset.until);
      storageTimer=setTimeout(tick,15000);
    };
    storageTimer=setTimeout(tick,15000);
  }
}

function storageCard(grid,g) {
  const card=adminNode(grid,'article','');
  card.className='gift-card';
  const open=()=>giftDetails(g,true);
  const art=adminNode(card,'div','');
  art.className='gift-art';
  giftArtwork(g,art);
  art.onclick=e=>{if(!e.target.closest('button')) open()};
  const title=adminNode(card,'div','');
  title.className='gift-name';
  const name=adminNode(title,'button',trait(g,'collection'),open);
  name.title=g.slug;
  adminNode(title,'span','#'+g.slug.split('-')[1]).className='serial';
  const row=adminNode(card,'div','');
  row.className='gift-bottom';
  const state=giftState(g);
  const primary=adminNode(row,'button','',open);
  primary.className='category';
  if(state==='deal'){
    primary.textContent=g.deal==='giveaway'?'Giveaway':g.deal==='auction'?'Auction':'Swap';
    primary.onclick=()=>openClub(g.deal==='giveaway'?'home':'deals');
  } else if(state==='stored') {
    primary.className='buy-button';
    primary.textContent='Sell';
    primary.onclick=()=>tradeGift(g,'list');
  } else if(state==='listed') {
    primary.className='buy-button';
    primary.textContent=formatTon(g.price);
    primary.setAttribute('aria-label','Listed at '+primary.textContent+' · Manage listing');
  } else if(state==='locked') {
    primary.classList.add('countdown');
    primary.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>';
    const time=adminNode(primary,'time',lockTime(g.next_transfer_date));
    time.dataset.until=g.next_transfer_date;
    time.dateTime=new Date(g.next_transfer_date*1000).toISOString();
    primary.setAttribute('aria-label','Transfer locked until '+new Date(time.dateTime).toLocaleString());
  } else {
    primary.textContent=g.delivery==='requested'?'Requested':'Approved';
  }
  const more=adminNode(row,'button','…',open);
  more.className='category storage-more';
  more.setAttribute('aria-label','Details and actions for '+g.slug);
}

function storageDetails(g,body,actions,dialog) {
  const info=document.createElement('div');
  info.className='storage-info';
  body.querySelector('.gift-art').after(info);
  const trade=(label,action)=>{
    adminNode(actions,'button',label,()=>{dialog.close();tradeGift(g,action)}).className='buy-button';
  };
  switch(giftState(g)) {
    case 'deal':
      info.textContent='Reserved for '+g.deal+' in the closed beta.';
      adminNode(actions,'button','Manage deal',()=>{dialog.close();openClub(g.deal==='giveaway'?'home':'deals')}).className='buy-button';
      break;
    case 'listed':
      adminNode(actions,'button','Quick Sell',()=>{dialog.close();quickSell(g)}).className='buy-button';
      trade('Edit Price','edit');
      trade('Unlist','cancel');
      break;
    case 'locked':
      info.textContent='Telegram transfer locked until '+new Date(g.next_transfer_date*1000).toLocaleString()+'.';
      break;
    case 'stored':
      trade('Sell','list');
      deliveryButton(actions,g,'request','Withdraw gift');
      break;
    case 'pending':
      info.textContent=g.delivery==='requested'?'Withdrawal requested':'Approved · Manual transfer pending';
      if(g.delivery==='requested') deliveryButton(actions,g,'undo','Cancel request');
      break;
  }
  giftLink(info,g);
}
