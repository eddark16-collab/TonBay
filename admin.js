let adminPage=0, payoutPage=0, adminSearch='', adminLoad=0, paying=false;
const adminTitles={overview:'Admin panel',payouts:'TON withdrawals',users:'Users',activity:'Activity log',support:'Support Inbox',userprofile:'User profile',pro:'Admin Pro'};
let adminProfileId=null,adminProfileSeq=0;

function adminView(view){
  window.clearSupportInbox?.();
  const overview=view==='overview';
  if(view!=='pro')window.clearAdminPro?.();
  if(view!=='userprofile'){++adminProfileSeq;adminProfileId=null;byId('admin-userprofile-body').replaceChildren();}
  byId('admin').dataset.view=view;
  const illustration={
    overview:['Sapphire','GemBay','ShieldCheck','Admin'],payouts:['Wallet','TON','ArrowUpRight','Withdraw'],
    users:['Users','Members','Search','Lookup'],activity:['Clock3','History','ListChecks','Events'],
    support:['Users','Users','Headset','Support']
  }[view];
  const header=byId('admin').querySelector('.admin-header');
  header.parentElement.querySelector(':scope > .gem-banner')?.remove();
  // Compact admin navigation: no decorative banner.
  window.refreshAdminTicketCount?.(true);
  byId('admin-title').textContent=adminTitles[view];
  byId('admin-back').setAttribute('aria-label',overview?'Back to profile':view==='userprofile'?'Back to users':'Back to admin panel');
  for(const name of Object.keys(adminTitles)) byId('admin-'+name).hidden=view!==name;
  byId('admin-reserves').hidden=!overview && view!=='payouts';
  byId('admin-stats').hidden=!overview;
  byId('admin-support-card').hidden=!overview;
  window.scrollTo(0,0);
  byId('admin-title').focus({preventScroll:true});
  if(view==='support')window.loadSupportInbox?.();
  if(view==='users')queueAdminAvatars();
}

function adminBack(){
  if(byId('admin').dataset.view==='overview') byId('profile-tab').click();
  else if(byId('admin').dataset.view==='userprofile')adminView('users');
  else adminView('overview');
}

function clearAdmin(){
  window.clearSupportInbox?.();
  ++adminLoad;++adminProfileSeq;adminProfileId=null;
  clearAdminAvatars();window.clearAdminPro?.();
  byId('admin-userprofile-body').replaceChildren();
  adminPage=payoutPage=0;
  adminSearch='';
  byId('admin-search').reset();
  byId('admin-reserves').open=false;
  for(const id of ['payouts','members','summary','backing','activity']) byId('admin-'+id).replaceChildren();
}

function searchAdmin(event){
  event.preventDefault();
  adminSearch=event.target.querySelector('input').value.trim();
  adminPage=0;
  loadAdmin();
}

function adminPager(parent,page,size,total,change){
  if(total<=size && !page) return;
  const row=adminNode(parent,'div','');
  row.className='admin-pager';
  function step(label,offset,disabled){
    const button=adminNode(row,'button',label,()=>{
      change(page+offset);
      window.scrollTo(0,0);
      loadAdmin();
    });
    button.className='category';
    button.disabled=disabled;
  }
  step('Previous',-1,!page);
  adminNode(row,'small',(page+1)+' / '+Math.max(page+1,Math.ceil(total/size)));
  step('Next',1,(page+1)*size>=total);
}

function adminPair(parent,label,value){
  const row=adminNode(parent,'div','');
  row.className='admin-pair';
  adminNode(row,'span',label);
  adminNode(row,'strong',value);
}

function adminRow(parent,title,subtitle,value){
  const row=adminNode(parent,'div','');
  row.className='admin-row';
  const left=adminNode(row,'div','');
  adminNode(left,'strong',title);
  adminNode(left,'small',subtitle);
  return adminNode(row,'span',value);
}

