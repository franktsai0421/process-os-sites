// Full compiled SPA, real author/reviewer sessions, fresh synthetic D1/R2 per test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createLinesFixture} from './lines-native-fixture.mjs';

const entry = '/process/?system=process&view=data&dataTab=';
const names = {
  begin:['開啟草稿','Mở bản nháp'], save:['存取草稿','Lưu bản nháp'],
  submit:['送審','Gửi duyệt'], withdraw:['撤回','Rút lại'], approve:['核准','Duyệt'],
  stage:['工段名稱','Tên công đoạn'], code:['工段代碼','Mã công đoạn'],
  add:['新增工段','Thêm công đoạn'], filter:['篩選線別','Lọc chuyền'],
};
for (const [width, lang, adopted] of [[1365,'zh',false],[1365,'zh',true],[390,'vi',true]]) {
  test(`line-admin ${width} ${lang} ${adopted?'page-v1':'legacy'}`,async t=>{
    const {fixture,password}=await createLinesFixture({adopted,stagesPerLine:2,historyVersions:1});
    t.after(()=>fixture.close());
    const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
    t.after(()=>browser.close());
    const errors=[],origin=fixture.url.origin;
    async function login(id,tab) {
      const context=await browser.newContext({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,serviceWorkers:'block'});
      await context.addInitScript(value=>localStorage.setItem('processUILanguage',value),lang);
      await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      const page=await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror',error=>errors.push(error.message));
      page.on('dialog',dialog=>dialog.accept(dialog.type()==='prompt'?'Synthetic change':undefined));
      await page.goto(origin+'/login?system=process&view=data&dataTab='+tab);
      await page.locator('#id').fill(id);
      await page.locator('#password').fill(password);
      await page.locator('.site-entry-submit').click();
      return page;
    }
    const title=name=>names[name]?.[lang==='vi'?1:0]||name;
    const button=(p,name)=>p.locator('#data-content').getByRole('button',{name:title(name),exact:true});
    const idle=(p,scope='LINES')=>p.locator('[data-master-page="'+scope+'"][aria-busy="false"] [data-page-dirty]').waitFor();
    const click=async(p,name)=>{await button(p,name).click();await idle(p);assert.equal(await p.locator('#data-content [role=alert]').allTextContents().then(v=>v.join(' ')), '');};
    const writer=await login('staff',adopted?'AB':'line-admin');
    if(!adopted){
      await writer.locator('[data-lines-readonly]').waitFor();
      assert.equal(await button(writer,'begin').count(),0);
      const r=await writer.request.get(origin+'/api/master/pages?scope=LINES');
      assert.equal(r.status(),409);assert.equal((await r.json()).error,'MASTER_PAGE_CUTOVER_REQUIRED');
      return;
    }
    await idle(writer,'AB');
    await writer.locator('.master-tabs [data-tab="line-admin"]').click();
    await idle(writer);
    const reader=await login('reader','line-admin');
    await idle(reader);assert(await button(reader,'begin').isDisabled());
    const reviewer=await login('reviewer','line-admin');await idle(reviewer);
    const original=await reviewer.request.get(origin+'/api/master/workflow?scope=AB&legacyVersionId=legacy-AB-0');
    assert.equal(original.status(),200);
    const source=(await original.json()).legacyVersion;
    await click(writer,'begin');
    assert.equal(await writer.getByRole('button',{name:/^(新增線別|Thêm chuyền)$/}).count(),0);
    for(const part of ['AB','C']){
      await click(writer,part);
      for(const [i,line] of (part==='AB'?['A','B']:['C']).entries()){
        await button(writer,'add').nth(i).click();await idle(writer);
        const cells=writer.locator('#data-content table table').nth(i);
        await cells.getByLabel(title('code'),{exact:true}).last().fill(line+'-NEW');
        await cells.getByLabel(title('stage'),{exact:true}).last().fill(line+' approved stage');
      }
    }
    await click(writer,'save');
    await writer.reload();await idle(writer);
    assert.equal(await writer.getByLabel(title('code'),{exact:true}).nth(2).inputValue(),'A-NEW');
    const effective=async(approved)=>{
      for(const [tab,lines] of [['AB',['A','B']],['C',['C']]]){
        await reader.goto(origin+entry+tab);await idle(reader,tab);
        for(const line of lines){
          await reader.getByLabel(title('filter'),{exact:true}).selectOption(line);
          const select=reader.locator('#data-content select[aria-label*="'+line+'1"]');
          assert.deepEqual(await select.locator('option').evaluateAll(options=>options.map(o=>o.value)),
            [line+'-S1',...(approved?[line+'-NEW']:[])]);
        }
      }
    };
    await effective(false);
    await click(writer,'submit');
    assert(await button(writer,'save').isDisabled());assert(await button(writer,'approve').isDisabled());
    await effective(false);
    await click(writer,'withdraw');await click(writer,'submit');
    if(width===390){
      await reviewer.reload();await idle(reviewer);await click(reviewer,'approve');
    } else {
      await reviewer.goto(origin+'/process/?system=process&view=approval&approvalTab=master');
      const record=reviewer.locator('#master-unified-review [data-master-review*="LINES"]');
      await record.click();
      await reviewer.locator('#master-case-diff').click();
      await reviewer.locator('.master-diff-scroll').getByText(/B-NEW/).first().waitFor();
      const reviewAction=async action=>{
        await reviewer.locator('[data-review-action="'+action+'"]').click();
        const confirm=reviewer.locator('.vd-confirm');
        await confirm.locator('textarea').fill('Independent synthetic review');
        for(const box of await confirm.locator('input[type=checkbox]').all()) await box.check();
        await confirm.locator('[type=submit]').click();
        await record.waitFor({state:'detached'});
      };
      await reviewAction('withdraw');
      await writer.reload();await idle(writer);await click(writer,'submit');
      await reviewer.reload();await record.click();await reviewAction('approve');
    }
    await effective(true);
    await writer.goto(origin+entry+'AB');await idle(writer,'AB');
    await button(writer,'begin').click();await idle(writer,'AB');
    const productLine=writer.getByLabel(lang==='vi'?'Chuyền':'線別',{exact:true}).first();
    for(const line of ['B','A']){
      await productLine.selectOption(line);
      const picker=writer.locator('#data-content select[aria-label*="A1"]');
      assert.deepEqual(await picker.locator('option').evaluateAll(options=>options.map(o=>o.value)),
        [line+'-CUT',line+'-S1',line+'-NEW']);
    }
    const originalAfter=await reviewer.request.get(origin+'/api/master/workflow?scope=AB&legacyVersionId=legacy-AB-0');
    assert.deepEqual((await originalAfter.json()).legacyVersion,source);
    assert(await reviewer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
  });
}
