const {test}=require('node:test');
const assert=require('node:assert/strict');
const harness=require('../scripts/ipqc-ab-import-harness.cjs');
const fixture=require('../scripts/test-master-page-runtime.cjs');
const testOrigin='https://process-os-test.franktsai0421.chatgpt.site';

test('only the registered TEST origin can offer a first LINES draft',()=>{
  const {allowsLinesFirstUse}=harness()('lib/master-lines-first-use-site.ts');
  const headers={origin:testOrigin,'x-forwarded-host':new URL(testOrigin).host};
  const allowed=(origin)=>allowsLinesFirstUse(new Request(origin+'/api/master/pages?scope=LINES',{headers}));
  assert.equal(allowed(testOrigin),true);
  for(const origin of [testOrigin.replace('https:','http:'),testOrigin+':8443','http://localhost:3040',
    'https://process-os.franktsai0421.chatgpt.site','https://process-os-lines-preview.franktsai0421.chatgpt.site'])
    assert.equal(allowed(origin),false);
});

test('first-draft SQL fence checks signed actor, expiry and revocation at the write',async()=>{
  const f=await fixture();
  try {
    const request=new Request(testOrigin,{headers:{cookie:f.cookies.writer}});
    const fence=await f.core.linesFirstUseSessionFence(request,'writer');
    const evaluate=({predicate,params})=>Boolean(f.db.prepare('SELECT 1 WHERE '+predicate).get(...params));
    assert.ok(evaluate(fence));
    assert.equal(await f.core.linesFirstUseSessionFence(request,'reviewer'),null);
    assert.equal(await f.core.linesFirstUseSessionFence(new Request(testOrigin),'writer'),null);
    assert.equal(evaluate({...fence,params:[Date.now()-1000,...fence.params.slice(1)]}),false);
    f.revoke();
    assert.equal(evaluate(fence),false);
    f.env.PROCESS_SESSION_REVOCATION_ENABLED='0';
    const expiryOnly=await f.core.linesFirstUseSessionFence(request,'writer');
    assert.equal(expiryOnly.params.length,1);
    assert.ok(evaluate(expiryOnly));
    assert.equal(evaluate({...expiryOnly,params:[Date.now()-1000]}),false);
  }finally{f.close();}
});
