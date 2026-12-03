const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const test = require('node:test');
const fixture = require('../scripts/test-master-page-runtime.cjs');

const ORIGIN = 'https://process-os-test.franktsai0421.chatgpt.site';
const scopes = ['AB','C','PROCESS'];
const counts = {A:6,B:5,C:11};
const actor = {id:'writer',name:'Synthetic original author'};
const at = '2026-10-30T12:00:00Z';
const plain = value => JSON.parse(JSON.stringify(value));
const pointer = f => f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').get();
function original(f) {
  const {createSharedDraft} = f.load('lib/shared-draft.ts');
  const {stageDefaultTemplates} = f.load('lib/master-stage-link.ts');
  function catalog(codes) {
    return {lines:codes.map(code=>({code,id:'line-'+code,name:code,stages:Array.from({length:counts[code]},(_,i)=>({
      ...(i%2===0?{id:code+'-stable-'+i}:{}), code:code+(i?'-S'+i:'-CUT'),name:i?code+' stage '+i:'Original '+code,
      machine:'',assetNumber:'',operators:1,extension:{ordinal:i},
    }))})), categoryGroups:codes.map(line=>({line,name:'G',defaultStages:[line+'-CUT']})),
    products:codes.map(line=>({id:'product-'+line,code:line+'1',name:'Product '+line,category:'G',unit:'pcs',line,
      routeMode:line==='C'?'exception':'group',stages:[line+'-CUT']})),extension:{owner:codes.join('')}};
  }
  const active={AB:catalog(['A','B']),C:catalog(['C'])};
  active.PROCESS=Object.fromEntries([...active.AB.lines,...active.C.lines].flatMap(l=>l.stages.map(s=>[s.code,stageDefaultTemplates(s.code)])));
  const root={active,versions:[],workflowScopes:{},originalExtension:{untouched:'source'}};
  for (const scope of scopes) {
    const id='approved-'+scope, flow=createSharedDraft('master:'+scope,active[scope],id,'original-'+scope);
    flow.revision=59;
    const v={id,scope,number:2,status:'approved',revision:1,snapshot:plain(active[scope]),creatorId:actor.id,
      creatorName:actor.name,createdAt:at,updatedAt:at,history:[{action:'approve',actorId:'reviewer',actorName:'Reviewer',at}]};
    for (let i=0;i<(scope==='PROCESS'?15:16);i++) {
      const content=plain(active[scope]);
      if(scope==='PROCESS') content['A-CUT'][0].name='Historical template '+i;
      else content.lines[0].stages[0].name='Historical '+scope+' '+i;
      flow.saves.push({id:scope+'-save-'+i,at,actor,revision:i+1,content,contributors:{},reason:'Retained archive '+i});
    }
    const first=flow.saves[0], last=flow.saves.at(-1);
    root.versions.push(v,{...plain(v),id:'past-'+scope,status:'superseded',number:1,snapshot:plain(first.content)});
    flow.cases.push({id:scope+'-closed',baseId:'past-'+scope,savedId:last.id,at,actor,reason:'Native historical return',
      status:'returned',before:plain(first.content),content:plain(last.content),result:{actor,at,reason:'Historic review',selfReview:false}});
    const op=randomUUID();
    flow.receipts[op]={actorId:actor.id,fingerprint:JSON.stringify({action:'save'}),
      result:{operationId:op,generation:flow.generation,revision:1,savedId:first.id,caseId:null,unchanged:false}};
    root.workflowScopes[scope]=flow;
  }
  return plain(root);
}

