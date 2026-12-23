'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('soft ambient and card glows breathe without sweeping or visible layer edges',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const block=html.slice(html.indexOf('/* Centered, feathered light fields'),html.indexOf('</style></body>'));
 assert.match(block,/prefers-reduced-motion:no-preference/);
 assert.match(block,/gb-premium-inspector\[open\]::before/);
 assert.match(block,/pointer-events:none/);
 assert.match(block,/animation-play-state:paused/);
 assert.equal((block.match(/radial-gradient\(ellipse closest-side at 50% 50%/g)||[]).length,2);
 assert.match(block,/#9b542800 86%/);
 assert.match(block,/#bd712500 90%/);
 for(const name of ['gb-ambient-glow-breathe','gb-card-glow-breathe']){
   const start=block.indexOf('@keyframes '+name);assert.ok(start>=0);
   const frames=block.slice(start,block.indexOf('\n }',start));
   assert.match(frames,/transform:scale\(\.94\);opacity:\.58/);
   assert.match(frames,/100%\{transform:scale\(1\.1[35]\);opacity:\.95/);
   assert.doesNotMatch(frames,/background|filter|shadow|width|height|left|top|translate|rotate/);
 }
 assert.match(block,/8s ease-in-out infinite alternate/);
 assert.match(block,/6s ease-in-out infinite alternate/);
 assert.doesNotMatch(html,/gb-copper-edge-drift|gb-center-amber-drift/);
 assert.doesNotMatch(html,/radial-gradient\(ellipse at 52% -2%,#e2ae6350/);
});
