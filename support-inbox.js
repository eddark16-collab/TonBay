(()=>{
 const names={ton:'TON deposit or withdrawal',gift:'Missing gift',trade:'Purchase or sale',security:'Account security',bug:'Report a bug'};
 const put=(p,tag,text,cls)=>{
   const el=document.createElement(tag);el.textContent=text??'';if(cls)el.className=cls;p.append(el);return el;
 };
 function button(p,label,run,cls='category'){
   const b=put(p,'button',label,cls);b.type='button';b.onclick=run;return b;
 }
 async function request(data){
   const r=await fetch('/api/support-admin',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...data,initData:tg.initData}),signal:AbortSignal.timeout(20000)});
   if(data.action==='photo'&&r.ok)return r.blob();
   const result=await r.json();
   if(!r.ok)throw Error(result.error||'Support unavailable.');
   return result;
 }
 let countBusy=false,lastCount=0;
 window.refreshAdminTicketCount=async(force=false)=>{
   const header=byId('header-admin'),badge=byId('header-admin-count'),card=byId('admin-support-count');
   if(!header||!badge||!card)return;
   if(byId('admin-panel').hidden){badge.hidden=card.hidden=true;return;}
   if(document.hidden||countBusy||(!force&&Date.now()-lastCount<20000))return;
   countBusy=true;
   try{
     const data=await request({action:'count'});
     if(byId('admin-panel').hidden||!Number.isSafeInteger(data.count)||data.count<0)return;
     const count=data.count;
     badge.textContent=count>99?'99+':String(count);
     card.textContent=count+' open';
     badge.hidden=card.hidden=count===0;
     header.setAttribute('aria-label',count?'Admin panel, '+count+' open tickets':'Admin panel');
     lastCount=Date.now();
   }catch{}finally{countBusy=false}
 };
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)window.refreshAdminTicketCount(true)});
 setInterval(()=>window.refreshAdminTicketCount(),30000);
 function inbox(root,staff){
   let version=0,status='open',offset=0,priority='',search='',photoUrl;
   const alive=v=>v===version&&root.isConnected;
   function clear(){
     ++version;
     if(photoUrl)URL.revokeObjectURL(photoUrl);
     photoUrl=null;root.replaceChildren();
     if(!staff){root.append(GemSheets.route('UserRound','You','Headset','Support'));byId('gb-studio-body').scrollTop=0}
   }
   function filters(){
     const bar=put(root,'div','','support-inbox-filters gb-switch');
     for(const choice of ['open','answered','closed']){
       const b=button(bar,choice[0].toUpperCase()+choice.slice(1),()=>{status=choice;offset=0;list()});
       b.setAttribute('aria-pressed',String(choice===status));
     }
     const form=put(root,'form','','gb-support-form');
     const input=put(form,'input');input.placeholder='User or ticket ID';input.value=search;input.maxLength=36;input.setAttribute('aria-label',input.placeholder);
     const select=put(form,'select');select.setAttribute('aria-label','Priority');
     for(const level of ['','urgent','high','normal'])select.add(new Option(level||'All priorities',level));
     select.value=priority;
     const submit=put(form,'button','Filter','category');submit.type='submit';
     form.onsubmit=e=>{e.preventDefault();priority=select.value;search=input.value.trim();offset=0;list()};
   }
   async function list(){
     clear();const v=version;
     if(staff){filters();window.refreshAdminTicketCount(true)}
     else{
       button(root,'New ticket',compose,'buy-button gb-wide');
       button(root,'Attach a screenshot via @GemBaySbot',()=>{
         const url='https://t.me/GemBaySbot';
         if(tg?.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener');
       },'category gb-wide');
       put(root,'p','Never send wallet recovery words, passwords or login codes.','gb-note');
     }
     const rows=put(root,'div','Loading tickets…','support-inbox-list');
     try{
       const d=await request({action:staff?'list':'mine',status,offset,priority,search});
       if(!alive(v))return;
       rows.replaceChildren();
       if(!d.tickets.length)put(rows,'p','No tickets here.','gb-note');
       for(const t of d.tickets){
         const b=button(rows,'',()=>view(t.id),'support-ticket gb-ticket');
         put(b,'strong',(t.unread?'●  ':'')+names[t.category]);
         put(b,'small',(staff?t.priority.toUpperCase()+' · User '+t.uid:t.status.toUpperCase())+' · '+new Date(t.updated).toLocaleString(),t.priority==='urgent'?'gb-warn':'');
         put(b,'span',(t.body||'Screenshot attached').slice(0,140));
       }
       if(offset||d.more){
         const pager=put(root,'div','','support-pager');
         button(pager,'Previous',()=>{offset-=20;list()}).disabled=!offset;
         button(pager,'Next',()=>{offset+=20;list()}).disabled=!d.more;
       }
     }catch(err){if(alive(v))rows.textContent=err.message}
   }
   function compose(){
     clear();const v=version;
     const back=button(root,'← All tickets',list);
     const card=put(root,'div','','gb-card');
     GemSheets.heading(put(card,'h3','New support ticket'),'MessageSquarePlus');
     put(card,'p','Include a gift name or transaction reference. Never share passwords, login codes or recovery words.','gb-note');
     const fields=put(card,'fieldset','','gb-ticket-actions');
     const category=put(fields,'select');category.setAttribute('aria-label','Issue');
     for(const [key,label] of Object.entries(names))category.add(new Option(label,key));
     const body=put(fields,'textarea');body.rows=5;body.maxLength=3000;body.placeholder='What happened?';body.setAttribute('aria-label',body.placeholder);
     const msg=put(card,'p','','gb-note');msg.setAttribute('role','status');
     const requestId=crypto.randomUUID();
     button(fields,'Submit ticket',async()=>{
       if(fields.disabled||!alive(v))return;
       if(!body.value.trim()){msg.textContent='Describe the issue first.';return}
       fields.disabled=back.disabled=true;msg.textContent='Saving…';
       try{
         const created=await request({action:'new',category:category.value,body:body.value,requestId});
         if(alive(v))await view(created.id,'Ticket received. Check this conversation for replies.');
       }catch(e){msg.textContent=e.message}finally{fields.disabled=back.disabled=false}
     },'buy-button');
   }
   async function view(id,feedback='',draft=''){
     clear();const v=version;
     const back=button(root,'← All tickets',list);
     const card=put(root,'div','Loading conversation…','gb-card support-detail');
     const read=before=>request({action:staff?'view':'thread',id,before});
     try{
       const d=await read();if(!alive(v))return;
       const t=d.ticket;card.replaceChildren();
       GemSheets.heading(put(card,'h3',names[t.category]),'MessagesSquare');
       put(card,'small',t.status.toUpperCase()+(staff?' · '+t.priority.toUpperCase()+' · User '+t.uid:''));
       put(card,'small',id,'gb-note');
       const earlier=button(card,'Earlier messages',async()=>{
         earlier.disabled=true;
         try{
           const page=await read(first);if(!alive(v))return;
           show(page);
         }catch(e){msg.textContent=e.message}finally{earlier.disabled=false}
       });
       const log=put(card,'div','','gb-thread');
       let first;
       function show(page){
         const frag=document.createDocumentFragment();
         for(const m of page.messages){
           const line=put(frag,'div','',m.sender==='support'?'gb-answer':'gb-question');
           put(line,'small',(m.sender==='support'?'Support':'Customer')+' · '+new Date(m.created).toLocaleString());
           put(line,'p',m.body);
         }
         log.prepend(frag);earlier.hidden=!page.more;first=page.messages[0]?.id;
       }
       show(d);
       if(d.hasPhoto){
         const b=button(card,'View screenshot',async()=>{
           b.disabled=true;
           try{
             const blob=await request({action:'photo',id});if(!alive(v))return;
             photoUrl=URL.createObjectURL(blob);
             const image=new Image();image.src=photoUrl;image.alt='Customer screenshot';b.replaceWith(image);
           }catch(e){msg.textContent=e.message;b.disabled=false}
         });
       }
       if(staff&&d.audit?.length){
         const record=put(card,'details');put(record,'summary','Recent ticket changes');
         for(const e of d.audit)put(record,'small',e.action+' · '+new Date(e.created).toLocaleString(),'gb-note');
       }
       const msg=put(card,'p',feedback,'gb-note');msg.setAttribute('role','status');
       const actions=put(card,'fieldset','','gb-ticket-actions');
       let busy=false,answer,requestId=crypto.randomUUID();
       async function send(action,level){
         if(busy||!alive(v))return;
         const writing=['reply','followup'].includes(action);
         if(writing&&!answer.value.trim()){msg.textContent='Write your message first.';return}
         busy=back.disabled=actions.disabled=true;msg.textContent='Saving…';
         try{
           const r=await request({action,id,answer:writing?answer.value:undefined,priority:level,requestId,revision:t.revision});
           if(staff)window.refreshAdminTicketCount(true);
           if(alive(v))await view(id,r.duplicate?'Already saved.':r.delivered===false?'Saved. Telegram delivery not confirmed.':'Saved.',action==='priority'?answer?.value:'');
         }catch(e){msg.textContent=e.message}finally{busy=back.disabled=actions.disabled=false}
       }
       if(t.status!=='closed'){
         if(staff){
           const level=put(actions,'select');level.setAttribute('aria-label','Change priority');
           for(const name of ['normal','high','urgent'])level.add(new Option('Priority · '+name,name));
           level.value=t.priority;
           level.onchange=()=>send('priority',level.value);
         }
         answer=put(actions,'textarea');answer.value=draft;answer.rows=3;answer.maxLength=3000;
         answer.placeholder=staff?'Write a reply…':'Add a follow-up…';answer.setAttribute('aria-label',answer.placeholder);
         answer.oninput=()=>{requestId=crypto.randomUUID()};
         button(actions,staff?'Send reply':'Send follow-up',()=>send(staff?'reply':'followup'),'buy-button');
         if(staff)button(actions,'Close ticket',()=>{if(confirm('Close this ticket?'))send('close')},'category gb-admin-danger');
       }else if(staff)button(actions,'Reopen ticket',()=>send('reopen'));
     }catch(e){if(alive(v))card.textContent=e.message}
   }
   return {list,clear};
 }
 let admin;
 window.clearSupportInbox=()=>admin?.clear();
 window.loadSupportInbox=()=>{
   if(!byId('admin').classList.contains('active')||byId('admin').dataset.view!=='support'||byId('admin-panel').hidden)return;
   admin??=inbox(byId('admin-support'),true);
   return admin.list();
 };
 window.myTickets=box=>inbox(box,false).list();
})();
