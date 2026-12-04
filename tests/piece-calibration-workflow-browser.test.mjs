import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {setup,endpoint,photoBytes} from './piece-calibration-native-fixture.mjs';

void test('calibration forms and version confirmation carry a failed piece through retest and retirement',async t=>{
  const f=await setup('1','1',{transfer:false});
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
    const origin=f.url.origin;
    const home=origin+'/process/?system=quality&view=quality-inspections&rfModule=calibration';
    const review=origin+'/process/?system=quality&view=approval&approvalTab=routine&rfModule=calibration';
    const counts=new WeakMap(),measurements=[];
    function begin(page){
      const before={...counts.get(page)},start=performance.now();
      return step=>{
        const after=counts.get(page);
        measurements.push({step,ms:Math.round(performance.now()-start),api:after.api-before.api,calibration:after.calibration-before.calibration});
      };
    }
    async function open(actor) {
      const page=await browser.newPage({serviceWorkers:'block'});
      await page.context().addCookies([{name:'process_demo',value:f.cookie(actor),url:origin}]);
      await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      const count={api:0,calibration:0};counts.set(page,count);
      page.on('request',request=>{
        const path=new URL(request.url()).pathname;
        if(path.startsWith('/api/'))count.api++;
        if(path===endpoint||path.startsWith(endpoint+'/'))count.calibration++;
      });
      page.setDefaultTimeout(10000);
      return page;
    }
    const editor=await open('operator'),reviewer=await open('reviewer');
    let kind='plan';
    async function click(page,selector,action) {
      const finish=begin(page);
      const isCalibration=r=>new URL(r.url()).pathname===endpoint;
      let expected;
      const written=page.waitForResponse(r=>{
        if(!isCalibration(r)||r.request().method()!=='POST')return false;
        const cmd=r.request().postDataJSON();if(cmd.action!==action)return false;
        expected=cmd.revision+1;return true;
      });
      // Creation/branch still read their new work using a separate GET.
      const separate=['newPlan','branch'].includes(action)?page.waitForResponse(async r=>
        isCalibration(r)&&r.request().method()==='GET'&&!new URL(r.url()).searchParams.has('pending-count')&&(await r.json()).revision===expected):null;
      const [response,read]=await Promise.all([written,separate,page.locator(selector).click()]);
      const receipt=await response.json();assert.equal(response.status(),200,JSON.stringify(receipt));
      const state=read?await read.json():receipt.readback;
      assert.equal(state.revision,receipt.revision);
      finish(kind+' '+action);
      return {receipt,state};
    }
    const day=(await f.state()).today;
    const loaded=begin(editor);
    await editor.goto(home);
    await editor.locator('[data-id="source"]').check();
    loaded('open and select');
    const {receipt:{doc:plan}}=await click(editor,'[data-create]','newPlan');
    await editor.locator('[name=start]').fill(day);
    await editor.locator('[name=end]').fill(day);
    await click(editor,'[data-act=save]','save');
    await click(editor,'[data-act=submit]','submit');
    await click(editor,'[data-act=withdraw]','withdraw');
    async function approve(doc) {
      await click(editor,'[data-act=submit]','submit');
      const loaded=begin(reviewer);
      await reviewer.goto(review);
      await reviewer.locator('[data-open="'+doc+'"]').click();
      await reviewer.locator('[data-act=approve]').click();
      loaded(kind+' review open');
      const {state}=await click(reviewer,'[data-confirm-approve]','approve');
      assert.equal(state.docs.find(d=>d.id===doc).status,'approved');
      assert(!state.docs.some(d=>d.status==='draft'));
      return f.json(endpoint+'?view=list','operator');
    }
    let state=await approve(plan);
    async function edit(documentKind,stage) {
      kind=documentKind;
      const doc=state.docs.findLast(d=>d.kind===kind&&d.status==='draft').id;
      await editor.goto(home+'&calStage='+stage);
      await editor.locator('[data-open="'+doc+'"]').click();
      return doc;
    }
    async function failedReport(kind) {
      const doc=await edit(kind,'initial');
      await editor.locator('[name=day]').fill(day);
      await editor.locator('[name=outcome]').selectOption('fail');
      await editor.locator('[name=photos]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:photoBytes});
      const saved=await click(editor,'[data-act=save]','save');
      assert.equal(saved.state.docs.find(d=>d.id===doc).rows[0].photos.length,1);
      state=await approve(doc);
    }
    async function branch(kind) {
      await editor.goto(home+'&calStage=failure');
      ({state}=await click(editor,'[data-branch="'+kind+'"]','branch'));
      return edit(kind,'failure');
    }
    await failedReport('initial');
    const scheduled=await branch('retestRequest');
    await editor.locator('[name=scheduled]').fill(day+'T08:00');
    await click(editor,'[data-act=save]','save');
    state=await approve(scheduled);
    await failedReport('retest');
    const scrap=await branch('scrapRequest');
    await editor.locator('[name=reason]').fill('Synthetic retirement after retest');
    await click(editor,'[data-act=save]','save');
    state=await approve(scrap);
    assert.equal(state.items.find(row=>row.id==='source').status,'retired');
    t.diagnostic('Local Chromium milliseconds through persisted readback '+JSON.stringify(measurements));
  } finally {await browser?.close();await f.close();}
});