function adminSummary(data){
  for(const [id,count] of [['admin-pending',data.pending],['admin-transfers',data.deliveries]]){
    const badge=byId(id);
    badge.textContent=count?count+' pending':'None';
    badge.classList.toggle('pending',count>0);
  }
  byId('admin-count').textContent=data.users;
  byId('admin-sales').textContent=data.sales+(data.sales===1?' sale':' sales');
  for(const [label,amount] of [['Sales volume',data.volume],['Gross fees',data.fees],['Deposits',data.deposits],['Paid out',data.paid]]){
    const cell=adminNode(byId('admin-summary'),'div','');
    adminNode(cell,'small',label);
    adminNode(cell,'strong',formatTon(amount));
  }
}

function adminAutomation(queue,a){
  const card=adminNode(queue,'details','');
  card.className='admin-list';
  const summary=adminNode(card,'summary','');
  const mode=a.unavailable?'Unavailable':a.enabled?(a.ready?'Enabled':'Blocked'):'Paused';
  adminRow(summary,'Automatic withdrawals','0.1 TON per transfer · 0.1 TON total per 24h',mode);
  const body=adminNode(card,'div','');
  if(!a.unavailable){
    adminNode(body,'small','Dedicated TON wallet');
    adminNode(body,'code',a.wallet);
    adminNode(body,'button','Copy address',async()=>{
      try{await navigator.clipboard.writeText(a.wallet);alert('Dedicated wallet address copied.')}
      catch{prompt('Copy the dedicated TON address',a.wallet)}
    }).className='category';
    adminNode(body,'p',a.checked?'Last check · '+new Date(a.checked).toLocaleString()+' · '+String(a.state).replaceAll('_',' '):'Waiting for the first scheduler check.');
    adminNode(body,'p',a.ready?'Verify the signer and wallet before enabling. Only new requests qualify.':'Production signing is unavailable. New withdrawals require manual review.').className='status';
  }
  const actions=adminNode(body,'div','');
  actions.className='admin-buttons';
  function add(label,operation){
    const button=adminNode(actions,'button',label,async()=>{
      const enable=operation==='enable',activate=operation==='activate';
      if(activate&&!confirm('Confirm beta signing access was revoked. Activate this V4R2 wallet on mainnet? Only the TON network fee will be charged to this wallet. No payment will be sent. Withdrawals stay paused.\n'+a.wallet))return;
      if(enable&&!confirm('Confirm you revoked beta signing access in Turnkey and verified the dedicated production wallet. Enable new automatic withdrawals up to 0.1 TON total per rolling 24 hours, plus network fees and Turnkey signing charges? The enable check requests one signature.'))return;
      if(operation==='check'&&!confirm('This full signer check requests one Turnkey signature, which may be billable. For routine checks use Check wallet & reserves instead. Continue?'))return;
      button.disabled=true;
      try{
        const r=await depositApi({action:'autoPayoutControl',operation,betaAccessRevoked:enable||activate,acceptNetworkFee:activate,wallet:a.wallet});
        alert(r.result);
        if(operation==='check'){
          activation.hidden=!r.activationReady;
          return;
        }
        await loadAdmin();
      }catch(e){alert(e.message)}
      finally{button.disabled=false}
    });
    button.className=operation==='pause'?'category gb-admin-danger':operation==='activate'||operation==='enable'?'buy-button':'category';
    return button;
  }
  let activation;
  if(a.enabled||a.unavailable)add('Pause','pause');
  if(a.ready){
    add('Check wallet & reserves (no signature)','inspect');
    add('Check signer & wallet','check');
    activation=add('Activate wallet','activate');
    activation.hidden=true;
    if(!a.enabled)add('Enable','enable');
  }
}

