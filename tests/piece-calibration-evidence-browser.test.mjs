import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {setup,endpoint,photoEndpoint,pixel} from './piece-calibration-native-fixture.mjs';

const file=n=>({name:'evidence-'+n+'.png',mimeType:'image/png',buffer:pixel(n)});
const hash=n=>createHash('sha256').update(pixel(n)).digest('hex');

test('initial and retest draft evidence stays visible through list, reopen, removal, replacement and lost save response',async()=>{
 const f=await setup('1','1',{transfer:false});let browser;
 try{
  const {doc:plan}=await f.send('operator',{action:'newPlan',ids:['source','target']});
  const day=(await f.state()).today;
  const approve=async doc=>{await f.send('operator',{action:'submit',doc});await f.send('reviewer',{action:'approve',doc});};
  await f.send('operator',{action:'save',doc:plan,start:day,end:day});await approve(plan);
  const documentId=async kind=>(await f.state()).docs.findLast(d=>d.kind===kind).id;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const origin=f.url.origin,home=origin+'/process/?system=quality&view=quality-inspections&rfModule=calibration&calStage=initial';
  await page.context().addCookies([{name:'process_demo',value:f.cookie('operator'),url:origin}]);
  page.on('dialog',d=>d.accept());page.setDefaultTimeout(10000);
  let gets=0,puts=0,saves=0,lose=false;
  await page.route('**/*',async route=>{
   const r=route.request(),u=new URL(r.url());if(u.origin!==origin)return route.abort();
   if(u.pathname===photoEndpoint){if(r.method()==='GET')gets++;if(r.method()==='PUT')puts++;}
   if(u.pathname===endpoint&&r.method()==='POST'&&r.postDataJSON().action==='save'){
    saves++;if(lose){lose=false;assert.equal((await route.fetch()).status(),200);return route.abort('failed');}
   }
   await route.continue();
  });
  const row=id=>page.locator('[data-row="'+id+'"]');
  const fill=async(id,n,outcome)=>{await row(id).locator('[name=day]').fill(day);await row(id).locator('[name=outcome]').selectOption(outcome);await row(id).locator('[name=photos]').setInputFiles(file(n));};
  const open=id=>page.locator('[data-open="'+id+'"]');
  const saved=async(id,count)=>{
   await page.locator('[data-act=save]').click();
   await page.waitForFunction(({id,count})=>document.querySelector('[data-doc="'+id+'"]')?.querySelectorAll('.cal-saved-photo').length===count&&!document.querySelector('[data-act=submit]')?.disabled,{id,count});
  };
  const matches=async(id,expected)=>{
   await row(id).waitFor();
   assert.deepEqual(await row(id).locator('.cal-saved-photo a').evaluateAll(as=>as.map(a=>new URL(a.href).searchParams.get('id'))),expected.map(hash));
  };
  const report=await documentId('initial');
  await page.goto(home);await open(report).click();await fill('source',1,'fail');await fill('target',2,'pass');
  await saved(report,2);await matches('source',[1]);await matches('target',[2]);
  // An unsaved replacement is local to the open form.
  await row('source').locator('[name=remove-photo]').check();await row('source').locator('[name=photos]').setInputFiles(file(3));
  await page.locator('[data-back]').click();
  assert.match(await open(report).innerText(),/已存照片 · 2|Ảnh đã lưu · 2/);
  const list=await f.json(endpoint+'?view=list&stage=initial');
  assert.equal((await f.request(endpoint+'?view=list&stage=initial','outsider')).status,403);
  const summary=list.docs.find(d=>d.id===report);assert.equal(summary.photoCount,2);assert.equal(summary.rows,undefined);assert(!JSON.stringify(summary).includes(hash(1)));
  await page.reload();await open(report).click();await matches('source',[1]);await matches('target',[2]);assert.equal(await row('source').locator('[name=remove-photo]').isChecked(),false);
  assert.equal(gets,0);assert.equal(puts,2);
  await row('source').locator('.cal-saved-photo a').click();await page.locator('[data-photo-dialog][open] img').waitFor();assert.equal(gets,1);
  await page.locator('[data-close-photo]').click();
  await row('source').locator('[name=remove-photo]').check();assert(await page.locator('[data-act=submit]').isDisabled());
  await page.locator('[data-act=save]').click();assert.equal(saves,1);
  await row('source').locator('[name=photos]').setInputFiles([file(3),file(4)]);await saved(report,3);
  await matches('source',[3,4]);await matches('target',[2]);
  await row('source').locator('[name=remove-photo]').last().check();
  lose=true;await page.locator('[data-act=save]').click();
  await page.locator('.rf-notice').filter({hasText:/重新整理|Tải lại/i}).waitFor();
  await page.locator('[data-act=save]').click();assert.equal(saves,3);
  await page.locator('[data-refresh]').click();
  await page.waitForFunction(()=>document.querySelectorAll('.cal-saved-photo').length===2);
  await matches('source',[3]);await matches('target',[2]);
  assert.equal((await f.request(photoEndpoint+'?id='+hash(1),'operator')).status,404);
  assert.equal((await f.request(photoEndpoint+'?id='+hash(3),'outsider')).status,403);
  await page.locator('[data-act=submit]').click();await page.locator('[data-act=withdraw]').waitFor();
  const review=(await f.json(endpoint+'?view=review&document='+report,'reviewer')).docs.find(d=>d.id===report);
  assert.deepEqual(review.rows.map(r=>r.photos),[[hash(3)],[hash(2)]]);
  await f.send('reviewer',{action:'approve',doc:report});
  await f.send('operator',{action:'branch',doc:await documentId('failure'),kind:'retestRequest'});
  const request=await documentId('retestRequest');await f.send('operator',{action:'save',doc:request,scheduled:day+'T08:00'});await approve(request);
  const retest=await documentId('retest');await page.goto(home);await open(retest).click();await fill('source',5,'pass');await saved(retest,1);
  await page.goto(home);assert.match(await open(retest).innerText(),/已存照片 · 1|Ảnh đã lưu · 1/);
  await open(retest).click();await matches('source',[5]);assert.equal(gets,1);
  await page.locator('[data-act=submit]').click();await page.locator('[data-act=withdraw]').waitFor();await f.send('reviewer',{action:'approve',doc:retest});
  const log=await f.json(endpoint+'?view=list&stage=items&piece=source');
  assert.deepEqual(log.docs.filter(d=>['initial','retest'].includes(d.kind)&&d.status==='approved').map(d=>d.rows[0].photos),[[hash(3)],[hash(5)]]);
 }finally{await browser?.close();await f.close();}
});

