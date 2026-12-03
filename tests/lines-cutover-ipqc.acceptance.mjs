// Compiled mixed-mode application, with existing synthetic quality standards.
// LINES is the only business owner written through a signed browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createLinesFixture} from './lines-native-fixture.mjs';
import {nativeUI,letters} from './lines-cutover-owners.acceptance.mjs';
import {checkQualityVisibility} from './lines-cutover-ipqc-controls.mjs';

void test('signed A/B/C IPQC create, edit and retained stage after LINES disable and restore',async t=>{
  const {fixture,password}=await createLinesFixture({adopted:'lines-only',stagesPerLine:2,linesV7:true,qualityControls:true});
  t.after(()=>fixture.close());
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  t.after(()=>browser.close());
  const ui=nativeUI({fixture,password,browser,width:1365,lang:'zh'});
  const author=await ui.login('staff','line-admin'),reviewer=await ui.login('reviewer','line-admin'),quality=await ui.login('quality','line-admin');
  const initial=await fixture.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
  await checkQualityVisibility(quality,ui.origin,false);
  for(const action of ['disable','restore']){
    await ui.navigate(author,'line-admin');await ui.idle(author);await ui.operation(author,'begin');
    for(const line of letters){
      const row=await ui.stage(author,line,line+'-S1');
      await row.locator('[data-lines-action="'+action+'"]').click();
    }
    await ui.operation(author,'save');await ui.operation(author,'submit');
    const pending=(await ui.owner(author)).workflow.pendingId;
    await checkQualityVisibility(quality,ui.origin,action==='restore');
    await ui.queue(reviewer,pending,'approve');
    await checkQualityVisibility(quality,ui.origin,action==='disable');
  }
  const current=await fixture.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
  for(const key of ['ipqcABMasterControl','ipqcCMasterControl']){
    const original=JSON.parse(initial.values)[key];assert.equal(typeof original,'string');
    assert.equal(JSON.parse(current.values)[key],original);
  }
  assert.deepEqual(ui.writes.filter(r=>r.path.startsWith('/api/ipqc-')),[]);
  assert.deepEqual(ui.errors,[]);assert.deepEqual(ui.external,[]);
});
