import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture,origin,session,path,move} from './mold-inspection-native-fixture.mjs';
import {pixel} from './piece-calibration-native-fixture.mjs';

const json=async(response,status)=>{
 const body=await response.json();
 assert.equal(response.status,status,JSON.stringify(body));
 return body;
};
const call=(f,q,opts={},status=200)=>f.api(q,opts).then(r=>json(r,status));
const clean=raw=>{
 const body=JSON.parse(raw);
 delete body.__processRecords.values.moldInspectionLedger;
 return body;
};

test('feature defaults off across origins and the current source never migrates inline state',async()=>{
 const off=await fixture({enabled:'0'});
 try{
  await call(off,'',{id:'frank'},404);
  assert.deepEqual(await off.stored(),{values:off.storage,revision:1});
 }finally{await off.close();}
 const inline=await fixture({plain:true});
 try{
  await call(inline,'',{at:'https://unrelated.test.invalid'},404);
  const read=await call(inline,'?view=list',{id:'reader'});
  assert.equal(read.identityId,'reader');
  const chosen=read.items.find(a=>a.mark==='SYN-PLATE-2');
  assert.equal(chosen.selectable,true);
  await call(inline,'',{method:'POST',id:'writer',body:{action:'newPlan',ids:[chosen.id],revision:read.revision}},503);
  assert.deepEqual(await inline.stored(),{values:inline.storage,revision:1});
 }finally{await inline.close();}
});

test('compiled TEST runs two mold pieces through real approved state, photos, disposal and both gated Reset scopes',async()=>{
 const f=await fixture();
 try{
  assert.equal((await f.api('',{id:'outsider'})).status,403);
  assert.equal((await f.api('',{id:'reviewer'})).status,403);
  assert.equal((await call(f,'?view=tooling',{id:'tooling'})).masterVersionId,'test-active');
  const initial=await call(f,'?view=list',{id:'reader'});
  const a=initial.items.find(r=>r.mark==='SYN-PLATE-1'),b=initial.items.find(r=>r.mark==='SYN-PLATE-2');
  assert.equal(a.due,true);assert.equal(b.selectable,true);assert.equal(b.due,false);
  assert.equal(initial.items.some(r=>r.toolId===f.noFrequency.id),false);
  assert.equal(initial.items.find(r=>r.toolId===f.unknownDate.id).status,'missing');
  assert.equal(initial.items.find(r=>r.toolId===f.old.id).selectable,false);
  let revision=initial.revision;
  const get=(q,id='writer')=>call(f,q,{id});
  const post=async(body,id='writer',status=200)=>{
   const mode=['approve','return'].includes(body.action)?'review':['save','submit','withdraw'].includes(body.action)?'list':null;
   const output=await call(f,mode?'?readback='+mode:'',{method:'POST',id,body:{...body,revision}},status);
   if(mode&&status===200){
    const focus=mode==='list'?'&focus='+encodeURIComponent(body.doc):'';
    assert.deepEqual(output.readback,await get('?view='+mode+focus,id));
   }
   if(status===200&&Number.isSafeInteger(output.revision))revision=output.revision;
   return output;
  };
  const finish=async(doc)=>{
   await post({action:'submit',doc});
   assert.equal((await get('?view=review&document='+encodeURIComponent(doc),'reviewer')).document.status,'pending');
   await post({action:'approve',doc,selfConfirmed:true},'reviewer');
  };
  const ids=[a.id,b.id];
  await post({action:'newPlan',ids},'reader',403);
  const {doc:planDoc}=await post({action:'newPlan',ids});
  assert.ok(planDoc);
  const focus='focus='+encodeURIComponent(planDoc);
  const combined=await get('?view=list&'+focus);
  assert.equal(combined.focus.document.id,planDoc);assert.equal(combined.revision,revision);
  assert.equal(combined.focus.document.status,'draft');assert.equal(combined.identityId,'writer');
  assert.deepEqual(combined.items,(await get('?view=list')).items);
  await call(f,'?view=list&'+focus,{id:'reviewer'},403);
  await call(f,'?view=review&'+focus,{id:'reviewer'},400);
  await call(f,'?view=tooling&'+focus,{id:'tooling'},400);
  await call(f,'?view=list&pending-count=1&'+focus,{id:'reviewer'},400);
  await call(f,'?view=list&focus=absent',{id:'reader'},404);
  const {document:{plan}}=await get('?view=list&document='+encodeURIComponent(planDoc));
  await post({action:'newPlan',ids:[b.id]},'writer',422);
  await post({action:'save',doc:planDoc,start:f.day,end:f.day});
  await finish(planDoc);
  const initialReport=(await get('?view=list')).docs.find(doc=>doc.plan===plan&&doc.kind==='initial');
  assert.ok(initialReport);assert.equal(Object.hasOwn(initialReport,'rows'),false);
  const report=initialReport.id;
  await post({action:'save',doc:report,rows:[{id:a.id,date:f.day,outcome:'pass',photos:[]},{id:b.id,date:f.day,outcome:'fail',photos:[]}]});
  await post({action:'submit',doc:report},'writer',422);
  const image=await call(f,'/photo',{method:'PUT',id:'writer',body:pixel(),contentType:'image/png'});
  await post({action:'save',doc:report,rows:[{id:a.id,date:f.day,outcome:'pass',photos:[image.id]},{id:b.id,date:f.day,outcome:'fail',photos:[image.id]}]});
  await post({action:'submit',doc:report});
  const pending=await get('?view=tooling','tooling');
  assert.equal(pending.items.find(x=>x.id===a.id).dates.calibratedAt,f.prior);
  await post({action:'approve',doc:report,selfConfirmed:true},'reviewer');
  const approved=await get('?view=tooling','tooling');
  assert.equal(approved.items.find(x=>x.id===a.id).dates.calibratedAt,f.day);
  assert.equal(approved.items.find(x=>x.id===b.id).currentlyFailed,true);
  assert.equal((await f.api('/photo?id='+image.id,{id:'reviewer'})).status,200);
  assert.equal((await f.api('/photo?id='+image.id,{id:'outsider'})).status,403);
  const openFailure=async()=> (await get('?view=list')).docs.find(x=>x.kind==='failure'&&x.ids.includes(b.id)).id;
  const {doc:pause}=await post({action:'branch',doc:await openFailure(),kind:'pauseRequest'});
  await post({action:'save',doc:pause,reason:'Synthetic repair review'});await finish(pause);
  assert.equal((await get('?view=tooling','tooling')).items.find(x=>x.id===b.id).status,'maintenance');
  const {doc:retest}=await post({action:'branch',doc:await openFailure(),kind:'retestRequest'});
  await post({action:'save',doc:retest,scheduled:f.day,scheduledEnd:move(f.day,-1)},'writer',422);
  await post({action:'save',doc:retest,scheduled:f.day,scheduledEnd:''});await finish(retest);
  const retestReport=(await get('?view=list')).docs.find(x=>x.kind==='retest'&&x.ids.includes(b.id));
  await post({action:'save',doc:retestReport.id,rows:[{id:b.id,date:f.day,outcome:'fail',photos:[image.id]}]});await finish(retestReport.id);
  const {doc:scrap}=await post({action:'branch',doc:await openFailure(),kind:'scrapRequest'});
  await post({action:'save',doc:scrap,reason:'Synthetic scrap review'});await finish(scrap);
  assert.equal((await get('?view=tooling','tooling')).items.find(x=>x.id===b.id).status,'retired');
  const single=await get('?view=list&piece='+encodeURIComponent(b.id));
  assert.ok(single.docs.some(d=>d.kind==='retest'));
  assert.ok(single.docs.every(d=>d.rows.every(row=>row.id===b.id)));
  assert.deepEqual(clean((await f.stored()).values),clean(f.storage));
  const {doc:secondDoc}=await post({action:'newPlan',ids:[a.id]});
  const {document:{plan:second}}=await get('?view=list&document='+encodeURIComponent(secondDoc));
  await post({action:'save',doc:secondDoc,start:f.day,end:f.day});await finish(secondDoc);
  const secondReport=(await get('?view=list')).docs.find(d=>d.kind==='initial'&&d.plan===second);
  await post({action:'save',doc:secondReport.id,rows:[{id:a.id,date:f.day,outcome:'pass',photos:[image.id]}]});
  await finish(secondReport.id);
  await post({action:'resetPreview',id:null},'writer',403);
  const blocked=await post({action:'resetPreview',id:b.id,planId:plan},'frank',409);
  assert.equal(blocked.error,'NEWER_ROUND');
  const reset=await post({action:'resetPreview',id:a.id,planId:second},'frank');
  await post({action:'reset',planId:second,confirm:'RESET round',token:reset.token},'frank');
  const after=await get('?view=tooling','tooling');
  assert.equal(after.items.find(x=>x.id===a.id).dates.calibratedAt,f.day);
  assert.equal(after.items.find(x=>x.id===b.id).status,'retired');
  const all=await post({action:'resetPreview',id:null},'frank');
  await post({action:'reset',id:null,confirm:'RESET all',token:all.token},'frank');
  const cleanRead=await get('?view=tooling','tooling');
  assert.equal(cleanRead.items.find(x=>x.id===a.id).dates.calibratedAt,f.prior);
  assert.notEqual(cleanRead.items.find(x=>x.id===b.id).status,'retired');
  assert.deepEqual(clean((await f.stored()).values),clean(f.storage));
 }finally{await f.close();}
});

