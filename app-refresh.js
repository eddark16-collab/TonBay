(()=> {
'use strict';
const $=id=>document.getElementById(id);
let running=false,lastWalletRead=-Infinity,lastPageRead=-Infinity,interaction=0;
const MANUAL_REFRESH_GAP=5000;
const safe=()=>!document.hidden&&!document.documentElement.classList.contains('gem-splash-active')&&
 !document.body.classList.contains('wallet-confirming')&&!sending&&!checking&&!paying&&!trading&&
 !document.querySelector('dialog[open]')&&(!document.getElementById('nft-details-modal')||document.getElementById('nft-details-modal').style.display!=='flex')&&
 !document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
const walletOpen=()=>$('deposit-modal').style.display==='flex';
const walletSafe=()=>safe()&&walletOpen()&&$('ton-sheet').dataset.view==='history'&&
 !$('ton-pending').open&&!$('wallet-history').querySelector('details[open],button:disabled')&&
 !$('pending-list').querySelector('button:disabled');
const pageSafe=()=>safe()&&!walletOpen()&&!bulkBuyMode&&!giftRefreshBusy;
const activity=()=>document.querySelector('.page.active')?.id;
function notice(message){const status=$('gb-refresh-status');status.textContent=message;status.hidden=false;}
let noticeTimer;
function flash(message){notice(message);clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{$('gb-refresh-status').hidden=true},3500);}
async function walletRefresh(manual=false){
 if(running||!tg?.initData||!walletSafe()||(!manual&&historyOffset!==0))return;
 const now=Date.now();if(now-lastWalletRead<(manual?MANUAL_REFRESH_GAP:30000)){if(manual)flash('Please wait before refreshing again.');return;}
 lastWalletRead=now;running=true;
 const token=interaction,offset=historyOffset,button=$('gb-wallet-refresh');
 const canApply=()=>walletSafe()&&interaction===token&&historyOffset===offset;
 button.disabled=true;button.setAttribute('aria-busy','true');
 try{
   const state=await depositApi({action:'state'});
   if(!canApply())return;
   const balance=formatTon(state.nano);
   for(const id of ['wallet-total','profile-ton-balance','ton-balance-value'])$(id).textContent=balance;
   await showHistory(offset,{silent:true,canApply});
   if(manual&&canApply())flash('Wallet updated');
 }catch{if(manual)flash('Refresh unavailable. Try again.');}
 finally{running=false;button.disabled=false;button.removeAttribute('aria-busy')}
}
async function refreshPage(){
 if(running||!tg?.initData||!pageSafe()){flash('Finish the current action before refreshing.');return;}
 const now=Date.now();if(now-lastPageRead<MANUAL_REFRESH_GAP){flash('Please wait before refreshing again.');return;}
 lastPageRead=now;
 running=true;const button=$('gb-app-refresh');button.disabled=true;button.setAttribute('aria-busy','true');
 try{
  const page=activity();
  if(page==='admin')await loadAdmin();
  else if(page==='activity')await window.refreshActivityCenter?.();
  else{
   const reads=[refreshBalance(),syncMember()];
   if(['market','storage','sell','profile'].includes(page))reads.push(refreshGifts());
   if(page==='storage'&&!$('storage-activity').hidden)reads.push(loadPersonalTrades($('storage-trades')));
   if(page==='market')reads.push(loadMarketplace());
   const results=await Promise.allSettled(reads);
   if(results.some(r=>r.status==='rejected'))throw Error('Refresh incomplete');
  }
  flash('Refresh finished');
 }catch{flash('Refresh unavailable. Try again.');}
 finally{running=false;button.disabled=false;button.removeAttribute('aria-busy')}
}
const status=document.createElement('div');
status.id='gb-refresh-status';status.setAttribute('role','status');status.hidden=true;document.body.append(status);
$('gb-app-refresh').addEventListener('click',refreshPage);
$('gb-wallet-refresh').addEventListener('click',()=>walletRefresh(true));
$('gb-app-reload').addEventListener('click',()=>{
 if(running||!pageSafe()){flash('Finish the current action before reloading.');return;}
 if(confirm('Reload GemBay inside Telegram to load the latest app version? Unsaved inputs will be cleared.'))window.location.reload();
});
// Never refresh over a user's pending click, dialog, transaction or older history page.
document.addEventListener('pointerdown',()=>{interaction++},true);
document.addEventListener('keydown',()=>{interaction++},true);
setInterval(()=>{if(walletSafe())walletRefresh()},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)walletRefresh()});
})();