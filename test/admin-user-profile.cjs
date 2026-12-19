const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
test('admin user profile opens from user row and refreshes without writing data',()=>{
 const html=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('admin.js','utf8');
 assert.equal((html.match(/id="admin-userprofile"/g)||[]).length,1);
 assert.match(js,/openAdminUser\(String\(m.id\)\)/);
 assert.match(js,/depositApi\(\{action:'adminUserProfile',target:id\}\)/);
 assert.match(js,/else if\(byId\('admin'\).dataset.view==='userprofile'\)adminView\('users'\)/);
 assert.match(js,/seq===adminProfileSeq/);
});
