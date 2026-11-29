import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {setup,photoBytes,photoEndpoint} from './piece-calibration-native-fixture.mjs';

test('IPQC-AB keeps its Save receipt and drops a concurrently retired target on reopen', {timeout:390000}, async t=>{
  const f=await setup('1','0',{sparePiece:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),args:['--renderer-process-limit=1','--num-raster-threads=1','--disable-gpu','--disable-dev-shm-usage','--no-zygote','--disable-software-rasterizer','--single-process','--js-flags=--max-old-space-size=80 --max-semi-space-size=1']});
  try {
    const page=await browser.newPage({locale:'vi-VN',hasTouch:true,viewport:{width:390,height:844},serviceWorkers:'block'});
    page.setDefaultTimeout(55000);
    await page.addInitScript(()=>{
      localStorage.setItem('processUILanguage','vi');
      const native=window.fetch.bind(window);
      let capture=false;
      window.fetch=async(input,options)=>{
        const method=options?.method||(input instanceof Request?input.method:'GET');
        const url=new URL(input instanceof Request?input.url:input,location.href);
        const response=await native(input,options);
        if(url.pathname==='/api/ipqc-ab/workflow' && method==='POST' && response.ok){
          const payload=await response.clone().json();
          if(payload.receipt?.savedId)capture=true;
        }else if(capture && url.pathname==='/api/quality-equipment-replacement' && method==='GET'){
          capture=false;
          // The old GET completes normally. Delay only delivery of its complete
          // body to the old dialog, independently of the network abort deadline.
          const bytes=await response.arrayBuffer();
          const data=JSON.parse(new TextDecoder().decode(bytes));
          window.retirementRace={revision:data.revision,available:data.equipment.some(e=>e.id==='spare'&&e.enabled!==false)};
          await new Promise(resolve=>{window.retirementRace.deliver=resolve;});
          window.retirementRace.delivered=true;
          return new Response(bytes,{status:response.status,headers:response.headers});
        }
        return response;
      };
    });
    page.on('dialog',d=>d.accept());
    const origin=f.url.origin;
    await page.context().route(url=>url.origin!==origin,r=>r.abort());
    await page.context().addCookies([{name:'process_demo',value:f.cookie('frank'),url:origin}]);
    let workflowPosts=0;
    page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/ipqc-ab/workflow')workflowPosts++;});
    const state=()=>f.json('/api/piece-calibration','frank');
    async function calibrationCommand(actor,command){
      const response=await f.request('/api/piece-calibration',actor,'POST',{revision:(await state()).revision,...command});
      const result=await response.json();
      assert.equal(response.status,200,JSON.stringify(result));
      return result;
    }
    const today=(await state()).today;
    const send=(action,doc,fields={})=>calibrationCommand('frank',{action,doc,...fields});
    const approve=doc=>calibrationCommand('reviewer',{action:'approve',doc});
    const docOf=async kind=>(await state()).docs.find(d=>d.kind===kind).id;
    const plan=(await send('newPlan',undefined,{ids:['spare']})).doc;
    await send('save',plan,{start:today,end:today}); await send('submit',plan); await approve(plan);
    const upload=await f.request(photoEndpoint,'frank','PUT',photoBytes,{'content-type':'image/png'});
    assert.equal(upload.status,200);
    const report=await docOf('initial');
    await send('save',report,{rows:[{id:'spare',date:today,outcome:'fail',photos:[(await upload.json()).id]}]});
    await send('submit',report);
    const hash=s=>createHash('sha256').update(s).digest('hex');
    const snapshot=async()=>{
      const row=await f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
      const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE');
      const index=await bucket.list({limit:1000}); assert.equal(index.truncated,false);
      return {revision:row.revision,envelope:hash(row.values),objects:hash(JSON.stringify(index.objects.map(i=>[i.key,i.version,i.etag,i.size])))};
    };
    const workflow='/api/ipqc-ab/workflow?module=1&caseMetadata=1';
    const receiptRead=async id=>{
      const r=await f.request(workflow+'&operationId='+encodeURIComponent(id),'frank','GET',undefined,{'X-Process-Expected-Actor':'frank','X-Process-Equipment-Transfer':'metadata-v1'});
      assert.equal(r.status,200);return (await r.json()).receipt;
    };
    await page.goto(origin+'/process/?system=quality&view=data&dataTab=quality-routine-equipment',{waitUntil:'domcontentloaded'});
    for(const selector of ['category','subcategory','group']){
      const node=page.locator('[data-node-select="'+selector+'"]').first();
      if(selector!=='group'||await node.count())await node.click();
    }
    const source=page.locator('[data-equipment-transfer="source"]'),target=page.locator('#routine-target-eq-select');
    const ready=()=>page.locator('[data-transfer-check="ipqcAB"]').first().waitFor({state:'attached'});
    const save=page.locator('#routine-confirm-transfer-ipqc-ab'),close=page.locator('#routine-transfer-dismiss');
    await source.tap();await ready();await target.selectOption('target');
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/ipqc-ab/workflow'&&r.request().method()==='POST');
    await save.click();const posted=await response;assert.equal(posted.status(),200);
    const {receipt}=await posted.json();assert(receipt?.savedId); assert(receipt.generation);
    await page.waitForFunction(()=>typeof window.retirementRace?.deliver==='function');
    const oldRev=await page.evaluate(()=>window.retirementRace.revision);
    assert(await page.evaluate(()=>window.retirementRace.available));
    assert((await page.locator('#routine-transfer-backdrop').innerText()).includes(receipt.savedId));
    await close.tap();await source.tap();await ready();await target.selectOption('spare');
    // The spare has never been saved to a standard. Retire it while selected;
    // the earlier approved target remains the subject of the original Save receipt.
    await approve(report);await send('branch',await docOf('failure'),{kind:'scrapRequest'});
    const scrap=await docOf('scrapRequest');await send('save',scrap,{reason:'Synthetic retired while selected'});
    await send('submit',scrap);await approve(scrap);
    const cal=await state();assert.equal(cal.docs.find(d=>d.id===scrap).status,'approved');
    assert.equal([...cal.items,...(cal.retired||[])].find(i=>i.id==='spare')?.status,'retired');
    const before=await snapshot();
    const current=await f.json('/api/quality-equipment-replacement?sourceId=source','frank');
    assert(current.revision>oldRev);assert.equal(current.equipment.find(e=>e.id==='spare').enabled,false);
    const staleResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/quality-equipment-replacement');
    await save.click();assert.equal((await staleResponse).status(),200);
    await page.locator('.routine-transfer-mod-msg').filter({hasText:/重新|更新|重開|thay đổi|mở lại|làm mới/i}).first().waitFor();
    assert.equal(workflowPosts,1);assert.deepEqual(await snapshot(),before);
    await close.tap();await source.tap();await ready();
    const options=()=>target.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value));
    const beforeDelivery=await options();
    assert.equal(await target.inputValue(),'');
    await page.evaluate(()=>window.retirementRace.deliver());
    await page.waitForFunction(()=>window.retirementRace.delivered===true);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const afterDelivery=await options();
    assert.deepEqual(afterDelivery,beforeDelivery);assert.equal(await target.inputValue(),'');assert(await save.isDisabled());
    assert(afterDelivery.includes('target'));assert.equal(workflowPosts,1);
    const original=await receiptRead(receipt.operationId); assert.deepEqual(original,receipt);assert.deepEqual(await snapshot(),before);
    t.diagnostic(JSON.stringify({language:'vi',viewport:[390,844],businessActors:['frank','reviewer'],lateReadDelivered:true,oldRev,retiredRev:current.revision,
      effectiveSpareEnabled:false,beforeDelivery,afterDelivery,selected:'',staleWorkflowPosts:workflowPosts-1,state:before,
      receiptHash:hash(JSON.stringify(receipt)),savedId:receipt.savedId,generation:receipt.generation}));
    assert(!afterDelivery.includes('spare'),'Fresh dialog offered the reviewer-retired spare');
  } finally {await browser.close();await f.close();}
});
