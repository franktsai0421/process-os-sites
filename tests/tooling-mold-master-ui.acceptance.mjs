// Native Chromium rendering of shipped ToolingUI. All routes intercepted
// using synthetic snapshots; no connection to any hosted site.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {projectMolds} from '../lib/mold-tooling-projection.mjs';

const origin='https://master-fixture.invalid';
const holder='Đơn vị mẫu · TT';
const mold={id:'sample-1',code:'DCX-001',assetCode:'FIXTURE-001',nameZh:'隔離樣品',nameVi:'Khuôn mẫu',quantity:3,pieces:[1,2,3].map(i=>({pieceId:'legacy-'+i,pieceCode:'UIT-'+i,inactive:false,inboundDate:'2025-03-12',lastCalibrationDate:'2026-09-12',validUntil:'2026-11-20'})),enabled:true,archived:false,categoryId:'group',inboundDate:'2025-03-12',inboundDateLost:false,frequencyMonths:1,inspectionFrequency:'monthly',unit:'PCS',location:{kind:'internal',holderId:'unit'},notes:'',inactiveReason:'',archiveReason:'',manufacturerId:'',specification:'',photos:[],iqcIds:[]};
const snapshot={tools:[mold],categories:[{id:'group',code:'DCX',nameVi:'Nhóm mẫu'}],custodians:[{id:'unit',nameVi:holder,nameZh:'不可顯示的翻譯'}],suppliers:[{id:'unit',nameVi:'Nhà cung cấp mẫu'}],manufacturers:[],transfers:[]};
const assets=new URL('../public/process/',import.meta.url);
const read=filename=>readFileSync(new URL(filename,assets),'utf8');
const auth={view:true,edit:true,save:true,submit:true};
const binary=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browserOptions={headless:true,...(binary&&{executablePath:binary}),args:['--no-sandbox']};
async function ui(browser,{lang='zh',feature=true,width=1280,mode='approved'}={}){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 const snap=feature?snapshot:{...snapshot,tools:snapshot.tools.map(({pieces,...tool})=>tool)};
 const published={id:'approved',number:1,status:'approved',snapshot:snap};
 const control={schemaVersion:1,reservedCodes:{},activeVersionId:published.id,versions:[published,{...published,id:'shared-synthetic',number:2,status:'draft'}],workflow:{scope:'tooling',active:{id:published.id,content:snap},generation:'synthetic',revision:0,pendingId:null,working:snap,saves:[],cases:[],saved:null}};
 const errors=[],requests=[],styles=['styles.css','tooling.css','version-draft-ui.css'];
 const simple='<!doctype html><html lang="'+lang+'"><meta name="viewport" content="width=device-width,initial-scale=1"><head>'+styles.map(css=>'<link rel="stylesheet" href="/process/'+css+'">').join('')+'</head><body><main id="data-content" data-active-tab="quality-mold-equipment"></main></body></html>';
 const facts=projectMolds(snapshot).map((r,i)=>({id:r.id,toolId:r.toolId,mark:r.pieceMark,locked:mode!=='pending'&&i<2,open:mode==='pending'?i<2:i===0,status:mode==='pending'?'expired':['failed','retired','expired'][i],currentlyFailed:mode!=='pending'&&i===0,dates:{calibratedAt:r.calibratedAt,expiresAt:r.expiresAt}}));
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
  requests.push(url.pathname+url.search);
  if(url.pathname==='/process/')return route.fulfill({contentType:'text/html; charset=utf-8',body:simple});
  if(url.pathname.startsWith('/process/')&&styles.includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/css; charset=utf-8',body:read(url.pathname.split('/').at(-1))});
  if(url.pathname==='/api/tooling/checks')return route.fulfill({json:{stateRevision:4,activeVersionId:'approved',generation:'synthetic',revision:0,savedId:null,sourceAvailable:true,iqcVersionId:'synthetic-iqc',working:[]}});
  if(url.pathname==='/api/mold-inspection'&&url.searchParams.get('view')==='tooling')return route.fulfill({json:{revision:4,masterVersionId:mode==='stale'?'stale':'approved',items:facts}});
  return route.abort();
 });
 await context.addInitScript(({control,auth,feature})=>{
  window.ProcessSync={features:{moldInspection:feature},identity:{id:'editor'},identityGeneration:()=>1,captureDelivery:()=>1,isCurrentDelivery:i=>i===1};
  window.hasPermission=k=>k==='tooling.view';window.bindDataInner=()=>{};
  window.createSharedDraftClient=()=>({read:async()=>({revision:4,control,permissions:auth}),isRuntimeCurrent:()=>true,isBeginRuntimeCurrent:()=>true,hasUnknown:()=>false,hasSyncFailures:()=>false,permission:k=>auth[k]===true,approvedHistory:async()=>({}),approvedVersion:async()=>({}),watchApprovedAccess:()=>()=>{},discardRejected(){}});
 },{control,auth,feature});
 const p=await context.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
 await p.goto(origin+'/process/?system=quality&view=data&dataTab=quality-mold-equipment');
 for(const filename of ['version-draft-ui.js','tooling.js'])await p.addScriptTag({content:read(filename)});
 await p.evaluate(()=>window.ToolingUI.mount(document.getElementById('data-content')));
 return {p,context,errors,requests};
}

