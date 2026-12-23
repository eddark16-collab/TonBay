'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('ambient lighting moves only via transforms and opacity, with reduced motion support',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const block=html.slice(html.indexOf('/* All ambient light'),html.indexOf('</style></body>'));
 assert.match(block,/prefers-reduced-motion:no-preference/);
 assert.match(block,/gb-premium-inspector\[open\]::before/);
 assert.match(block,/pointer-events:none/);
 assert.match(block,/animation-play-state:paused/);
 for(const name of ['gb-copper-edge-drift','gb-center-amber-drift']){
   const start=block.indexOf('@keyframes '+name);assert.ok(start>=0);
   const frames=block.slice(start,block.indexOf('\n }',start));
   assert.match(frames,/translate3d/);
   assert.doesNotMatch(frames,/background|filter|shadow|width|height|left|top/);
 }
 assert.match(block,/7s ease-in-out infinite alternate/);
 assert.match(block,/6s ease-in-out infinite alternate/);
 assert.doesNotMatch(html,/radial-gradient\(ellipse at 52% -2%,#e2ae6350/);
});
