(()=>{
let filter='all',period='all',seq=0,notices=null,trades=null,working=false,loading=false;
const expandedDays=new Map();
function activityDayKey(value){
 if(value==null||value==='')return 'unknown';
 const d=new Date(value);
 if(!Number.isFinite(d.getTime()))return 'unknown';
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function dayBefore(now,days){
 const d=new Date(now);d.setDate(d.getDate()-days);return activityDayKey(d);
}
function groupActivityDays(items,getDate,now,period){
 const today=activityDayKey(now),yesterday=dayBefore(now,1),week=dayBefore(now,6);
 const groups=new Map();
 for(const item of items){
   const key=activityDayKey(getDate(item));
   if(period==='today'&&key!==today||period==='yesterday'&&key!==yesterday||
      period==='week'&&(key==='unknown'||key<week||key>today)||
      period.startsWith('day:')&&key!==period.slice(4))continue;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(item);
 }
 return [...groups].sort(([a],[b])=>a==='unknown'?1:b==='unknown'?-1:b.localeCompare(a));
}
function activityDayLabel(key,now){
 if(key===activityDayKey(now))return 'Today';
 if(key===dayBefore(now,1))return 'Yesterday';
 if(key==='unknown')return 'Date unavailable';
 const [y,m,d]=key.split('-').map(Number);
 return new Date(y,m-1,d).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
}

const root=()=>byId('gb-activity-feed');
const active=()=>byId('activity').classList.contains('active');
const make=(parent,tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;parent.append(e);return e};
const icon=(parent,name)=>{const i=make(parent,'i');i.setAttribute('data-lucide',name);};
const date=x=>activityDayKey(x)==='unknown'?'Date unavailable':new Date(x).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
function row(parent,title,sub,ic,style,value,fresh=false){
 const r=make(parent,'article',undefined,'gb-event'+(fresh?' fresh':''));
 const glyph=make(r,'span',undefined,'gb-event-icon '+style);icon(glyph,ic);
 const body=make(r,'div',undefined,'gb-event-copy');make(body,'strong',title);make(body,'small',sub);
 if(value)make(r,'span',value,'gb-event-value '+style);
 if(fresh)make(r,'span',undefined,'gb-event-dot');
}
function empty(text,failed=false){const e=make(root(),'div',undefined,'gb-event-empty');icon(e,failed?'alert-circle':'inbox');make(e,'strong',text);if(failed){const b=make(e,'button','Retry');b.onclick=refreshActivityCenter;}else make(e,'small','Your activity will appear here.');}
function saveExpanded(){
 for(const group of root().querySelectorAll('details[data-activity-day]')){
   expandedDays.set(group.dataset.activityDay,group.open);
 }
}
function periodOptions(items,getDate,now){
 const select=byId('activity-period');
 const dates=byId('activity-date-options');
 dates.replaceChildren();
 const keys=groupActivityDays(items,getDate,now,'all').map(([key])=>key).filter(k=>k!=='unknown');
 if(period.startsWith('day:')&&!keys.includes(period.slice(4)))keys.push(period.slice(4));
 for(const key of keys.sort((a,b)=>b.localeCompare(a))){
   const option=make(dates,'option',activityDayLabel(key,now));option.value='day:'+key;
 }
 dates.hidden=!keys.length;select.value=period;
}
function renderDay(key,items,now,draw){
 const group=make(root(),'details',undefined,'gb-activity-day');
 const id=filter+':'+key;
 group.dataset.activityDay=id;
 group.open=period==='today'||period==='yesterday'||period.startsWith('day:')|| (expandedDays.get(id)??key===activityDayKey(now));
 const summary=make(group,'summary');
 const glyph=make(summary,'span',undefined,'gb-day-calendar');icon(glyph,'calendar-days');
 const copy=make(summary,'span',undefined,'gb-day-copy');make(copy,'strong',activityDayLabel(key,now));
 if(key!=='unknown'&&(key===activityDayKey(now)||key===dayBefore(now,1))){
   const [y,m,d]=key.split('-').map(Number);
   make(copy,'small',new Date(y,m-1,d).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}));
 }
 make(summary,'span',String(items.length),'gb-day-count');
 const chevron=make(summary,'span',undefined,'gb-day-chevron');icon(chevron,'chevron-down');
 const body=make(group,'div',undefined,'gb-day-events');
 for(const item of items)draw(body,item);
}
function render(){
 if(!active()||loading)return;
 saveExpanded();
 const n=notices?.unread;
 byId('activity-summary-count').textContent=Number.isInteger(n)?(n?n+' unread':'You’re up to date'):'Notifications';
 byId('activity-read-all').hidden=!n||!notices?.items?.length||filter==='trades';
 byId('activity-list-title').textContent=filter==='trades'?'Trading history':filter==='unread'?'Unread notifications':'Recent activity';
 for(const b of document.querySelectorAll('[data-activity-filter]'))b.setAttribute('aria-pressed',String(b.dataset.activityFilter===filter));
 root().replaceChildren();
 const source=filter==='trades'?trades:notices?.items;
 const today=new Date();
 const getDate=filter==='trades'?t=>t.sold_at:m=>m.at;
 const items=source?.filter(m=>filter!=='unread'||!m.read)||[];
 periodOptions(items,getDate,today);
 const groups=groupActivityDays(items,getDate,today,period);
 const total=groups.reduce((sum,[,rows])=>sum+rows.length,0);
 byId('activity-period-count').textContent=source?(total+' loaded '+(total===1?'activity':'activities')):'';
 if(!source){empty(filter==='trades'?'Trading history unavailable':'Notifications unavailable',true)}
 else if(!total){empty(period!=='all'?'No activity in this period':filter==='trades'?'No trades yet':filter==='unread'?'No unread notifications':'No activity yet')}
 else for(const [key,entries] of groups){
   renderDay(key,entries,today,(parent,t)=>{
     if(filter==='trades'){
       const sold=t.side==='sell';const amount=BigInt(t.price)-(sold?BigInt(t.fee):0n);
       row(parent,t.slug,date(t.sold_at)+' · '+(sold?'Sold · net':'Bought'),sold?'arrow-up-right':'arrow-down-left',sold?'positive':'neutral',(sold?'+':'−')+formatTon(amount));
     }else{
       const text=String(t.body),low=text.toLowerCase();
       const ic=/withdrawal.*cancelled/.test(low)?'circle-x':/deposit.*confirmed/.test(low)?'arrow-down-to-line':/withdrawal.*paid/.test(low)?'arrow-up-from-line':/sold|purchased|purchase/.test(low)?'gift':/offer/.test(low)?'hand-coins':/deposit|withdrawal|payment/.test(low)?'wallet':/price/.test(low)?'chart-no-axes-combined':'bell';
       const style=ic==='circle-x'?'cancelled':ic==='arrow-down-to-line'?'positive':ic==='arrow-up-from-line'?'outgoing':'neutral';
       row(parent,text,date(t.at),ic,style,null,!t.read);
     }
   });
 }
 window.lucide?.createIcons?.();
}
window.setActivityFilter=value=>{if(!['all','trades','unread'].includes(value))return;saveExpanded();filter=value;render()};
window.setActivityPeriod=value=>{
 if(!['all','today','yesterday','week'].includes(value)&&!/^day:\d{4}-\d{2}-\d{2}$/.test(value))return;
 saveExpanded();period=value;render();
};
window.refreshActivityCenter=async()=>{
 if(!active())return;
 const v=++seq;saveExpanded();loading=true;root().textContent='Loading activity…';byId('activity-period-count').textContent='';
 if(!tg?.initData){loading=false;root().replaceChildren();empty('Open GemBay in Telegram');window.lucide?.createIcons?.();return;}
 const [a,b]=await Promise.allSettled([window.getActivityNotifications(),giftRequest({action:'portfolioHistory'})]);
 if(v!==seq)return;
 loading=false;
 if(!active())return;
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
