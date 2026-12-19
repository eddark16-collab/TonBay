(()=>{
 const dialog=byId('tb-panel'),body=byId('tb-content'),node=adminNode;
 const req=(op,data={})=>giftRequest({action:'trust',op,...data});
 const time=at=>new Date(at).toLocaleString(undefined,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const titles={welcome:'Welcome to GemBay',sales:'Sales history',inbox:'Notifications',seller:'Seller verification',review:'Sellers & launch'};
 const key='tonbay-welcome-1-'+(tg?.initDataUnsafe?.user?.id||'session');
 let mode,seq=0,unreadSeq=0;
 const block=(cls='tb-card')=>{const a=node(body,'article','');a.className=cls;return a};
 const copy=(a,t)=>node(a,'p',t);
 const go=url=>{if(tg?.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener')};
 const action=(a,label,fn,primary=false)=>{
   const b=node(a,'button',label,async()=>{
     if(b.disabled)return;
     b.disabled=true;
     try{await fn()}catch(e){if(dialog.open&&b.isConnected)copy(a,e.message||'Please try again.')}
     finally{b.disabled=false}
   });
   if(primary)b.className='tb-primary';
   if(mode==='review'&&/^(Revoke|Decline)$/.test(label))b.classList.add('gb-admin-danger');
   return b;
 };
 const closeAnd=fn=>{dialog.close();fn()};
 function welcome(){
   const hero=block('tb-hero');
   const logo=node(hero,'img','');logo.src='/gembay-sapphire.webp';logo.alt='';
   node(hero,'strong','GemBay');
   copy(hero,'Trade Telegram gifts with TON.');
   const list=block('tb-steps');
   for(const [i,label,text] of [
    ['01','Explore the market','Check recent sales and the collection floor.'],
    ['02','Trade inside Storage','Purchased gifts stay with @Gembaybot until you request a manual withdrawal.'],
    ['03','Review the costs','The standard seller fee is 2%. Telegram may charge Stars or delay transfers.']
   ]){
     const row=node(list,'div','');node(row,'span',i);
     const detail=node(row,'div','');node(detail,'strong',label);copy(detail,text);
   }
   action(body,'Explore marketplace',()=>closeAnd(()=>document.querySelector('.bottom-tabs button').click()),true);
   const links=block('tb-links');
   action(links,'GemBay News',()=>go('https://t.me/tonbaynews'));
   action(links,'Help & terms',()=>closeAnd(()=>openClub('help')));
   try{localStorage.setItem(key,'shown')}catch{}
 }
 async function report(page=0){
   const response=await fetch('/api/gifts?report=sales&page='+page,{signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error('Sales data unavailable.');
   const result=await response.json();
   if(!Array.isArray(result.history))throw Error('Sales data unavailable.');
   byId('tb-volume').textContent=formatTon(result.volume)+' volume';
   byId('tb-count').textContent=result.sales+(result.sales===1?' sale':' sales')+'  ›';
   return result;
 }
 async function sales(page,version){
   const data=await report(page);
   if(version!==seq)return;
   const stats=block('tb-totals');
   for(const [label,amount,count] of [['All time',data.volume,data.sales],['Last 24h',data.dayVolume,data.daySales]]){
     const a=node(stats,'div','');node(a,'small',label);node(a,'strong',formatTon(amount));
     node(a,'span',count+(count===1?' sale':' sales'));
   }
   const heading=block('tb-line');node(heading,'strong','Completed sales');node(heading,'small',data.listed+' listed');
   if(!data.history.length){
     const a=block();node(a,'strong','No completed sales yet');
     copy(a,'When a gift sells, its price and sale time will appear here. Buyer and seller identities stay private.');
     action(a,'Open Storage',()=>closeAnd(()=>byId('storage-tab').click()));
   }
   for(const sale of data.history){
     const row=block('tb-line tb-sale'),art=node(row,'div','');art.className='gift-art';
     giftArtwork({slug:sale.slug},art);
     const desc=node(row,'div','');node(desc,'strong',sale.slug);node(desc,'small',time(sale.at));
     node(row,'b',formatTon(sale.nano));
   }
   const pager=block('tb-links');
   if(page)action(pager,'Newer',()=>trustPanel('sales',page-1));
   if((page+1)*15<data.sales)action(pager,'Older',()=>trustPanel('sales',page+1));
 }
 function badge(n){
   for(const id of ['tb-unread','activity-unread']){const el=byId(id);if(el){el.hidden=!n;el.textContent=n>99?'99+':String(n);}}
 }
 async function messages(through=null){
   const ticket=++unreadSeq;
   const data=await req(through?'seen':'inbox',through?{through}:{});
   if(ticket===unreadSeq)badge(data.unread);
   return data;
 }
 window.getActivityNotifications=messages;
 async function inbox(through,version){
   const data=await messages(through);
   if(version!==seq)return;
   const top=block('tb-line');
   node(top,'strong',data.unread?data.unread+' unread':'Up to date');
   if(data.unread&&data.items.length)action(top,'Mark all read',()=>trustPanel('inbox',data.items[0].id));
   if(!data.items.length)copy(block(),'Updates about purchases, sales, offers and withdrawals will appear here.');
   else{
     for(const msg of data.items){
       const el=block('tb-notice'+(msg.read?'':' fresh'));
       node(el,'strong',msg.body);node(el,'small',time(msg.at));
     }
     if(data.items.length===50)copy(body,'Showing your latest 50 notifications.');
   }
   action(body,'Telegram notifications',()=>closeAnd(()=>{byId('profile-tab').click();byId('alert-switch').scrollIntoView({block:'center'})}));
 }
 async function seller(version){
   const data=await req('status');if(version!==seq)return;
   const card=block();
   node(card,'strong',({none:'Apply for a seller badge',pending:'Awaiting review',verified:'✓ Verified seller',revoked:'Badge inactive'})[data.state]);
   copy(card,'The custodian reviews your Telegram account and gift history. Approved listings show an anonymous seller code, completed sales and review date.');
   if(data.state==='none'||data.state==='revoked'){
     if(data.state==='revoked')copy(card,'Reapplication is available 24 hours after a decision.');
     action(card,'Request review',async()=>{
       if(!confirm('Share your Telegram ID and trading history with the GemBay admin for review?'))return;
       const result=await req('request');
       if(result.state==='revoked')throw Error('Try again after the waiting period.');
       await trustPanel('seller');
     },true);
   }
   action(body,'Contact @Gembaybot',()=>go('https://t.me/Gembaybot'));
 }
 const monitorText=state=>{
   if(!state?.checked||Date.now()-Date.parse(state.checked)>12*60000)return 'Automatic reserve check overdue. Verify manually.';
   return ({short:'Reserve shortfall',covered:'Reserves covered',unknown:'Wallet unavailable'})[state.status]+' · '+time(state.checked);
 };
 window.checkReserveStatus=async()=>{
   const el=byId('tb-monitor');
   try{
     const data=await req('review');el.textContent=monitorText(data.reserve);
     el.classList.toggle('warning',data.reserve?.status!=='covered'||el.textContent.includes('overdue'));
   }catch{el.textContent='Automatic check unavailable.'}
 };
 async function review(version){
   const data=await req('review');if(version!==seq)return;
   const stats=block();
   node(stats,'strong',data.listed+' listings · Goal 5–10');
   copy(stats,data.available+' unlisted, subject to final checks · '+data.cooling+' in cooldown');
   copy(stats,monitorText(data.reserve));
   copy(stats,data.blocks+' circular referral credits prevented');
   const promo=block();node(promo,'strong','@tonbaynews');
   const post=data.invite;
   if(post?.state==='posted')action(promo,'View published invitation',()=>go('https://t.me/tonbaynews/'+post.posted_id));
   else if(['ready','permission','unavailable'].includes(post?.state)){
     const bot=member.link?new URL(member.link).pathname.slice(1):'';
     copy(promo,'The bot needs Post Messages permission in @tonbaynews. The invitation links to the free 20-person beta.');
     if(/^[a-zA-Z0-9_]+$/.test(bot))action(promo,'Add @'+bot+' to channel',()=>go('https://t.me/'+bot+'?startchannel&admin=post_messages'));
     action(promo,'Post beta invitation',async()=>{
       if(!confirm('Send the beta invitation once to @tonbaynews?'))return;
       const result=await req('post');
       if(result.state==='permission')throw Error('Enable Post Messages for your bot in this channel.');
       await trustPanel('review');
     });
   }else copy(promo,'Check Telegram for delivery before taking further action.');
   action(promo,'Invite sellers via Telegram',()=>{
     if(!member.link)throw Error('Wait for your invite link to load.');
     const url=new URL(member.link);url.searchParams.set('startapp','beta');
     go('https://t.me/share/url?url='+encodeURIComponent(url)+'&text='+encodeURIComponent('Have a transferable Telegram gift? Join the GemBay closed beta as a seller. Applying is free. The standard seller fee is 2%. Withdrawals are processed manually.'));
   });
   action(promo,'Contact a partner channel',()=>{
     if(!member.link)throw Error('Wait for the invite link to load.');
     const url=new URL(member.link);url.searchParams.set('startapp','beta');
     go('https://t.me/share/url?url='+encodeURIComponent(url)+'&text='+encodeURIComponent('Hi! I run GemBay, a Telegram Mini App for gift collectors. Would you be interested in trying our closed beta and sharing your feedback? We would love to work with your channel. You can find our updates at @tonbaynews.'));
   });
   const header=block('tb-line');node(header,'strong','Seller reviews');node(header,'small',data.sellers.length+' accounts');
   if(!data.sellers.length)copy(block(),'No seller requests yet.');
   for(const s of data.sellers){
     const el=block();
     node(el,'strong','ID '+s.id+' · '+s.state);
     copy(el,s.gifts+' stored · '+s.sales+' sales · '+time(s.updated));
     const decide=async op=>{
       if(!confirm((op==='verify'?'Confirm you verified this Telegram ID and its trading history. Grant':'Remove or decline')+' seller badge for '+s.id+'?'))return;
       await req(op,{target:s.id});await trustPanel('review');
     };
     const row=node(el,'div','');row.className='tb-links';
     if(s.state==='pending')action(row,'Verify',()=>decide('verify'),true);
     action(row,s.state==='verified'?'Revoke':'Decline',()=>decide('revoke'));
   }
 }
 dialog.addEventListener('close',()=>{seq++});
 window.trustPanel=async function trustPanel(next,arg){
   const version=++seq;
   mode=next;
   byId('tb-title').textContent=titles[mode];dialog.dataset.mode=mode;
   body.replaceChildren();
   if(!dialog.open)dialog.showModal();
   dialog.scrollTop=0;
   if(mode==='welcome')return welcome();
   const art={
     sales:['Present','Gift','Coins','TON'],inbox:['Sapphire','GemBay','Bell','Alerts'],
     seller:['UserRound','Seller','BadgeCheck','Review'],review:['Users','Sellers','ShieldCheck','Review']
   };
   body.append(GemSheets.route(...art[mode]));
   const pending=copy(body,'Loading…');
   try{
     if(mode==='sales')await sales(arg||0,version);
     else if(mode==='inbox')await inbox(arg,version);
     else if(mode==='seller')await seller(version);
     else if(mode==='review')await review(version);
   }catch(e){
     if(version!==seq)return;
     copy(body,e.message||'Unable to load.');action(body,'Retry',()=>trustPanel(next,arg));
   }finally{pending.remove()}
 };
 report().catch(()=>{});
 if(tg?.initData){
   messages().catch(()=>{});
   let seen=false;
   try{seen=!!localStorage.getItem(key)}catch{}
   if(!seen&&!new URLSearchParams(tg.initData).has('start_param')){
     Promise.allSettled([initialGifts,initialMarket,window.gemBayRevealed]).then(()=>{
       if(!document.querySelector('dialog[open]')&&byId('market').classList.contains('active')&&!trading&&byId('deposit-modal').style.display==='none')trustPanel('welcome');
     });
   }
   const refresh=()=>{
     if(document.hidden||document.querySelector('dialog[open]')||trading)return;
     messages().catch(()=>{});
     if(byId('market').classList.contains('active'))report().catch(()=>{});
   };
   setInterval(refresh,60000);
   document.addEventListener('visibilitychange',refresh);
 }
})();
