// Synthetic first use at the registered logical origin. Every browser request at
// that origin is handled by an in-process Miniflare dispatch; public DNS is blocked.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createLinesFixture} from './lines-native-fixture.mjs';
import {nativeUI} from './lines-cutover-owners.acceptance.mjs';

const processURL='master/workflow?scope=PROCESS&caseMetadata=1';
async function setup(t){
  const {fixture,password}=await createLinesFixture({stagesPerLine:{A:6,B:5,C:11},linesV7:true});
  t.after(()=>fixture.close());
  const browser=await chromium.launch({headless:true,args:['--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
    ...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  t.after(()=>browser.close());
  const ui=nativeUI({fixture,password,browser,lang:'zh',width:1365,localTestOrigin:true});
  const writer=await ui.login('staff','process-master');
  const lines=await ui.login('staff','line-admin');
  const reviewer=await ui.login('reviewer','process-master');
  const pointer=()=>fixture.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
  return {ui,writer,lines,reviewer,pointer};
}

function writeResponse(page,path,action){
  return page.waitForResponse(res=>new URL(res.url()).pathname==='/api/master/'+path&&res.request().method()==='POST'&&
    (()=>{
      const body=res.request().postDataJSON();
      return body.command?.action===action||action==='begin'&&['begin','begin-v1'].includes(body.action);
    })());
}
async function clickProcess(page,action,selector){
  const response=writeResponse(page,'workflow',action);
  await page.locator(selector).click();
  if(action==='submit'){
    const dialog=page.locator('.vd-confirm[open]');
    await dialog.locator('textarea').fill('Synthetic PROCESS revision');
    for(const box of await dialog.locator('input[type=checkbox]').all())await box.check();
    await dialog.locator('[type=submit]').click();
  }
  const res=await response;const body=await res.json();
  assert.equal(res.status(),200,action+' '+(body.error||''));
  return body;
}
const readProcess=async(ui,page)=>(await ui.get(page,processURL)).control;

async function addLocalTemplate(writer){
  await writer.locator('#process-master-line').selectOption('A');
  await writer.locator('#process-master-stage').selectOption('A-CUT');
  const cards=writer.locator('[data-template-key]'),initial=await cards.count();
  await writer.locator('#add-master-template').click();
  await writer.waitForFunction(count=>document.querySelectorAll('[data-template-key]').length===count+1,initial);
}

export async function unchangedProcessBrowser(t){
  const {ui,writer,lines,reviewer,pointer}=await setup(t);
  await ui.idle(lines);
  const original=await readProcess(ui,writer);assert.equal(original.versions.some(v=>v.status==='draft'),false);
  const begin=await clickProcess(writer,'begin','#process-master-new-draft');
  const opened=await readProcess(ui,writer),draft=opened.versions.find(v=>v.status==='draft');
  assert.ok(draft?.id);assert.ok(opened.workflow.generation);
  assert.deepEqual(opened.workflow.working,opened.workflow.active.content);
  assert.deepEqual(draft.snapshot,opened.workflow.working);
  assert.equal(opened.workflow.saved,null);assert.equal(opened.workflow.pendingId,null);
  const sourceBefore=await pointer();
  await ui.navigate(lines,'line-admin');await ui.idle(lines);
  assert.equal(await ui.button(lines,'begin').isEnabled(),true);
  assert.deepEqual(await pointer(),sourceBefore,'current-only original entry must be read-only until Begin');
  await ui.operation(lines,'begin');
  const after=await readProcess(ui,writer);
  assert.deepEqual(after,opened,'first-use Begin must preserve the original PROCESS version and workflow');
  const receipt=await ui.get(writer,'master/workflow?scope=PROCESS&operationId='+begin.receipt.operationId);
  assert.deepEqual(receipt.receipt,begin.receipt);
  assert.equal(after.versions.find(v=>v.status==='draft').id,draft.id);
  const linesOpened=await ui.owner(lines);
  await addLocalTemplate(writer);await clickProcess(writer,'save','#save-master-data');
  const saved=await readProcess(ui,writer);
  assert.equal(saved.workflow.generation,opened.workflow.generation);assert.equal(saved.workflow.active.id,original.activeVersionId);
  const oldTemplates=new Set(opened.workflow.working['A-CUT'].map(row=>row.id));
  const additions=saved.workflow.saved.content['A-CUT'].filter(row=>!oldTemplates.has(row.id));
  assert.equal(additions.length,1);
  await clickProcess(writer,'submit','#process-master-submit');
  const pending=await readProcess(ui,writer);assert.ok(pending.workflow.pendingId);
  await ui.queue(reviewer,pending.workflow.pendingId,'approve','PROCESS');
  const approved=await readProcess(ui,writer);
  assert.equal(approved.workflow.pendingId,null);
  assert.ok(approved.workflow.active.content['A-CUT'].some(row=>row.id===additions[0].id));
  const detail=await ui.get(reviewer,'master/workflow?scope=PROCESS&caseId='+pending.workflow.pendingId);
  assert.equal(detail.reviewCase.actor.id,'staff');assert.equal(detail.reviewCase.result.actor.id,'reviewer');
  assert.deepEqual((await ui.owner(lines)).workflow,linesOpened.workflow,'PROCESS approval changed the independent LINES draft');
  await ui.navigate(lines,'line-admin');await ui.idle(lines);
  const c=await ui.stage(lines,'C','C-CUT');await c.locator('[data-lines-stage-name]').fill('After original PROCESS approval');
  await ui.operation(lines,'save');await ui.operation(lines,'submit');
  const linesPending=await ui.owner(lines);await ui.queue(reviewer,linesPending.workflow.pendingId,'approve');
  const final=await ui.owner(lines);
  assert.equal(final.workflow.active.content.C.lines[0].stages[0].name,'After original PROCESS approval');
  assert.deepEqual(await readProcess(ui,writer),approved);
  assert.deepEqual(ui.errors,[]);assert.deepEqual(ui.external,[]);
}

export async function conflictingProcessBrowser(t){
  const {ui,writer,lines,pointer}=await setup(t);
  await ui.idle(lines);
  const baseline=(await ui.owner(lines)).activeVersionId;assert.ok(baseline);
  await clickProcess(writer,'begin','#process-master-new-draft');
  const opened=await readProcess(ui,writer);
  const flow=opened.workflow, item=flow.working['A-CUT'][0];
  const path=['A-CUT',{id:item.id},'name'];
  // Current PROCESS UI stages unsaved edits in this browser's RAM. An existing
  // concurrent writer can also have durable working edits without a saved row.
  // Use the normal signed apply command to exercise precisely that stored state.
  const input={action:'apply',generation:flow.generation,guards:[{path,value:item.name}],
    patches:[{op:'set',path,value:'Synthetic preexisting durable edit'}]};
  const status=await writer.evaluate(async partial=>{
    const command={...partial,operationId:crypto.randomUUID(),clientId:crypto.randomUUID(),sequence:1};
    const res=await fetch('/api/master/workflow?scope=PROCESS',{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({command})});
    return {status:res.status,error:(await res.json()).error};
  },input);
  assert.equal(status.status,200,status.error);
  const changed=await readProcess(ui,writer);
  assert.equal(changed.workflow.saved,null);
  assert.equal(changed.workflow.working['A-CUT'][0].name,'Synthetic preexisting durable edit');
  async function refused(label){
    const expected=await pointer(),state=await readProcess(ui,writer),writeOffset=ui.writes.length;
    await ui.navigate(lines,'line-admin');
    await lines.locator('[data-lines-readonly]').waitFor();
    assert.equal(await ui.button(lines,'begin').count(),0);
    const denied=await ui.get(lines,'master/pages?scope=LINES',409);
    assert.equal(denied.error,'MASTER_PAGE_CUTOVER_REQUIRED',label);
    assert.deepEqual(await pointer(),expected,label+' LINES entry wrote shared state');
    assert.deepEqual(await readProcess(ui,writer),state);
    assert.deepEqual(ui.writes.slice(writeOffset).filter(r=>r.path==='/api/master/pages'),[]);
  }
  await refused('modified working');
  await ui.navigate(writer,'process-master');await writer.locator('#save-master-data').waitFor();
  await clickProcess(writer,'save','#save-master-data');
  assert.ok((await readProcess(ui,writer)).workflow.saved?.id);
  await refused('saved');
  await clickProcess(writer,'submit','#process-master-submit');
  assert.ok((await readProcess(ui,writer)).workflow.pendingId);
  await refused('pending');
  assert.deepEqual(ui.errors,[]);assert.deepEqual(ui.external,[]);
}