void test('closing a stale all-reset and previewing again reads the peer edit and requires a new confirmation',async()=>{
  const f=await setup('1','1',{transfer:false});
  let browser;
  try {
    const {doc}=await f.send('operator',{action:'newPlan',ids:['source','target']});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.context().addCookies([{name:'process_demo',value:f.cookie('frank'),url:f.url.origin}]);
    await page.route('**/*',route=>new URL(route.request().url()).origin===f.url.origin?route.continue():route.abort());
    page.setDefaultTimeout(8000);
    let confirmations=0;
    page.on('request',r=>{if(new URL(r.url()).pathname===endpoint&&r.method()==='POST'&&r.postDataJSON().action==='reset')confirmations++;});
    await page.goto(f.url.origin+'/process/?system=quality&view=quality-inspections&rfModule=calibration');
    async function click(selector,action,status){
      const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST'&&r.request().postDataJSON().action===action),page.locator(selector).click()]);
      assert.equal(response.status(),status);
      return response.json();
    }
    const original=await click('[data-reset]','resetPreview',200);
    const peer=await f.send('operator',{action:'save',doc,start:'2026-01-01',end:'2026-12-31'});
    assert.deepEqual(await click('[data-reset-confirm]','reset',409),{error:'REVISION'});
    assert(await page.locator('[data-reset-confirm]').isDisabled());
    await page.locator('[data-reset-close]').click();
    const fresh=await click('[data-reset]','resetPreview',200);
    assert.equal(fresh.revision,peer.revision);assert.notEqual(fresh.token,original.token);
    assert.equal(confirmations,1);assert.equal((await f.state()).docs[0].end,'2026-12-31');
    const receipt=await click('[data-reset-confirm]','reset',200);
    assert.equal(receipt.resetAppliedAtRevision,fresh.revision+1);
    assert.equal((await f.state()).docs.length,0);
  }finally{await browser?.close();await f.close();}
});

void test('a reviewer with an open confirmation cannot approve after the submitter withdraws',async()=>{
  const f=await setup('1','1',{transfer:false});
  let browser;
  try {
    const {doc,revision}=await f.send('operator',{action:'newPlan',ids:['source']});
    await f.send('operator',{action:'save',doc,start:'2026-01-01',end:'2026-12-31'});
    await f.send('frank',{action:'save',revision,doc,start:'2025-01-01',end:'2025-12-31'},409,'REVISION');
    await f.send('operator',{action:'submit',doc});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.context().addCookies([{name:'process_demo',value:f.cookie('reviewer'),url:f.url.origin}]);
    await page.route('**/*',route=>new URL(route.request().url()).origin===f.url.origin?route.continue():route.abort());
    await page.goto(f.url.origin+'/process/?system=quality&view=approval&approvalTab=routine&rfModule=calibration');
    await page.locator('[data-open="'+doc+'"]').click();
    await page.locator('[data-act=approve]').click();
    await f.send('operator',{action:'withdraw',doc});
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST'),page.locator('[data-confirm-approve]').click()]);
    assert.equal(response.status(),409);assert.deepEqual(await response.json(),{error:'REVISION'});
    const saved=(await f.state()).docs.find(d=>d.id===doc);
    assert.equal(saved.status,'draft');assert.equal(saved.start,'2026-01-01');
    assert.deepEqual(saved.events.map(e=>[e.action,e.id]),[['save','operator'],['submit','operator'],['withdraw','operator']]);
  }finally{await browser?.close();await f.close();}
});

