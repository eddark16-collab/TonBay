// GemBay Club. The API determines admission, eligibility and balances on every action.
let pulseCache,pulseLoading;
function marketVisible(){
 return !document.hidden && byId('market').classList.contains('active') &&
   !byId('market-browse').hidden && !trading && !document.querySelector('dialog[open]');
}
async function pollMarket(){
 if(!tg?.initData||!marketVisible())return;
 if(byId('live-activity').open)await loadActivity();
 else await fetchPulse().catch(()=>{});
}
async function fetchPulse(){
 if(!pulseLoading)pulseLoading=giftRequest({action:'pulse'}).finally(()=>{pulseLoading=null});
 const data=await pulseLoading;
 if(!Array.isArray(data.events)||!Array.isArray(data.floors))throw Error('Market data unavailable.');
 const changed=pulseCache&&data.revision!==pulseCache.revision;
 pulseCache=data;
 if(changed&&marketVisible())refreshGifts().catch(()=>{});
 document.querySelectorAll('#floor-strip button').forEach(displayChange);
 return data;
}
function displayChange(chip){
 chip.querySelector('span')?.remove();
 const floor=pulseCache?.floors.find(f=>f.name===chip.dataset.collection&&String(f.floor)===chip.dataset.price);
 if(floor?.change==null)return;
 adminNode(chip,'span','  '+(floor.change>0?'+':'')+floor.change+'% · 24h').className=floor.change<0?'negative':'positive';
}

