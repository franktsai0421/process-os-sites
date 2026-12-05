import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {setup,pixel,photoBytes,photoEndpoint} from './piece-calibration-native-fixture.mjs';

// The same pending disposition must become approvable only after all four
// producer workflows have approved the actual replacements from Equipment.
void test('native calibration browser retires the same piece after four approved replacements',async t=>{
 const f=await setup('1','1',{transfer:true});let browser;
 try{
  const today=(await f.state()).today;
  const post=(action,doc,fields={})=>f.send('operator',{action,doc,...fields});
  const approve=async doc=>{await post('submit',doc);await f.send('reviewer',{action:'approve',doc});};
  const docOf=async kind=>(await f.state()).docs.find(doc=>doc.kind===kind).id;
  const plan=(await f.send('operator',{action:'newPlan',ids:['source']})).doc;
  await post('save',plan,{start:today,end:today});await approve(plan);
  const upload=await f.request(photoEndpoint,'operator','PUT',photoBytes,{'content-type':'image/png'});
  assert.equal(upload.status,200);const photo=(await upload.json()).id,report=await docOf('initial');
  await post('save',report,{rows:[{id:'source',date:today,outcome:'fail',photos:[photo]}]});await approve(report);
  await post('branch',await docOf('failure'),{kind:'scrapRequest'});
  const scrap=await docOf('scrapRequest');
  await post('save',scrap,{reason:'Synthetic replacement acceptance'});await post('submit',scrap);
  const blocked=await f.send('reviewer',{action:'approve',doc:scrap},409,'EQUIPMENT_STILL_REFERENCED');
  assert.deepEqual(blocked.modules.sort(),['FQC','IPQC-AB A:G-A','IPQC-C','IQC']);
  assert.equal((await f.state()).docs.find(doc=>doc.id===scrap).status,'pending');
  t.diagnostic('Four approved standards blocked disposition of the same piece (HTTP 409).');
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
  const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  const origin=f.url.origin;
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  page.setDefaultTimeout(8000);page.on('dialog',dialog=>dialog.accept());
  await page.context().addCookies([{name:'process_demo',value:f.cookie('frank'),url:origin}]);
  const modules=['fqc','iqc','ipqc-ab','ipqc-c'];
  const preview=async id=>(await f.json('/api/quality-equipment-replacement?sourceId='+id,'frank')).modules;
  for(const m of await preview('source'))assert(m.items.some(i=>i.activeEquipmentId==='source'),m.moduleId+' active source');
  const libraries=async()=>{
   const row=await f.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
   const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE');
   const {values}=await f.load('lib/state-records.ts').decodeRecordValues(bucket,JSON.parse(row.values));
   return [JSON.parse(values.qualityMasterControl).libraries.fqc,JSON.parse(values.iqcMasterControl),JSON.parse(values.ipqcABMasterControl).scopes['A:G-A'],JSON.parse(values.ipqcCMasterControl)];
  };
  const before=(await libraries()).map(lib=>lib.versions.find(v=>v.id===lib.activeVersionId));
  let sequence=0;
  const review=async(moduleId)=>{
   const url='/api/'+moduleId+'/workflow?caseMetadata=1'+(moduleId==='ipqc-ab'?'&module=1':'');
   async function call(body){
    const res=await f.request(url,'frank',body?'POST':'GET',body,{'X-Process-Expected-Actor':'frank'});
    const payload=await res.json();assert.equal(res.status,200,moduleId+' '+(body?.command?.action||body?.action||'read')+' '+JSON.stringify(payload).slice(0,500));return payload;
   }
   if(moduleId==='ipqc-ab')await call({action:'begin'});
   async function command(action,fields={}){
    const prior=await call();const workflow=prior.control?.workflow||prior.workflow;
    return call({command:{clientId:'calibration-transfer-review',operationId:randomUUID(),sequence:++sequence,generation:workflow.generation,expectedRevision:workflow.revision,action,input:{stateRevision:prior.revision},...fields}});
   }
   const saved=await command('save'),savedId=(saved.control?.workflow||saved.workflow).saved.id;
   const submitted=await command('submit',{savedId,reason:'Synthetic replacement acceptance'});
   await command('approve',{caseId:submitted.receipt.caseId,selfReviewConfirmed:true});
  };
  for(const [index,moduleId] of modules.entries()){
   await page.goto(origin+'/process/?system=quality&view=data&dataTab=quality-routine-equipment');
   await page.locator('[data-node-select="category"]').first().click();
   await page.locator('[data-node-select="subcategory"]').first().click();
   if(await page.locator('[data-node-select="group"]').count())await page.locator('[data-node-select="group"]').first().click();
   await page.locator('[data-equipment-transfer="source"]').click();
   await page.locator('#routine-target-eq-select').selectOption('target');
   const button=page.locator('#routine-confirm-transfer-'+moduleId);
   const dialog=page.locator('#routine-transfer-backdrop');
   await page.waitForFunction(id=>!document.querySelector('#routine-confirm-transfer-'+id)?.disabled,moduleId,{timeout:8000}).catch(async err=>{throw Error(moduleId+' transfer unavailable: '+await dialog.innerText(),{cause:err});});
   const result=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/'+moduleId+'/workflow'&&r.request().method()==='POST'&&['apply','save'].includes(r.request().postDataJSON().command?.action),{timeout:10000});
   const [response]=await Promise.all([result,button.click()]);
   assert.equal(response.status(),200,moduleId+' transfer '+(await response.text()).slice(0,280));
   await page.waitForFunction(()=>!window.sharedDraftAccountState().queued);
   await review(moduleId);
   const rows=(await preview('target')).find(row=>row.moduleId===moduleId).items;
   assert(rows.some(row=>row.activeEquipmentId==='target'),moduleId+' replacement approved');
   if(index<modules.length-1){
    const again=await f.send('reviewer',{action:'approve',doc:scrap},409,'EQUIPMENT_STILL_REFERENCED');
    assert.equal(again.modules.length,modules.length-index-1,JSON.stringify(again.modules));
   }
  }
  for(const row of await preview('source'))assert(!row.items.some(i=>i.activeEquipmentId==='source'),row.moduleId);
  await f.send('reviewer',{action:'approve',doc:scrap});
  const state=await f.state();assert.equal(state.items.find(row=>row.id==='source')?.status||state.retired?.find(row=>row.id==='source')?.status,'retired');
  assert(state.items.find(row=>row.id==='target').selectable);
  for(const [i,lib] of (await libraries()).entries())assert.deepEqual(lib.versions.find(v=>v.id===before[i].id).snapshot,before[i].snapshot);
  t.diagnostic('Same pending request approved (HTTP 200) after FQC, IQC, IPQC-AB and IPQC-C replacements were approved.');
 }finally{await browser?.close();await f.close();}
});

