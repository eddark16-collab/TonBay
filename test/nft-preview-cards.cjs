'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const exchange=read('exchange.js'),storage=read('storage.js'),html=read('index.html');
const code=exchange.slice(exchange.indexOf('function previewCardIcon('),exchange.indexOf('function dispatchAlerts'))+storage.slice(storage.indexOf('function storageCard('),storage.indexOf('function storageDetails('));
function fixture(ownMarket=[],promotionReady=true){
 const actions=[];
 function node(tag='div',label=''){
  const classes=new Set(),n={tag,textContent:label,children:[],dataset:{},attrs:{},namespaceURI:'http://www.w3.org/2000/svg'};
  Object.defineProperty(n,'className',{get:()=>[...classes].join(' '),set:v=>{classes.clear();for(const c of v.split(' '))if(c)classes.add(c)}});
  n.classList={add:(...a)=>a.forEach(c=>classes.add(c)),contains:c=>classes.has(c)};
  n.append=(...a)=>{for(const x of a){x.parent=n;n.children.push(x)}};
  n.prepend=x=>{x.parent=n;n.children.unshift(x)};
  n.replaceChildren=(...a)=>{n.children=[];n.append(...a)};
  n.remove=()=>{n.parent.children=n.parent.children.filter(x=>x!==n)};
  n.querySelector=q=>{for(const c of n.children){if(c.classList.contains(q.slice(1)))return c;const d=c.querySelector(q);if(d)return d}return null};
  n.setAttribute=(k,v)=>n.attrs[k]=v;
  return n;
 }
 const adminNode=(p,t,l,fn)=>{const n=node(t,l);n.onclick=fn;p.append(n);return n};
 const api=new Function('document','adminNode','ownMarket','promotionReady','promoted','promoteListing','tradeGift','giftDetails','giftArtwork','trait','formatTon','tonPriceIcon','favoriteOn','toggleFavorite','bidAction','giftState','sapphireRarityBadge',code+';return {decorateGift,storageCard,previewPromote}')({createElementNS:(_,t)=>node(t)},adminNode,ownMarket,promotionReady,g=>!!g.promotedUntil,g=>actions.push(['promote',g.id]),(g,a)=>actions.push([a,g.id]),(g,o)=>actions.push(['details',g.id,o]),()=>{},g=>g.slug.split('-')[0],()=> '15 TON',()=>node('svg'),()=>false,()=>{},(a,g)=>actions.push([a,g.id]),g=>g.state,undefined);
 const card=()=>{const c=node('article');for(const cls of ['gift-art','gift-name','gift-label','gift-bottom']){const n=node();n.className=cls;c.append(n)}const row=c.querySelector('.gift-bottom');for(const cls of ['gift-price','buy-button']){const n=node();n.className=cls;row.append(n)}return c;};
 return {api,node,card,actions};
}
const gift={id:'a',offer:'listing-a',slug:'LibertyFigure-26875',price:'15000000000',state:'listed'};
test('own Market and Storage listings have cancel, edit and crown wired to existing actions',()=>{
 const f=fixture([gift]);const c=f.card();f.api.decorateGift(gift,c,true);
 assert.ok(c.classList.contains('gb-nft-preview-card'));
 for(const [selector,action] of [['.gb-card-cancel','cancel'],['.gb-card-edit','edit'],['.gb-card-crown','promote']]){const b=c.querySelector(selector);assert.ok(b);b.onclick();assert.deepEqual(f.actions.at(-1),[action,'a']);}
 const grid=f.node();f.api.storageCard(grid,gift);assert.equal(grid.querySelector('.gb-card-crown').disabled,false);grid.querySelector('.gb-card-crown').onclick();assert.deepEqual(f.actions.at(-1),['promote','a']);
});
test('other sellers have purchase and offer, never owner crown; unlisted and stale gifts cannot promote',()=>{
 const f=fixture([gift]);const c=f.card();f.api.decorateGift({...gift,id:'other'},c,false);
 assert.equal(c.querySelector('.gb-card-crown'),null);
 c.querySelector('.gb-card-cart').onclick();c.querySelector('.gb-card-offer').onclick();
 assert.deepEqual(f.actions,[['buy','other'],['bid','other']]);
 const grid=f.node();f.api.storageCard(grid,{...gift,offer:null,state:'stored'});const crown=grid.querySelector('.gb-card-crown');assert.equal(crown.disabled,true);crown.onclick();assert.equal(f.actions.length,2);
 const stale=f.api.previewPromote({...gift,offer:'old'},f.node());assert.equal(stale.disabled,true);stale.onclick();assert.equal(f.actions.length,2);
});
test('active promotion and unavailable promotion disable duplicate charges; visual grid stays square',()=>{
 const f=fixture([{...gift,promotedUntil:'2099-01-01'}]);const b=f.api.previewPromote(gift,f.node());assert.equal(b.disabled,true);b.onclick();assert.equal(f.actions.length,0);
 const unavailable=fixture([gift],false);assert.equal(unavailable.api.previewPromote(gift,unavailable.node()).disabled,true);
 assert.match(html,/\.gb-nft-preview-card>\.gift-art\{[\s\S]*?aspect-ratio:1!important/);
 assert.match(html,/\.gb-card-crown\{[\s\S]*?background:linear-gradient\(145deg,#fff071,#ffcf25\)/);
});
