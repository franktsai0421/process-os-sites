// Exercise the real sidebar destination, BOM metadata reader and lazy case reader
// against the compiled app, a new Miniflare D1/R2 and a signed synthetic actor.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createABCFixture} from './ab-c-native-fixture.mjs';
import {columns,parseMatrices} from '../public/process/bom-domain.mjs';

const fixture=await createABCFixture({decorate(values,load){
  const row=(ordinal,code)=>['QA',ordinal?'.1':'0',ordinal,code,'Synthetic '+code,'','PCS','1','1','0'];
  const bom=parseMatrices([{name:'QA',rows:[columns,row('',''),...Array.from({length:80},(_,i)=>row(String(i+1),'part-'+i))]}]);
  const active={bom,referenceIssues:[]},content=structuredClone(active);
  content.bom.QA[1].itemName='Isolated pending comparison';
  const flow=load('lib/shared-draft.ts').createSharedDraft('bom',active,'bom-active','bom-generation');
  const stamp={actor:{id:'writer',name:'Fixture submitter'},at:'2026-10-01T00:00:00Z'};
  const saved={...stamp,id:'bom-save',revision:1,content,contributors:{}};
  const review={...stamp,id:'bom-case',reason:'Fixture',savedId:saved.id,baseId:'bom-active',before:active,content,status:'pending'};
  Object.assign(flow,{revision:2,working:content,saved,saves:[saved],pendingId:review.id,cases:[review]});
  const version=(id,number,status,snapshot)=>({id,number,status,snapshot,revision:1,creatorId:'writer',creatorName:'Fixture submitter',createdAt:stamp.at,updatedAt:stamp.at,history:[]});
  values.bomMasterControl=JSON.stringify({schemaVersion:1,activeVersionId:'bom-active',versions:[version('bom-active',1,'approved',active),version(review.id,2,'pending',content)],workflow:flow});
}});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const context=await browser.newContext();
  await context.addCookies([{name:'process_demo',value:fixture.cookie(),url:fixture.url.origin}]);
  await context.route('**/*',route=>new URL(route.request().url()).origin===fixture.url.origin?route.continue():route.abort());
  const page=await context.newPage();
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.processNavigationStatus==='ready'&&!document.querySelector('#process-boot'));
  await page.goto(fixture.url.origin+'/process/?system=process&view=dashboard');
  await ready();
  const calls=[];
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))calls.push(r);});
  await page.locator('button.nav-item[data-view=approval]').click();
  await page.locator('[data-master-review="BOM:bom-case"]').waitFor();
  await ready();
  assert.ok(!calls.some(r=>new URL(r.url()).searchParams.has('caseId')));
  await page.locator('[data-master-review="BOM:bom-case"]').click();
  const rows=page.locator('.master-diff-scroll tbody tr');
  await page.locator('#master-case-diff').click();
  await rows.first().waitFor();
  assert.match(await rows.allTextContents().then(v=>v.join(' ')),/Isolated pending comparison/);
  const readCount=key=>calls.filter(r=>new URL(r.url()).searchParams.has(key)).length;
  assert.equal(readCount('caseId'),1);
  await page.locator('#master-case-diff').click();
  await page.locator('#master-case-diff').click();
  assert.equal(readCount('caseId'),1);
  const bootstrap=calls.find(r=>new URL(r.url()).pathname==='/api/process-bootstrap');
  const response=await bootstrap.response(),raw=await response.body(),payload=JSON.parse(raw);
  const quality=calls.filter(r=>new URL(r.url()).pathname==='/api/quality-review-count').length;
  const routine=calls.filter(r=>new URL(r.url()).pathname==='/api/routine-fqc').length;
  console.log(JSON.stringify({requests:calls.length,bootstrapBytes:raw.length,includesBOM:Object.hasOwn(payload.values,'bomMasterControl'),quality,routine,caseReads:readCount('caseId')}));
  if(!process.env.REVIEW_MEASURE_BASELINE){
    assert.equal(Object.hasOwn(payload.values,'bomMasterControl'),false);
    assert.equal(quality,1);assert.equal(routine,1);
  }
}finally{await browser?.close();await fixture.close();}