function adminPayouts(data){
  const queue=byId('admin-payouts');
  if(data.automation)adminAutomation(queue,data.automation);
  if(!data.payouts.length) adminNode(queue,'p','No pending withdrawals.').className='admin-empty';
  for(const p of data.payouts){
    const queued=p.status==='queued';
    const row=adminNode(queue,'details','');
    row.className='admin-list';
    const summary=adminNode(row,'summary','');
    const state=adminRow(summary,formatTon(p.nano),'ID '+p.requester,queued?'Queued':p.automated?'Auto · Verify':'Manual · Verify');
    state.className=queued?'pending':'verify';
    const body=adminNode(row,'div','');
    adminNode(body,'small','Requested '+new Date(p.created_at).toLocaleString());
    adminNode(body,'code',p.destination);
    if(!queued){
      adminNode(body,'p',p.automated?'Automatic withdrawal. Verify the on-chain transfer. Never pay this request manually.':'Check the transfer before continuing. Never resend.').className='admin-warning';
      adminNode(body,'code','Memo TBOUT-'+p.id);
    }
    const actions=adminNode(body,'div','');
    actions.className='admin-buttons';
    const action=queued?'claimPayout':'checkPayout';
    adminNode(actions,'button',queued?'Review & sign':'Verify on TON',()=>payoutAction(action,p,data)).className='buy-button';
    if(queued) adminNode(actions,'button','Decline',()=>payoutAction('declinePayout',p,data)).className='category gb-admin-danger';
    if(!queued&&p.automated&&data.automation?.enabled===false){
      const recovery=adminNode(actions,'button','Recover unsent withdrawal',async()=>{
        if(!confirm('Cancel only if fresh blockchain checks prove no outgoing transfer and no dispatch was recorded? The reserved amount will return to available balance. Auto withdrawals stay paused.'))return;
        recovery.disabled=true;
        try{const r=await depositApi({action:'autoPayoutRecovery',id:p.id,confirmed:true});alert(r.result);await loadAdmin();}
        catch(e){alert(e.message)}
        finally{recovery.disabled=false}
      });
      recovery.className='category gb-admin-danger';
    }
  }
  adminPager(queue,payoutPage,10,data.pending,n=>payoutPage=n);
}

function adminUsers(data){
  const box=byId('admin-members');
  if(!data.members.length) adminNode(box,'p','No matching users.').className='admin-empty';
  else {
    const header=adminNode(box,'div','');
    header.className='admin-pair';
    adminNode(header,'small',data.matches+(data.matches===1?' user':' users'));
    adminNode(header,'small','Available balance');
    const list=adminNode(box,'div','');
    list.className='admin-list';
    for(const m of data.members){
      const gifts=m.gifts+(m.gifts===1?' gift':' gifts');
      const button=adminNode(list,'button','',()=>openAdminUser(String(m.id)));
      button.type='button';button.className='gb-admin-user-row';
      adminAvatar(button,String(m.id),m.username);
      const labels=adminNode(button,'span','');labels.className='gb-admin-user-label';
      adminNode(labels,'strong',m.username?'@'+m.username:'ID '+m.id);
      adminNode(labels,'small',(m.username?'ID '+m.id+' · ':'')+gifts);
      adminNode(button,'strong',formatTon(m.nano)).className='gb-admin-user-balance';
      adminNode(button,'span','›').className='gb-admin-user-chevron';
    }
  }
  adminPager(box,adminPage,20,data.matches,n=>adminPage=n);
  queueAdminAvatars();
}

function adminActivity(events){
  const box=byId('admin-activity');
  box.replaceChildren();
  if(!events.length){
    adminNode(box,'p','No activity yet.').className='admin-empty';
    return;
  }
  adminNode(box,'small','Latest '+events.length+' events');
  for(const entry of events){
    const row=adminNode(box,'details','');
    row.className='admin-list';
    const label=entry.event.replaceAll('.',' ').replaceAll('_',' ');
    const summary=adminNode(row,'summary','');
    adminRow(summary,label.charAt(0).toUpperCase()+label.slice(1),new Date(entry.at_time).toLocaleString(),
      entry.amount==null?'':formatTon(entry.amount));
    const body=adminNode(row,'div','');
    adminPair(body,'Actor',entry.actor||'System');
    adminPair(body,'Recipient',entry.recipient||'—');
    if(entry.ref) adminNode(body,'code',entry.ref);
  }
}

