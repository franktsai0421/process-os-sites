import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createLinesFixture} from './lines-native-fixture.mjs';
import {nativeUI} from './lines-cutover-owners.acceptance.mjs';

export async function verifyLinesLayout(t,lang,width){
  const {fixture,password}=await createLinesFixture({adopted:true,stagesPerLine:3,linesV7:true,stageOverrides:{'B-CUT':{machine:'Fixture machine B',assetNumber:'Fixture asset 0',operators:2},'B-S2':{active:false}}});
  t.after(()=>fixture.close());
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  t.after(()=>browser.close());
  const ui=nativeUI({fixture,password,browser,lang,width});
  const page=await ui.login('staff','line-admin'),root=page.locator('[data-master-page="LINES"]');
  await ui.idle(page);
  const bar=root.locator('.vd-card .vd-actions');
  const label=(zh,vi)=>lang==='vi'?vi:zh;
  const begin=ui.button(page,'begin');
  async function verifyActions(names){
    const buttons=bar.getByRole('button');
    assert.deepEqual(await buttons.allTextContents(),names);
    const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
    assert(fits);
    for(const button of await buttons.all()){
      await button.scrollIntoViewIfNeeded();
      assert(await button.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.height>=44&&r.width>=44&&el.scrollWidth<=el.clientWidth+1&&
          el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }));
    }
  }
  const beginLabel=label('開始修改草稿','Bắt đầu chỉnh sửa');
  await verifyActions([beginLabel]);
  assert.equal(await root.getByRole('button',{name:beginLabel,exact:true}).count(),1);
  for(const line of ['B','C','A'])await ui.select(page,line);
  const tools=root.locator('.lines-tools');
  await tools.locator('summary').click();
  assert(await tools.getByRole('button',{name:label('選擇 Excel 檔案','Chọn tệp Excel')}).isVisible());
  assert.equal(await root.locator('input[type=file]:visible').count(),0);
  await tools.locator('summary').click();

  let entered,release;
  const started=new Promise(resolve=>{entered=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/master/pages?**',async route=>{
    if(route.request().method()==='POST'&&route.request().postDataJSON()?.action==='begin-v1'){entered();await gate;}
    await route.continue();
  });
  await begin.click();
  try{
    await started;
    await verifyActions([beginLabel]);
    assert.equal(await bar.getByRole('button',{disabled:false}).count(),0);
  }finally{release();}
  await ui.idle(page);
  await verifyActions([label('存取草稿','Lưu bản nháp'),label('送出審核','Gửi duyệt')]);
  await ui.select(page,'B');
  const row=await ui.stage(page,'B','B-CUT');
  assert.equal(await row.locator('input').count(),2);
  for(const caption of [label('線別名稱','Tên chuyền'),label('機器','Máy'),label('資產編號','Mã tài sản'),label('人數','Số người')]){
    assert.equal(await root.getByLabel(caption,{exact:true}).count(),0);
  }
  // Check the actual controls in every persisted row, including the off-screen rows.
  for(const stage of await ui.rows(page).all()){
    const inactive=await stage.locator('[data-lines-stage-code]').inputValue()==='B-S2';
    for(const action of ['references',inactive?'restore':'disable','delete']){
      const target=stage.locator('[data-lines-action="'+action+'"]');
      await target.scrollIntoViewIfNeeded();
      assert(await target.isVisible());
      const box=await target.evaluate(el=>{
        const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return {height:r.height,left:r.left,right:r.right,top:r.top,hit:el.contains(hit),cover:hit?.tagName};
      });
      assert(box.height>=44&&box.left>=0&&box.right<=width&&box.hit,action+' '+JSON.stringify(box));
    }
  }
  const second=await ui.stage(page,'B','B-S1');
  assert(await second.locator('[data-lines-action=delete]').isDisabled());
  await second.locator('[data-lines-action=disable]').click();await ui.idle(page);
  const restore=second.getByRole('button',{name:label('重新啟用','Kích hoạt lại')});
  assert(await restore.isVisible());
  await second.locator('[data-lines-action=references]').click();
  await root.locator('[data-lines-references]').getByRole('button',{name:label('關閉','Đóng')}).click();
  await ui.idle(page);await restore.click();await ui.idle(page);
  const last=await ui.stage(page,'B','B-S2');
  await last.getByRole('button',{name:label('重新啟用','Kích hoạt lại')}).click();
  await ui.idle(page);
  assert(await last.locator('[data-lines-action=disable]').isEnabled());
  await last.locator('[data-lines-action=disable]').click();await ui.idle(page);
  const refs=row.getByRole('button',{name:label('查看引用','Xem tham chiếu')});
  await refs.click();
  await root.locator('[data-lines-references] a').first().waitFor();
  await root.locator('[data-lines-references]').getByRole('button',{name:label('關閉','Đóng')}).click();
  await ui.idle(page);
  const addStage=root.locator('[data-lines-action=add]');
  const dialog=page.getByRole('dialog',{name:label('新增工段','Thêm công đoạn')+' · B'});
  const code=dialog.getByLabel(label('工段代碼','Mã công đoạn'));
  const name=dialog.getByLabel(label('工段名稱','Tên công đoạn'));
  const writeCount=ui.writes.length;
  async function enterStage(){
    await addStage.click();
    await code.fill('B-NEW');
    await name.fill(label('新增工段測試','Công đoạn thử nghiệm'));
  }
  await enterStage();
  assert(await dialog.evaluate(el=>{
    const rect=node=>node.getBoundingClientRect();
    const fields=[...el.querySelectorAll('label')];
    const code=rect(fields[0]),name=rect(fields[1]);
    const actions=[...el.querySelectorAll('button')].map(rect);
    return fields.every(field=>rect(field.querySelector('span')).bottom<=rect(field.querySelector('input')).top)
      &&code.bottom<name.top&&name.bottom<actions[0].top
      &&actions.every(r=>r.height>=44&&r.width>=44)
      &&(actions[0].right<actions[1].left||actions[0].bottom<actions[1].top)
      &&el.scrollWidth===el.clientWidth&&rect(el).left>=0&&rect(el).right<=innerWidth;
  }));
  if(width<=390){
    const viewport=page.viewportSize();
    await page.setViewportSize({width,height:260});
    const confirm=dialog.locator('[data-lines-action=confirm-add]');
    await confirm.scrollIntoViewIfNeeded();
    assert(await confirm.evaluate(el=>{
      const dialog=el.closest('dialog'),box=dialog.getBoundingClientRect(),r=el.getBoundingClientRect();
      return box.height<=innerHeight&&dialog.scrollHeight>dialog.clientHeight&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }));
    await page.setViewportSize(viewport);
  }
  await dialog.getByRole('button',{name:label('取消','Hủy')}).click();
  await ui.idle(page);
  assert.equal(await ui.rows(page).count(),3);
  await enterStage();
  await dialog.locator('[data-lines-action=confirm-add]').click();
  await ui.idle(page);
  const added=await ui.stage(page,'B','B-NEW');
  await added.locator('[data-lines-action=remove-new]').click();
  await ui.idle(page);
  assert.equal(await ui.rows(page).count(),3);
  await enterStage();
  await dialog.locator('[data-lines-action=confirm-add]').click();
  await ui.idle(page);
  assert.equal(ui.writes.length,writeCount);
  await row.locator('[data-lines-stage-name]').fill('Synthetic layout edit');
  function verifyValues(snapshot){
    const line=snapshot.AB.lines.find(line=>line.code==='B');
    assert.equal(line.name,'Chuyền B');
    const {name,machine,assetNumber,operators}=line.stages.find(stage=>stage.code==='B-CUT');
    assert.deepEqual([name,machine,assetNumber,operators],['Synthetic layout edit','Fixture machine B','Fixture asset 0',2]);
    assert(line.stages.some(stage=>stage.code==='B-NEW'));
  }
  await ui.operation(page,'save');
  await page.reload();await ui.idle(page);
  verifyValues((await ui.owner(page)).workflow.saved.content);
  await ui.operation(page,'submit');
  const pending=await ui.owner(page);
  verifyValues(pending.workflow.saved.content);
  const review=label('查看送審案件','Xem hồ sơ chờ duyệt');
  await verifyActions([label('撤回','Rút lại'),review]);
  await bar.getByRole('button',{name:review}).click();
  await page.locator('#master-unified-review').waitFor();
  const reviewer=await ui.login('reviewer','line-admin');
  await ui.queue(reviewer,pending.workflow.pendingId,'approve');
  const approved=await ui.owner(reviewer);
  verifyValues(approved.versions.find(v=>v.id===approved.activeVersionId).snapshot);
}
