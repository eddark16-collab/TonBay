const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
test('admin navigation retains all operations and explicit form/button semantics',()=>{
 const html=fs.readFileSync('index.html','utf8'),admin=html.slice(html.indexOf('<section class="page" id="admin"'),html.indexOf('<section class="page" id="activity"'));
 for(const action of ["adminView('support')","adminView('payouts')","openTransfers()","adminView('users')","adminView('activity')","openStudio('channel')","trustPanel('review')","openClub('admin')","openClub('campaign')","refreshAdminPanel()","loadSecurityReview()","loadProtectionReview()","loadOpsReview()","loadTradingControl()","searchAdmin(event)"])assert.ok(admin.includes(action),action);
 for(const id of ['admin-pending','admin-transfers','admin-count','admin-support-count','turnkey-budget','turnkey-save','turnkey-refresh','pause-toggle','admin-coverage'])assert.equal((admin.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 assert.match(admin,/<button type="submit" class="buy-button">Search/);
 assert.match(admin,/gb-admin-date-grid/);assert.equal((admin.match(/class="gb-admin-nav-label"/g)||[]).length,10);
 const css=fs.readFileSync('admin.css','utf8');
 assert.match(css,/--gb-admin-target:48px/);assert.match(css,/#admin \[hidden\]\{display:none!important\}/);assert.match(css,/button\.gb-admin-danger/);
});
test('admin refresh reads only open reports, prevents duplicate clicks and unlocks',async()=>{
 const code=fs.readFileSync('admin.js','utf8'),calls=[];
 const attrs={};const button={disabled:false,setAttribute:(k,v)=>attrs[k]=v,removeAttribute:k=>delete attrs[k]};
 const root={classList:{contains:()=>true},dataset:{view:'overview'}};
 const els={'admin':root,'admin-panel':{hidden:false},'admin-refresh':button,'admin-tools':{open:true},'security-center':{open:true},'turnkey-cost-panel':{open:true}};
 const ctx=vm.createContext({document:{readyState:'loading',addEventListener(){}},byId:id=>els[id],sending:false,Promise});
 vm.runInContext(code,ctx);
 let release;ctx.loadAdmin=()=>{calls.push('dashboard');return new Promise(r=>release=r)};
 for(const name of ['loadSecurityReview','loadProtectionReview','loadOpsReview','loadTradingControl'])ctx[name]=(...args)=>{assert.equal(args.length,0);calls.push(name);return Promise.resolve()};
 ctx.loadTurnkeyCosts=(...args)=>{assert.equal(args.length,0);calls.push('costs');return Promise.resolve()};
 const first=ctx.refreshAdminPanel();assert.equal(button.disabled,true);await ctx.refreshAdminPanel();assert.deepEqual(calls,['dashboard']);release();await first;
 assert.deepEqual(calls,['dashboard','loadSecurityReview','loadProtectionReview','loadOpsReview','loadTradingControl','costs']);assert.equal(button.disabled,false);assert.equal(attrs['aria-busy'],undefined);
 calls.length=0;els['admin-tools'].open=false;ctx.loadAdmin=async()=>{calls.push('dashboard')};await ctx.refreshAdminPanel();assert.deepEqual(calls,['dashboard']);
 calls.length=0;root.dataset.view='payouts';ctx.loadAdmin=async()=>{calls.push('dashboard')};await ctx.refreshAdminPanel();assert.deepEqual(calls,['dashboard']);
});
