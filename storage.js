let storageTimer, showTransfers=false;
let listedOnly=false;
const storageActive=()=>byId('storage').classList.contains('active');

function storageStatus(message) {
  byId('storage-status').textContent=message;
  byId('gift-storage').hidden=!!message;
  for(const b of document.querySelectorAll('.storage-heading nav button')) b.disabled=!!message;
  if(message) {
    clearTimeout(storageTimer);
    toggleGiftHelp(false);
    byId('storage-picker').close();
  }
}

// Both pages use the same live offer buttons, reserved balance and expiry state.
function storageView(view) {
  for(const button of document.querySelectorAll('.storage-heading nav button')){
    const id=button.getAttribute('aria-controls');
    const selected=id==='storage-'+view;
    byId(id).hidden=!selected;
    button.setAttribute('aria-pressed',String(selected));
  }
  const bids=byId('market-bids');
  const host=byId(view==='offers'?'storage-offers':'market-offers-slot');
  if(bids.parentElement!==host){
    host.append(bids);
    bids.hidden=view!=='offers' && byId('switch-bids').getAttribute('aria-pressed')!=='true';
  }
  if(view==='offers') syncMember();
  if(view==='activity') loadPersonalTrades(byId('storage-trades'));
  if(view==='gifts' && !byId('gift-storage').hidden) renderStorage();
  byId('wallet-nfts').hidden=view!=='gifts'||!connectedWallet?.account;
}

function refreshStorageView() {
  if(!byId('storage-offers').hidden) syncMember();
  if(!byId('storage-activity').hidden) loadPersonalTrades(byId('storage-trades'));
  refreshGifts();
}

function storageListing(listed,resetFilters=false) {
  listedOnly=listed;
  byId('storage-unlisted').setAttribute('aria-pressed',String(!listed));
  byId('storage-listed').setAttribute('aria-pressed',String(listed));
  byId('storage-state').hidden=listed;
  byId('storage-state').value='';
  if(resetFilters)clearStorageFilters();
  else renderStorage();
}

function toggleStorageLayout() {
  const list=byId('stored-grid').classList.toggle('storage-list');
  byId('storage-layout').setAttribute('aria-pressed',String(list));
}

function toggleStorageFilters() {
  const more=byId('storage-more-filters');
  more.hidden=!more.hidden;
  byId('storage-filter').setAttribute('aria-expanded',String(!more.hidden));
}

function toggleGiftHelp(open=!byId('gift-help').open) {
  const dialog=byId('gift-help');
  if(open){
    if(byId('gift-storage').hidden||!marketReady||!storageActive())return;
    giftSource('telegram');
    if(!depositKnown)byId('deposit-watch-status').textContent='';
    if(!dialog.open)dialog.showModal();
    dialog.querySelector('.sheet-scroll').scrollTop=0;
  }else if(dialog.open)dialog.close();
  byId('add-gift').setAttribute('aria-expanded',String(dialog.open));
}

function giftSource(source){
  const dialog=byId('gift-help');
  const wallet=source==='blockchain';
  dialog.dataset.source=source;
  for(const button of dialog.querySelectorAll('.storage-switch button')){
    const id=button.getAttribute('aria-controls');
    const selected=id==='source-'+source;
    byId(id).hidden=!selected;
    button.setAttribute('aria-pressed',String(selected));
  }
  byId('deposit-origin').textContent=wallet?'Wallet':'Gift';
  byId('deposit-gift-action').hidden=wallet;
  byId('deposit-wallet-action').hidden=!wallet;
  byId('deposit-watch-status').hidden=wallet;
  updateStorageWallet(connectedWallet);
  dialog.querySelector('.sheet-scroll').scrollTop=0;
}

let awaitingStorageWallet=false;
function showStorageWallet(){
  const inventory=byId('wallet-nfts');
  inventory.hidden=false;
  inventory.open=true;
  inventory.scrollIntoView({block:'start'});
}

function updateStorageWallet(wallet){
  const connected=!!wallet?.account;
  byId('wallet-nfts').hidden=!connected||byId('storage-gifts').hidden;
  byId('deposit-wallet-action').textContent=connected?'View wallet NFTs':'Connect wallet';
  byId('storage-wallet-state').textContent=connected?
    'Wallet connected. You can view your NFTs without transferring them.':
    'Use the wallet that holds your NFT.';
  if(connected && awaitingStorageWallet){
    awaitingStorageWallet=false;
    if(storageActive() && !byId('storage-gifts').hidden)showStorageWallet();
  }
}

