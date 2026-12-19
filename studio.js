(()=>{
 const fmt=GemMath.format;
 const money=n=>n==null?'—':fmt(n)+' TON';
 const net=n=>n==null?'Unknown':(BigInt(n)>0n?'+':'')+money(n);
 const tone=n=>n==null||!BigInt(n)?'':BigInt(n)>0n?'gb-positive':'gb-negative';
 const date=at=>new Date(at).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const names={smart:'Smart Trading',pnl:'Profit & loss',security:'Security',rewards:'Rewards',tickets:'My tickets',channel:'Channel posts'};
 const modal=byId('gb-studio'),body=byId('gb-studio-body');
 const request=(op,data={})=>giftRequest({action:'studio',op,...data});
 function make(p,tag,text,cls){
   const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;p.append(e);return e;
 }
 const note=(p,text)=>make(p,'p',text,'gb-note');
 function card(p,title,icon='ChartNoAxesCombined'){
   const c=make(p,'section',null,'gb-card');
   if(title)GemSheets.heading(make(c,'h3',title),icon);
   return c;
 }
 function button(p,text,run,primary=false){
   const b=make(p,'button',text,(primary?'buy-button':'category')+' gb-wide');b.type='button';b.onclick=run;return b;
 }
 function field(p,label,value){
   const wrap=make(p,'label',label,'gb-field');
   const el=make(wrap,'input');el.value=value;el.inputMode='decimal';el.placeholder='TON';el.maxLength=16;return el;
 }
 function choice(p,label,items,selected,run){
   const e=make(p,'select');e.setAttribute('aria-label',label);
   for(const [value,name] of items)e.add(new Option(name,value));
   e.value=selected;e.onchange=()=>run(e.value);return e;
 }
 function row(p,label,value,cls=''){
   const r=make(p,'div',null,'gb-line');make(r,'span',label);return make(r,'strong',value,cls);
 }
 function hero(p,icon,title,value,sub){
   const feature=GemSheets.metric(icon,title,value,sub);
   p.prepend(feature.panel);
   return feature.text;
 }
 function periods(p,selected,run,all=false){
   const options=[[7,'7 days'],[30,'30 days'],[90,'90 days']];
   if(all)options.push([0,'All time']);else options.unshift([1,'24 hours']);
   return choice(p,'Time period',options,selected,value=>run(Number(value)));
 }
 function returnTo(action){modal.close();action()}
 function market(){returnTo(()=>{document.querySelector('.bottom-tabs button').click();marketTab('browse')})}
 function open(view,params={}){
   const root=make(document.createDocumentFragment(),'div',null,'gb-panel');
   body.replaceChildren(root);
   modal.dataset.mode=view;
   byId('gb-studio-title').textContent=names[view];
   if(!modal.open)modal.showModal();
   body.scrollTop=0;
   const show=()=>({smart,pnl,security,rewards,channel,tickets:window.myTickets})[view](root,params);
   Promise.resolve().then(show).catch(e=>{
     if(!root.isConnected)return;
     root.replaceChildren();note(root,e.message||'Could not load data.');
     button(root,'Retry',()=>open(view,params));
   });
 }
 window.openStudio=open;
 modal.addEventListener('close',()=>{if(!modal.open)body.replaceChildren()});

 function calculator(root,{cost,ask,feeBps,owned,example=false}){
   const box=card(root,example?'Try a resale scenario':'Resale calculator','Calculator');
   const inputs=make(box,'div',null,'gb-fields');
   const base=field(inputs,owned?'Purchase price':'Entry price',cost==null?'':fmt(cost));
   base.readOnly=owned&&cost!=null;
   const sell=field(inputs,'Target price',ask==null?'':fmt(ask));
   const fees=field(inputs,'Extra costs','0');
   const profitGoal=field(inputs,'Profit goal','0');
   const msg=note(box,'');
   const result=make(box,'div',null,'gb-results');result.setAttribute('aria-live','polite');
   const profit=row(result,'Potential net profit','—');
   const roi=row(result,'Potential ROI','—');
   const commission=row(result,'Seller fee · '+(feeBps/100)+'%','—');
   const limit=row(result,'Break-even price','—');
   const required=row(result,'Price for your goal','—');
   function update(){
     const [c,t,f,w]=[base,sell,fees,profitGoal].map(i=>GemMath.parse(i.value));
     const report=GemMath.calculate(c,t,feeBps,f,w);
     msg.textContent=!report?'Enter valid TON amounts with up to 9 decimals.':
       report.profit==null?'Enter a target between 0.000000001 and 10,000 TON.':
       example?'Illustration using 2%. Your membership fee may differ.':
       base.readOnly?'Based on your GemBay purchase and current fee.':'Manual estimate at your current fee. Your tier may change before resale.';
     profit.textContent=report?.profit==null?'—':net(report.profit);
     profit.className=roi.className=tone(report?.profit);
     roi.textContent=report?.roi||'—';
     commission.textContent=money(report?.fee);
     limit.textContent=report&&report.breakEven==null?'Above 10,000 TON':money(report?.breakEven);
     required.textContent=report&&report.target==null?'Above 10,000 TON':money(report?.target);
   }
   inputs.oninput=update;update();
   note(box,'ROI uses purchase price plus extra costs. No order is placed. A floor price does not guarantee a sale.');
 }
 async function smart(root,{id,days=30,values}){
   const owned=new Set(storedGifts.map(g=>g.id));
   const gifts=[...storedGifts,...offers.filter(g=>!owned.has(g.id))];
   const current=gifts.find(g=>g.id===id);
   if(id&&id!=='example'&&!current)throw Error('Gift unavailable. Refresh Storage or Market.');
   const selected=id||gifts[0]?.id||'example';
   choice(root,'Analyze a gift',[...gifts.map(g=>[g.id,(!owned.has(g.id)?'Market':'Storage')+' · '+g.slug]),['example','Example · Heroic Helmet #245']],selected,
    value=>open('smart',{id:value,days}));
   if(selected==='example'){
     hero(root,'Present','EXAMPLE ONLY','Heroic Helmet #245','Bought for 234 TON');
     calculator(root,{cost:'234000000000',ask:'269000000000',feeBps:200,example:true});
     return;
   }
   const wait=note(root,'Checking GemBay prices…');
   const data=await request('analysis',{id:selected,days});
   if(!root.isConnected)return;
   wait.remove();
   const thumb=document.createElement('span');thumb.className='gem-symbol gift-art';
   giftArtwork(gifts.find(g=>g.id===selected),thumb);
   hero(root,thumb,data.owned?'IN STORAGE':'ON THE MARKET',data.slug.replace(/-(\d+)$/,' #$1').replace(/([a-z])([A-Z])/g,'$1 $2'),
      (data.model||'Unknown model')+(data.rarity==null?'':' · '+data.rarity/10+'% model rarity'));
   const summary=card(root,data.collection,'Layers');
   row(summary,'GemBay floor',money(data.floor));row(summary,'Model floor',money(data.modelFloor));
   row(summary,'Listed',String(data.listed));
   if(data.owned)row(summary,'Purchase price',data.cost==null?'Unknown':money(data.cost));
   if(data.ask!=null)row(summary,'Listing price',money(data.ask));
   calculator(root,{...data,cost:data.owned?data.cost:data.ask,ask:data.owned?data.ask||data.floor:null});
   const inputs=[...root.querySelectorAll('.gb-fields input')];
   if(values){inputs.forEach((i,n)=>{if(!i.readOnly)i.value=values[n]});inputs[0].dispatchEvent(new Event('input',{bubbles:true}))}
   const stats=card(root,'Collection analytics');
   periods(stats,days,n=>open('smart',{id:selected,days:n,values:inputs.map(i=>i.value)}));
   row(stats,'Volume',money(data.volume));
   row(stats,'vs. previous period',GemMath.percent(BigInt(data.volume)-BigInt(data.priorVolume),data.priorVolume));
   row(stats,'Sales · unique buyers',data.sales+' · '+data.buyers);
   row(stats,'Median sale',money(data.median));
   row(stats,'Low · high',money(data.low)+' · '+money(data.high));
   if(data.trend.length){
     const chart=make(stats,'div',null,'gb-trend');
     const peak=Math.max(...data.trend.map(d=>Number(d[2])));
     for(const [day,n,volume] of data.trend){
       const bar=make(chart,'span');bar.style.height=Math.max(4,Number(volume)*100/peak)+'%';
       bar.title=day+' · '+n+' sales · '+money(volume);
     }
     const detail=make(stats,'details');make(detail,'summary','Volume by active day · UTC');
     for(const [day,n,volume] of data.trend)row(detail,day+' · '+n+' sold',money(volume));
   }else note(stats,'No completed sales for this period.');
   const history=card(root,'This gift · last 25 sales','History');
   for(const [when,price] of data.history)row(history,date(when),money(price));
   if(!data.history.length)note(history,'No previous GemBay sales.');
   note(root,'Only completed GemBay sales are included. Floor prices reflect active listings.');
 }
 async function pnl(root,{days=30,page=0}){
   periods(root,days,n=>open('pnl',{days:n}),true);
   const wait=note(root,'Loading sales…');
   const d=await request('pnl',{days,page});if(!root.isConnected)return;wait.remove();
   hero(root,'ChartNoAxesCombined','REALIZED NET PROFIT',d.profit==null?'—':net(d.profit),d.known+' of '+d.sales+' sales with a known cost');
   const c=card(root);
   row(c,'Return on cost',GemMath.percent(d.profit,d.cost),tone(d.profit));
   row(c,'Known purchase costs',money(d.cost));
   row(c,'Profitable resales',d.wins+' / '+d.known);
   row(c,'Fees on all sales',money(d.fees));
   note(c,'Actual seller fees are deducted. Gifts with unknown cost are excluded from profit and ROI. Extra costs outside GemBay are not tracked.');
   for(const t of d.rows){
     const item=card(root,t.slug,'Tag');
     note(item,date(t.at));
     row(item,'Bought',t.cost==null?'Unknown':money(t.cost));row(item,'Sold',money(t.price));
     row(item,'Seller fee',money(t.fee));row(item,'Net profit',net(t.net),tone(t.net));
     row(item,'ROI',GemMath.percent(t.net,t.cost));
   }
   if(page)button(root,'Previous sales',()=>open('pnl',{days,page:page-1}));
   if((page+1)*20<d.sales)button(root,'More sales',()=>open('pnl',{days,page:page+1}));
   button(root,'Open Smart Trading',()=>open('smart'),true);
 }
 async function security(root){
   const wait=note(root,'Checking protection…');
   const d=await request('security');if(!root.isConnected)return;wait.remove();
   hero(root,d.until?'LockKeyhole':'ShieldCheck','ACCOUNT PROTECTION',d.until?'Locked':'Trading unlocked',d.until?'Until '+date(d.until):'Gifts and TON');
   const c=card(root,'Emergency lock · 24 hours','LockKeyhole');
   note(c,'Stops purchases, sales, new offers, swaps and new withdrawals. You may still unlist and cancel queued requests. The lock expires automatically and cannot be lifted early.');
   row(c,'Queued TON requests',d.pendingTon);row(c,'Gift requests',d.pendingGifts);
   row(c,'Already processing',d.processing);
   note(c,'Approved transfers and payments already being signed may still complete. Contact Support immediately if you do not recognize them.');
   if(!d.until){
     const lock=button(c,'Lock for 24 hours',async()=>{
       if(!confirm('Lock trading and new withdrawals for 24 hours? You cannot unlock early.'))return;
       lock.disabled=true;
       try{await request('lock',{confirm:true});if(root.isConnected)open('security')}
       catch(e){note(c,e.message);lock.disabled=false}
     });lock.classList.add('gb-danger');
   }
   button(c,'My support tickets',()=>open('tickets'));
   const activity=card(root,'Recent account events','History');
   if(!d.events.length)note(activity,'No recent events.');
   for(const e of d.events)row(activity,e.kind.replaceAll('.',' ')+' · '+date(e.at),e.amount?money(e.amount):'');
   note(root,'Use Telegram two-step verification and review active devices. GemBay will never ask for your wallet recovery words.');
 }
 async function rewards(root,{celebrate=false}){
   const wait=note(root,'Checking missions…');
   const d=await request('rewards');if(!root.isConnected)return;wait.remove();
   const badge=byId('club-badge');
   if(badge){badge.textContent=d.xp>=100?'VIP':d.xp+' pts';badge.classList.toggle('vip',d.xp>=100)}
   const earned=Object.values(d.earned).reduce((a,b)=>a+b,0);
   const h=hero(root,celebrate?'PartyPopper':'Zap','LEVEL '+(Math.floor(d.xp/100)+1),d.xp+' XP',d.streak+' day streak · +'+earned+' XP today');
   const bar=make(h,'progress');bar.max=100;bar.value=d.xp%100;bar.setAttribute('aria-label','XP towards next level');
   note(h,(100-d.xp%100)+' XP to level '+(Math.floor(d.xp/100)+2));
   const c=card(root,'Daily missions','ListChecks');
   const status=note(c,'Resets at 00:00 UTC. XP is the same as Club points and has no cash value.');
   for(const [key,label,xp] of [['daily','Check in',10],['quiz','Safety quiz',5],['star','Favorite a listing',5],['watch','Set a gift price alert',10]]){
     const line=make(c,'div',null,'gb-line');
     make(line,'span',label+' · +'+xp+' XP');
     if(d.earned[key]){make(line,'strong','✓ Done','gb-positive');continue}
     const go=button(line,key==='daily'?'Claim':key==='quiz'?'Start':'Market',async()=>{
       if(key==='quiz'){
         go.disabled=true;
         const quiz=card(c,'Where does a purchase go first?','ShieldCheck');
         button(quiz,'My wallet',()=>{status.textContent='It stays in GemBay until you request withdrawal. Try again.'});
         button(quiz,'GemBay Storage',()=>claim('quiz'));return;
       }
       if(key==='daily')return claim(key);
       market();
     });
   }
   let busy=false;
   async function claim(op){
     if(busy)return;busy=true;
     try{
       await giftRequest({action:'club',op,answer:op==='quiz'?'storage':undefined});
       if(!root.isConnected)return;
       if(!matchMedia('(prefers-reduced-motion: reduce)').matches)tg?.HapticFeedback?.notificationOccurred?.('success');
       open('rewards',{celebrate:true});
     }catch(e){status.textContent=e.message}finally{busy=false}
   }
   note(c,'Tap the heart on a listing to favorite it. To set a price alert, enable Telegram alerts in Profile and open a listed gift.');
   button(root,'XP leaderboard',()=>GemSheets.leaders('xp'),true);
 }
 async function channel(root){
   const wait=note(root,'Checking @tonbaynews…');
   const d=await request('channel');if(!root.isConnected)return;wait.remove();
   hero(root,'Megaphone','@tonbaynews',d.enabled?'Auto-posting on':'Posts paused',d.can_post?'Last permission check passed':'Posting permission unconfirmed');
   note(root,'Listings and sales include the gift image, model, rarity and a direct link. Giveaways and daily volume use the same channel.');
   const b=button(root,d.enabled?'Pause automatic posts':'Enable automatic posts',async()=>{
     if(!confirm((d.enabled?'Pause':'Enable')+' automatic posts on @tonbaynews?'))return;
     b.disabled=true;
     try{await request('channel',{enabled:!d.enabled});if(root.isConnected)open('channel')}
     catch(e){note(root,e.message);b.disabled=false}
   });
   b.classList.add(d.enabled?'gb-admin-danger':'gb-admin-primary');
   const latest=card(root,'Recent posts','History');
   for(const item of d.recent)row(latest,(item.slug||item.kind)+' · '+date(item.created),item.state,item.state==='failed'?'gb-negative':'');
   if(!d.recent.length)note(latest,'No channel posts yet.');
 }
})();
