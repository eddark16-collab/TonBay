const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
test('admin override is loaded after global styles and targets all admin subroutes, not public dialog modes',()=>{
 const html=fs.readFileSync('index.html','utf8'),css=fs.readFileSync('admin-controls.css','utf8');
 assert.ok(html.lastIndexOf('/admin-controls.css?')>html.lastIndexOf('/sapphire-experience.css?'));
 assert.ok(html.lastIndexOf('/admin-controls.css?')>html.lastIndexOf('/panels.css?'));
 for(const token of ['#admin','#gift-admin','#gb-studio[data-mode="channel"]','#tb-panel[data-mode="review"]','#club:is([data-mode="admin"],[data-mode="campaign"])','--ga-height:48px','--ga-row:58px','[hidden]{display:none!important}','gb-admin-danger'])assert.ok(css.includes(token),token);
 assert.match(fs.readFileSync('studio.js','utf8'),/modal\.dataset\.mode=view/);
 assert.match(fs.readFileSync('club.js','utf8'),/box\.dataset\.mode=next/);
 assert.match(fs.readFileSync('trust.js','utf8'),/dialog\.dataset\.mode=mode/);
 assert.match(html,/deliveryButton\(actions,g,'approve','Approve'\)/);
 assert.match(html,/deliveryButton\(actions,g,'decline','Decline'\)/);
 assert.match(html,/if\(action==='decline'\)b\.classList\.add\('gb-admin-danger'\)/);
});
