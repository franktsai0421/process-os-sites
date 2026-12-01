import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {chromium} from 'playwright';

const executablePath=process.env.CHROMIUM_PATH||chromium.executablePath();
const photo='d'.repeat(64), historical='e'.repeat(64), evidence='f'.repeat(64);
const today='2026-12-01', origin='https://mold-reference-test.invalid';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+vrLoAAAAASUVORK5CYII=','base64');
const source=name=>readFileSync(new URL('../public/process/'+name,import.meta.url),'utf8');
const kit=(id,toolId,status='available')=>({id,toolId,assetCode:toolId,mark:id,name:'前端模具測試',nameVi:'Khuôn mẫu kiểm tra',cycle:'monthly',status,selectable:status==='available',missing:[],dates:{expiresAt:'2027-03-31'},referencePhotoId:toolId==='A'?photo:undefined});
const items=[kit('A-1','A'),kit('A-2','A'),kit('B-1','B','maintenance')];
const doc=(id,kind,ids,status='draft',rows=[])=>({id,kind,ids,status,plan:'plan',flow:2,rows,...(kind==='plan'&&{start:today,end:today})});
const plan=doc('plan','plan',['A-1','A-2']);
const initial=doc('initial','initial',['A-1','A-2'],'pending',[{id:'A-1',date:today,outcome:'pass',photos:[evidence]}]);
const retest=doc('retest','retest',['A-1'],'draft');
const failure=doc('failure','failure',['B-1']);
const oldPlan=doc('old-plan','plan',['A-1'],'approved');
const oldReport=doc('old-report','initial',['A-1'],'approved',[{id:'A-1',date:today,outcome:'pass',photos:[evidence],referencePhotoId:historical}]);
const fixture=[plan,initial,retest,failure];
const base={today,identityId:'synthetic',revision:2,actions:['newPlan','save','branch'],items,archive:[],pendingCount:0,docs:fixture};

for(const [lang,width] of [['zh-TW',1280],['vi',320]])test('reference media and outcome visibility '+lang,{skip:!existsSync(executablePath)},async()=>{
 const browser=await chromium.launch({executablePath});
 try{
  const page=await browser.newPage({viewport:{width,height:790},hasTouch:width<500,isMobile:width<500});
  page.setDefaultTimeout(9000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route(origin+'/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/process/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+lang+'"><meta name="viewport" content="width=device-width,initial-scale=1"><main></main></html>'});
   if(url.pathname==='/api/tooling/photo')return route.fulfill({contentType:'image/png',body:png});
   if(url.pathname==='/favicon.ico')return route.fulfill({status:204});
   assert.equal(url.pathname,'/api/mold-inspection');assert.equal(route.request().method(),'GET');
   const target=fixture.find(d=>d.id===url.searchParams.get('document'));
   return route.fulfill({json:target?{...base,document:target}:url.searchParams.has('piece')?{...base,piece:items[0],docs:[oldPlan,oldReport]}:base});
  });
  await page.goto(origin+'/process/');
  for(const filename of ['routine-fqc.css','routine-iqc.css','piece-calibration.css','mold-inspection.css'])await page.addStyleTag({content:source(filename)});
  await page.addScriptTag({content:source('mold-inspection.js')});
  await page.evaluate(()=>window.MoldInspection.mount(document.querySelector('main'),{moduleNav:()=>'',identityId:()=>'synthetic',current:()=>true}).ready);
  const card=page.locator('[data-mold-master="master:A"]'),thumb=page.locator('.mold-master-shell').filter({has:card}).locator('a[data-mold-reference]');
  await thumb.waitFor();assert.equal(Math.round((await thumb.boundingBox()).width),56);
  await card.locator('summary').first().click();
  await card.locator('[data-id="A-1"]').check();
  await thumb.scrollIntoViewIfNeeded();
  const anchor=await page.evaluate(()=>scrollY);
  await thumb.click();
  await page.locator('[data-photo-dialog][open] img').waitFor();
  await page.locator('[data-close-photo]').click();
  assert.equal(await page.evaluate(()=>scrollY),anchor);
  assert.equal(await card.locator('[data-id="A-1"]').isChecked(),true);
  assert.equal(await card.getAttribute('open'),'');
  assert.equal(await page.locator('.mold-reference-empty').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await card.locator('[data-piece-record="A-1"]').click();
  const record=page.locator('[data-piece-dialog][open]');
  await record.locator('a[data-mold-reference]').waitFor();
  assert.match(await record.locator('a[data-mold-reference]').getAttribute('href'),new RegExp(historical+'$'));
  assert.match(await record.locator('a.cal-evidence').getAttribute('href'),new RegExp(evidence+'$'));
  await record.locator('[data-close-record]').click();
  for(const [stage,id] of [['plan','plan'],['initial','initial'],['initial','retest']]){
   const stageButton=page.locator('button[data-stage="'+stage+'"]').first();
   await stageButton.click();
   await page.locator('[data-open="'+id+'"]').click();
   const details=page.locator('[data-doc="'+id+'"]'),link=details.locator('a[data-mold-reference]');
   await link.waitFor();
   assert.equal(await link.count(),1);assert.match(await link.getAttribute('href'),new RegExp(photo+'
  }
  await page.locator('button[data-stage="failure"]').first().click();
  const stopped=page.locator('[data-docs] [data-tone="maintenance"]');
  await stopped.waitFor();assert.match(await stopped.textContent(),lang==='vi'?/Tạm ngưng đã duyệt/:/已核准停用/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
));
   // Narrow layouts intentionally hide the work list while a document is open.
   await details.locator('[data-back]').click();
  }
  await page.locator('button[data-stage="failure"]').first().click();
  const stopped=page.locator('[data-docs] [data-tone="maintenance"]');
  await stopped.waitFor();assert.match(await stopped.textContent(),lang==='vi'?/Tạm ngưng đã duyệt/:/已核准停用/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
