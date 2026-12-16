const {db}=require('./ton');
const admin=id=>Number.isSafeInteger(id)&&id>0&&String(id)===process.env.GEMBAY_SUPPORT_ADMIN_ID;
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
async function change(person,item,op,details=null,key=null,expected=null){
 if(!uuid(item)||(!admin(person)&&op!=='followup'))return {error:'Ticket unavailable.'};
 return db('rpc/gb_support_change','POST',{person,item,op,details,event_key:key,expected});
}
async function thread(person,item,staff=false,before=null,markRead=true){
 if(!uuid(item)||(staff&&!admin(person)))return null;
 const [ticket]=await db('gb_support_tickets?id=eq.'+item+(staff?'':'&uid=eq.'+person)+'&limit=1');
 if(!ticket)return null;
 const rows=await db('gb_support_messages?ticket=eq.'+item+'&select=id,sender,body,created&order=id.desc&limit=31'+(before?'&id=lt.'+before:''));
 const messages=rows.slice(0,30).reverse();
 const {id,category,status,priority,revision,created,uid,body}=ticket;
 const result={ticket:{id,category,status,priority,revision,created},messages,more:rows.length>30};
 if(staff){
  Object.assign(result.ticket,{uid,body});
  result.hasPhoto=!!ticket.photo;
  result.audit=await db('gb_support_audit?ticket=eq.'+item+'&select=action,created&order=id.desc&limit=25');
  if(markRead&&ticket.unread)await change(person,item,'read',null,null,revision);
 }
 return result;
}
module.exports={admin,uuid,change,thread};
