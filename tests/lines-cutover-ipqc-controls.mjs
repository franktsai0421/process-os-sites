import assert from 'node:assert/strict';
import {seedFirstUseIpqcControls,checkIpqcStageControls} from './lines-first-use-ipqc-controls.mjs';

export function seedQualityVisibilityRows() {
  const values=seedFirstUseIpqcControls({});
  const ab=JSON.parse(values.ipqcABMasterControl),c=JSON.parse(values.ipqcCMasterControl);
  for(const collection of [...Object.values(ab.scopes),c]){
    for(const version of collection.versions){
      const [original]=version.snapshot.errors;
      const stageCode=original.stageCode.replace('-CUT','-S1');
      const id='retained-visibility-'+stageCode;
      version.snapshot.errors.push({...original,id,code:id.toUpperCase(),name:'Original '+id,stageCode});
    }
  }
  return {ipqcABMasterControl:JSON.stringify(ab),ipqcCMasterControl:JSON.stringify(c)};
}

export async function checkQualityVisibility(page,origin,stageDisabled) {
  const expected=Object.fromEntries(['A','B','C'].map(line=>[line,[
    {code:line+'-CUT',name:'切割 · Cắt 0'},
    ...(stageDisabled?[]:[{code:line+'-S1',name:'切割 · Cắt 1'}]),
  ]]));
  // Open the real Add and existing Edit dialogs on every eligible stage.
  await checkIpqcStageControls({page,origin,expected});
  if(!stageDisabled)return;
  await page.goto(origin+'/process/?system=quality&view=data&dataTab=quality-ipqc-ab');
  for(const line of ['A','B']){
    const lines=page.locator('#ipqcab-line'),stages=page.locator('#ipqcab-stage');
    const create=page.locator('#ipqcab-add-error');
    const groups=page.locator('#ipqcab-group');
    await create.waitFor();
    if(await lines.inputValue()!==line){await lines.selectOption(line);await create.waitFor();}
    if(await groups.inputValue()!=='G'){await groups.selectOption('G');await create.waitFor();}
    const extras=page.locator('#ipqcab-route-extras');
    const code=line+'-S1',id='retained-visibility-'+code;
    if(!(await stages.locator('option[value="'+code+'"]').count()))await extras.click();
    await stages.selectOption(code);
    await page.locator('[data-ab-edit-error="'+id+'"]').click();
    assert.equal(await page.locator('#ab-error-name').inputValue(),'Original '+id);
    await page.locator('[data-ab-close]').first().click();
    assert.equal(await page.locator('#ipqcab-add-error').count(),0);
    await extras.click();
  }
  await page.goto(origin+'/process/?system=quality&view=data&dataTab=quality-ipqc-c');
  await page.locator('[data-ipqcc-product="C1"]').click();
  const group=page.locator('.ipqcc-retained-stages');
  if(await group.getAttribute('open')===null)await group.locator('summary').click();
  await group.locator('[data-ipqcc-retained-stage="C-S1"]').click();
  const id='retained-visibility-C-S1';
  await page.locator('[data-ipqcc-edit-error="'+id+'"]').click();
  assert.equal(await page.locator('#ipqcc-editor [name=name]').inputValue(),'Original '+id);
  await page.locator('#ipqcc-close').click();
  assert.equal(await page.locator('[data-ipqcc-add="error"]').count(),0);
}