async function app(records, t) {
  const f=await fixture(records);
  t.after(()=>f.close());
  const {seedFirstUseIpqcControls,seedCompleteRoutes}=await import('./lines-first-use-ipqc-controls.mjs');
  const src=seedCompleteRoutes(original(f));
  const all=JSON.parse(f.values.platformUsers);
  function limited(id, allowed) {
    const user=plain(all[0]); user.id=id; user.lines=['A','B','C'];
    for(const key of Object.keys(user.accessOverrides))user.accessOverrides[key]=allowed(key);
    return user;
  }
  all.push(limited('owner-only',k=>['lines.view','lines.edit'].includes(k)),limited('no-edit',k=>k!=='lines.edit'),
    limited('no-view',k=>k!=='lines.view'),limited('no-data',k=>!k.startsWith('lines.')));
  const values=seedFirstUseIpqcControls({...f.values,platformUsers:JSON.stringify(all)},{full:true});
  const install=async(root,revision=2369,other={})=>f.install({...values,...other,masterDataControl:JSON.stringify(root)},revision);
  await install(src);
  const tokens={};
  for(const u of all) tokens[u.id]='process_demo='+await f.core.demoSession(new Request(ORIGIN),u.id,false,1);
  const request=async(path,{who='writer',body,origin=ORIGIN}={})=>{
    const method=body?'POST':'GET', url=new URL('/api/'+path,origin);
    const route=f.load('app/api/'+url.pathname.slice(5)+'/route.ts');
    const response=await route[method](new Request(url,{method,headers:{
      Cookie:tokens[who]||'',Origin:origin,'Content-Type':'application/json',...(who?{'X-Process-Expected-Actor':who}:{})
    },...(body?{body:JSON.stringify(body)}:{})}));
    return {status:response.status,...await response.json()};
  };
  const lines=(opts={},query='')=>request('master/pages?scope=LINES'+query,opts);
  const takeBasis=async()=>f.load('lib/workflow-begin.ts').beginBasis(ok(await lines({},'&caseMetadata=1')).control);
  const begin=(basis,operationId=randomUUID())=>({action:'begin-v1',begin:{basis,operationId}});
  const item=(scope,line)=>request('master/stage-reference?'+new URLSearchParams({scope,kind:'product-route',
    stage:line+'-CUT',source:'master:active:'+scope,recordId:'product-'+line}));
  return {f,src,values,install,lines,takeBasis,begin,request,item};
}
function ok(result) { assert.equal(result.status,200,result.error||result.code); return result; }
function conflict(result,code) { assert.equal(result.status,409,result.error); if(code) assert.equal(result.error,code); }
function keepOriginalReceipt(flow) {return Object.values(flow.receipts)[0].result;}
function originalBytes(m) {
  return JSON.stringify({versions:m.versions.filter(v=>scopes.includes(v.scope)),extension:m.originalExtension,
    active:scopes.map(s=>m.active[s]),flows:scopes.map(s=>m.workflowScopes[s])});
}
async function archiveProof(a) {
  const current=await a.f.readRoot();
  for(const scope of scopes) {
    const call=q=>a.request('master/workflow?scope='+scope+'&'+q);
    const detail=ok(await call('legacyVersionId=past-'+scope)).legacyVersion;
    assert.deepEqual(plain(detail.snapshot),a.src.versions.find(v=>v.id==='past-'+scope).snapshot);
    const closed=ok(await call('caseId='+scope+'-closed')).reviewCase;
    assert.deepEqual(plain(closed),a.src.workflowScopes[scope].cases[0]);
    const receipt=keepOriginalReceipt(a.src.workflowScopes[scope]);
    assert.deepEqual(plain(ok(await call('operationId='+receipt.operationId)).receipt),receipt);
    const meta=ok(await call('uiHistory=1'));
    assert.equal(meta.saves.rows.length,scope==='PROCESS'?15:16);
    assert.deepEqual(meta.saves.rows.map(row=>row.id),current.workflowScopes[scope].saves.map(row=>row.id).reverse());
  }
}
async function catalogs(a, renamed=false) {
  const ab=ok(await a.request('ipqc-ab?caseMetadata=1&equipment=deferred'));
  const c=ok(await a.request('ipqc-c?caseMetadata=1&equipment=deferred'));
  for(const code of ['A','B','C']){
    const all=code==='C'?c.catalog.stages:ab.catalog.stages.filter(s=>s.line===code);
    const rows=(code==='C'?a.src.active.C:a.src.active.AB).lines.find(l=>l.code===code).stages;
    const projected=rows.map((row,i)=>[row.code,renamed&&!i?'Independently approved '+code:row.name]);
    assert.deepEqual(all.map(s=>[s.code,s.name]),projected);
    const products=code==='C'?c.catalog.products:ab.catalog.products;
    assert.deepEqual(products.find(p=>p.code===code+'1').stages,[code+'-CUT']);
    assert.deepEqual(products.find(p=>p.code===code+'-FULL').stages,rows.map(s=>s.code));
    const quality=code==='C'?c.control:ab.control.scopes[code+':G'];
    const record=quality.versions.find(v=>v.status==='draft').snapshot.errors.find(e=>e.id==='retained-quality-'+code+'-restricted');
    assert.equal(record.stageCode,code+'-CUT');
    assert.equal(record.productCode||record.group,code==='C'?'C1':'G');
  }
}
for(const records of [false,true]) {
  const storage=records?'records':'inline';
  test(storage+' signed current-only preview, pinned Begin, history, separate review and all IPQC routes',async t=>{
    const a=await app(records,t), {f,src,lines,request}=a;
    const originals=originalBytes(src),start=pointer(f),countsAtStart=f.metrics();
    const first=ok(await lines({},'&caseMetadata=1'));
    assert.equal(first.permissions.view,true);
    const basis=await a.takeBasis();
    assert.match(basis.activeVersionId,/^page-baseline:LINES:[0-9a-f]{64}$/);
    assert.equal(basis.generation,null);
    const oldLinks=[];
    for(const [scope,line] of [['AB','A'],['AB','B'],['C','C']])oldLinks.push(ok(await a.item(scope,line)).record);
    assert.equal(scopes.reduce((n,s)=>n+src.workflowScopes[s].saves.length,0),47);
    await catalogs(a);
    assert.deepEqual(pointer(f),start);assert.deepEqual(f.metrics(),countsAtStart);
    assert.equal((await lines({who:''})).status,403);
    for(const who of ['no-edit','no-view','no-data']){
      const r=await lines({who,body:a.begin(basis)});
      assert.equal(r.status,403,who+':'+r.error);
    }
    assert.equal((await lines({who:'no-view'})).status,403);
    assert.equal(ok(await lines({who:'no-edit'})).permissions.edit,false);
    conflict(await lines({origin:'https://other-fixture.invalid'}),'MASTER_PAGE_CUTOVER_REQUIRED');
    conflict(await lines({body:{action:'begin'}}),'LINES_FIRST_USE_BEGIN_REQUIRED');
    const noPin=await lines({body:a.begin({...basis,activeVersionId:null})});conflict(noPin);
    assert.deepEqual(pointer(f),start);
    const identity=a.begin(basis), begin=ok(await lines({who:'owner-only',body:identity}));
    assert.equal((await request('master/workflow?scope=AB&legacyVersionId=past-AB',{who:'owner-only'})).status,403);
    const afterBegin=pointer(f);
    const replay=ok(await lines({who:'owner-only',body:identity}));
    assert.deepEqual(replay.receipt,begin.receipt);
    conflict(await lines({body:identity}),'OPERATION_ID_REUSED');
    conflict(await lines({who:'owner-only',body:a.begin({...basis,activeVersionId:null},identity.begin.operationId)}),'OPERATION_ID_REUSED');
    conflict(await lines({body:a.begin(basis)}),'BEGIN_BASIS_CHANGED');
    assert.deepEqual(pointer(f),afterBegin);
    const owner=await f.readRoot();
    assert.equal(owner.linesDraftLayout,'lines-v1');assert.equal(owner.pageDraftLayout,undefined);
    assert.equal(originalBytes(owner),originals);
    const before=ok(await lines({},'&approvedOnly=1&uiHistory=1')).versions.rows;
    assert.deepEqual(before,[]);
    for(const part of ['AB','C']) {
      const old='legacy-master-page:'+JSON.stringify(['LINES',part,'past-'+part]);
      assert.equal((await lines({},'&approvedOnly=1&versionId='+encodeURIComponent(old))).status,404);
    }
    await archiveProof(a);
    const control=async()=>ok(await lines({},'&caseMetadata=1')).control;
    const command=async(action,who='writer')=>{
      const c=await control();
      return lines({who,body:{command:f.command(c,action,{expectedRevision:c.workflow.revision,reason:'Synthetic independent review',
        ...(action==='submit'?{savedId:c.workflow.saved.id}:{caseId:c.workflow.pendingId})})}});
    };
    const batches=['A','B','C'].map(line=>{
      const path=[line==='C'?'C':'AB','lines',{id:'line-'+line},'stages',{id:line+'-stable-0'},'name'];
      return {patches:[{op:'set',path,value:'Independently approved '+line}],guards:[{path,value:'Original '+line}]};
    });
    ok(await lines({body:{command:f.save(await control(),batches)}}));
    assert.equal((await control()).workflow.working.C.lines[0].stages[0].name,'Independently approved C');
    await catalogs(a);
    ok(await command('submit'));
    await catalogs(a);
    ok(await command('withdraw'));ok(await command('submit'));
    ok(await command('approve','reviewer'));
    await catalogs(a,true);
    const final=await f.readRoot();
    assert.equal(originalBytes(final),originals);
    const completed=final.workflowScopes.LINES.cases.find(c=>c.status==='approved');
    assert.equal(completed.actor.id,'writer');assert.equal(completed.result.actor.id,'reviewer');
    assert.equal(completed.result.selfReview,false);
    assert.deepEqual(ok(await lines({},'&approvedOnly=1&uiHistory=1')).versions.rows.map(v=>v.id),[completed.id]);
    for(const [i,[scope,line]] of [['AB','A'],['AB','B'],['C','C']].entries()){
      assert.deepEqual(ok(await a.item(scope,line)).record,oldLinks[i]);
      assert.equal(ok(await request('master/workflow?scope='+scope+'&caseId='+scope+'-closed')).reviewCase.id,scope+'-closed');
    }
    await archiveProof(a);
  });
}

