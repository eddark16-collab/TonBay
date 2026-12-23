'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('premium glow moves only transform and opacity and respects motion settings',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const block=html.slice(html.indexOf('/* Moving copper edge light:'),html.indexOf('</style></body>'));
 assert.match(block,/prefers-reduced-motion:no-preference/);
 assert.match(block,/gb-premium-inspector\[open\]::before/);
 assert.match(block,/pointer-events:none/);
 assert.match(block,/animation-play-state:paused/);
 const frames=block.slice(block.indexOf('@keyframes'),block.indexOf(' body dialog#gift-inspector.gb-premium-inspector:is'));
 assert.match(frames,/translate3d/);
 assert.doesNotMatch(frames,/background|filter|shadow|width|height|left|top/);
 assert.match(block,/7s ease-in-out infinite alternate/);
});
