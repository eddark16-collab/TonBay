// Only known navigation targets are accepted. Every private operation uses signed initData.
(async()=>{
 if(!tg?.initData)return;
 const route=new URLSearchParams(tg.initData).get('start_param');
 const destinations=['storage','balance','giveaway','invite','help','sales','offers','admin','admin_users','admin_payouts','admin_beta','admin_giveaway'];
 if(!destinations.includes(route))return;
 await Promise.allSettled([initialMarket,initialGifts]);
 if(!byId('market').classList.contains('active')||document.querySelector('dialog[open]'))return;
 switch(route){
  case 'storage':return byId('storage-tab').click();
  case 'balance':return openDeposit();
  case 'help':return openClub('help');
  case 'giveaway':return openClub('home');
  case 'invite':return openReferralPromo();
  case 'sales':return trustPanel('sales');
  case 'offers':return marketTab('bids');
 }
 const state=await refreshBalance();
 if(!state.admin||byId('admin-panel').hidden)return;
 byId('admin-panel').click();
 if(route==='admin_users')adminView('users');
 if(route==='admin_payouts')adminView('payouts');
 if(route==='admin_beta')await openClub('admin');
 if(route==='admin_giveaway')await openClub('campaign');
})().catch(()=>{window.alert('Reopen GemBay in Telegram to load this page.')});