test('mold statuses, approved dates and custody appear correctly in desktop and narrow master list/detail in both languages',async()=>{
 const browser=await chromium.launch(browserOptions);
 try{
  for(const lang of ['zh','vi'])for(const width of [320,390,1280]){
   const f=await ui(browser,{lang,width}),{p}=f;
   try{
    const row=p.locator('[data-mold-master-row="sample-1"]');
    await row.locator('[data-mold-alert="failed"]').waitFor();
    assert.match(await row.locator('[data-mold-alert="failed"]').innerText(),lang==='zh'?/目前不合格.*UIT-1/s:/Hiện không đạt.*UIT-1/s);
    assert.match(await row.locator('[data-mold-alert="retired"]').innerText(),lang==='zh'?/已報廢.*UIT-2/s:/Đã thanh lý.*UIT-2/s);
    assert.match(await row.locator('[data-col="quantity"]').innerText(),/2 PCS/);
    assert.match(await row.locator('[data-col="location"]').innerText(),new RegExp(holder));
    assert.doesNotMatch(await row.locator('[data-col="location"]').innerText(),/不可顯示|Nhà cung cấp mẫu/);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    await row.locator('[data-tool-edit]').click();
    const d=p.locator('dialog.tooling-dialog[open]');
    await d.locator('[data-tool-pieces] [data-piece-row="legacy-1"] .tooling-piece-alert').waitFor();
    assert.equal(await d.locator('[data-piece-count]').textContent(),'2');
    assert.equal(await d.locator(':text-is("停用此件"), :text-is("Ngưng dùng chiếc này")').count(),0);
    assert.equal(await d.locator('[name="enabled"]').isDisabled(),true);
    assert.equal(await d.locator('[data-piece-row="legacy-1"] [data-piece-key="validUntil"]').evaluate(el=>el.readOnly),true);
    assert.equal(await d.locator('[data-piece-row="legacy-3"] [data-piece-key="validUntil"]').evaluate(el=>el.readOnly),false);
    await d.locator('[data-tool-pieces] details>summary').click();
    await d.locator('[data-piece-row="legacy-2"]').waitFor();
    assert.match(await d.locator('[data-piece-row="legacy-2"] .tooling-piece-alert').innerText(),lang==='zh'?/已報廢/:/Đã thanh lý/);
    assert.equal(await d.locator('form').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    await d.locator('[data-piece-add]').click();
    assert.equal(await d.locator('[data-tool-pieces] [data-piece-row]').count(),4);
    assert.match(await d.locator('[data-piece-count]').textContent(),lang==='zh'?/已核准 2.*草稿 3/:/Đã duyệt 2.*Dự thảo 3/);
    assert.equal(await d.locator('[data-piece-action]').count(),1);
    await d.locator('[data-piece-action]').click();
    assert.equal(await d.locator('[data-tool-pieces] [data-piece-row]').count(),3);
    await d.locator('[data-editor-close]').click();assert.deepEqual(f.errors,[]);
    assert.deepEqual(f.requests.filter(s=>s.startsWith('/api/mold-inspection?')),['/api/mold-inspection?view=tooling','/api/mold-inspection?view=tooling&toolId=sample-1']);
   }finally{await f.context.close();}
  }
 }finally{await browser.close();}
});

test('default-off, stale projection, and pending evidence never claim approved mold state',async()=>{
 const browser=await chromium.launch(browserOptions);
 try{
  for(const mode of ['pending','stale','off']){
   const f=await ui(browser,{mode,feature:mode!=='off',lang:'vi'}),{p}=f;
   try{
    const row=p.locator('[data-mold-master-row]');
    if(mode==='off'){
     assert.equal(await row.count(),0);await p.locator('[data-tool-edit]').click();
     const d=p.locator('dialog.tooling-dialog[open]');
     assert.equal(await d.locator('input[name="quantity"]').inputValue(),'3');
     assert.equal(await d.locator('[name="enabled"]').isDisabled(),false);
     assert(!f.requests.some(x=>x.startsWith('/api/mold-inspection')));
    }else{
     await (mode==='pending'?row.locator('[data-col="quantity"]').getByText('3 PCS'):row.getByText('Chưa tải được trạng thái kiểm tra')).waitFor();
     assert.equal(await row.locator('[data-mold-alert]').count(),0);
     if(mode==='stale'){
      await row.locator('[data-tool-edit]').click();const d=p.locator('dialog.tooling-dialog[open]');
      await d.locator('[data-piece-retry]').waitFor();
      assert.equal(await d.locator('[data-piece-row="legacy-1"] [data-piece-key="validUntil"]').evaluate(el=>el.readOnly),true);
     }
    }
   }finally{await f.context.close();}
  }
 }finally{await browser.close();}
});