async function adminReserves(version){
  const box=byId('admin-backing'), status=byId('admin-coverage');
  status.textContent='Checking…';
  status.className='';
  box.replaceChildren();
  if(byId('admin-revenue'))byId('admin-revenue').textContent='Checking revenue…';
  byId('admin-activity').textContent='Loading activity…';
  try{
    const r=await depositApi({action:'reserves'});
    if(version!==adminLoad) return;
    const delta=r.walletNano==null?null:BigInt(r.walletNano)-BigInt(r.liabilities);
    status.textContent=delta===null?'Unavailable':delta<0?'Short by '+formatTon(-delta):'Covered';
    status.className=delta===null?'':delta<0?'shortfall':'covered';
    if('hotNano' in r){
      adminPair(box,'Treasury',r.treasuryNano==null?'—':formatTon(r.treasuryNano));
      adminPair(box,'Withdrawal wallet',r.hotNano==null?'—':formatTon(r.hotNano));
    }
    adminPair(box,'hotNano' in r?'Combined reserves':'Wallet',r.walletNano==null?'—':formatTon(r.walletNano));
    adminPair(box,'Owed incl. holds',formatTon(r.liabilities));
    adminPair(box,'Referral credits',formatTon(r.rewards));
    const revenue=byId('admin-revenue');
    if(revenue){
      revenue.replaceChildren();
      const net=BigInt(r.net), rewards=BigInt(r.rewards);
      const signed=n=>n<0n?'−'+formatTon((-n).toString()):formatTon(n.toString());
      adminPair(revenue,'Gross trading fees',signed(net+rewards));
      adminPair(revenue,'Referral credits',signed(rewards));
      adminPair(revenue,'Net trading fees',signed(net));
      adminPair(revenue,'Wallet surplus / shortfall',delta===null?'Unavailable':signed(delta));
      adminNode(revenue,'p','Accounting figures only. Net fees are not necessarily withdrawable profit. User liabilities, pending payouts and network costs must be reconciled before any platform withdrawal.').className='status';
    }
        adminPair(box,'Net fees',formatTon(r.net));
    adminActivity(r.log);
  }catch(e){
    if(version!==adminLoad) return;
    status.textContent='Unavailable';
    if(byId('admin-revenue'))byId('admin-revenue').textContent='Revenue unavailable.';
    box.textContent=byId('admin-activity').textContent=e.message;
  }
}

async function loadAdmin(){
  if(byId('admin-panel').hidden || !byId('admin').classList.contains('active')) return;
  if(byId('admin').dataset.view==='support')return window.loadSupportInbox?.();
  if(byId('admin').dataset.view==='userprofile')return loadAdminUserProfile();
  if(byId('admin').dataset.view==='pro')return window.loadAdminPro?.();
  window.refreshAdminTicketCount?.(true);
  const version=++adminLoad;
  const status=byId('admin-status');
  status.textContent='Updating…';
  status.classList.remove('admin-warning');
  for(const id of ['summary','payouts','members']) byId('admin-'+id).replaceChildren();
  for(const id of ['sales','pending','transfers','count']){
    const badge=byId('admin-'+id);
    badge.classList.remove('pending');
    badge.textContent='—';
  }
  adminReserves(version);
  window.checkReserveStatus?.();
  try{
    const data=await depositApi({action:'dashboard',page:adminPage,payoutPage,search:adminSearch});
    if(version!==adminLoad) return;
    adminSummary(data);
    adminPayouts(data);
    adminUsers(data);
    status.textContent='Updated '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  } catch(e){
    if(version!==adminLoad) return;
    status.textContent=e.message;
    status.classList.add('admin-warning');
  }
}