test('mobile entry ignores an older list, switches roles and verifies a lost approval response without resubmitting',async()=>{
 const f=await setup('1','1',{transfer:false});let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),origin=f.url.origin;
  page.setDefaultTimeout(10000);
  const context=page.context(),home=origin+'/process/?system=quality&view=quality-inspections&rfModule=calibration';
  async function login(actor){await context.clearCookies();await context.addCookies([{name:'process_demo',value:f.cookie(actor),url:origin}]);}
  await login('operator');
  const held=Promise.withResolvers(),release=Promise.withResolvers(),finished=Promise.withResolvers();
  let first=true,approvals=0,pauseItems=false;
  const checking=Promise.withResolvers(),resume=Promise.withResolvers();
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname===endpoint&&url.searchParams.get('view')==='list'&&first){
      first=false;const response=await route.fetch();held.resolve();await release.promise;
      await route.fulfill({response});finished.resolve();return;
    }
    if(url.pathname===endpoint&&url.searchParams.get('stage')==='items'&&pauseItems){
      pauseItems=false;const verified=await route.fetch();checking.resolve();await resume.promise;await route.fulfill({response:verified});return;
    }
    if(url.pathname===endpoint&&request.method()==='POST'&&request.postDataJSON().action==='approve'){
      approvals++;assert.equal((await route.fetch()).status(),200);await route.abort('failed');return;
    }
    await route.continue();
  });
  await page.goto(home,{waitUntil:'commit'});await held.promise;
  const {doc}=await f.send('operator',{action:'newPlan',ids:['source']});
  await page.locator('[data-refresh]').click();await page.locator('[data-id="target"]').waitFor();
  assert.equal(await page.locator('[data-id="source"]').count(),0);
  const old=page.waitForResponse(r=>new URL(r.url()).searchParams.get('view')==='list');
  release.resolve();await finished.promise;await (await old).finished();
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await page.locator('[data-id="source"]').count(),0);
  const target=await page.locator('[data-id="target"]').elementHandle();
  await page.locator('[data-stage=plan]').click();await page.locator('[data-open="'+doc+'"]').waitFor();
  pauseItems=true;await page.locator('[data-stage=items]').click();await checking.promise;
  assert(!(await page.locator('[data-id="target"]').isVisible()));
  resume.resolve();await page.locator('[data-id="target"]').waitFor();
  assert(await target.evaluate(el=>el===document.querySelector('[data-id="target"]')));
  await page.locator('[data-stage=plan]').click();await page.locator('[data-open="'+doc+'"]').waitFor();
  await f.send('operator',{action:'newPlan',ids:['target']});
  await page.locator('[data-stage=items]').click();await page.locator('[data-items]:visible .cal-item').first().waitFor();
  assert.equal(await page.locator('[data-id="target"]').count(),0);
  await f.send('operator',{action:'save',doc,start:'2026-01-01',end:'2026-01-02'});await f.send('operator',{action:'submit',doc});
  await login('reviewer');await page.goto(origin+'/process/?system=quality&view=approval&approvalTab=routine&rfModule=calibration');
  await page.locator('[data-open="'+doc+'"]').click();await page.locator('[data-act=approve]').click();
  await page.locator('[data-confirm-approve]').click();await page.locator('[data-reread]').waitFor();
  const verified=page.waitForResponse(r=>new URL(r.url()).searchParams.getAll('verify').includes(doc));
  await page.locator('[data-reread]').click();
  assert.equal((await (await verified).json()).docs.find(d=>d.id===doc).status,'approved');
  await page.locator('[data-review-feedback][data-tone="success"]').waitFor();
  assert.equal(approvals,1);assert.equal(await page.locator('[data-open="'+doc+'"]').count(),0);
  await login('outsider');await page.goto(home);
  assert.equal((await page.request.get(origin+endpoint+'?view=list')).status(),403);
  assert.equal(await page.locator('[data-doc],[data-id="target"],[data-act=approve]').count(),0);
 }finally{await browser?.close();await f.close();}
});