async function openStorageWallet(){
  toggleGiftHelp(false);
  if(connectedWallet?.account){
    showStorageWallet();
    await loadInventory(connectedWallet);
    return;
  }
  if(!tonConnectUI?.openModal)return alert('Wallet connection unavailable. Reopen GemBay to try again.');
  awaitingStorageWallet=true;
  try{await tonConnectUI.openModal()}
  catch{
    awaitingStorageWallet=false;
    alert('Could not open the wallet. Try again in Settings.');
  }
}

function openGiftRecipient(){
  if(byId('gift-storage').hidden||!marketReady||byId('source-telegram').hidden)return;
  watchGiftDeposit();
  const url='https://t.me/Gembaybot';
  if(window.Telegram?.WebApp?.openTelegramLink)window.Telegram.WebApp.openTelegramLink(url);
  else window.open(url,'_blank','noopener');
}

async function checkStorageNow(){
  const button=byId('check-gift');
  if(button.disabled)return;
  button.disabled=true;
  try{
    await refreshGifts();
    if(!byId('gift-storage').hidden){
      storageListing(false,true);
      toggleGiftHelp(false);
    }
  }finally{button.disabled=false}
}

function openTransfers() {
  showTransfers=true;
  byId('storage-tab').click();
}

function storageOptions(id,items,key){
  const select=byId(id),previous=select.value;
  const values=new Set(items.map(g=>trait(g,key)).filter(Boolean));
  select.length=1;
  for(const name of [...values].sort()) select.add(new Option(name,name));
  if(values.has(previous))select.value=previous;
}

function storageTraits(){
  const collection=byId('storage-collection').value;
  const gifts=storedGifts.filter(g=>!collection||trait(g,'collection')===collection);
  storageOptions('storage-model',gifts,'model');
  storageOptions('storage-backdrop',gifts,'backdrop');
}

function updateStorage() {
  storageOptions('storage-collection',storedGifts,'collection');
  storageTraits();
  const listed=storedGifts.filter(g=>giftState(g)==='listed').length;
  byId('storage-count').textContent=storedGifts.length-listed;
  byId('storage-listed-count').textContent=listed;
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
  byId('storage-search').value='';
  for(const select of byId('storage-tools').querySelectorAll('select'))select.value='';
  storageTraits();
  renderStorage();
}

// Use the original Plush Pepe artwork in the empty state and the Telegram guide.
class PlushPepe extends HTMLElement {
  connectedCallback(){
    this.interactive=this.hasAttribute('interactive');
    if(this.interactive){
      this.removeAttribute('aria-hidden');
      this.setAttribute('role','button');
      this.setAttribute('aria-label','Play with Plush Pepe');
      this.tabIndex=0;
      this.addEventListener('click',this.tap);
      this.addEventListener('pointerdown',this.tap);
      this.addEventListener('keydown',this.activate);
    }else this.setAttribute('aria-hidden','true');
    this.poster=new Image();
    this.poster.alt='';
    this.poster.loading='lazy';
    this.poster.src='/plush-pepe.png';
    this.replaceChildren(this.poster);
    if(!window.lottie || !window.IntersectionObserver)return;
    this.motion=matchMedia('(prefers-reduced-motion: reduce)');
    this.visibility=new IntersectionObserver(([entry])=>{
      this.visible=entry.isIntersecting;
      this.sync();
    });
    this.visibility.observe(this);
    this.motion.addEventListener('change',this.sync);
    document.addEventListener('visibilitychange',this.sync);
    document.addEventListener('toggle',this.sync,true);
  }