for(const [language,width] of [['zh',1280],['vi',390]])test('native calibration browser handles plan, report and reset '+language+' '+width,async t=>{
 const f=await setup('1','1',{transfer:false});let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);page.on('dialog',dialog=>dialog.accept());
  const origin=f.url.origin,base=origin+'/process/index.html?system=quality&';
  const main=base+'view=quality-inspections&rfModule=calibration',review=base+'view=approval&approvalTab=routine&rfModule=calibration';
  const equipment=base+'view=data&dataTab=quality-routine-equipment',eqPath='/api/routine-equipment/workflow';
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.addInitScript(lang=>localStorage.setItem('processUILanguage',lang),language);
  const login=async()=>{
   await page.context().clearCookies();const result=await page.request.post(origin+'/api/platform-login',{headers:{origin},data:{id:'frank',password:f.password}});
   assert.equal(result.status(),200,await result.text());
  };
  const clickPost=async(locator,path,action)=>{
   const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path&&(!action||(r.request().postDataJSON().command?.action||r.request().postDataJSON().action)===action)),locator.click()]);
   const body=await r.json();assert.equal(r.status(),200,action+' '+JSON.stringify(body).slice(0,400));return body;
  };
  const endpoint='/api/piece-calibration';
  const act=(selector,action)=>clickPost(page.locator(selector),endpoint,action);
  const calApprove=async doc=>{
   await page.goto(review);await page.locator('[data-open="'+doc+'"]').click();
   await page.locator('[data-act="approve"]').click();await act('[data-confirm-approve]','approve');
   await page.waitForFunction(()=>!document.querySelector('[data-confirm-approve]'));
  };
  const master=()=>f.json('/api/routine-equipment?caseMetadata=1','frank');
  const selectSource=async()=>{await page.locator('#routine-search').fill('SYN-X-0');};
  async function changeAndApprove(notes,dates){
   await page.goto(equipment);await selectSource();
   if(await page.locator('#routine-begin').isVisible())await clickPost(page.locator('#routine-begin'),eqPath);
   await page.locator('[data-equipment-edit="source"]').click();
   const editor=page.locator('#routine-editor');
   for(const [field,val] of Object.entries(dates||{}))await editor.locator('[data-field="'+field+'"]').fill(val);
   if(!dates){
    assert(await editor.locator('[data-field="calibratedAt"]').isDisabled());
    assert.equal(await editor.locator('[data-field="calibratedAt"]').inputValue(),'2026-09-17');
   }
   await editor.locator('[data-field="notes"]').fill(notes);
   await page.locator('#routine-form-apply').click();
   await clickPost(page.locator('#routine-save'),eqPath,'save');
   await page.locator('#routine-submit').click();
   const dialog=page.locator('dialog.vd-confirm[open]');await dialog.locator('textarea').fill('Synthetic equipment review');
   await clickPost(dialog.locator('button[type=submit]'),eqPath,'submit');
   const pending=(await master()).control.workflow.pendingId;assert(pending);
   await page.goto(base+'view=approval&approvalTab=quality');
   const panel=page.locator('#review-equipment'),button=panel.locator('[data-routine-review="approve"][data-version="'+pending+'"]');
   await button.waitFor({state:'attached'});const summary=panel.locator('xpath=ancestor::details[not(@open)]/summary');
   if(await summary.count())await summary.first().click();
   await button.click();if(await dialog.locator('[type=checkbox]').count())await dialog.locator('[type=checkbox]').check();
   await clickPost(dialog.locator('button[type=submit]'),eqPath,'approve');
   assert.equal((await master()).control.activeVersionId,pending);
  }
  await login();await page.goto(equipment);await selectSource();
  await clickPost(page.locator('#routine-begin'),eqPath);
  await page.goto(main);
  const today=(await f.state()).today;
  const piece=page.locator('[data-id="source"]');
  const cardRef=piece.locator('xpath=ancestor::article[1]').locator('a[data-cal-ref]');
  await piece.check();await cardRef.scrollIntoViewIfNeeded();const beforeY=await page.evaluate(()=>window.scrollY);
  const originalSource=await cardRef.getAttribute('href');
  assert.match(originalSource,/^\/api\/routine-equipment\/photo\?id=[a-f0-9]{64}$/);
  const thumbBox=await cardRef.boundingBox();assert(thumbBox.width>=44&&thumbBox.width<=56);
  await cardRef.click();const refDialog=page.locator('[data-photo-dialog][open]');
  await refDialog.locator('img').waitFor();assert.equal(await refDialog.locator('h3').textContent(),language==='vi'?'Ảnh tham khảo thiết bị':'設備參考圖');
  await page.keyboard.press('Escape');assert(await cardRef.evaluate(el=>el===document.activeElement));assert(await piece.isChecked());
  assert(Math.abs(beforeY-await page.evaluate(()=>window.scrollY))<2);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.locator('[data-id="target"]').check();
  const created=await act('[data-create]','newPlan');
  const draftButtons=page.locator('.cal-draft-actions button');
  await draftButtons.last().waitFor();assert.equal(await page.locator('[data-doc] a[data-cal-ref]').count(),2);
  const bounds=await draftButtons.evaluateAll(buttons=>buttons.map(button=>button.getBoundingClientRect().toJSON()));
  assert.equal(bounds.length,3);
  if(width>640)assert(bounds.every(button=>Math.abs(button.top-bounds[0].top)<1));
  else assert(bounds.every((button,i)=>button.width===bounds[0].width&&button.height>=44&&(!i||button.top>=bounds[i-1].bottom)));
  await page.locator('[name=start]').fill('2026-09-01');await page.locator('[name=end]').fill(today);
  await act('[data-act=save]','save');await act('[data-act=submit]','submit');
  await calApprove(created.doc);
  const initial=(await f.state()).docs.find(d=>d.kind==='initial');assert.equal(initial.ids.length,2);
  await page.goto(main+'&calStage=initial');await page.locator('[data-open="'+initial.id+'"]').click();
  const initialPanel=page.locator('[data-doc="'+initial.id+'"]');
  await initialPanel.locator('fieldset[data-row]').first().waitFor();
  assert.equal(await initialPanel.locator('a[data-cal-ref]').count(),2);
  for(const id of initial.ids){
   const row=page.locator('fieldset[data-row="'+id+'"]');
   await row.locator('[name=day]').fill('2026-09-17');await row.locator('[name=outcome]').selectOption('pass');
   await row.locator('[type=file]').setInputFiles({name:'measurement.png',mimeType:'image/png',buffer:photoBytes});
  }
  const firstRow=page.locator('fieldset[data-row]').first(),picker=firstRow.locator('[name=photos]');
  const file=(name,red)=>({name,mimeType:'image/png',buffer:pixel(red)});
  await picker.setInputFiles([file('keep.png',10),file('replace.png',11)]);
  const uploadURL=origin+photoEndpoint;
  await page.route(uploadURL,route=>route.fulfill({status:409,json:{error:'UNRELATED_CONFLICT'}}));
  await page.locator('[data-act=save]').click();
  const note=page.locator('[data-draft-notice]');
  await note.filter({hasText:language==='zh'?'照片上傳未確認':'Chưa xác nhận tải ảnh'}).waitFor();
  await page.unroute(uploadURL);
  await page.route(uploadURL,route=>route.request().postDataBuffer()?.equals(pixel(11))
   ?route.fulfill({status:409,json:{error:'PHOTO_REVOKED'}}):route.continue());
  await page.locator('[data-act=save]').click();
  await note.filter({hasText:'replace.png'}).waitFor();
  assert.match(await note.innerText(),language==='zh'?/取代/:/chọn ảnh khác/);
  assert.equal(await firstRow.locator('[name=day]').inputValue(),'2026-09-17');
  assert.equal(await firstRow.locator('[name=outcome]').inputValue(),'pass');
  await page.unroute(uploadURL);
  await picker.setInputFiles(file('new.png',12));
  assert.deepEqual(await picker.evaluate(el=>Array.from(el.files,f=>f.name)),['keep.png','new.png']);
  await act('[data-act=save]','save');await act('[data-act=submit]','submit');
  await calApprove(initial.id);await login();
  await page.goto(equipment);await selectSource();await page.locator('[data-equipment-view="source"]').click();
  const detail=await page.locator('.routine-view-grid').innerText();assert(detail.includes('2026-09-17')&&detail.includes('2026-10-17'),detail);
  await page.locator('#routine-view-close').click();
  if(language==='zh')await changeAndApprove('Synthetic unrelated note');
  await page.goto(main);await page.locator('[data-piece-record="source"]').click();
  const history=page.locator('[data-piece-dialog][open]');await history.waitFor();assert(await history.locator('a[href*="/api/piece-calibration/photo"]').count()>0);
  assert.equal(await history.locator('[data-step=initial] a[data-cal-ref]').getAttribute('href'),originalSource);
  const link=history.locator('a.cal-evidence').first(),photoBounds=await link.boundingBox();
  assert(photoBounds.width>=44&&photoBounds.height>=44);
  await link.focus();await page.keyboard.press('Enter');
  const viewer=page.locator('[data-photo-dialog][open]');
  await viewer.locator('img').waitFor();
  assert.equal(await viewer.locator('img').evaluate(img=>img.naturalWidth),1);
  await page.keyboard.press('Escape');
  assert(await link.evaluate(el=>el===document.activeElement));
  const stale=await context.newPage();
  await stale.goto(main);await stale.locator('[data-piece-record="source"]').click();
  const staleLink=stale.locator('a.cal-evidence').first();
  await staleLink.click();await stale.locator('[data-photo-dialog][open] img').waitFor();
  await stale.locator('[data-close-photo]').click();
  const resetButton=history.locator('[data-reset-plan]');await resetButton.click();
  const box=page.locator('[data-reset-dialog]');await box.locator('[data-reset-confirm]').waitFor();
  assert.equal(await box.locator('h4 + ul li').count(),2);
  if(language==='zh'){
   // Browser protocol only: the candidate workerd suite separately supplies real
   // 202s and immutable files. Final publication still uses this authenticated API.
   const id='d'.repeat(64),url=origin+endpoint;
   const release=Promise.withResolvers();let requests=0;
   await page.route(url,async route=>{
    if(route.request().method()!=='POST'||route.request().postDataJSON().action!=='reset')return route.continue();
    requests++;
    if(requests===2)await release.promise;
    return route.fulfill({status:202,json:{preparing:true,progress:{prepared:requests,total:3,done:false}}});
   });
   const before=JSON.stringify(await f.state());
   const reply=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===url&&requests===2&&r.status()===202);
   await box.locator('[data-reset-confirm]').click();
   try{
    await box.locator('[data-reset-feedback]').filter({hasText:'1 / 3'}).waitFor();
    await box.locator('[data-reset-close]').click();assert(!await box.isVisible());
   }finally{release.resolve();}
   await reply;await page.unroute(url);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   assert.equal(JSON.stringify(await f.state()),before);assert.equal(requests,2);
   await resetButton.click();await box.locator('[data-reset-confirm]').waitFor();
   let sent=0;
   await page.route(url,async route=>{
    if(route.request().method()!=='POST'||route.request().postDataJSON().action!=='reset')return route.continue();
    const cmd=route.request().postDataJSON();sent++;
    if(sent<=2){assert.equal(cmd.preparedJob,undefined);return route.fulfill({status:202,json:{preparing:true,progress:{prepared:sent,total:2,done:sent===2,...(sent===2?{id}:{})}}});}
    assert.equal(cmd.preparedJob,id);return route.continue();
   });
   const confirmed=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===endpoint&&r.request().postDataJSON()?.preparedJob===id);
   await box.locator('[data-reset-confirm]').click();assert.equal((await confirmed).status(),200);
   await box.waitFor({state:'hidden'});await page.unroute(url);assert.equal(sent,3);
  }else await act('[data-reset-confirm]','reset');
  assert.equal((await f.state()).docs.length,0);
  await staleLink.click();
  const unavailable=stale.locator('[data-photo-dialog][open] [role=status]');
  await unavailable.filter({hasText:language==='zh'?'目前無法開啟':'Hiện không thể mở'}).waitFor();
  await stale.close();
  if(language==='zh')await changeAndApprove('Synthetic manual dates',{calibratedAt:'2026-10-01',expiresAt:'2027-10-01'});
  else{
    await page.goto(main);assert.match(await page.locator('[data-reset]').innerText(),/Đặt lại toàn bộ/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator('[data-id="source"]').check();await act('[data-create]','newPlan');
    await page.locator('[name=start]').waitFor();
    await act('[data-reset]','resetPreview');await box.locator('[data-reset-confirm]').waitFor();
    await act('[data-reset-confirm]','reset');assert.equal((await f.state()).docs.length,0);
  }
  t.diagnostic('Authorized platform login, shared plan and photo report, approval, master detail and shared reset via Chromium '+language+' '+width);
 }finally{await browser?.close();await f.close();}
});

