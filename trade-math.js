// All amounts use integer nanoTON. Match the fee truncation in tonbay_trade.
const GemMath=(()=>{
 const max=10000000000000n;
 function parse(input){
  const m=/^(\d{1,5})(?:[.,](\d{1,9}))?$/.exec(String(input).trim());
  if(!m)return null;
  const n=BigInt(m[1]+(m[2]||'').padEnd(9,'0'));
  return n<=max?n:null;
 }
 function format(nano){
  if(nano==null)return '—';
  const n=BigInt(nano),digits=(n<0n?-n:n).toString().padStart(10,'0');
  return (n<0n?'−':'')+digits.slice(0,-9)+('.'+digits.slice(-9)).replace(/0+$/,'').replace(/\.$/,'');
 }
 function percent(change,cost){
  if(change==null||cost==null||BigInt(cost)<=0n)return '—';
  const n=BigInt(change),d=BigInt(cost),p=((n<0n?-n:n)*10000n+d/2n)/d;
  return (n<0n?'−':n>0n?'+':'')+(p/100n)+'.'+String(p%100n).padStart(2,'0')+'%';
 }
 function calculate(cost,target,feeBps,extra=0n,goal=0n){
  if(!Number.isInteger(feeBps)||feeBps<0||feeBps>=10000||cost==null||cost<0n||extra==null||goal==null||extra<0n||goal<0n)return null;
  const b=BigInt(feeBps),outlay=cost+extra;
  // net(p) = ceil(p * (10000 - b) / 10000). Solve for its first valid price.
  const required=n=>{const value=n<=0n?1n:((n-1n)*10000n)/(10000n-b)+1n;return value>max?null:value};
  const quote=target!=null&&target>0n&&target<=max;
  const fee=quote?target*b/10000n:null;
  const profit=quote?target-fee-outlay:null;
  return {fee,profit,roi:percent(profit,outlay),breakEven:required(outlay),target:required(outlay+goal)};
 }
 return {parse,format,percent,calculate};
})();
if(typeof module!=='undefined')module.exports=GemMath;