  tap=e=>{
    if(e.type==='pointerdown' && e.button!==0)return;
    if(e.type==='click' && e.detail!==0 && performance.now()-(this.lastTap||-1000)<650)return;
    this.lastTap=performance.now();
    this.react();
  };
  activate=e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)this.react();}
  };
  react=()=>{
    if(!this.interactive||!this.isConnected)return;
    this.reaction?.cancel();
    for(const a of this.querySelectorAll('.pepe-spark'))a.remove();
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!reduced){
      this.classList.remove('pepe-bounce');
      void this.offsetWidth;
      this.classList.add('pepe-bounce');
      clearTimeout(this.touchTimer);
      this.touchTimer=setTimeout(()=>this.classList.remove('pepe-bounce'),720);
      for(let i=0;i<6;i++){
        const spark=document.createElement('b');spark.className='pepe-spark';spark.setAttribute('aria-hidden','true');spark.textContent=i%2?'✦':'♥';
        const angle=(i*60-90)*Math.PI/180;
        spark.style.setProperty('--dx',Math.cos(angle)*58+'px');spark.style.setProperty('--dy',Math.sin(angle)*58+'px');
        this.append(spark);
        spark.addEventListener('animationend',()=>spark.remove(),{once:true});
      }
      try{this.player?.goToAndPlay(0,true)}catch{}
    }else{
      this.classList.add('pepe-touched');clearTimeout(this.touchTimer);
      this.touchTimer=setTimeout(()=>this.classList.remove('pepe-touched'),450);
    }
    try{window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('light')}catch{}
  };
  sync=()=>{
    const modal=document.querySelector('dialog[open]');
    if(!this.isConnected || !this.visible || document.hidden || this.motion.matches || (modal && !modal.contains(this))){
      this.player?.pause();
      return;
    }
    if(!this.player){
      const stage=document.createElement('span');
      this.append(stage);
      try{
        this.player=window.lottie.loadAnimation({
          container:stage,renderer:'svg',loop:true,autoplay:false,path:'/plush-pepe.json'
        });
      }catch{
        stage.remove();
        return;
      }
      this.player.addEventListener('DOMLoaded',()=>{this.poster.hidden=true});
    }
    this.player.play();
  };

  disconnectedCallback(){
    this.removeEventListener('click',this.tap);
    this.removeEventListener('pointerdown',this.tap);
    this.removeEventListener('keydown',this.activate);
    this.reaction?.cancel();
    clearTimeout(this.touchTimer);
    this.visibility?.disconnect();
    this.motion?.removeEventListener('change',this.sync);
    document.removeEventListener('visibilitychange',this.sync);
    document.removeEventListener('toggle',this.sync,true);
    this.player?.destroy();
    this.player=null;
    this.visible=false;
  }
}
customElements.define('plush-pepe',PlushPepe);

function storageEmpty(parent,heading,copy,label,action){
  const empty=adminNode(parent,'div','');
  empty.className='storage-empty';
  const pepe=document.createElement('plush-pepe');
  const tap=document.createElement('button');
  tap.type='button';
  tap.className='pepe-touch-target';
  tap.setAttribute('aria-label','Play with Plush Pepe');
  tap.append(pepe);
  empty.append(tap);
  tap.addEventListener('click',()=>{
    tap.classList.remove('pepe-pop');
    void tap.offsetWidth;
    tap.classList.add('pepe-pop');
    clearTimeout(tap.pepeTimer);
    tap.querySelector('.pepe-hearts')?.remove();
    const hearts=document.createElement('span');
    hearts.className='pepe-hearts';hearts.setAttribute('aria-hidden','true');
    for(let i=0;i<5;i++){
      const heart=document.createElement('b');heart.textContent=i%2?'✦':'♥';
      heart.style.setProperty('--angle',i*72+'deg');
      heart.style.setProperty('--dx',Math.cos(i*2*Math.PI/5)*65+'px');
      heart.style.setProperty('--dy',Math.sin(i*2*Math.PI/5)*65+'px');
      hearts.append(heart);
    }
    tap.append(hearts);
    tap.pepeTimer=setTimeout(()=>{tap.classList.remove('pepe-pop');hearts.remove()},850);
    try{window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('light')}catch{}
  });
  adminNode(empty,'strong',heading);
  adminNode(empty,'p',copy);
  const button=adminNode(empty,'button',label,action);
  button.className='buy-button';
  return button;
}