test('compiled signed TEST entry opens native mold work and only selects the chosen piece',async()=>{
 const {chromium}=await import('playwright');
 const f=await fixture();
 let browser;
 try{
  const options=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{};
  browser=await chromium.launch({headless:true,...options});
  const context=await browser.newContext({viewport:{width:390,height:850},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await context.addCookies([{name:'process_demo',value:session('frank'),url:origin,secure:true,httpOnly:true}]);
  const page=await context.newPage(),commands=[];
  await page.route('**/*',async r=>{
   const req=r.request();
   if(new URL(req.url()).origin!==origin)return r.abort();
   if(req.method()==='POST'&&new URL(req.url()).pathname===path)commands.push(req.postDataJSON());
   const upstream=await f.mf.dispatchFetch(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postDataBuffer()??undefined});
   const headers=Object.fromEntries(upstream.headers);
   delete headers['content-length'];delete headers['content-encoding'];
   await r.fulfill({status:upstream.status,headers,body:Buffer.from(await upstream.arrayBuffer())});
  });
  await page.goto(origin+'/process/?system=quality&view=quality-inspections&rfModule=mold');
  const app=page.locator('.mold-inspection'),group=app.locator('.mold-master').filter({hasText:f.first.code});
  await group.locator('summary').first().click();
  const selected=f.first.id+':legacy-2';
  await group.locator('[data-id="'+selected+'"]').check();
  await app.locator('[data-create]').click();
  await app.locator('[data-doc] [name=start]').waitFor();
  assert.deepEqual(commands[0],{action:'newPlan',ids:[selected],revision:1});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const read=await call(f,'?view=list');
  assert.ok(read.docs.some(doc=>doc.kind==='plan'&&doc.ids.length===1&&doc.ids[0]===selected));
  assert.deepEqual(clean((await f.stored()).values),clean(f.storage));
 }finally{if(browser)await browser.close();await f.close();}
});
