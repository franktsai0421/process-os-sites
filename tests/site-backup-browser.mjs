import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {archivePrefix,bytes,columns,end,format,schema} from '../lib/site-backup-format.mjs';
import {chromium} from 'playwright';
import {createRootEntryFixture} from './root-entry-native-fixture.mjs';

const fixture=await createRootEntryFixture({programCommit:process.env.PROCESS_PROGRAM_COMMIT,syntheticBindings:{PROCESS_IMPORT_ENABLED:'0',PROCESS_IMPORT_OWNER_ID:'frank',WEB_FEEDBACK_ENABLED:'1',PROCESS_SESSION_SECRET:randomUUID()}});
let browser;
try{
  const password=randomUUID(),users=['frank','manager'].map(id=>({id,name:'Synthetic',password,role:'admin',enabled:true,inheritRole:true}));
  const state={platformUsers:JSON.stringify(users),processCustomRoles:'[]',processRoleTemplateOverrides:'{}',processAccessControl:'{"schemaVersion":2,"primaryAdminId":"frank","audit":[]}',masterDataControl:'{"active":{"AB":{"products":[],"lines":[],"categoryGroups":[]},"C":{"products":[],"lines":[],"categoryGroups":[]},"PROCESS":{}},"versions":[]}',processMasterData:'{}',bomOverrides:'{"replaceAll":true,"data":{}}'};
  await fixture.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(state),'synthetic').run();
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:fs.existsSync('/usr/bin/chromium')?{executablePath:'/usr/bin/chromium'}:{}),args:['--disable-background-networking']});
  for(const [id,lang,width] of [['frank','zh',1440],['frank','vi',390],['manager','zh',1440]]){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===fixture.url.origin?route.continue():route.abort());
    await context.addInitScript(locale=>localStorage.setItem('processUILanguage',locale),lang);
    const page=await context.newPage();page.setDefaultTimeout(15000);
    const failures=[];page.on('response',async response=>{if(response.url().includes('/api/site-backup')&&!response.ok())failures.push([response.status(),(await response.json().catch(()=>({}))).error]);});page.on('pageerror',error=>failures.push([error.name,error.message]));
    await page.goto(fixture.url.origin+'/login?view=data&dataTab=users');await page.locator('#id').fill(id);await page.locator('#password').fill(password);await page.locator('.site-entry-submit').click();
    await page.locator('.process-data-tabs #wf-admin-tab').waitFor();
    const link=page.locator('.process-data-tabs [data-tab=site-backup]');
    if(id==='manager'){assert.equal(await link.count(),0);await context.close();continue;}
    assert.equal(await link.evaluate(n=>n.previousElementSibling?.dataset.tab),'web-feedback');
    await link.click();await page.locator('.sb-grid .sb-card').first().waitFor();
    assert.equal(new URL(page.url()).searchParams.get('dataTab'),'site-backup');
    assert.equal(await page.locator('.sb-card').count(),2);
    assert.equal(await page.locator('.site-backup input[type=radio]:checked').count(),0);
    const layout=await page.locator('.sb-grid').evaluate(n=>({cols:getComputedStyle(n).gridTemplateColumns.split(' ').length,overflow:n.scrollWidth>n.clientWidth+1}));
    assert.equal(layout.cols,width===390?1:2);assert.equal(layout.overflow,false);
    const downloads=[];page.on('download',d=>downloads.push(d));
    const denied=page.waitForResponse(r=>r.url().endsWith('/api/site-backup?action=export'));
    await page.locator('.sb-card').first().getByRole('button').click();
    const blocked=await denied;assert.equal(blocked.status(),409);assert.equal((await blocked.json()).error,'BACKUP_SOURCE_CUT_UNAVAILABLE');
    await page.getByText(/未產生備份檔|Chưa tạo tệp sao lưu/).waitFor();assert.equal(downloads.length,0);
    const current=await (await page.request.get(fixture.url.origin+'/api/site-backup?action=status')).json();
    const tables=Object.fromEntries(Object.keys(columns).map(name=>[name,[]]));
    tables.shared_state=[{id:1,revision:1,values:JSON.stringify({...state,platformUsers:JSON.stringify(users.map(({password,...portable})=>portable))}),updated_at:'synthetic'}];
    const header=bytes(JSON.stringify({format,schema,site:{project:current.project,origin:fixture.url.origin},program:current.program,createdAt:new Date().toISOString(),tables,documents:{},media:[],frames:[]}));
    const independentFile=Buffer.concat([archivePrefix(header.length),header,bytes(end(2))]);
    await page.locator('input[value=same-site]').check();await page.locator('.sb-file input').setInputFiles({name:'synthetic.backup',mimeType:'application/octet-stream',buffer:independentFile});
    await page.locator('.sb-card').last().locator('button.sb-primary').click();
    const dialog=page.locator('.sb-dialog[open]');await dialog.waitFor().catch(async()=>{throw Error('Preview dialog missing '+JSON.stringify([failures,await page.locator('.sb-message').allTextContents()]));});assert(await dialog.locator('.sb-primary').isDisabled());
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    const title=await page.locator('.site-backup h1').textContent();assert.equal(title,lang==='vi'?'Sao lưu và khôi phục dữ liệu':'資料備份與還原');
    if(lang==='zh'){
      // A transport may end short without throwing. Even a forged trailing
      // marker in the last received bytes must not yield a completed file.
      const run='00000000-0000-4000-8000-000000000000';
      await page.route('**/api/site-backup?action=export',route=>route.fulfill({status:200,
        headers:{'Content-Type':'application/octet-stream','X-Backup-Bytes':'4000','X-Backup-Run':run},body:'\nPROCESS-OS-BACKUP-COMPLETE/2\n'}));
      let downloads=0;page.on('download',()=>downloads++);
      await page.locator('.sb-card').first().getByRole('button').click();
      await page.getByText('BACKUP_TRUNCATED',{exact:false}).waitFor();
      assert((await page.locator('.sb-message').allTextContents()).some(text=>text.includes(run)));assert.equal(downloads,0);
    }
    console.log('PASS',lang,width,'actual menu → source-cut denial → independent V2 same-site preview → disabled recovery');
    await context.close();
  }
}finally{await browser?.close();await fixture.close();}