test('existing routine approval tab opens calibration while ordinary FQC is disabled',async()=>{
 const f=await setup('1','0',{transfer:false});let browser;
 try{
  const doc=(await f.send('operator',{action:'newPlan',ids:['source']})).doc;
  const date=(await f.state()).today;
  await f.send('operator',{action:'save',doc,start:date,end:date});await f.send('operator',{action:'submit',doc});
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
  const page=await browser.newPage({serviceWorkers:'block'}),origin=f.url.origin;
  await page.context().route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.context().addCookies([{name:'process_demo',value:f.cookie('frank'),url:origin}]);
  await page.goto(origin+'/process/index.html?system=quality&view=approval');
  await page.waitForFunction(()=>Number(document.querySelector('#approval-tab-routine .approval-tab-count')?.textContent)===1);
  await page.locator('#approval-tab-routine').click();
  const entry=page.locator('[data-review-module="3"]:visible');await entry.waitFor();assert.equal(await entry.count(),1);
  await entry.click();await page.locator('[data-open="'+doc+'"]').click();
  await page.locator('[data-act="approve"]').waitFor({state:'visible'});
  assert.equal((await f.state()).docs.find(d=>d.id===doc).status,'pending');
 }finally{await browser?.close();await f.close();}
});

test('equipment editor locks both date inputs for an active plan or retired piece even after feature shutdown',async()=>{
 const f=await setup('1','1',{transfer:false,restartable:true});
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
  const plan=(await f.send('operator',{action:'newPlan',ids:['source']})).doc;
  const today=(await f.state()).today;
  const post=(action,doc,fields={})=>f.send('operator',{action,doc,...fields});
  const approve=async doc=>{await post('submit',doc);await f.send('reviewer',{action:'approve',doc});};
  async function verifyEditor(){
   const origin=f.url.origin,context=await browser.newContext({serviceWorkers:'block'});
   try{
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await context.addCookies([{name:'process_demo',value:f.cookie('frank'),url:origin}]);
    const page=await context.newPage();page.setDefaultTimeout(8000);
    await page.goto(origin+'/process/?system=quality&view=data&dataTab=quality-routine-equipment');
    await page.locator('#routine-search').fill('SYN-X-0');
    await page.locator('[data-equipment-edit="source"]').click();
    for(const field of ['calibratedAt','expiresAt']){
     const input=page.locator('#routine-editor [data-field="'+field+'"]');
     await input.waitFor({state:'visible'});assert(await input.isDisabled());
    }
   }finally{await context.close();}
  }
  const begin=await f.request('/api/routine-equipment/workflow?caseMetadata=1','frank','POST',{action:'begin'},{'X-Process-Expected-Actor':'frank'});
  assert.equal(begin.status,200);
  async function verifyEnabledAndOff(){
   await verifyEditor();
   await f.restart({PIECE_CALIBRATION_ENABLED:'0',PIECE_CALIBRATION_RESET_ENABLED:'0'});
   await verifyEditor();await f.restart();
  }
  await verifyEnabledAndOff();
  await post('save',plan,{start:today,end:today});await approve(plan);
  const idOf=async kind=>(await f.state()).docs.find(doc=>doc.kind===kind).id;
  const upload=await f.request(photoEndpoint,'operator','PUT',photoBytes,{'content-type':'image/png'});assert.equal(upload.status,200);
  const report=await idOf('initial');
  await post('save',report,{rows:[{id:'source',date:today,outcome:'fail',photos:[(await upload.json()).id]}]});await approve(report);
  await post('branch',await idOf('failure'),{kind:'scrapRequest'});
  const scrap=await idOf('scrapRequest');await post('save',scrap,{reason:'Synthetic retirement'});await approve(scrap);
  await verifyEnabledAndOff();
 }finally{await browser?.close();await f.close();}
});

