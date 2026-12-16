(()=>{
let filter='all',seq=0,notices=null,trades=null,working=false;
const root=()=>byId('gb-activity-feed');
const active=()=>byId('activity').classList.contains('active');
const make=(parent,tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;parent.append(e);return e};
const icon=(parent,name)=>{const i=make(parent,'i');i.setAttribute('data-lucide',name);};
const date=x=>new Date(x).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function row(parent,title,sub,ic,style,value,fresh=false){
 const r=make(parent,'article',undefined,'gb-event'+(fresh?' fresh':''));
 const glyph=make(r,'span',undefined,'gb-event-icon '+style);icon(glyph,ic);
 const body=make(r,'div',undefined,'gb-event-copy');make(body,'strong',title);make(body,'small',sub);
 if(value)make(r,'span',value,'gb-event-value '+style);
 if(fresh)make(r,'span',undefined,'gb-event-dot');
}
function empty(text,failed=false){const e=make(root(),'div',undefined,'gb-event-empty');icon(e,failed?'alert-circle':'inbox');make(e,'strong',text);if(failed){const b=make(e,'button','Retry');b.onclick=refreshActivityCenter;}else make(e,'small','Your activity will appear here.');}
function render(){
 if(!active())return;
 const n=notices?.unread;
 byId('activity-summary-count').textContent=Number.isInteger(n)?(n?n+' unread':'You’re up to date'):'Notifications';
 byId('activity-read-all').hidden=!n||!notices?.items?.length||filter==='trades';
 byId('activity-list-title').textContent=filter==='trades'?'Trading history':filter==='unread'?'Unread notifications':'Recent activity';
 for(const b of document.querySelectorAll('[data-activity-filter]'))b.setAttribute('aria-pressed',String(b.dataset.activityFilter===filter));
 root().replaceChildren();
 if(filter==='trades'){
 if(!trades){empty('Trading history unavailable',true)}
 else if(!trades.length)empty('No trades yet');
 else for(const t of trades){const sold=t.side==='sell';const amount=BigInt(t.price)-(sold?BigInt(t.fee):0n);row(root(),t.slug,date(t.sold_at)+' · '+(sold?'Sold · net':'Bought'),sold?'arrow-up-right':'arrow-down-left',sold?'positive':'neutral',(sold?'+':'−')+formatTon(amount))}
 }else if(!notices){empty('Notifications unavailable',true)}
 else{
 const items=notices.items.filter(m=>filter!=='unread'||!m.read);
 if(!items.length)empty(filter==='unread'?'No unread notifications':'No activity yet');
 for(const m of items){const text=String(m.body),low=text.toLowerCase();const ic=/sold|purchased|purchase/.test(low)?'gift':/offer/.test(low)?'hand-coins':/deposit|withdrawal|payment/.test(low)?'wallet':/price/.test(low)?'chart-no-axes-combined':'bell';row(root(),text,date(m.at),ic,'neutral',null,!m.read)}
 }
 window.lucide?.createIcons?.();
}
window.setActivityFilter=value=>{if(!['all','trades','unread'].includes(value))return;filter=value;render()};
window.refreshActivityCenter=async()=>{
 if(!active())return;
 const v=++seq;root().textContent='Loading activity…';
 if(!tg?.initData){root().replaceChildren();empty('Open GemBay in Telegram');window.lucide?.createIcons?.();return;}
 const [a,b]=await Promise.allSettled([window.getActivityNotifications(),giftRequest({action:'portfolioHistory'})]);
 if(v!==seq||!active())return;
 notices=a.status==='fulfilled'&&Array.isArray(a.value.items)?a.value:null;
 trades=b.status==='fulfilled'&&Array.isArray(b.value.trades)?b.value.trades:null;
 render();
};
window.readActivityCenter=async()=>{
 if(working||!notices?.items?.length)return;working=true;
 const btn=byId('activity-read-all');btn.disabled=true;
 try{await window.getActivityNotifications(notices.items[0].id);await refreshActivityCenter()}
 catch{root().prepend(Object.assign(document.createElement('p'),{textContent:'Could not mark notifications as read. Try again.'}))}
 finally{working=false;btn.disabled=false}
};
})();