function installPending(root, linked) {
  const scope='AB', flow=root.workflowScopes[scope];
  const saved={id:'current-owner-save',at,actor,revision:flow.revision,content:plain(flow.working),contributors:{},reason:'Current catalog review'};
  flow.saves.push(saved); flow.saved=saved;
  const current={id:'current-owner-case',baseId:flow.active.id,savedId:saved.id,at,actor,status:'pending',reason:'Existing case',
    before:plain(flow.active.content),content:plain(saved.content)};
  if(linked) current.linkedProcess={scope:'PROCESS',baseVersionId:'approved-PROCESS',added:['A-CUT'],removed:[],
    before:plain(root.active.PROCESS),content:plain(root.active.PROCESS)};
  flow.cases.push(current); flow.pendingId=current.id;
  root.versions.push({...plain(root.versions.find(v=>v.id===flow.active.id)),id:current.id,status:'pending',
    number:3,baseVersionId:flow.active.id,snapshot:plain(saved.content),revision:flow.revision});
}
for(const records of [false,true]){
  const storage=records?'records':'inline';
  test(storage+' first use cannot take partial ownership or absorb conflicting working, saved or older linked review data',async t=>{
    const a=await app(records,t), basis=await a.takeBasis();
    const variants={
      'partial LINES root':m=>{m.active.LINES={AB:{lines:[]},C:{lines:[]}};},
      'empty adoption marker':m=>{m.linesDraftLayout='';},
      'partial numerical owner':m=>{m.versions.push({...m.versions[0],id:'partial-lines',scope:'LINES'});},
      'original working topology':m=>{m.workflowScopes.C.working.lines[0].stages[2].name='Conflicting working label';},
      'original saved topology':m=>{m.workflowScopes.AB.saved=plain(m.workflowScopes.AB.saves[2]);},
      'linked legacy pending':m=>{installPending(m,true);},
      'orphan open case':m=>{installPending(m,false);m.workflowScopes.AB.pendingId=null;},
      'conflicting pending stage with consistent numeric counterpart':m=>{
        installPending(m,false); const flow=m.workflowScopes.AB;
        for(const body of [flow.saved.content,flow.cases.at(-1).content,m.versions.at(-1).snapshot])body.lines[1].stages[2].name='Unapproved B';
      },
      'diverged PROCESS working template':m=>{m.workflowScopes.PROCESS.working['A-CUT'][0].name='Changed PROCESS';},
      'source current mismatch':m=>{m.active.C.lines[0].stages[0].name='Unconfirmed current C';},
      'same total redistributed A/B':m=>{
        for(const body of [m.active.AB,m.versions.find(v=>v.id==='approved-AB').snapshot,m.workflowScopes.AB.active.content,m.workflowScopes.AB.working])
          body.lines[0].stages.push(body.lines[1].stages.pop());
      },
    };
    for(const [name,modify] of Object.entries(variants)){
      const bad=plain(a.src); modify(bad);await a.install(bad);
      const p=pointer(a.f);
      const denied=await a.lines({who:'no-view',body:a.begin(basis)});
      assert.equal(denied.status,403,name);
      conflict(await a.lines({},'&caseMetadata=1'),'MASTER_PAGE_CUTOVER_REQUIRED');
      const refused=await a.lines({body:a.begin(basis)});
      assert.equal(refused.status,409,name+':'+refused.error);
      assert.deepEqual(pointer(a.f),p,name+' must leave row unchanged');
    }
    // The source has changed with exactly the same codes, stage counts and numeric version IDs.
    const newer=plain(a.src);
    for(const body of [newer.active.AB,newer.versions.find(v=>v.id==='approved-AB').snapshot,
      newer.workflowScopes.AB.active.content,newer.workflowScopes.AB.working]) body.lines[0].stages[1].name='Freshly confirmed same-count name';
    await a.install(newer,2370);
    assert.notEqual((await a.takeBasis()).activeVersionId,basis.activeVersionId);
    const p=pointer(a.f);
    conflict(await a.lines({body:a.begin(basis)}),'BEGIN_BASIS_CHANGED');
    assert.deepEqual(pointer(a.f),p);
  });
  test(storage+' two signed Begins race on one current pointer; dropped result and later retry retain original receipt',async t=>{
    const a=await app(records,t), {f,lines,begin}=a, basis=await a.takeBasis(), left=begin(basis),right=begin(basis);
    let winner;
    f.hook(async()=>{winner=ok(await lines({body:right,who:'reviewer'}));});
    conflict(await lines({body:left}),'BEGIN_BASIS_CHANGED');
    assert.ok(winner);
    const now=pointer(f), m=await f.readRoot();
    assert.equal(now.revision,2370);
    assert.deepEqual(Object.keys(m.workflowScopes.LINES.receipts),[right.begin.operationId]);
    assert.equal(originalBytes(m),originalBytes(a.src));
    assert.deepEqual(ok(await lines({body:right,who:'reviewer'})).receipt,winner.receipt);
    assert.deepEqual(pointer(f),now);
  });
  test(storage+' exact first Begin CAS preserves a same-revision unrelated update',async t=>{
    const a=await app(records,t), {f}=a, before=await a.takeBasis(), extra=JSON.stringify({id:'unrelated-existing-order',value:9});
    let concurrent;
    f.hook(async()=>{
      await a.install(a.src,2369,{otherDomain:extra});
      concurrent=pointer(f);
    });
    conflict(await a.lines({body:a.begin(before)}),'BEGIN_BASIS_CHANGED');
    assert.ok(concurrent);assert.deepEqual(pointer(f),concurrent);
    assert.equal((await f.core.readState()).values.otherDomain,extra);
    assert.equal((await f.readRoot()).active.LINES,undefined);
  });
}

for (const records of [false,true]) {
  test((records?'records':'inline')+' original product-only catalog draft and pending remain actionable in their own scope',async t=>{
    const a=await app(records,t), {f}=a;
    for(const state of ['draft','pending']){
      const m=plain(a.src), flow=m.workflowScopes.AB;
      flow.working.products[0].name='Existing AB product-only work';
      if(state==='pending') installPending(m,false);
      else m.versions.push({...plain(m.versions.find(v=>v.id===flow.active.id)),id:'shared-'+flow.generation,status:'draft',
        number:3,revision:flow.revision,baseVersionId:flow.active.id,snapshot:plain(flow.working)});
      await a.install(m);
      const basis=await a.takeBasis();
      ok(await a.lines({who:'owner-only',body:a.begin(basis)}));
      const originalScope=ok(await a.request('master/workflow?scope=AB&caseMetadata=1')).control;
      assert.equal(originalScope.workflow.working.products[0].name,'Existing AB product-only work');
      assert.equal(originalScope.workflow.pendingId,state==='pending'?'current-owner-case':null);
      assert.equal(originalBytes(await f.readRoot()),originalBytes(m));
    }
  });
}