for(const [scope,language,width] of [['round','zh',1280],['all','vi',390]]){
 test('legacy annual external piece completes a report and '+scope+' Reset from the calibration page',async t=>{
  const legacy=' 每年一次 / Hằng năm ';
  const f=await setup('1','1',{transfer:false,externalTarget:true,legacyMethods:true,legacyAnnualTarget:true});
  let browser;
  try{
   const master=async()=>(await f.json('/api/routine-equipment?caseMetadata=1','frank')).control;
   const baseline=await master();
   assert.equal(baseline.versions.find(v=>v.id===baseline.activeVersionId).equipment.find(r=>r.id==='target').calibrationCycle,legacy);
   const target=async()=>(await f.state()).items.find(r=>r.id==='target');
   const original=await target();assert.equal(original.method,'external');assert(original.selectable);
   const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE');
   const ledger=async()=>{
    const row=await f.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
    const {values}=await f.load('lib/state-records.ts').decodeRecordValues(bucket,JSON.parse(row.values));
    return JSON.parse(values.pieceCalibrationLedger);
   };
   browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   const origin=f.url.origin,url=origin+'/process/index.html?system=quality&view=quality-inspections&rfModule=calibration';
   await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   await page.addInitScript(lang=>localStorage.setItem('processUILanguage',lang),language);
   const login=await page.request.post(origin+'/api/platform-login',{headers:{origin},data:{id:'frank',password:f.password}});
   assert.equal(login.status(),200);
   async function action(selector,name){
    const [res]=await Promise.all([page.waitForResponse(res=>res.request().method()==='POST'&&new URL(res.url()).pathname==='/api/piece-calibration'&&res.request().postDataJSON().action===name),page.locator(selector).click()]);
    assert.equal(res.status(),200);return res.json();
   }
   const equipment=origin+'/process/index.html?system=quality&view=data&dataTab=quality-routine-equipment';
   const review=origin+'/process/index.html?system=quality&view=approval&approvalTab=routine&rfModule=calibration';
   const before={calibratedAt:'2025-08-12',expiresAt:'2026-08-12'};
   const after={calibratedAt:'2026-09-17',expiresAt:'2027-09-17'};
   async function verifyDates(stage,expected){
    await page.goto(url);
    const detail=page.locator('[data-expand="target"]');await detail.locator('summary').click();
    const field=async(root,label,sibling)=>{
     const value=root.getByText(label,{exact:true}).locator(sibling);await value.waitFor({state:'visible'});return value.innerText();
    };
    const zh=language==='zh';
    const calibration={
     calibratedAt:await field(detail,zh?'最近校準日':'Lần hiệu chuẩn gần nhất','+ dd'),
     expiresAt:await field(detail,zh?'有效期限':'Ngày hết hạn','+ dd')
    };
    assert.deepEqual(calibration,expected,stage+' calibration detail');
    await page.goto(equipment);await page.locator('#routine-search').fill('SYN-X-1');
    await page.locator('[data-equipment-view="target"]').click();
    const grid=page.locator('.routine-view-grid');
    const equipmentDates={
     calibratedAt:await field(grid,zh?'最近校正日期':'Ngày hiệu chuẩn','+ span'),
     expiresAt:await field(grid,zh?'校正有效期限':'Hạn hiệu chuẩn','+ span')
    };
    assert.deepEqual(equipmentDates,expected,stage+' equipment detail');
    assert.deepEqual((await target()).dates,expected,stage+' calibration API');
    const effective=(await f.json('/api/routine-equipment?catalog=effective','frank')).control.versions[0];
    const {calibratedAt,expiresAt}=effective.equipment.find(r=>r.id==='target');
    assert.deepEqual({calibratedAt,expiresAt},expected,stage+' approved catalog API');
    t.diagnostic(stage+' '+scope+' '+language+' calibration and equipment details / APIs: '+calibratedAt+' / '+expiresAt);
   }
   await verifyDates('baseline',before);
   await page.goto(url);await page.locator('[data-id="target"]').check();
   const {doc}=await action('[data-create]','newPlan');
   const promote=async doc=>{await f.send('operator',{action:'submit',doc});await f.send('reviewer',{action:'approve',doc});};
   const date='2026-09-17';
   await f.send('operator',{action:'save',doc,start:date,end:date});await promote(doc);
   assert.equal((await ledger()).plans.at(-1).pieces[0].cycle,'yearly');
   const report=(await f.state()).docs.find(d=>d.kind==='initial').id;
   const photo=await f.request(photoEndpoint,'operator','PUT',photoBytes,{'content-type':'image/png'});assert.equal(photo.status,200);
   await f.send('operator',{action:'save',doc:report,rows:[{id:'target',outcome:'pass',date,photos:[(await photo.json()).id]}]});
   await f.send('operator',{action:'submit',doc:report});
   assert.equal((await f.state()).docs.find(d=>d.id===report).status,'pending');
   await verifyDates('report pending',before);
   await page.goto(review);await page.locator('[data-open="'+report+'"]').click();
   await page.locator('[data-act="approve"]').click();await action('[data-confirm-approve]','approve');
   await verifyDates('report approved',after);
   const judged=await target();
   assert(judged.locked);assert.deepEqual(judged.dates,{calibratedAt:date,expiresAt:'2027-09-17'});
   assert.deepEqual((await master()).versions,baseline.versions);
   await page.goto(url);
   if(scope==='round')await page.locator('[data-piece-record="target"]').click();
   const preview=await action(scope==='round'?'[data-reset-plan]':'[data-reset]','resetPreview');
   const piece=preview.pieces.find(p=>p.id==='target');
   assert.equal(preview.scope,scope);assert.deepEqual(piece.restore,original.dates);
   assert.equal(piece.status,original.status);assert.equal(piece.locked,false);
   await action('[data-reset-confirm]','reset');
   const live=await target();
   assert.deepEqual(live.dates,piece.restore);assert.equal(live.status,piece.status);assert.equal(live.locked,piece.locked);
   assert(live.selectable);assert.deepEqual(await master(),baseline);
   const audit=(await ledger()).audit.at(-1);
   assert.equal(audit.scope,scope);assert.match(audit.checkpoint,/^[a-f0-9]{64}$/);
   assert(await bucket.head('piece-calibration/recovery/v1/'+audit.checkpoint+'.json'));
  }finally{await browser?.close();await f.close();}
 });
}
