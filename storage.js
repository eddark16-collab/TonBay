let storageTimer, showTransfers=false;

function storageStatus(message) {
  byId('storage-status').textContent=message;
  for(const id of ['add-gift','gift-storage','storage-count']) byId(id).hidden=!!message;
  if(message) clearTimeout(storageTimer);
}

function toggleGiftHelp(open=byId('gift-help').hidden) {
  byId('gift-help').hidden=!open;
  byId('add-gift').setAttribute('aria-expanded',String(open));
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
      art.innerHTML=`<svg viewBox="0 0 220 180" width="180" height="148" role="img" aria-label="A happy Pepe frog holding a heart"><defs><radialGradient id="pepeGlow"><stop stop-color="#38aaff" stop-opacity=".22"/><stop offset="1" stop-color="#38aaff" stop-opacity="0"/></radialGradient></defs><ellipse cx="110" cy="95" rx="105" ry="85" fill="url(#pepeGlow)"/><g class="pepe-bob" stroke="#183c2b" stroke-width="3" stroke-linejoin="round"><path d="M52 169 Q48 124 78 112 L142 112 Q173 125 170 169Z" fill="#3879ac"/><path d="M46 82 Q35 56 56 39 Q68 28 85 40 Q109 22 132 40 Q151 27 166 44 Q183 62 174 85 Q185 112 160 127 Q111 147 61 124 Q38 109 46 82Z" fill="#76ad49"/><path d="M49 76 Q49 44 77 46 Q99 45 105 73 Q77 83 49 76Z M115 73 Q121 45 146 46 Q169 48 171 76 Q143 83 115 73Z" fill="#eaf0cf"/><g class="pepe-eyes" fill="#182b22" stroke="none"><ellipse cx="82" cy="65" rx="6" ry="10"/><ellipse cx="139" cy="65" rx="6" ry="10"/></g><path d="M48 95 Q75 108 110 102 Q144 108 174 95 Q166 124 111 127 Q57 124 48 95Z" fill="#b6c96a"/><path d="M56 101 Q111 124 166 101" fill="none" stroke="#684b34" stroke-width="5" stroke-linecap="round"/><g class="pepe-heart"><path d="M110 158 C95 145 69 131 69 111 C69 90 95 85 110 104 C125 85 151 90 151 111 C151 131 125 145 110 158Z" fill="#f64d68" stroke="#a52e48"/><path d="M79 110 Q80 99 92 99" stroke="#ffb1bd" stroke-width="4" fill="none" stroke-linecap="round"/></g><path d="M52 131 Q62 116 79 124 Q91 132 84 143 Q73 152 58 145Z M168 131 Q158 116 141 124 Q129 132 136 143 Q147 152 162 145Z" fill="#76ad49"/></g></svg>`;
      adminNode(empty,'strong','Your storage is empty');
      adminNode(empty,'span','Give your first collectible a home!');
      adminNode(empty,'button','Deposit Gift',()=>{toggleGiftHelp(true);byId('gift-help').scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});});
    }
  }
  for(const g of items) storageCard(grid,g);
  // Update labels in place so playing animations and keyboard focus are preserved.
  const locked=storedGifts.filter(g=>giftState(g)==='locked');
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
  if(state==='stored') {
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
    case 'listed':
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
