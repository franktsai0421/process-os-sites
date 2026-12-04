import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const executable=process.env.CHROMIUM_PATH||chromium.executablePath();
const opts={skip:!existsSync(executable)&&'Set CHROMIUM_PATH to an installed Chromium executable'};
const origin='https://mold-test-ui.invalid',actor='synthetic-operator',today='2026-12-01',photo='a'.repeat(64);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+vrLoAAAAASUVORK5CYII=','base64');
const read=name=>readFileSync(new URL('../public/process/'+name,import.meta.url),'utf8');
const defaultPermissions=['routine.view','tooling.view','approval.view','equipment.view','iqc.view'];
const scripts=['piece-calibration.js','mold-inspection.js','routine-iqc.js'];
const styles=['routine-fqc.css','routine-iqc.css','piece-calibration.css','mold-inspection.css'];
const piece=(id,master,expiresAt,status='available')=>{
 const assetCode='SYN-'+master;return {id,toolId:'master-'+master,assetCode,group:assetCode,mark:assetCode+'-'+id,name:'合成模具',nameVi:'Khuôn mẫu',method:'internal',category:'合成種類',categoryVi:'Loại mẫu',cycle:'monthly',quantity:1,unit:'pcs',inboundDate:'2026-10-01',dates:{calibratedAt:'2026-11-05',expiresAt},custodyUnit:'Kho Thử Nghiệm',historyFilters:[],status,due:!!expiresAt&&expiresAt<=today,selectable:!!expiresAt&&status==='available',missing:expiresAt?[]:['expiry']};
};
const doc=(id,plan,kind,ids,status='draft',extra={})=>({id,plan,kind,ids,status,flow:2,rows:[],...extra});
const planStart={start:'2026-11-01',end:'2026-11-25'};
const items=[piece('A1','100','2026-12-01'),piece('A2','100','2026-12-15'),piece('A3','100','','missing'),piece('B1','200','2026-11-29','failed')];
const shelf=[doc('old','old','plan',['A1','B1'],'approved',planStart),doc('old-r','old','initial',['A1','B1'],'approved',{rows:[{id:'A1',date:'2026-11-21',outcome:'pass',photos:[photo]},{id:'B1',date:'2026-11-22',outcome:'fail',photos:[]}]}),doc('recent','recent','plan',['B1'],'approved',planStart),doc('legacy','recent','retestRequest',['B1'],'draft',{scheduled:'2026-12-02T13:07',scheduledEnd:'2026-12-02T18:08'}),doc('fail','recent','failure',['B1'])];
async function setup(browser,{lang='zh-TW',width=1280,extraItems=[]}={}){
 const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block'});
 let lostApproval=false,denyNextQueue=false,revision=7,docs=structuredClone(shelf),catalog=structuredClone([...items,...extraItems]),denyPiece=false,skew=false;
 const calls=[],writes=[],errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),q=u.searchParams;
  assert.equal(u.origin,origin);
  if(u.pathname==='/process/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+lang+'"><meta name="viewport" content="width=device-width,initial-scale=1"><button id="approval-tab-routine"><span class="approval-tab-count">2</span></button><button class="language-switch">Language</button><main></main></html>'});
  if(u.pathname==='/favicon.ico')return route.fulfill({status:204});
  if(u.pathname==='/api/piece-calibration')return route.fulfill({json:{identityId:actor,revision,today,actions:[],items:[],archive:[],docs:[],pendingCount:1}});
  if(u.pathname==='/api/routine-iqc')return route.fulfill({status:503,json:{error:'FIXTURE_IQC'}});
  calls.push(u.pathname+u.search);
  if(u.pathname==='/api/mold-inspection/photo'){
   if(req.method()==='GET')return route.fulfill({contentType:'image/png',body:png});
   assert.equal(req.method(),'PUT');writes.push({action:'photo'});
   return route.fulfill({json:{id:photo}});
  }
  assert.equal(u.pathname,'/api/mold-inspection');
  const pendingCount=docs.filter(x=>x.status==='pending').length;
  if(q.has('pending-count'))return route.fulfill({json:{identityId:actor,revision,pendingCount}});
  if(req.method()==='POST'){
   const op=req.postDataJSON(),target=docs.find(d=>d.id===op.doc);writes.push(op);assert.equal(op.revision,revision);
   switch(op.action){
    case 'newPlan':docs.push(doc('new','new','plan',op.ids));catalog=catalog.map(p=>op.ids.includes(p.id)?{...p,selectable:false}:p);return route.fulfill({json:{revision:++revision,doc:'new'}});
    case 'save':
     for(const key of ['start','end','scheduled','scheduledEnd','rows','reason'])if(Object.hasOwn(op,key))target[key]=op[key];
     if(target.scheduled&&!target.scheduledEnd)target.scheduledEnd=target.scheduled;
     target.saved=true;break;
    case 'submit': target.status='pending';break;
    case 'approve':
     assert.equal(op.selfConfirmed,true);target.status='approved';
     if(target.kind==='plan')docs.push(doc('new-report',target.plan,'initial',target.ids));
     break;
    case 'return':target.status='draft';break;
    case 'resetPreview':
     return route.fulfill({json:{revision,scope:op.planId?'round':'all',planId:op.planId,token:'synthetic',counts:{plans:1,documents:1,submitted:0,pending:0,approved:1,reports:1,photos:0},pieces:[{id:'B1',assetCode:'SYN-200',mark:'SYN-200-B1',restore:{calibratedAt:'2026-11-05',expiresAt:'2026-11-29'},status:'available'}]}});
    case 'reset':
     assert.equal(op.token,'synthetic');
     docs=op.planId?docs.filter(d=>d.plan!==op.planId):[];
     return route.fulfill({json:{revision:++revision,resetAppliedAtRevision:revision}});
    default:assert.fail(op.action);
   }
   ++revision;
   if(op.action==='approve'&&lostApproval)return route.abort('connectionreset');
   return route.fulfill({json:{revision,doc:op.doc}});
  }
  const review=q.get('view')==='review';
  if(review&&!q.has('document')&&denyNextQueue)return route.fulfill({status:403,json:{error:'FORBIDDEN'}});
  const base={today,identityId:actor,revision:revision+Number(skew&&q.has('document')),items:catalog,archive:[],pendingCount,photoUploadAllowed:!review,actions:review?['approve','return']:['newPlan','save','submit','withdraw','discard','branch','reset']};
  const compact=d=>{const {rows,...rest}=d;return {...rest,photoCount:rows.flatMap(row=>row.photos).length};};
  if(q.has('focus')){
   assert.equal(review,false);
   const selected=docs.find(d=>d.id===q.get('focus'));assert.ok(selected);
   const parents=docs.filter(d=>d.kind==='plan'&&d.plan===selected.plan&&d.id!==selected.id).map(compact);
   return route.fulfill({json:{...base,docs:docs.filter(d=>['draft','pending'].includes(d.status)).map(compact),focus:{document:selected,docs:parents}}});
  }
  if(q.has('document')){
   const selected=docs.find(d=>d.id===q.get('document'));assert.ok(selected);
   if(review&&selected.status!=='pending')return route.fulfill({status:404,json:{error:'DOCUMENT'}});
   return route.fulfill({json:{...base,document:selected,items:catalog.filter(p=>selected.ids.includes(p.id)),docs:[...docs.filter(d=>d.kind==='plan'&&d.plan===selected.plan&&d.id!==selected.id).map(compact),selected]}});
  }
  if(q.has('piece')){
   if(denyPiece)return route.fulfill({status:403,json:{error:'FORBIDDEN'}});
   const id=q.get('piece'),p=catalog.find(r=>r.id===id);assert.ok(p);
   return route.fulfill({json:{...base,piece:p,items:[p],latestPlanByPiece:{A1:'old',B1:'recent'},docs:docs.filter(d=>d.ids.includes(id)).map(d=>({...d,rows:d.rows.filter(r=>r.id===id)}))}});
  }
  return route.fulfill({json:{...base,docs:docs.filter(d=>review?d.status==='pending':d.kind==='plan'||d.status==='draft'||d.status==='pending').map(compact)}});
 });
 async function open({review=false,feature=true,mold=true,stage='',permissions=defaultPermissions}={}){
  const q=new URLSearchParams({system:'quality',view:review?'approval':'quality-inspections'});
  if(review)q.set('approvalTab','routine');
  if(mold)q.set('rfModule','mold');if(stage)q.set('moldStage',stage);
  await page.goto(origin+'/process/?'+q);
  await page.evaluate(({feature,permissions,actor})=>{
   const menu=(attr)=>['FQC','IQC','Old mold empty route','Calibration'].map((name,i)=>'<button '+attr+'="'+i+'">'+name+'</button>').join('');
   window.ProcessSync={features:{moldInspection:feature,pieceCalibration:true},identity:{id:actor},identityGeneration:()=>1};
   window.hasPermission=key=>permissions.includes(key);
   window.RoutineFQCUI={html:()=>'<section id="routine-fqc-root">'+menu('data-module')+'</section>',reviewHTML:()=>'<section id="review-routine-fqc">'+menu('data-review-module')+'</section>',mount(){},bindReview(){},pendingCount:()=>2,approvalPendingAvailability:async()=>({iqc:false,fqc:false}),refreshPending(){},navigation:{reset(){},error:()=>null,canLeave:()=>true}};
   document.querySelector('.language-switch').onclick=()=>{document.documentElement.lang=document.documentElement.lang==='vi'?'zh-TW':'vi';window.dispatchEvent(new Event('process-language-change'));};
  },{feature,permissions,actor});
  for(const name of styles)await page.addStyleTag({content:read(name)});
  for(const name of scripts)await page.addScriptTag({content:read(name)});
  await page.evaluate(async review=>{
   const host=document.querySelector('main'),app=window.RoutineFQCUI;
   host.innerHTML=review?app.reviewHTML():app.html();await (review?app.bindReview(host):app.mount(host));
  },review);
 }
 return {page,open,calls,writes,errors,seedPending:()=>docs.push(doc('to-review','to-review','plan',['A1'],'pending',planStart)),loseAck:()=>{lostApproval=true;},denyQueue:()=>{denyNextQueue=true;},deny:()=>{denyPiece=true;},skew:value=>{skew=value;}};
}
for(const lang of ['zh-TW','vi'])for(const width of [320,390,1280]){
 test('mold routine uses existing module tab; grouped items, dates, typing, language and layout '+lang+' '+width,opts,async()=>{
  const browser=await chromium.launch({executablePath:executable});
  try{
   const {page,open,writes,errors}=await setup(browser,{lang,width});await open({mold:false});
   await page.locator('[data-module="2"]').click();
   const app=page.locator('.mold-inspection');
   await app.locator('.mold-master').first().waitFor();
   assert.equal(await app.locator('h2').textContent(),lang==='vi'?'Kiểm tra khuôn':'模具檢查');
   assert.equal(await app.locator('.mold-flow button[data-stage]').count(),3);
   assert.equal(await app.locator('[data-mold-stages] button').count(),1);
   assert.equal(await app.locator('[data-outcomes] button').count(),0);
   assert.equal(await app.locator('.mold-master').count(),2);
   await app.locator('.mold-master>summary').first().click();
   const cards=app.locator('.mold-piece');
   // Expanding a master lazily mounts its pieces on the browser's queued toggle.
   await cards.nth(2).waitFor({state:'visible'});
   assert.equal(await cards.count(),3);
   assert.equal(await cards.locator('[data-id]').count(),2);
   assert.match(await cards.nth(1).textContent(),/SYN-100-A2.*2026-11-05.*2026-12-15/s);
   await cards.nth(1).locator('[data-expand]>summary').click();
   assert.match(await cards.nth(1).locator('[data-expand]').textContent(),/保管單位Kho Thử Nghiệm|Đơn vị giữKho Thử Nghiệm/);
   const filter=app.locator('[data-filters]');
   if(!await filter.evaluate(e=>e.open))await filter.locator('summary').click();
   const search=filter.locator('[name=search]');
   await search.focus();await page.keyboard.press('s');await page.keyboard.press('y');
   assert.equal(await search.inputValue(),'sy');assert.equal(await search.evaluate(e=>e===document.activeElement&&e.selectionStart===2),true);
   await search.fill('SYN-100-A2');assert.equal(await cards.count(),1);
   await filter.locator('[name=scope]').selectOption('due');assert.equal(await cards.count(),0);
   await filter.locator('[name=scope]').selectOption('all');assert.equal(await cards.count(),1);
   const category=filter.locator('[name=category]');
   await category.selectOption({index:1});const value=await category.inputValue(),label=await category.locator('option:checked').textContent();
   await page.locator('.language-switch').click();
   assert.equal(await category.inputValue(),value);assert.notEqual(await category.locator('option:checked').textContent(),label);
   await app.locator('[data-stage=plan]').click();assert.equal(new URL(page.url()).searchParams.get('moldStage'),'plan');
   await app.locator('[data-stage=items]').click();
   await app.locator('[data-ri-action="module:3"]').click();
   await page.locator('[data-ri-calibration] h2').waitFor();
   assert.equal(await page.locator('[data-ri-mold]').isVisible(),false);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 });
}
test('scoped native browser controls create, save, submit, explicitly review and confirm photos after saved readback',opts,async()=>{
 const browser=await chromium.launch({executablePath:executable});
 try{
  const {page,open,calls,writes,errors}=await setup(browser);await open();
  const app=page.locator('.mold-inspection');
  await app.locator('.mold-master>summary').first().click();await app.locator('[data-id=A2]').check();
  await app.locator('[data-create]').click();await app.locator('[data-doc=new]').waitFor();
  assert.deepEqual(writes[0],{action:'newPlan',ids:['A2'],revision:7});
  await app.locator('[data-doc] [name=start]').fill('2026-12-02');await app.locator('[data-doc] [name=end]').fill('2026-12-08');
  assert.equal(await app.locator('[data-doc] input[type=file]').count(),0);
  await app.locator('[data-act=save]').click();await app.locator('[data-act=submit]:enabled').waitFor();
  await app.locator('[data-act=submit]').click();await app.locator('[data-doc=new] h3').getByText(/待核准/).waitFor();
  // Three ordinary mutations each require exactly one authorized verification GET, not list + detail.
  assert.equal(calls.filter(u=>u==='/api/mold-inspection?view=list&focus=new').length,3);
  assert.equal(calls.filter(u=>u==='/api/mold-inspection?view=list&document=new').length,0);
  await open({review:true});await app.locator('[data-open=new]').click();await app.locator('[data-act=approve]').click();
  assert.equal(writes.some(op=>op.action==='approve'),false);
  await app.locator('[data-confirm-approve]').click();
  await app.locator('[data-review-feedback]').getByText(/已核准，待審清單已更新/).waitFor();
  assert.equal(await app.locator('[data-open=new]').count(),0);assert.ok(calls.includes('/api/mold-inspection?view=review&document=new'));
  await open({stage:'initial'});await app.locator('[data-open=new-report]').click();
  await app.locator('[name=day]').fill(today);await app.locator('[name=outcome]').selectOption('pass');
  await app.locator('[data-act=save]').click();await app.locator('[data-draft-notice]').getByText(/已儲存/).waitFor();
  assert.equal(await app.locator('[data-act=submit]').isDisabled(),true);
  await app.locator('[name=photos]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
  await app.locator('[data-act=save]').click();await app.locator('[data-doc] a.rf-photo').waitFor();
  await app.locator('[data-doc] a.rf-photo').click();await app.locator('[data-photo-dialog] img').waitFor();
  await app.locator('[data-close-photo]').click();
  await app.locator('[data-act=submit]').click();await app.locator('[data-doc=new-report] h3').getByText(/待核准/).waitFor();
  assert.deepEqual(writes.find(x=>x.rows?.some(r=>r.photos.length)).rows,[{id:'A2',date:today,outcome:'pass',photos:[photo]}]);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
test('feature and review gate, date-only old draft, scoped denial, and round vs all reset',opts,async()=>{
 const browser=await chromium.launch({executablePath:executable});
 try{
  const {page,open,deny,skew,calls,writes,errors}=await setup(browser,{lang:'vi',width:390});
  await open({feature:false});assert.equal(await page.locator('.mold-inspection').count(),0);assert.deepEqual(calls,[]);
  await open({review:true,permissions:defaultPermissions.filter(key=>key!=='approval.view')});assert.equal(await page.locator('.mold-inspection').count(),0);assert.deepEqual(calls,[]);
  await open({stage:'failure'});const app=page.locator('.mold-inspection');
  await app.locator('[data-open=legacy]').click();await app.locator('[data-doc=legacy] [name=scheduled]').waitFor();
  assert.deepEqual(await app.locator('[name=scheduled],[name=scheduledEnd]').evaluateAll(es=>es.map(e=>[e.type,e.value])),[['date','2026-12-02'],['date','2026-12-02']]);
  assert.equal(await app.locator('[data-doc] input[type=file]').count(),0);
  await app.locator('[name=scheduled]').fill('2026-12-06');await app.locator('[name=scheduledEnd]').fill('2026-12-05');
  await app.locator('[data-act=save]').click();assert.deepEqual(writes,[]);
  await app.locator('[name=scheduledEnd]').fill('');await app.locator('[data-act=save]').click();await app.locator('[data-act=submit]:enabled').waitFor();
  assert.deepEqual([writes[0].scheduled,writes[0].scheduledEnd],['2026-12-06','']);
  await app.locator('[data-back]').click();skew(true);await app.locator('[data-open=legacy]').click();
  await app.locator('[data-mold-recovery]').waitFor();assert.equal(await app.locator('[data-act=save]').count(),0);assert.equal(writes.length,1);
  skew(false);await app.locator('[data-mold-recovery]').click();
  await app.locator('[data-stage=items]').click();await app.locator('.mold-master>summary').first().click();
  await app.locator('[data-piece-record=A1]').click();await app.locator('[data-round-block]').waitFor();
  assert.ok(calls.includes('/api/mold-inspection?view=list&piece=A1'));assert.equal(await app.locator('[data-reset-plan]:disabled').count(),1);
  assert.equal(await app.locator('.mold-piece [data-reset-piece]').count(),0);
  await app.locator('[data-close-record]').click();await app.locator('.mold-master>summary').nth(1).click();
  await app.locator('[data-piece-record=B1]').click();await app.locator('[data-reset-plan=recent]').click();
  await app.locator('[data-reset-dialog][open]').waitFor();assert.equal(writes.at(-1).planId,'recent');
  await app.locator('[data-reset-confirm]').click();await app.locator('[data-reset-dialog][open]').waitFor({state:'hidden'});assert.equal(writes.at(-1).confirm,'RESET round');
  await app.locator('[data-reset]').click();await app.locator('[data-reset-dialog][open]').waitFor();assert.equal(writes.at(-1).id,null);
  await app.locator('[data-reset-close]').click();
  deny();await app.locator('[data-piece-record=A1]').click();await app.getByText(/không thể đọc kiểm tra khuôn/).waitFor();
  assert.equal(await app.locator('.mold-master').count(),0);assert.equal(await app.locator('[data-reset]').isVisible(),false);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

for(const kind of ['approve','return','lostAck','forbidden']){
 test('pending-only review correctly reconciles '+kind,opts,async()=>{
  const browser=await chromium.launch({executablePath:executable});
  try{
   const {page,open,calls,writes,errors,seedPending,loseAck,denyQueue}=await setup(browser);
   seedPending();await open({review:true});
   const app=page.locator('.mold-inspection');
   await app.locator('[data-open=to-review]').click();
   // Opening the document has its own required GET. Count any extra detail
   // reads from the point at which the reviewer can actually issue a decision.
   await app.locator('[data-act=approve]').waitFor();
   assert.equal(calls.filter(c=>c.includes('document=to-review')).length,1);
   const baseline=calls.length;
   if(kind==='return'){
    page.once('dialog',d=>d.accept('fixture return'));
    await app.locator('[data-act=return]').click();
    await app.getByText(/已退回，待審清單已更新/).first().waitFor();
   }else{
    await app.locator('[data-act=approve]').click();
    if(kind==='lostAck')loseAck();
    if(kind==='forbidden')denyQueue();
    await app.locator('[data-confirm-approve]').click();
    if(kind==='lostAck'){
     await app.locator('[data-review-feedback]').getByText(/核准結果待確認/).waitFor();
     await app.locator('[data-review-feedback] [data-reread]').click();
     await app.locator('[data-review-feedback]').getByText(/未收到核准回覆/).waitFor();
     assert.doesNotMatch(await app.locator('[data-review-feedback]').innerText(),/已核准/);
    }else if(kind==='forbidden'){
     await app.getByText(/目前帳號無法讀取模具檢查/).first().waitFor();
    }else await app.locator('[data-review-feedback]').getByText(/已核准，待審清單已更新/).waitFor();
   }
   assert.equal(await app.locator('[data-open=to-review]').count(),0);
   assert.equal(writes.length,1);
   assert.equal(calls.slice(baseline).filter(c=>c.includes('document=to-review')).length,0);
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 });
}

for(const [lang,width] of [['zh-TW',1280],['vi',320]]){
 test('hidden mold selection is explained and safely restored across groups '+lang+' '+width,opts,async()=>{
  const browser=await chromium.launch({executablePath:executable});
  try{
   const extraItems=['B2','B3','B4'].map(id=>piece(id,'200','2026-12-15'));
   const {page,open,writes,errors}=await setup(browser,{lang,width,extraItems});await open();
   const app=page.locator('.mold-inspection'),filter=app.locator('[data-filters]'),search=filter.locator('[name=search]');
   const hint=app.locator('[data-mold-selection-hint]'),create=app.locator('[data-create]'),clear=filter.locator('[type=reset]');
   const guidance=count=>lang==='vi'?new RegExp('ẩn '+count+' khuôn đã chọn.*Xóa tất cả bộ lọc.*vẫn được giữ'):new RegExp('藏了 '+count+' 件已選模具.*清除所有篩選.*會保留');
   const group=app.locator('.mold-master');
   if(!await filter.evaluate(e=>e.open))await filter.locator('summary').click();
   await search.fill('SYN-100');await group.locator('summary').first().click();await group.locator('[data-id=A1]').check();
   assert.equal(await create.isEnabled(),true);assert.equal(await hint.isVisible(),false);
   await search.fill('SYN-200');
   assert.equal(await search.evaluate(e=>e===document.activeElement),true);
   assert.equal(await create.isDisabled(),true);assert.match(await hint.innerText(),guidance(1));
   await group.locator('summary').first().click();
   for(const id of ['B2','B3','B4'])await group.locator('[data-id='+id+']').check();
   assert.equal(await app.locator('[data-selected-list] article').count(),4);
   assert.equal(await create.isDisabled(),true);assert.equal(await create.getAttribute('aria-describedby'),await hint.getAttribute('id'));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await search.fill('SYN-100');
   assert.match(await hint.innerText(),guidance(3));
   assert.equal(await clear.count(),1);assert.deepEqual(writes,[]);
   await clear.click();
   assert.equal(await search.inputValue(),'');assert.equal(await hint.isVisible(),false);
   assert.equal(await app.locator('input[data-id]:checked').count(),4);
   assert.equal(await create.isEnabled(),true);
   await create.click();await app.locator('[data-doc=new]').waitFor();
   assert.deepEqual(writes,[{action:'newPlan',ids:['A1','B2','B3','B4'],revision:7}]);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 });
}
