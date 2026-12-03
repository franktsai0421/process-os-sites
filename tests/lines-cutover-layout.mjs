import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createLinesFixture} from './lines-native-fixture.mjs';
import {nativeUI} from './lines-cutover-owners.acceptance.mjs';

export async function verifyLinesLayout(t,lang,width){
  const {fixture,password}=await createLinesFixture({adopted:true,stagesPerLine:2,linesV7:true});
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
  const row=await ui.stage(page,'A','A-CUT');
  await row.locator('[data-lines-stage-name]').fill('Synthetic layout edit');
  await ui.operation(page,'save');await ui.operation(page,'submit');
  const review=label('查看送審案件','Xem hồ sơ chờ duyệt');
  await verifyActions([label('撤回','Rút lại'),review]);
  await bar.getByRole('button',{name:review}).click();
  await page.locator('#master-unified-review').waitFor();
}
