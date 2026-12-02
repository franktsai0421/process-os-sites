import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createABCFixture} from './ab-c-native-fixture.mjs';

const f=await createABCFixture({withAuthoring:true,decorate(values){
  const control=JSON.parse(values.processAuthoringControl),flow=control.workflow;
  const content=structuredClone(flow.active.content);
  content.workspaces[0].stages['A-D'][0].name='Synthetic revised operation';
  const stamp={actor:{id:'frank',name:'Synthetic owner',admin:true},at:'2026-10-01T00:00:00Z'};
  const saved={...stamp,id:'process-save',revision:1,content,contributors:{}};
  const review={...stamp,id:'process-case',reason:'Synthetic change',savedId:saved.id,baseId:flow.active.id,before:flow.active.content,content,status:'pending'};
  Object.assign(flow,{working:content,saved,saves:[saved],revision:2,pendingId:review.id,cases:[review]});
  control.versions.push({...control.versions[0],id:review.id,number:2,status:'pending',snapshot:content});
  values.processAuthoringControl=JSON.stringify(control);
}});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const context=await browser.newContext();
  await context.addCookies([{name:'process_demo',value:f.cookie(),url:f.url.origin}]);
  await context.route('**/*',r=>new URL(r.request().url()).origin===f.url.origin?r.continue():r.abort());
  const page=await context.newPage();
  await page.goto(f.url.origin+'/process/?system=process&view=approval&approvalTab=process');
  const withdraw=page.locator('[data-process-review=withdraw]');
  await withdraw.waitFor();
  await page.waitForFunction(()=>document.documentElement.dataset.processNavigationStatus==='ready'&&!document.querySelector('#process-boot'));
  await withdraw.click();
  const dialog=page.locator('.vd-confirm[open]');
  await dialog.locator('textarea').fill('Synthetic withdrawal');
  const calls=[];
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))calls.push(r);});
  await dialog.locator('[type=submit]').click();
  await page.waitForFunction(()=>ProcessAuthoringV3.flow()?.pendingId===null&&!document.querySelector('[data-process-review=withdraw]'));
  const posts=calls.filter(r=>r.method()==='POST');
  assert.equal(posts.length,1);
  const response=await posts[0].response(),body=await response.json();
  assert.equal(response.status(),200);assert.equal(body.receipt.operationId,posts[0].postDataJSON().command.operationId);
  const row=await f.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
  const stored=JSON.parse((await f.load('lib/process-state.ts').decodeValues(row.values)).processAuthoringControl).workflow;
  assert.equal(stored.pendingId,null);
  assert.equal(stored.saved.id,'process-save');assert.deepEqual(stored.working,stored.saved.content);
  assert.equal(stored.cases[0].status,'withdrawn');assert.equal(stored.cases[0].result.reason,'Synthetic withdrawal');
  const badges=calls.filter(r=>['/api/quality-review-count','/api/routine-fqc'].includes(new URL(r.url()).pathname));
  console.log(JSON.stringify({action:'process withdrawal',requests:calls.map(r=>new URL(r.url()).pathname),badges:badges.length,posts:posts.length}));
  if(!process.env.REVIEW_MEASURE_BASELINE)assert.equal(badges.length,0);
}finally{await browser?.close();await f.close();}