function renderStorage() {
  clearTimeout(storageTimer);
  if(typeof storageSearchTimer!=='undefined')clearTimeout(storageSearchTimer);
  const grid=byId('stored-grid');
  const normalize=s=>s.toLowerCase().replace(/[\s#-]/g,'');
  const query=normalize(byId('storage-search').value);
  const status=byId('storage-state').value, sort=byId('storage-sort').value;
  const filters=['collection','model','backdrop'].map(key=>[key,byId('storage-'+key).value]);
  for(const select of byId('storage-tools').querySelectorAll('select')) {
    (select.closest('label')||select).classList.toggle('filtered',!!select.value);
  }
  byId('storage-filter').classList.toggle('filtered',!!status||!!byId('storage-backdrop').value);
  const group=storedGifts.filter(g=>(giftState(g)==='listed')===listedOnly);
  const items=group.filter(g=>
    (!status||giftState(g)===status) &&
    filters.every(([key,value])=>!value||trait(g,key)===value) &&
    [g.slug,trait(g,'collection'),trait(g,'model')].some(s=>normalize(s).includes(query))
  );
  if(sort==='name') items.sort((a,b)=>a.slug.localeCompare(b.slug,undefined,{numeric:true}));
  if(sort==='number') items.sort((a,b)=>a.slug.split('-')[1]-b.slug.split('-')[1]);
  if(sort==='price') items.sort((a,b)=>(b.price||0)-(a.price||0));
  // Keep the player and focus intact on background refreshes.
  if(!storedGifts.length && grid.querySelector('.storage-guide'))return;
  grid.replaceChildren();
  if(!storedGifts.length){
    const help=storageEmpty(grid,'No gifts yet','You can add your gifts through our bot.',
      'How do I add gifts?',()=>toggleGiftHelp(true));
    help.classList.add('storage-guide');
    help.setAttribute('aria-haspopup','dialog');
    help.setAttribute('aria-controls','gift-help');
    return;
  }
  if(!items.length) {
    if(group.length)storageEmpty(grid,'No matching gifts','Try another search or change your filters.','Clear filters',clearStorageFilters);
    else if(listedOnly)storageEmpty(grid,'No listings yet','Choose a gift from Unlisted to sell it.','View unlisted',()=>storageListing(false));
    else storageEmpty(grid,'All gifts are listed','Manage your listings or add another gift.','View listed',()=>storageListing(true));
    return;
  }
  for(const g of items) storageCard(grid,g);
  const locked=items.filter(g=>giftState(g)==='locked');
  if(locked.length){
    const tick=()=>{
      if(!storageActive()) return;
      if(locked.some(g=>giftState(g)!=='locked'))return renderStorage();
      for(const time of grid.querySelectorAll('time'))time.textContent=lockTime(time.dataset.until);
      storageTimer=setTimeout(tick,15000);
    };
    storageTimer=setTimeout(tick,15000);
  }
}

function shareStoredGift(gift){
  if(gift.offer)return shareListing(gift);
  const url='https://t.me/share/url?url='+encodeURIComponent('https://t.me/nft/'+gift.slug);
  if(tg?.openTelegramLink)tg.openTelegramLink(url);
  else window.open(url,'_blank','noopener');
}

function pickStoredGift(action){
  const dialog=byId('storage-picker');
  if(dialog.open||trading||!marketReady||byId('gift-storage').hidden)return;
  const [title,hint]={
    withdraw:['Withdraw a gift','Choose an available gift for manual delivery to your Telegram account. You will confirm before requesting a withdrawal.'],
    sell:['Sell a gift','Choose an available gift to set its price in TON.'],
    share:['Share a gift','Share a public gift or listing link. Ownership stays with you.']
  }[action];
  byId('storage-picker-title').textContent=title;
  byId('storage-picker-hint').textContent=hint;
  const list=byId('storage-choices');
  list.replaceChildren();
  const items=storedGifts.filter(g=>action==='share'||giftState(g)==='stored');
  if(!items.length){
    if(!storedGifts.length)storageEmpty(list,'No gifts yet','Add a collectible to your Storage.','Add gift',()=>{dialog.close();toggleGiftHelp(true)});
    else storageEmpty(list,'No available gifts','Listed, locked and reserved gifts or pending withdrawals are unavailable.','Back to gifts',()=>dialog.close());
  }
  for(const g of items){
    const button=action==='withdraw'?deliveryButton(list,g,'request','Withdraw gift'):adminNode(list,'button','',()=>{
      dialog.close();
      const current=storedGifts.find(item=>item.id===g.id);
      if(!current)return alert('This gift is no longer available.');
      if(action==='share')return shareStoredGift(current);
      if(giftState(current)==='stored')tradeGift(current,'list');
      else alert('This gift is no longer available to list.');
    });
    button.className='storage-choice';
    button.replaceChildren();
    const art=adminNode(button,'span','');art.className='gift-art';giftArtwork(g,art);
    const copy=adminNode(button,'span','');
    adminNode(copy,'strong',trait(g,'collection'));
    adminNode(copy,'small','#'+g.slug.split('-')[1]);
    adminNode(button,'span','›').setAttribute('aria-hidden','true');
  }
  dialog.showModal();
  list.scrollTop=0;
}

for(const id of ['gift-help','storage-picker']){
  const sheet=document.getElementById(id);
  const handle=sheet.querySelector('.sheet-head');
  let startY;
  handle.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.target.closest('button'))return;
    handle.setPointerCapture(event.pointerId);
    startY=event.clientY;
  });
  handle.addEventListener('pointerup',event=>{
    if(handle.hasPointerCapture(event.pointerId) && event.clientY-startY>56)sheet.close();
  });
  sheet.addEventListener('click',event=>{
    if(event.target!==sheet)return;
    const bounds=sheet.getBoundingClientRect();
    if(event.clientY<bounds.top||event.clientX<bounds.left||event.clientX>bounds.right)sheet.close();
  });
  if(id==='gift-help')sheet.addEventListener('close',()=>byId('add-gift').setAttribute('aria-expanded','false'));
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
