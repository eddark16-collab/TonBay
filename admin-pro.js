(()=>{
'use strict';
const $=byId,views=[['dashboard','Overview'],['gifts','Gifts'],['referrals','Referrals'],['health','System health'],['notifications','Notifications'],['giveaway','Giveaway'],['audit','Audit']];
let view='dashboard',page=0,days=7,term='',state='all',gift=null,token=0,busy=false;
const utc=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
let from=utc(-6),to=utc(1);
const active=()=>!$('admin-panel').hidden&&$('admin').classList.contains('active')&&$('admin').dataset.view==='pro';
const el=(p,t,s,c)=>{const n=adminNode(p,t,s??'');if(c)n.className=c;return n};
const btn=(p,label,run,cls='category')=>{const b=adminNode(p,'button',label,run);b.type='button';b.className=cls;return b};
const card=(p,title)=>{const n=el(p,'section','','gb-admin-profile-card');if(title)el(n,'h3',title);return n};
const note=(p,s)=>el(p,'p',s,'status');
const date=v=>v?new Date(v).toLocaleString():'Not recorded';
const nano=v=>{if(v==null)return '—';const n=BigInt(v);return (n<0n?'−':'')+formatTon((n<0n?-n:n).toString())};
const usd=v=>'$'+(Number(v)/100).toFixed(2);
const report=(section,params={})=>depositApi({action:'adminProReport',section,params});
const action=(operation,params)=>depositApi({action:'adminProAction',operation,params});
function choice(p,items,value,run){const select=el(p,'select','');for(const [key,label] of items)el(select,'option',label).value=String(key);select.value=String(value);select.onchange=()=>run(select.value);return select}
function tiles(p,items){const grid=el(p,'div','','gb-admin-insight-grid');for(const [label,value] of items){const tile=el(grid,'div','');el(tile,'small',label);el(tile,'strong',String(value));}}
function selectView(next){if(busy)return;view=next;gift=null;page=0;load();}
window.openAdminPro=()=>{view='dashboard';gift=null;page=0;adminView('pro');return load()};
window.clearAdminPro=()=>{token++;gift=null;$('admin-pro-body')?.replaceChildren()};
window.loadAdminPro=()=>load();
async function load(){
 if(!active()||busy)return;
 const version=++token,root=$('admin-pro-body');root.replaceChildren();
 const tabs=el(root,'div','','gb-admin-pro-tabs');
 for(const [key,label] of views){const b=btn(tabs,label,()=>selectView(key));b.setAttribute('aria-pressed',String(key===view));}
 const body=el(root,'div','','gb-admin-pro-body');
 const alive=()=>active()&&version===token&&body.isConnected;
 try{
  if(view==='dashboard'){const c=card(body,'Live dashboard');choice(c,[[7,'7 days'],[30,'30 days'],[90,'90 days']],days,x=>{days=Number(x);load()}).setAttribute('aria-label','Dashboard period');const wait=note(c,'Loading…');const d=await report('dashboard',{days});if(!alive())return;wait.remove();dashboard(c,d,body,alive);}
  if(view==='gifts'){if(gift){btn(body,'Back to gifts',()=>{gift=null;load()});const d=await report('gift',{id:gift});if(alive())giftDetail(body,d);return}const c=card(body,'Gift management');const input=el(c,'input','');input.placeholder='Gift name or owner ID';input.value=term;input.maxLength=100;input.setAttribute('aria-label','Search gifts');const filter=choice(c,['all','listed','stored','requested','approved','delivered'].map(x=>[x,x]),state,x=>{state=x;page=0;load()});filter.setAttribute('aria-label','Gift status');btn(c,'Search',()=>{term=input.value.trim();page=0;load()},'buy-button');input.onkeydown=e=>{if(e.key==='Enter'){term=input.value.trim();page=0;load()}};const d=await report('gifts',{page,search:term,state});if(alive())giftRows(body,d);}
  if(view==='referrals'){const c=card(body,'Referral leaderboard');const range=el(c,'div','','gb-admin-date-grid');for(const [name,value,set] of [['From UTC',from,x=>from=x],['Until UTC (excluded)',to,x=>to=x]]){const label=el(range,'label',name),input=el(label,'input','');input.type='date';input.value=value;input.onchange=()=>set(input.value)}btn(c,'Review registrations',load,'buy-button');const d=await report('referrals',{from,to});if(alive())referrals(body,d);}
  if(view==='health'){const d=await report('health');if(alive())await health(body,d,alive);}
  if(view==='notifications'){const d=await report('notifications');if(alive())notifications(body,d);}
  if(view==='giveaway'){const d=await report('giveaway');if(alive())giveaway(body,d);}
  if(view==='audit'){const d=await report('audit');if(alive())audit(body,d);}
 }catch(e){if(alive()){note(body,e.message||'Report unavailable.');btn(body,'Retry',load)}}
}
function dashboard(c,d,body,alive){
 const sum=k=>d.daily.reduce((a,r)=>a+BigInt(r[k]),0n).toString();
 tiles(c,[['Registered members',d.registered],['Active in last 5 min*',d.recentActors],['Active listings',d.activeListings],['Gifts in custody',d.storedGifts],['New registrations',sum('registrations')],['Sales',sum('sales')],['Volume',nano(sum('volume'))],['Net trading fees',nano(sum('net'))]]);
 note(c,'*Approximate distinct authenticated API actors; not a count of open apps. UTC period includes today.');
 adminPair(c,'Pending withdrawals',String(d.pendingPayouts));adminPair(c,'Pending gift transfers',String(d.pendingTransfers));adminPair(c,'Updated',date(d.checked));
 const r=card(body,'Revenue analytics');
 const select=choice(r,[['volume','Sales volume'],['fees','Gross fees'],['rewards','Referral credits'],['net','Net fees'],['registrations','New registrations'],['sales','Completed sales']],'volume',draw);
 select.setAttribute('aria-label','Chart metric');const plot=el(r,'div','','gb-admin-chart');
 function draw(){plot.replaceChildren();const key=select.value,max=d.daily.reduce((m,x)=>{const n=BigInt(x[key]);return (n<0n?-n:n)>m?(n<0n?-n:n):m},1n);for(const x of d.daily){const v=BigInt(x[key]),row=el(plot,'div','','gb-admin-chart-row');el(row,'small',x.day.slice(5));const track=el(row,'div','','gb-admin-chart-track');const bar=el(track,'span','',v<0n?'negative':'');bar.style.width=String(Number((v<0n?-v:v)*10000n/max)/100)+'%';el(row,'strong',['sales','registrations'].includes(key)?String(v):nano(v));}}
 draw();adminPair(r,'Gross trading fees',nano(sum('fees')));adminPair(r,'Referral credits',nano(sum('rewards')));adminPair(r,'Net trading fees',nano(sum('net')));adminPair(r,'Confirmed deposits',nano(sum('deposits')));adminPair(r,'Paid withdrawals (request date)',nano(sum('paid')));
 note(r,'Net fees exclude network costs, hosting and other expenses; not actual profit or withdrawable funds.');
 btn(r,'Export daily CSV',()=>exportDaily(d.daily),'buy-button');
 const costs=card(body,'Operating costs · current UTC month');note(costs,'Loading estimate…');
 giftRequest({action:'turnkeyCost'}).then(x=>{if(!alive())return;costs.replaceChildren();el(costs,'h3','Operating costs · current UTC month');adminPair(costs,'Estimated Turnkey PAYG',usd(x.estimateCents));adminPair(costs,'Budget',usd(x.budgetCents));note(costs,'USD estimate only. Hosting, network fees and provider bills are not included.')}).catch(()=>{if(alive())note(costs,'Turnkey report unavailable.')});
}
function exportDaily(rows){
 const keys=['day','registrations','sales','volume','fees','rewards','net','deposits','paid'];
 const csv=keys.map(k=>k==='paid'?'paid_nanoTON_by_request_date':['volume','fees','rewards','net','deposits'].includes(k)?k+'_nanoTON':k).join(',')+'\n'+rows.map(x=>keys.map(k=>String(x[k])).join(',')).join('\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='gembay-daily-utc.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function giftRows(body,d){
 const c=card(body,'Inventory · page '+(page+1));
 if(!d.rows.length)note(c,'No matching gifts.');
 for(const g of d.rows.slice(0,20)){const b=btn(c,g.slug+' · '+g.state+(g.price?' · '+nano(g.price):''),()=>{gift=g.id;load()});b.classList.add('gb-admin-gift-row');}
 const nav=el(c,'div','','gb-admin-action-grid');btn(nav,'Previous',()=>{page--;load()}).disabled=page===0;btn(nav,'Next',()=>{page++;load()}).disabled=d.rows.length<=20;
}
function giftDetail(body,d){
 const c=card(body,d.slug);adminPair(c,'Status',d.state);adminPair(c,'Owner ID',d.owner);adminPair(c,'Listing price',nano(d.price));btn(c,'Open owner profile',()=>openAdminUser(d.owner),'buy-button');
 const h=card(body,'Latest sales');if(!d.sales.length)note(h,'No sales recorded.');for(const s of d.sales){adminRow(h,date(s.at),'Buyer '+s.buyer+' · Seller '+s.seller,nano(s.price));}
 note(h,'Latest 20 completed sales, not a live external wallet valuation.');
}
function referrals(body,d){
 const c=card(body,'Registration ranking');adminPair(c,'Registrations',String(d.registrations));
 for(const x of d.leaders||[]){adminRow(c,'#'+x.rank+' · '+x.inviter,'Registered referrals',String(x.registrations));btn(c,'Open user '+x.inviter,()=>openAdminUser(String(x.inviter)));}
 if(!d.leaders?.length)note(c,'No registrations in this period.');
 const r=card(body,'Risk signals');for(const x of d.bursts||[])adminRow(r,'Inviter '+x.inviter,String(x.hour_utc)+' UTC',String(x.registrations));if(!d.bursts?.length)note(r,'No referral bursts flagged in this report.');
 note(r,'Unique registered Telegram IDs, not verified unique humans. Review ties, fraud signals and contest rules before awarding any prize.');
 btn(r,'Open full Security Center',security);
}
function security(){adminView('overview');$('admin-tools').open=true;$('security-center').open=true;$('security-center').scrollIntoView({block:'start'});loadSecurityReview();loadProtectionReview();loadOpsReview();loadTradingControl();}
async function health(body,d,alive){
 const c=card(body,'System health');adminPair(c,'Supabase','Report reachable · '+date(d.checked));adminPair(c,'Vercel','This app request completed (not an uptime check)');adminPair(c,'Trading',d.trading?d.trading.paused?'Paused':'Enabled':'Unknown');adminPair(c,'Reserve monitor',d.reserve?d.reserve.state+' · '+date(d.reserve.checked):'No data');adminPair(c,'Payout monitor',d.payout?d.payout.state+' · '+date(d.payout.checked):'No data');adminPair(c,'Automatic payouts',d.autoEnabled===true?'Enabled':d.autoEnabled===false?'Paused':'Unknown');adminPair(c,'Telegram last received update',date(d.lastBotUpdate));adminPair(c,'Channel permission',d.channel?String(d.channel.canPost?'Last check passed':'Not confirmed')+' · '+date(d.channel.checked):'Unknown');
 const r=card(body,'TON provider telemetry');for(const s of d.signals?.signals||[])adminPair(r,s.signal.replaceAll('_',' '),(s.active?'Alert':'No alert')+' · '+date(s.checked_at));for(const u of d.signals?.usage||[])adminPair(r,u.provider+' · '+u.outcome,String(u.attempts));note(r,'Recorded signals may be stale. No live provider-wide uptime guarantee.');const t=card(body,'Turnkey');try{const x=await giftRequest({action:'turnkeyCost'});if(!alive())return;adminPair(t,'Estimated monthly cost',usd(x.estimateCents));adminPair(t,'Tracked signing requests',String(x.attempts));adminPair(t,'Last attempt',date(x.lastAttemptAt));note(t,'No signing probe performed. Billing is an estimate.')}catch{if(alive())note(t,'Report unavailable.')}
 const emergency=card(body,'Emergency & risk controls');btn(emergency,'Open Security Center',security,'buy-button');btn(emergency,'Review automatic payouts',()=>{adminView('payouts');loadAdmin()});btn(emergency,'Review manual transfers',openTransfers);
}
function notifications(body,d){
 let draft=null;
 const c=card(body,'Notification center');adminPair(c,'Opted-in news subscribers',String(d.subscribers));for(const x of d.queue||[])adminPair(c,'Broadcast · '+x.state,String(x.count));
 note(c,'News only goes to opted-in subscribers; consent is checked again before sending. Preview expires in 15 minutes. Use Support Inbox for account-specific replies.');
 const target=el(c,'input','');target.placeholder='Telegram ID (blank = all subscribers)';target.inputMode='numeric';target.maxLength=16;target.setAttribute('aria-label','Optional recipient ID');
 const msg=el(c,'textarea','');msg.placeholder='Write news message…';msg.maxLength=3000;msg.rows=5;msg.setAttribute('aria-label','News message');
 const status=el(c,'p','','status');const actions=el(c,'div','','gb-admin-action-grid');
 const preview=btn(actions,'Preview',async()=>{
  if(busy||!msg.value.trim())return;busy=true;preview.disabled=true;status.textContent='Preparing preview…';
  try{draft=await action('draft',{id:crypto.randomUUID(),target:target.value.trim(),text:msg.value});if(!active()||!c.isConnected)return;status.textContent='Preview · '+draft.count+' recipient(s) · expires '+date(draft.expires)+'\n\n'+draft.text;send.disabled=Number(draft.count)<=0;cancel.disabled=false;target.disabled=msg.disabled=true;}
  catch(e){status.textContent=e.message}finally{busy=false;preview.disabled=!!draft;}
 },'buy-button');
 const send=btn(actions,'Confirm send',async()=>{
  if(busy||!draft||!confirm('Queue this exact news message for up to '+draft.count+' opted-in subscriber(s)?'))return;
  busy=true;send.disabled=cancel.disabled=true;
  try{const out=await action('confirm',{id:draft.id,confirmation:'SEND'});draft=null;status.textContent=out.expired?'Preview expired. Make another.':String(out.queued)+' queued. Delivery is not confirmed.';}
  catch(e){draft=null;status.textContent=e.message}finally{busy=false;preview.disabled=false;target.disabled=msg.disabled=false;}
 },'gb-admin-danger');send.disabled=true;
 const cancel=btn(c,'Cancel preview',async()=>{if(busy||!draft)return;busy=true;cancel.disabled=send.disabled=true;try{await action('cancel',{id:draft.id});status.textContent='Preview cancelled.'}catch(e){status.textContent=e.message}finally{draft=null;busy=false;preview.disabled=false;target.disabled=msg.disabled=false;}});cancel.disabled=true;
 const h=card(body,'Existing communication tools');btn(h,'Support Inbox',()=>adminView('support'));btn(h,'Channel posts',()=>openStudio('channel'));btn(h,'Club announcement',()=>openClub('campaign'));
}
function giveaway(body,d){
 const c=card(body,'Giveaway manager');adminPair(c,'Current prize',d.prize||'None');adminPair(c,'Entries',String(d.entries));adminPair(c,'Closes',date(d.closing));adminPair(c,'Recorded winner',d.winner||'Not drawn');
 btn(c,'Open campaign controls',()=>openClub('campaign'),'buy-button');btn(c,'Review referral contest ranking',()=>selectView('referrals'));note(c,'Existing giveaway controls keep prize authorization and explicit draw/delivery confirmations. Referral rankings are a review, not an automatic award.');
}
function audit(body,d){
 for(const [title,rows] of [['Admin Pro actions',d.admin],['Recorded admin ledger actions',d.ledger],['Support audit',d.support]]){const c=card(body,title);if(!rows.length)note(c,'No recorded events.');for(const x of rows){adminRow(c,x.event,date(x.created)+(x.target?' · '+x.target:''),'');if(x.reason)note(c,'Reason: '+x.reason)}}
 note(body,'Recent recorded events only; this is not a complete historical audit of every administrator action.');
}
window.renderAdminProUser=(box,p)=>{
 if(!p.extra)return;
 const c=card(box,'Membership & security');
 adminPair(c,'Seller fee',(p.extra.feeBps/100).toFixed(2)+'%');adminPair(c,'Listed gift asking value',nano(p.extra.listedAsk));adminPair(c,'Listed gifts',String(p.extra.listedCount));adminPair(c,'Last protected API activity',date(p.extra.lastApiActivity));adminPair(c,'News subscription',p.extra.news?'Opted in':'Not subscribed');adminPair(c,'Security lock',p.extra.shieldUntil?'Until '+date(p.extra.shieldUntil):'Not active');
 note(c,'Asking value is not the market value of the full collection. A lock uses the existing 24-hour shield; trading, new withdrawals and approval of queued withdrawals or gift transfers may be restricted; no balance adjustment.');
 if(p.id==='8176178257'||p.extra.shieldUntil)return;
 const lock=btn(c,'Apply 24-hour security lock',async()=>{
  const reason=prompt('Document the specific security reason (10–300 characters).');
  if(!reason||reason.trim().length<10||reason.trim().length>300)return;
  if(prompt('This may block trades, new withdrawals and approval of queued withdrawals or gift transfers for 24 hours. Type the exact Telegram ID '+p.id+' to confirm.')!==p.id)return;
  lock.disabled=true;
  try{const r=await action('lock',{target:p.id,confirmation:p.id,reason:reason.trim()});alert(r.alreadyActive?'A lock is already active.':'Security lock recorded.');await loadAdminUserProfile();}
  catch(e){alert(e.message);lock.disabled=false;}
 },'gb-admin-danger');
};
})();