(()=>{
 const box=byId('club'),body=byId('club-body'),message=byId('club-message');
 const title={home:'GemBay Club',deals:'Auctions & swaps',alerts:'Floor alerts',help:'Help & terms',admin:'Beta dashboard',campaign:'News & giveaway'};
 const tabs={home:'Club',deals:'Deals',alerts:'Alerts',help:'Help'};
 const node=adminNode;
 const say=(a,text)=>node(a,'p',text);
 const line=a=>{const row=node(a,'div','');row.className='club-line';return row};
 const card=(heading,copy)=>{
   const a=node(body,'article','');
   if(heading){
     const icons={home:'Gift',deals:'Gavel',alerts:'Bell',help:'LifeBuoy',admin:'Users',campaign:'Megaphone'};
     GemSheets.heading(node(a,'h3',heading),icons[view]);
   }
   if(copy)say(a,copy);
   return a;
 };
 const link=(a,label,handle)=>{
   const x=node(a,'a',label);x.href='https://t.me/'+handle;
   x.target='_blank';x.rel='noopener';
   x.onclick=e=>{if(tg?.openTelegramLink){e.preventDefault();tg.openTelegramLink(x.href)}};
 };
 const input=(a,label,placeholder='',tag='input',max=120)=>{
   const el=node(node(a,'label',label),tag,'');
   el.placeholder=placeholder;el.maxLength=max;
   return el;
 };
 const ask=(op,p={})=>giftRequest({action:'club',op,...p});
 const price=el=>{
   const m=el.value.trim().replace(',','.').match(/^(\d{1,5})(?:\.(\d{1,9}))?$/);
   const n=m?BigInt(m[1])*1000000000n+BigInt((m[2]||'').padEnd(9,'0')):0n;
   if(n<1n||n>10000000000000n)throw Error('Enter a price above zero, up to 10,000 TON.');
   return String(n);
 };
 const localTime=text=>new Date(text).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
 const fee=()=>[120,140,160,180,190,200].includes(window.memberFeeBps)?(window.memberFeeBps/100)+'%':'shown before listing';
 let busy=false,seq=0,view;
 const notify=text=>{message.textContent=text;box.scrollTop=0};
 function button(a,label,run,primary=false){
   const btn=node(a,'button',label,async()=>{
     if(busy)return;
     busy=true;btn.disabled=true;
     try{await run()}
     catch(e){notify(e.message||'Refresh and try again.')}
     finally{busy=false;btn.disabled=false}
   });
   if(primary)btn.className='primary';
   if(['admin','campaign'].includes(view)&&/^(Draw once|Deliver to winner|Start 7-day giveaway)/.test(label))btn.classList.add('gb-admin-danger');
   return btn;
 }
 const share=(text,beta=true)=>{
   if(!member.link)throw Error('Open GemBay in Telegram and wait for your invite link.');
   const dest=new URL(member.link);
   if(beta)dest.searchParams.set('startapp','beta');
   const url='https://t.me/share/url?url='+encodeURIComponent(dest)+'&text='+encodeURIComponent(text);
   if(tg?.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener');
 };
 function guide(){
   const a=card('Need help?','Include a gift name or transaction reference in your ticket. Never share a seed phrase, private key or login code.');
   button(a,'My support tickets',()=>openStudio('tickets'),true);
   link(a,'Contact @GemBaySbot','GemBaySbot');
   const answers=[
    ['Where is my gift?','Use Telegram Transfer to send a unique collectible to @Gembaybot with your sender visible. Check the recipient carefully. Transfers may cost Stars. Refresh Storage after delivery. Do not resend a previously withdrawn gift.'],
    ['Why is my gift locked?','Telegram sets the transfer date. Storage shows your local time when known. A Sell or Fragment option alone does not confirm eligibility. We check the live inventory again before trading. Enable Telegram alerts in Profile for unlock notices.'],
    ['How do I deposit TON?','Use Balance and the exact wallet request on TON mainnet. Network fees apply. If a payment is pending, check History before sending anything else. Never send a second payment to speed it up.'],
    ['Fees and withdrawals','Standard seller fee 2%. Membership tiers reduce it to as little as 1.2%. Your rate is '+fee()+'. A standard 1 TON sale credits 0.98 TON. TON withdrawals start at 0.1 TON. TON and gift withdrawals are reviewed manually, with no guaranteed completion time. Funds are reserved while pending. Cancel queued requests in History, or requested gifts in Storage.'],
    ['Beta terms','GemBay holds gifts and TON for internal trading. Confirming a purchase transfers ownership to GemBay Storage. External delivery requires a separate withdrawal. Check each address, gift and amount. Confirmed trades are final. Blockchain transfers can be irreversible. Do not manipulate trading volume or abuse referrals.'],
    ['Auctions, swaps and rewards','A winning bid grants one hour to confirm payment. No automatic charge. Swaps transfer the two named gifts inside Storage without a TON payment. Points have no cash value. Giveaways are free to enter for approved testers, one entry per account. The custodian draws one winner and delivers the prize manually.'],
    ['Privacy','GemBay uses your Telegram ID, profile details, wallet and transaction records to operate accounts, verify custody and review abuse. The administrator sees applications and feedback. The latest feedback replaces your previous note. Telegram, Supabase, Vercel and TON services process relevant data. Blockchain records are public. Contact support about access or deletion.']
   ];
   for(const [label,copy] of answers){
     const d=node(body,'details','');node(d,'summary',label);say(d,copy);
   }
 }
 function badge(data){
   const el=byId('club-badge');
   el.textContent=data.points>=100?'VIP':data.points+' pts';el.classList.toggle('vip',data.points>=100);
 }
 async function change(op,p,success){
   const request=seq,data=await ask(op,p);
   if(box.open&&request===seq)await openClub(view,data,success);
 }
 function home(data){
   if(data.announcement||data.channel){
     const a=card('GemBay news',data.announcement);
     if(data.channel)link(a,'Open @'+data.channel,data.channel);
   }
   const a=card();
   node(line(a),'strong',data.points+' points').className='club-points';
   const bar=node(a,'div','');bar.className='club-progress';
   node(bar,'div','').style.width=Math.min(100,data.points)+'%';
   say(a,data.points>=100?'VIP · Your badge and market report are unlocked.':'Unlock the VIP badge and market report at 100 points. Points have no cash value.');
   if(data.points>=100)button(a,'View VIP market report',async()=>{
     const request=seq,pulse=await fetchPulse();
     if(request!==seq)return;
     const report=card('VIP report · 24h','Top gifts by completed sales');
     if(!pulse.trending.length)say(report,'No sales in the last 24 hours.');
     for(const t of pulse.trending)say(report,t.slug+' · '+t.sales+' sold · '+formatTon(t.nano));
     const movers=pulse.floors.filter(x=>x.change!=null).sort((x,y)=>Math.abs(y.change)-Math.abs(x.change)).slice(0,5);
     if(movers.length)node(report,'h3','Largest floor changes');
     for(const f of movers)say(report,f.name+' · '+f.change+'%');
     body.querySelector('.report')?.remove();report.className='report';a.after(report);
   });
   if(data.daily)say(a,'✓ Checked in · resets at midnight UTC');
   else button(a,'Daily check-in  ·  +10',()=>change('daily',{},'Checked in for today.'),true);
   if(data.quiz)say(a,'✓ Daily question completed');
   else{
     say(a,'Where does a gift go after a purchase?');
     const row=line(a);
     button(row,'My wallet',()=>notify('A purchase stays in GemBay until you request withdrawal.'));
     button(row,'Storage · +5',()=>change('quiz',{answer:'storage'},'Correct. Withdraw separately to receive it in Telegram.'));
   }
   const beta=card('Closed beta',data.admitted?'Approved · Auctions, swaps and batch checkout.':data.applied?'Your request is with the admin. Check back here for approval.':'20 places for testing auctions, swaps and checkout. The admin sees your Telegram ID.');
   if(!data.applied&&!data.admitted)button(beta,'Request a place',()=>change('apply',{},'Application received.'),true);
   if(data.admitted)button(beta,'Open auctions & swaps',()=>openClub('deals'));
   if(data.book?.eligible){
     const promo=card('Giveaway draft · TimelessBook-66007','Only you can start this giveaway. It reserves your gift for at least 7 days, through the draw and manual delivery to the winning tester in Storage. With no entries it unlocks when the draw closes.');
     promo.id='tb-book-draft';
     if(data.book.unlock)say(promo,'Telegram transfer check · '+localTime(data.book.unlock*1000)+'. Entry closes at least one day later.');
     link(promo,'View TimelessBook-66007','nft/TimelessBook-66007');
     button(promo,'Start giveaway',async()=>{
       if(!confirm('Reserve TimelessBook-66007 and give it to the random winner? You cannot sell or withdraw it while reserved. Cancellation is only available before anyone enters.'))return;
       await ask('startBook');await openClub('home',null,'Giveaway is open. Your gift is reserved.');refreshGifts();
     },true);
   }
   if(data.prize){
     const draw=card('Giveaway · '+data.prize,'Free entry for approved testers. One entry per account. Closes '+localTime(data.closing)+'. The custodian selects one random entrant and delivers manually.');
     if(data.book?.sponsor){
       say(draw,data.book.delivered?'Prize delivered.':data.open||data.entries?'Your gift is reserved for the winner.':'No entries. Reservation ended.');
       if(data.book.committed&&!data.book.delivered&&!data.drawn&&data.entries===0&&data.round){
         button(draw,'Cancel Giveaway',async()=>{
           if(!confirm('Cancel this giveaway and release TimelessBook-66007 back to Storage? This is only possible before anyone enters.'))return;
           await ask('cancelBook',{round:data.round});
           await openClub('home',null,'Giveaway cancelled. Your gift is available in Storage.');
           await refreshGifts();
         });
       }
     }
     else if(data.book?.delivered&&data.won)say(draw,'You won! Your gift is in Storage.');
     else if(data.drawn)say(draw,data.won?'You won! Contact @GemBaySbot through Help.':'Draw complete.');
     else if(!data.open)say(draw,'Entries closed.');
     else if(data.entered)say(draw,'✓ Entry recorded');
     else if(data.admitted&&!data.admin)button(draw,'Enter for free',()=>change('enter',{round:data.round},'Entry recorded.'));
   }
   const fb=card('Feedback','Send a note to the admin with your Telegram ID. Keep wallet secrets private.');
   const note=input(fb,'Your latest note','What worked? What got in the way?','textarea',600);note.value=data.feedback||'';
   button(fb,'Send feedback',()=>change('feedback',{text:note.value.trim()},'Feedback saved.'));
   button(body,'Invite friends · referral link',()=>share('Discover Telegram gifts on GemBay. I may earn part of the seller fee through this link.',false));
 }
 function dashboard(data){
   const s=data.admin;
   if(!s)throw Error('Custodian only.');
   if(view==='admin'){
     const a=card('Closed beta · '+s.admitted+'/20','Registered accounts '+s.members+'/100 · Sales '+s.sales+'/10. Verify genuine activity in Admin.');
     button(a,'Share beta invite',()=>share('Join the GemBay closed beta. Try listing a gift and send feedback in GemBay Club. No deposit required to apply.'),true);
     const b=card('Applications',s.waiting?.length?'Verify the Telegram ID before admitting a tester.':'No pending applications.');
     for(const target of s.waiting||[]){
       const row=line(b);node(row,'strong',target);
       button(row,'Admit',()=>confirm('Admit Telegram ID '+target+' to the trading beta?')&&change('admit',{target},'Access granted.'));
     }
     const inbox=card('Latest feedback',s.inbox?.length?'':'No feedback yet.');
     for(const f of s.inbox||[]){node(inbox,'small',f.uid+' · '+sum(f.submitted));say(inbox,f.feedback)}
   }else{
     const a=card('Club announcement','Visible to users in GemBay Club.');
     const channel=input(a,'Telegram channel (optional)','@yourchannel');channel.value=data.channel||'';
     const news=input(a,'Update','Write a short update','textarea',320);news.value=data.announcement||'';
     button(a,'Publish in Club',()=>confirm('Publish this update inside GemBay?')&&change('publish',{channel:channel.value.trim().replace(/^@/,''),text:news.value.trim()},'Update published in Club.'),true);
     if(data.announcement)button(a,'Share on Telegram',()=>share(data.announcement));
     const b=card('Beta giveaway','Free entry for approved testers. One random winner. The custodian provides and manually delivers the prize.');
     if(data.book?.ownerDraft)say(b,'TimelessBook-66007 is ready for the Storage owner to authorize in Club.');
     if(data.prize){
       say(b,data.prize+' · '+data.entries+' entries · Ends '+localTime(data.closing));
       if(s.winner)say(b,'Winner · Telegram ID '+s.winner);
       else if(!data.open&&data.entries)button(b,'Draw once',()=>confirm('Pick the final winner?')&&change('draw',{},'Draw complete.'));
     }
     if(data.book?.committed&&data.drawn&&!data.book.delivered){
       button(b,'Deliver to winner in Storage',async()=>{
         if(!confirm('Deliver TimelessBook-66007 to the recorded winner in GemBay Storage? This is final.'))return;
         await ask('deliverBook',{round:data.round});await openClub('campaign',null,'Delivered in Storage.');
       },true);
     }else if(!data.open&&(!data.entries||data.drawn)){
       const prize=input(b,'Exact prize','Gift name and number');
       button(b,'Start 7-day giveaway',()=>confirm('Confirm you own and will deliver '+prize.value+' and have checked the rules for this giveaway.')&&change('start',{text:prize.value.trim()},'Giveaway started.'));
     }
   }
 }
 async function alerts(data,request){
   const pulse=await fetchPulse();
   if(request!==seq)return;
   const a=card('Collection alerts','Get one Telegram message when a listing reaches your target. Set a new alert after it fires.');
   if(!member.alerts)say(a,'Enable Telegram alerts in Profile first.');
   if(pulse.floors.length){
     const select=input(a,'Collection and floor','','select');
     for(const f of pulse.floors)node(select,'option',f.name+' · '+formatTon(f.floor)).value=f.name;
     const amount=input(a,'Below current floor · TON','0.1');amount.inputMode='decimal';
     button(a,'Set price alert',async()=>{
       await giftRequest({action:'watch',collection:select.value,nano:price(amount)});
       await openClub('alerts',null,'Alert saved.');
     },true);
   }else say(a,'Available when the first gift is listed.');
   const b=card('Watching',data.watches?.length?'':'No collection alerts.');
   for(const w of data.watches||[]){
     const row=line(b);say(row,w.collection+' · '+formatTon(w.target));
     button(row,'Remove',async()=>{await giftRequest({action:'unwatch',collection:w.collection});await openClub('alerts')});
   }
 }
 async function submit(op,params,copy){
   if(trading||!confirm(copy))return;
   trading=true;
   try{
     const result=await ask(op,params);
     if(result.result!=='ok')throw Error('Check Storage before retrying.');
     if(box.open)await openClub('deals',null,'Confirmed. Storage and balance are refreshing.');
     if(op==='win'||op==='acceptSwap')window.tonbaySuccess?.(op==='win'?'Purchase successful':'Swap successful','In your Storage');
   }finally{
     await Promise.allSettled([refreshGifts(),refreshBalance(),syncMember()]);
     trading=false;
   }
 }
 async function deals(data,request){
   if(!data.admitted){
     const a=card('Closed beta','Apply in GemBay Club for access to 24-hour auctions and direct gift swaps. Both settle in Storage.');
     button(a,data.applied?'View application':'Go to Club',()=>openClub('home'),true);
     return;
   }
   const all=await ask('deals');
   if(request!==seq)return;
   const a=card('24-hour deals','Bids do not reserve TON. The highest bidder has one hour after closing to confirm payment. A swap exchanges two exact gifts in Storage. Withdrawals are manual.');
   button(a,'Refresh deals',()=>openClub('deals'));
   if(all.available.length){
     const form=node(body,'details','');node(form,'summary','Create auction or swap');
     const kind=input(form,'Deal type','','select');
     node(kind,'option','Auction').value='auction';node(kind,'option','Swap').value='swap';
     const select=input(form,'Your unlisted gift','','select');
     for(const g of all.available)node(select,'option',g.slug).value=g.id;
     const field=input(form,'Starting price in TON','0.1');field.inputMode='decimal';
     kind.onchange=()=>{
       const swap=kind.value==='swap';
       field.parentElement.firstChild.textContent=swap?'Exact gift wanted':'Starting price in TON';
       field.value='';field.placeholder=swap?'TimelessBook-66007':'0.1';field.inputMode=swap?'text':'decimal';
     };
     say(form,'Your gift is locked while the deal is open. Auctions can only be cancelled before the first bid. Seller fee at settlement depends on tier. Your current rate is '+fee()+'.');
     button(form,'Review deal',()=>{
       const slug=select.selectedOptions[0].textContent;
       const p={id:select.value};
       const copy=kind.value==='auction'?'Auction '+slug+' from '+formatTon(p.nano=price(field))+'? After a bid it can be locked for up to 25 hours.':'Offer '+slug+' for '+(p.slug=field.value.trim())+'? The owner can accept within 24 hours. Both gifts will change hands in Storage.';
       return submit(kind.value,p,copy);
     },true);
   }else say(a,'You need an unlisted gift in Storage to start a deal.');
   if(!all.deals.length)card('No open deals','New auctions and swaps will appear here.');
   for(const d of all.deals){
     const b=card(),row=line(b),art=node(row,'div','');art.className='gift-art';
     giftArtwork({...d,id:d.item},art);node(row,'strong',d.slug);
     const auction=d.kind==='auction';
     say(b,(d.mine?'Yours · ':'')+(auction?(d.hasBid?'Highest bid · ':'Opening · ')+formatTon(d.amount):'Wanted · '+d.wanted));
     say(b,d.ended?'Pay before '+localTime(Date.parse(d.ends)+3600000):'Ends '+localTime(d.ends));
     if(d.mine){
       if(!d.hasBid)button(b,'Cancel deal',()=>submit('cancelDeal',{id:d.id},'Cancel the deal for '+d.slug+'?'));
     }else if(d.leading){
       if(d.ended)button(b,'Buy for '+formatTon(d.amount),()=>submit('win',{id:d.id,nano:d.amount},'Pay '+formatTon(d.amount)+' for '+d.slug+' in Storage? Withdrawal is manual.'),true);
       else say(b,'You are leading. Return at closing to confirm payment.');
     }else if(auction&&!d.ended){
       const f=input(b,'Your bid · TON','0.1');f.inputMode='decimal';
       button(b,'Review bid',()=>{
         const nano=price(f);
         if(BigInt(nano)<BigInt(d.amount)+(d.hasBid?1n:0n))throw Error('Check the opening price or beat the current highest bid.');
         return submit('raise',{id:d.id,nano},'Bid '+formatTon(nano)+' on '+d.slug+'? Pay manually within one hour of closing if you win.');
       },true);
     }else if(!auction&&d.canSwap){
       button(b,'Review swap',()=>submit('acceptSwap',{id:d.id,wanted:d.wantedId},'Give '+d.wanted+' to receive '+d.slug+' in Storage? This exchange is final. No TON payment.'),true);
     }
   }
 }
 box.addEventListener('close',()=>{seq++});
 window.openClub=async function openClub(next='home',data=null,success=''){
   const request=++seq;
   view=next;
   box.dataset.mode=next;
   byId('club-title').textContent=title[next];
   const art={
     home:['Sapphire','GemBay','Crown','Club'],deals:['Present','Gift','Gavel','Auction'],
     alerts:['ChartNoAxesCombined','Floor','Bell','Alert'],help:['BookOpen','Guide','Headset','Support'],
     admin:['Users','Testers','ShieldCheck','Review'],campaign:['Megaphone','News','Present','Giveaway']
   };
   box.querySelector(':scope > .gem-banner')?.remove();
   byId('club-tabs').before(GemSheets.route(...art[next]));
   const nav=byId('club-tabs');nav.inert=false;nav.replaceChildren();body.replaceChildren();message.textContent='';
   for(const [name,label] of Object.entries(['admin','campaign'].includes(next)?{admin:'Beta',campaign:'Campaigns'}:tabs)){
     const btn=node(nav,'button',label,()=>{if(!busy)openClub(name)});
     btn.setAttribute('aria-current',String(name===next));
   }
   if(!box.open)box.showModal();
   box.scrollTop=0;
   if(next==='help')return guide();
   try{
     if(!tg?.initData)throw Error('Open GemBay in Telegram to continue.');
     notify('Loading…');
     data=data||await ask('read');
     if(request!==seq)return;
     badge(data);
     // Keep a late response from another tab out of the active panel.
     nav.inert=true;
     if(next==='deals')await deals(data,request);
     else if(next==='alerts')await alerts(data,request);
     else if(next==='home')home(data);
     else dashboard(data);
     if(request===seq)notify(success);
   }catch(e){
     if(request!==seq)return;
     notify(e.message);
     button(body,'Retry',()=>openClub(next));
   }finally{if(request===seq)nav.inert=false}
 };
 if(tg?.initData){
   fetchPulse().catch(()=>{});
   setInterval(pollMarket,30000);
   document.addEventListener('visibilitychange',pollMarket);
   const entry=new URLSearchParams(tg.initData).get('start_param');
   if(entry==='beta'||entry==='prize')openClub('home').then(()=>{
     if(entry==='prize'&&box.open)byId('tb-book-draft')?.scrollIntoView({block:'center'});
   });
   byId('profile-tab').addEventListener('click',()=>ask('read').then(badge).catch(()=>{}));
 }
})();