test('approved calibration alerts follow each piece into the equipment list, details and active master draft',async()=>{
 const f=await setup('1','1',{transfer:false,sparePiece:true});let browser;
 try{
  // Seed ordinary inactive and overdue equipment before any calibration result exists.
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),codec=f.load('lib/state-records.ts');
  const stored=await f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
  const {values}=await codec.decodeRecordValues(bucket,JSON.parse(stored.values));
  const control=JSON.parse(values.routineEquipmentControl),active=control.versions.find(v=>v.id===control.activeVersionId);
  const spare=active.equipment.find(r=>r.id==='spare');spare.enabled=false;
  active.equipment.find(r=>r.id==='target').expiresAt='2020-01-01';
  const working=control.workflow?.working?.equipment;
  if(working){working.find(r=>r.id==='spare').enabled=false;working.find(r=>r.id==='target').expiresAt='2020-01-01';}
  const encoded=await codec.encodeRecordValues(bucket,{...values,routineEquipmentControl:JSON.stringify(control)});
  assert.equal((await f.db.prepare('UPDATE shared_state SET revision=revision+1,"values"=? WHERE id=1 AND revision=?').bind(encoded,stored.revision).run()).meta.changes,1);
  const origin=f.url.origin,master='/api/routine-equipment?caseMetadata=1',home=origin+'/process/?system=quality&view=data&dataTab=quality-routine-equipment';
  const {doc:plan}=await f.send('operator',{action:'newPlan',ids:['source','target']});
  const day=(await f.state()).today;
  const approve=async doc=>{await f.send('operator',{action:'submit',doc});await f.send('reviewer',{action:'approve',doc});};
  await f.send('operator',{action:'save',doc:plan,start:day,end:day});await approve(plan);
  const idOf=async(kind,id)=>(await f.state()).docs.findLast(d=>d.kind===kind&&d.ids.includes(id)).id;
  const initial=await idOf('initial','source'),img=await f.request(photoEndpoint,'operator','PUT',pixel(17),{'content-type':'image/png'});
  const photo=(await img.json()).id;
  const result=(id,outcome)=>({id,date:day,outcome,photos:[photo]});
  await f.send('operator',{action:'save',doc:initial,rows:[result('source','fail'),result('target','fail')]});
  await f.send('operator',{action:'submit',doc:initial});
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
  async function visit(width,lang){
   const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
   await context.addCookies([{name:'process_demo',value:f.cookie('frank'),url:origin}]);
   await context.addInitScript(language=>localStorage.setItem('processUILanguage',language),lang);
   await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const page=await context.newPage();page.setDefaultTimeout(10000);await page.goto(home);await page.locator('#routine-search').fill('SYN-X');
   return {context,page};
  }
  const card=(p,id)=>p.locator('[data-equipment-select="'+id+'"]');
  const initialFacts=(await f.json(master,'frank')).calibrationFacts;assert.equal(initialFacts.spare.status,'disabled');assert.equal(initialFacts.target.status,'expired');
  const pre=await visit(1280,'zh');await card(pre.page,'source').waitFor();await card(pre.page,'target').waitFor();await card(pre.page,'spare').waitFor();
  assert.equal(await pre.page.locator('.routine-calibration-alert').count(),0);await pre.context.close();
  await f.send('reviewer',{action:'approve',doc:initial});
  const begin=await f.request('/api/routine-equipment/workflow?caseMetadata=1','frank','POST',{action:'begin'},{'X-Process-Expected-Actor':'frank'});assert.equal(begin.status,200);
  await f.send('operator',{action:'branch',doc:await idOf('failure','target'),kind:'scrapRequest'});
  const scrap=await idOf('scrapRequest','target');await f.send('operator',{action:'save',doc:scrap,reason:'Synthetic retirement'});await approve(scrap);
  const facts=(await f.json(master,'frank')).calibrationFacts;assert.equal(facts.source.status,'failed');assert.equal(facts.target.status,'retired');
  assert.equal((await f.request(master,'outsider')).status,403);
  for(const [width,lang] of [[1280,'zh'],[390,'vi']]){
   const {context,page}=await visit(width,lang);
   async function check(label,root,inDialog=false){
    const alert=root.locator('.routine-calibration-alert');await alert.waitFor();
    assert.equal(await alert.innerText(),label);assert.equal(await alert.evaluate(el=>getComputedStyle(el).color),'rgb(144, 24, 33)');
    assert.equal(await alert.locator('input,select,textarea').count(),0);
    if(inDialog){const box=await alert.boundingBox();assert(box.y>=0&&box.y+box.height<=844&&box.x>=0&&box.x+box.width<=width);}
   }
   for(const [id,label] of [['source',lang==='zh'?'不合格':'Không đạt'],['target',lang==='zh'?'已報廢':'Đã thanh lý']]){
    await check(label,card(page,id));
    await page.locator('[data-equipment-view="'+id+'"]').click();await check(label,page.locator('#routine-view-modal-backdrop'),true);await page.locator('#routine-view-close').click();
    await page.locator('[data-equipment-edit="'+id+'"]').click();await check(label,page.locator('#routine-editor'),true);
    assert(await page.locator('#routine-editor [data-field=expiresAt]').isDisabled());await page.locator('#routine-close').click();
   }
   await card(page,'spare').waitFor();assert.equal(await card(page,'spare').locator('.routine-calibration-alert').count(),0);
   await context.close();
  }
  await f.send('operator',{action:'branch',doc:await idOf('failure','source'),kind:'retestRequest'});
  const req=await idOf('retestRequest','source');await f.send('operator',{action:'save',doc:req,scheduled:day+'T08:00'});await approve(req);
  const retry=await idOf('retest','source');await f.send('operator',{action:'save',doc:retry,rows:[result('source','pass')]});await f.send('operator',{action:'submit',doc:retry});
  assert.equal((await f.json(master,'frank')).calibrationFacts.source.status,'failed');await f.send('reviewer',{action:'approve',doc:retry});
  const after=await visit(390,'vi');await card(after.page,'source').waitFor();
  assert.equal(await card(after.page,'source').locator('.routine-calibration-alert').count(),0);
  assert.equal(await card(after.page,'target').locator('.routine-calibration-alert').innerText(),'Đã thanh lý');
  await after.page.locator('[data-equipment-edit="source"]').click();await after.page.locator('#routine-editor').waitFor();assert.equal(await after.page.locator('#routine-editor .routine-calibration-alert').count(),0);
  await after.context.close();
 }finally{await browser?.close();await f.close();}
});
