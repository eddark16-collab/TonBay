const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
test('seller review uses shared menu separators instead of a standalone border',()=>{
 const controls=fs.readFileSync('controls.css','utf8'),trust=fs.readFileSync('trust.css','utf8'),css=fs.readFileSync('admin-controls.css','utf8'),html=fs.readFileSync('index.html','utf8');
 assert.ok(!controls.includes('#admin #tb-seller-admin,#market #market-menu'));
 assert.ok(!trust.includes('.tb-bell,#tb-seller-admin,'));
 assert.match(css,/#admin \.admin-menu>#tb-seller-admin:not\(\[hidden\]\)\{\s*border:0!important/);
 assert.match(css,/#admin \.admin-menu>button\+#tb-seller-admin:not\(\[hidden\]\)\{\s*border-top:1px solid/);
 assert.match(html,/id="tb-seller-admin" onclick="trustPanel\('review'\)"/);
 assert.ok(html.includes('/admin-controls.css?v=2sellerrow'));
});