/* Turnkey cost report: isolated from inline application scripts. */
let turnkeyCostBusy=false,turnkeyCostLoaded=false;
function parseTurnkeyBudget(raw){
 const value=String(raw).trim().replace(',','.');
 if(!/^\d{1,4}(\.\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.');
 const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return cents>=100&&cents<=100000?cents:null;
}
async function loadTurnkeyCosts(budgetCents){
 if(turnkeyCostBusy)return;
 const el=byId('turnkey-cost-report'),input=byId('turnkey-budget'),save=byId('turnkey-save'),refresh=byId('turnkey-refresh');
 if(!el||!input||!save||!refresh||byId('admin-panel').hidden)return;
 turnkeyCostBusy=true;save.disabled=refresh.disabled=true;input.disabled=true;
 el.textContent=budgetCents===undefined?'Checking signing costs…':'Saving budget…';
 try{
  const data=await giftRequest({action:'turnkeyCost',...(budgetCents===undefined?{}:{budgetCents})});
  el.replaceChildren();
  const usd=cents=>'$'+(Number(cents)/100).toFixed(2);
  const cost=Number(data.estimateCents),budget=Number(data.budgetCents);
  if(!Number.isFinite(cost)||cost<0||!Number.isFinite(budget)||budget<100)throw Error('Invalid report');
  const hero=adminNode(el,'div','');hero.className='gb-cost-metrics';
  for(const [label,value] of [['Estimated cost',usd(cost)],['Monthly budget',usd(budget)]]){
    const cell=adminNode(hero,'div','');adminNode(cell,'small',label);adminNode(cell,'strong',value);
  }
  const progress=adminNode(el,'progress','');progress.max=budget;progress.value=Math.min(cost,budget);progress.setAttribute('aria-label','Estimated monthly budget used');
  adminNode(el,'small',Math.round(cost/budget*100)+'% of budget · '+String(data.month).slice(0,7)+' UTC');
  adminPair(el,'Provider baseline',String(data.baseline));
  adminPair(el,'Tracked requests',String(data.attempts));
  adminPair(el,'Completed / uncertain',data.completed+' / '+data.uncertain);
  adminNode(el,'p',data.level===100?'Budget reached — review Turnkey Billing.':data.level===80?'Approaching budget — review signing usage.':budgetCents===undefined?'Below warning threshold.':'Budget saved.').className=data.level?'admin-warning':'status';
  if(data.baselineObservedAt)adminNode(el,'small','Baseline checked '+new Date(data.baselineObservedAt).toLocaleString());
  input.value=(budget/100).toFixed(2);turnkeyCostLoaded=true;
 }catch{el.textContent='Signing cost monitor unavailable. Use Refresh costs to retry.';turnkeyCostLoaded=false;}
 finally{turnkeyCostBusy=false;save.disabled=refresh.disabled=false;input.disabled=false;}
}
async function saveTurnkeyBudget(){
 const cents=parseTurnkeyBudget(byId('turnkey-budget').value);
 if(cents===null){alert('Enter a USD budget from 1 to 1000, e.g. 5 or 5,50.');return}
 await loadTurnkeyCosts(cents);
}
function bindTurnkeyCosts(){
 const panel=byId('turnkey-cost-panel');
 if(!panel||panel.dataset.costBound)return;
 panel.dataset.costBound='true';
 panel.addEventListener('toggle',()=>{if(panel.open)loadTurnkeyCosts()});
 byId('turnkey-save').addEventListener('click',saveTurnkeyBudget);
 byId('turnkey-refresh').addEventListener('click',()=>loadTurnkeyCosts());
 if(panel.open)loadTurnkeyCosts();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bindTurnkeyCosts,{once:true});
else bindTurnkeyCosts();

/* One explicit refresh covers the current admin view and visible read-only reports.
   Never call signing, budget-save or trading-state mutation from refresh. */
let adminRefreshBusy=false;
async function refreshAdminPanel(){
 const root=byId('admin'),button=byId('admin-refresh');
 if(adminRefreshBusy||!root.classList.contains('active')||byId('admin-panel').hidden||paying||sending)return;
 adminRefreshBusy=true;button.disabled=true;button.setAttribute('aria-busy','true');
 try{
  const view=root.dataset.view;
  await loadAdmin();
  if(!root.classList.contains('active')||root.dataset.view!==view||byId('admin-panel').hidden||view!=='overview')return;
  const checks=[];
  if(byId('security-center').open){
   checks.push(loadSecurityReview(),loadProtectionReview(),loadOpsReview(),loadTradingControl());
  }
  if(byId('turnkey-cost-panel').open)checks.push(loadTurnkeyCosts());
  await Promise.allSettled(checks);
 }finally{adminRefreshBusy=false;button.disabled=false;button.removeAttribute('aria-busy');}
}

/* Read-only profile; use a sequence token to discard responses after leaving a profile. */
function openAdminUser(id){
 if(byId('admin-panel').hidden||!byId('admin').classList.contains('active')||!/^[1-9]\d{0,15}$/.test(id))return;
 adminProfileId=id;adminView('userprofile');return loadAdminUserProfile();
}
async function loadAdminUserProfile(){
 const id=adminProfileId,seq=++adminProfileSeq,box=byId('admin-userprofile-body');
 if(!id||byId('admin-panel').hidden||byId('admin').dataset.view!=='userprofile')return;
 const current=()=>seq===adminProfileSeq&&adminProfileId===id&&byId('admin').classList.contains('active')&&byId('admin').dataset.view==='userprofile'&&!byId('admin-panel').hidden;
 box.textContent='Loading user profile…';
 try{
  const p=await depositApi({action:'adminUserProfile',target:id});
  if(!current())return;
  if(p.id!==id)throw Error('Profile mismatch');
  box.replaceChildren();
  const head=adminNode(box,'section','');head.className='gb-admin-profile-card';
  const title=adminNode(head,'div','');title.className='gb-admin-profile-heading';
  adminAvatar(title,id,p.username);
  const labels=adminNode(title,'div','');adminNode(labels,'h2',p.username?'@'+p.username:'Telegram user');adminNode(labels,'small','ID '+id);
  adminPair(head,'Available balance',formatTon(p.nano));
  adminPair(head,'Gifts in Storage',String(p.giftCount));
  adminPair(head,'Registered',p.joined?new Date(p.joined).toLocaleDateString():'Not recorded');
  const actions=adminNode(head,'div','');actions.className='gb-admin-action-grid';
  adminNode(actions,'button','Copy Telegram ID',async()=>{try{await navigator.clipboard.writeText(id);alert('Telegram ID copied.')}catch{prompt('Copy Telegram ID',id)}}).className='category';
  adminNode(actions,'button','Open Telegram profile',()=>{
    const username=typeof p.username==='string'&&/^[a-zA-Z0-9_]{5,32}$/.test(p.username)?p.username:null;
    if(username){const url='https://t.me/'+username;if(tg?.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener');}
    else{const link=document.createElement('a');link.href='tg://user?id='+id;link.click();}
  }).className='buy-button';
  renderAdminUserInsights(box,p.insights);
  window.renderAdminProUser?.(box,p);
  const gifts=adminNode(box,'section','');gifts.className='gb-admin-profile-card';
  adminNode(gifts,'h3','Storage');
  if(!p.gifts.length)adminNode(gifts,'small','No gifts in Storage.');
  for(const g of p.gifts)adminPair(gifts,g.slug,String(g.status).replaceAll('_',' '));
  if(p.moreGifts)adminNode(gifts,'small','Showing first 20 gifts.');
  const history=adminNode(box,'section','');history.className='gb-admin-profile-card';
  adminNode(history,'h3','Recent activity');
  const filters=adminNode(history,'div','');filters.className='gb-admin-history-filters';
  const select=adminNode(filters,'select','');select.setAttribute('aria-label','Filter recent transactions');
  for(const kind of ['All','Deposit','Withdrawal','Purchase','Sale','Referral']){const opt=adminNode(select,'option',kind);opt.value=kind;}
  const rows=adminNode(history,'div','');rows.setAttribute('aria-live','polite');
  function draw(){rows.replaceChildren();const shown=p.history.filter(h=>select.value==='All'||h.kind===select.value);
    if(!shown.length)adminNode(rows,'small','No matching recent transactions.');
    for(const h of shown){
      const amount=h.nano===null?'—':(h.nano.startsWith('-')?'−':'')+formatTon(h.nano.replace(/^-/,''));
      adminRow(rows,h.kind,new Date(h.at).toLocaleString()+' · '+h.status,amount);
    }
  }
  select.onchange=draw;draw();
  adminNode(history,'small','Filter applies to the latest '+p.history.length+' recorded transactions (maximum 20).');
  queueAdminAvatars();
 }catch{if(current()){box.textContent='User profile unavailable.';adminNode(box,'button','Retry',loadAdminUserProfile).className='category';}}
}

/* Session-only, bounded avatar cache. Fetch lazily, only for the active admin
   view. A hidden Users list generated by the overview never fetches pictures. */
const adminAvatarCache=new Map(),adminAvatarPending=new Set();
let adminAvatarGeneration=0;
function clearAdminAvatars(){adminAvatarGeneration++;adminAvatarCache.clear();}
function adminAvatar(parent,id,username){
 const el=adminNode(parent,'span',(username||id).slice(0,1).toUpperCase());
 el.className='gb-admin-user-avatar';el.dataset.avatarId=id;el.setAttribute('aria-hidden','true');return el;
}
function avatarView(){
 const root=byId('admin');
 return !byId('admin-panel').hidden&&root.classList.contains('active')&&['users','userprofile'].includes(root.dataset.view)?byId('admin-'+root.dataset.view):null;
}
function paintAdminAvatar(el,photo){
 if(!photo||el.querySelector('img'))return;
 const img=document.createElement('img');img.alt='';img.decoding='async';img.referrerPolicy='no-referrer';
 img.onload=()=>{if(el.isConnected)el.classList.add('has-photo');};img.onerror=()=>{img.remove();el.classList.remove('has-photo');};
 img.src='data:image/jpeg;base64,'+photo;el.append(img);
}
function queueAdminAvatars(){
 const view=avatarView();if(!view)return;
 for(const el of view.querySelectorAll('[data-avatar-id]')){
  const id=el.dataset.avatarId;
  if(!/^[1-9]\d{0,15}$/.test(id)||el.querySelector('img'))continue;
  const hit=adminAvatarCache.get(id);
  if(hit&&hit.until>Date.now()){paintAdminAvatar(el,hit.photo);continue;}
  if(adminAvatarPending.has(id)||adminAvatarPending.size>=2)continue;
  const generation=adminAvatarGeneration;
  adminAvatarPending.add(id);
  fetch('/api/deposit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'adminUserAvatar',target:id,initData:tg?.initData}),signal:AbortSignal.timeout(15000),cache:'no-store'}).then(async r=>{
   if(!r.ok)return null;
   const data=await r.json();
   return data.id===id&&typeof data.photo==='string'&&data.photo.length<=175000&&/^[A-Za-z0-9+/]+={0,2}$/.test(data.photo)?data.photo:null;
  }).catch(()=>null).then(photo=>{
   if(generation!==adminAvatarGeneration)return;
   if(adminAvatarCache.size>=128)adminAvatarCache.delete(adminAvatarCache.keys().next().value);
   adminAvatarCache.set(id,{photo,until:Date.now()+(photo?300000:60000)});
  }).finally(()=>{adminAvatarPending.delete(id);queueAdminAvatars();});
 }
}

function renderAdminUserInsights(box,s){
 const card=adminNode(box,'section','');card.className='gb-admin-profile-card';
 adminNode(card,'h3','Account insights');
 if(!s){adminNode(card,'small','All-time statistics unavailable. Refresh profile to retry.');return;}
 const metrics=adminNode(card,'div','');metrics.className='gb-admin-insight-grid';
 for(const [label,value] of [['Confirmed deposits',formatTon(s.deposited)],['Paid withdrawals',formatTon(s.withdrawn)],['Purchases',String(s.purchases)],['Sales',String(s.sales)]]){
  const tile=adminNode(metrics,'div','');adminNode(tile,'small',label);adminNode(tile,'strong',value);
 }
 adminPair(card,'Pending withdrawals',formatTon(s.pendingWithdrawal));
 adminPair(card,'Total spent on purchases',formatTon(s.spent));
 adminPair(card,'Sale proceeds after fees',formatTon(s.saleProceeds));
 adminPair(card,'Seller fees',formatTon(s.fees));
 adminPair(card,'Last recorded transaction',s.lastTransaction?new Date(s.lastTransaction).toLocaleString():'None recorded');
 const referrals=adminNode(box,'section','');referrals.className='gb-admin-profile-card';
 adminNode(referrals,'h3','Referrals & membership');
 adminPair(referrals,'Registered referrals',String(s.referrals));
 adminPair(referrals,'Credited referral rewards',formatTon(s.referralEarned));
 adminPair(referrals,'Invited by',s.invitedBy||'Not recorded');
 adminPair(referrals,'Club membership',s.memberRegistered?'Registered':'Not recorded');
 adminPair(referrals,'Beta access',s.betaAdmitted?'Admitted':'Not admitted');
 adminNode(referrals,'small','Referral registrations are recorded accounts, not a verified giveaway ranking.');
}
