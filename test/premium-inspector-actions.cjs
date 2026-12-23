'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../insights.js'),'utf8');
const snippet=source.slice(source.indexOf('async function giftDetails('),source.indexOf('\nlet activityBusy'));
class Node {
 constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.dataset={};this.attrs={};this.className='';this.classList={add:n=>this.className+=' '+n};}
 append(n){if(n.parent)n.parent.children=n.parent.children.filter(x=>x!==n);this.children.push(n);n.parent=this;}
 prepend(n){if(n.parent)n.parent.children=n.parent.children.filter(x=>x!==n);this.children.unshift(n);n.parent=this;}
 replaceChildren(){this.children=[];this.textContent='';}
 setAttribute(k,v){this.attrs[k]=v;}
 querySelectorAll(q){const result=[];for(const n of this.children){if(q==='button'&&n.tag==='button'||q.startsWith('.')&&n.className.split(' ').includes(q.slice(1)))result.push(n);result.push(...n.querySelectorAll(q));}return result;}
 querySelector(q){return this.querySelectorAll(q)[0]||null;}
 get firstChild(){return this.children[0];} get lastChild(){return this.children.at(-1);}
 showModal(){this.open=true;} close(){this.open=false;}
}
test('premium gift inspector keeps owner, buyer and promotion actions distinct',async()=>{
 const nodes=Object.fromEntries(['gift-inspector','inspector-body','inspector-title','inspector-actions'].map(k=>[k,new Node('div')]));
 const g={id:'gift',offer:'offer',slug:'TimelessBook-66007',price:'20000000000',traits:{collection:'Timeless Book',model:'Dragon Age',backdrop:'Emerald',symbol:'Strawberry',rarity:10,backdropRarity:10,symbolRarity:15}};
 const calls=[];
 const adminNode=(p,t,l,c)=>{const n=new Node(t,l);n.onclick=c;p.append(n);return n;};
 const deps={
 byId:id=>nodes[id],adminNode,trait:(g,k)=>g.traits[k],giftArtwork:()=>{},giftDetailIcon:()=>{},tonPriceIcon:()=>new Node('svg'),tonValue:n=>String(n),
 rememberRecentGift:()=>{},renderDiscovery:()=>{},shareListing:g=>calls.push(['share',g.id]),
 openStudio:()=>{},setPriceWatch:()=>{},bidAction:(op,g)=>calls.push([op,g.id]),tradeGift:(g,op)=>calls.push([op,g.id]),
 storageDetails:(g,b,a,d)=>{for(const [label,op] of [['Quick Sell','quick'],['Edit Price','edit'],['Unlist','cancel']])adminNode(a,'button',label,()=>calls.push([op,g.id]));},
 addCollectionOfferPanel:()=>{},giftState:()=> 'listed',ownMarket:[g],promotionReady:true,promoted:()=>false,promoteListing:g=>calls.push(['promote',g.id]),
 window:{},matchMedia:()=>({matches:true}),giftRequest:async()=>({floor:20000000000,gift:[],collection:[]}),plotSales:()=>{}
 };
 const open=new Function(...Object.keys(deps),'let priceRequest=0;'+snippet+';return giftDetails')(...Object.values(deps));
 await open(g,true);const a=nodes['inspector-actions'],b=nodes['inspector-body'];
 assert.equal(a.dataset.layout,'premium-owner');assert.equal(a.children.length,3);assert.equal(a.children[0].textContent,'Cancel sale');assert.equal(a.children[1].attrs['aria-label'],'Edit Price');assert.match(a.children[2].title,/2 TON/);
 a.children.forEach(n=>n.onclick());assert.deepEqual(calls,[['cancel','gift'],['edit','gift'],['promote','gift']]);
 assert.equal(b.querySelectorAll('.gb-detail-attribute').length,4);assert.equal(b.querySelector('.gift-rarity-rate').textContent,'1%');
 assert.equal(b.querySelector('.gb-detail-owned').textContent,'Your item');
 await open(g,false);assert.equal(a.dataset.layout,'premium-buyer');assert.equal(a.children.length,3);assert.equal(b.querySelector('.gb-detail-owned'),null);
 assert.equal(a.querySelector('.gb-detail-buy').attrs['aria-label'],'Buy TimelessBook-66007 for 20000000000');
 a.querySelector('.gb-detail-buy').onclick();assert.deepEqual(calls.at(-1),['buy','gift']);
});
