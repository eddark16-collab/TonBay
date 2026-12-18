'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
test('rarity uses actual model rarity only and ignores malformed inputs',()=>{
 const exchange=read('exchange.js');
 const code=exchange.slice(exchange.indexOf('function sapphireModelRarity('),exchange.indexOf('function decorateGift('));
 const rarity=new Function(code+';return sapphireModelRarity')();
 for(const [input,expected] of [[5,.5],[20,2],['10',1],[1000,100],[null,null],['',null],[true,null],[-1,null],[1001,null],[{},null]])assert.equal(rarity(input),expected);
 const art={append(x){this.badge=x}},card={dataset:{}};
 const document={createElement(){return {setAttribute(){}}}};
 const badge=new Function('document',code+';return sapphireRarityBadge')(document);
 badge({traits:{rarity:5}},card,art);assert.equal(art.badge.textContent,'0.5% model');assert.equal(card.dataset.gbRarity,'exceptional');
 const other={append(){throw Error('unexpected badge')}};badge({traits:{rarity:30}},{dataset:{}},other);
});
test('wallet animation never mutates authoritative values and honors reduced motion',()=>{
 const observers=[],animations=[];const n={textContent:'0.1 TON',getClientRects:()=>[{}],animate:(frames,options)=>animations.push(options)};
 const motion={matches:false};
 new Function('document','window','MutationObserver',read('sapphire-experience.js'))({getElementById:id=>id==='wallet-total'?n:null},{matchMedia:()=>motion},class{constructor(fn){observers.push(fn)}observe(){}});
 observers[0]();assert.equal(animations.length,0);
 n.textContent='0.200000001 TON';observers[0]();assert.equal(animations.length,1);assert.equal(n.textContent,'0.200000001 TON');
 motion.matches=true;n.textContent='0.3 TON';observers[0]();assert.equal(animations.length,1);
});
test('Sapphire integration keeps progress real, existing empty actions and cache-busted assets',()=>{
 const html=read('index.html'),css=read('sapphire-experience.css');
 assert.ok(html.includes('gb-sapphire-tier-progress'));
 assert.ok(html.includes("document.getElementById('gb-sapphire-tier-progress').value=document.getElementById('tier-progress').value"));
 assert.ok(html.includes("sapphireTier.hidden=!valid"));
 assert.ok(html.includes("adminNode(empty,'button','Open Storage'"));
 assert.match(html,/\/sapphire-experience\.css\?v=[a-zA-Z0-9]+["']/);
 assert.ok(css.includes('prefers-reduced-motion:reduce'));
 assert.ok(css.includes('#stored-grid.storage-list .gb-sapphire-rarity{display:none}'));
});

test('lowest visible price requires real comparable listings in the same collection',()=>{
 const exchange=read('exchange.js');const code=exchange.slice(exchange.indexOf('function sapphireLowestVisible('),exchange.indexOf('function decorateGift('));const lowest=new Function(code+';return sapphireLowestVisible')();
 const a={id:1,offer:'a',price:'100000000',collection:'pepe'},b={id:2,offer:'b',price:'200000000',collection:'pepe'},c={id:3,offer:'c',price:'100',collection:'other'};const key=g=>g.collection;
 assert.equal(lowest(a,[a,b,c],key),true);assert.equal(lowest(b,[a,b,c],key),false);assert.equal(lowest(a,[a,c],key),false);assert.equal(lowest(a,[a,{...b,price:'bad'}],key),false);
});
