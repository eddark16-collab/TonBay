(()=>{
const categories={ton:'TON Deposit / Withdrawal',gift:'Missing Gift',trade:'Purchase / Sale Issue',security:'Account & Security',bug:'Report a Bug'};
let status='open',offset=0,version=0,busy=false,photoUrl;
const box=()=>byId('admin-support');
const active=()=>byId('admin').classList.contains('active')&&byId('admin').dataset.view==='support'&&!byId('admin-panel').hidden;
const node=(p,tag,t,cls)=>{const e=document.createElement(tag);e.textContent=t||'';if(cls)e.className=cls;p.append(e);return e};
const button=(p,t,fn,cls='category')=>{const e=node(p,'button',t,cls);e.type='button';e.onclick=fn;return e};
async function request(data,photo=false){
 const r=await fetch('/api/support-admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,initData:tg.initData}),signal:AbortSignal.timeout(20000)});
 if(photo&&r.ok)return r.blob();
 const d=await r.json();if(!r.ok)throw Error(d.error||'Support unavailable');return d;
}
function clear(){++version;if(photoUrl){URL.revokeObjectURL(photoUrl);photoUrl=null}box().replaceChildren();}
window.clearSupportInbox=clear;
window.loadSupportInbox=async()=>{
 if(!active()||busy)return;clear();const v=version,p=box();
 const header=node(p,'div','','support-inbox-filters');
 for(const s of ['open','answered','closed']){const b=button(header,s[0].toUpperCase()+s.slice(1),()=>{status=s;offset=0;loadSupportInbox()});b.setAttribute('aria-pressed',String(status===s))}
 const list=node(p,'div','Loading tickets…','support-inbox-list');
 try{const d=await request({action:'list',status,offset});if(v!==version||!active())return;list.replaceChildren();
 if(!d.tickets.length)node(list,'p','No tickets.','support-empty');
 for(const t of d.tickets){const b=button(list,'',()=>view(t.id),'support-ticket');node(b,'strong',categories[t.category]||t.category);node(b,'small','User '+t.uid+' · '+new Date(t.created).toLocaleString());node(b,'span',(t.body||'Screenshot attached').slice(0,180))}
 const pager=node(p,'div','','support-pager');const prev=button(pager,'Previous',()=>{offset=Math.max(0,offset-20);loadSupportInbox()});prev.disabled=!offset;const next=button(pager,'Next',()=>{offset+=20;loadSupportInbox()});next.disabled=!d.more;
 }catch(e){if(v===version&&active())list.textContent=e.message}
};
async function view(id){if(!active()||busy)return;clear();const v=version,p=box();button(p,'← Back to tickets',loadSupportInbox);const card=node(p,'div','Loading…','panel support-detail');
 try{const d=await request({action:'view',id});if(v!==version||!active())return;const t=d.ticket;card.replaceChildren();node(card,'h2',categories[t.category]||t.category);node(card,'small',t.status.toUpperCase()+' · User '+t.uid);node(card,'small',new Date(t.created).toLocaleString());node(card,'p',t.body||'Screenshot attached','support-message');
 if(d.hasPhoto){const holder=node(card,'div','');button(holder,'View screenshot',async()=>{try{const blob=await request({action:'photo',id},true);if(v!==version||!active())return;if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=URL.createObjectURL(blob);holder.replaceChildren();const img=document.createElement('img');img.src=photoUrl;img.alt='Customer screenshot';holder.append(img)}catch(e){if(v===version)node(holder,'p',e.message,'status')}})}
 if(t.answer){node(card,'strong','Latest support reply');node(card,'p',t.answer,'support-message')}
 if(t.status!=='closed'){const a=node(card,'textarea','','search');a.placeholder='Write your reply…';a.maxLength=3000;a.setAttribute('aria-label','Support reply');const controls=node(card,'div','','support-controls');const msg=node(card,'p','','status');const send=button(controls,'Send reply',()=>act('reply'),'buy-button');const close=button(controls,'Close ticket',()=>{if(confirm('Close this support ticket?'))act('close')},'support-close');
 async function act(action){if(busy||!active())return;if(action==='reply'&&!a.value.trim()){msg.textContent='Enter a reply.';return}busy=true;send.disabled=close.disabled=true;try{const r=await request({action,id,answer:a.value});if(v===version&&active()){if(action==='reply'){const answer=a.value;a.value='';node(card,'strong','Sent reply');node(card,'p',answer,'support-message');msg.textContent=r.delivered?'Reply saved and sent.':'Reply saved. Telegram delivery not confirmed.'}else{card.replaceChildren();node(card,'p','Ticket closed.');button(card,'Back to tickets',loadSupportInbox)}}}catch(e){if(v===version)msg.textContent=e.message}finally{busy=false;if(v===version){send.disabled=false;close.disabled=false}}}
 }
 }catch(e){if(v===version&&active())card.textContent=e.message}
}
})();
