import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
export async function batchBrowser(t,{entry,origin,folder,source,staff,beforeProbe,loseInitialResponse,freshOwner,traversalCount}){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--disable-background-networking']});
  try{
    const context=await browser.newContext({acceptDownloads:true});let page=await context.newPage();
    const quotaControl=await context.newPage(),cdp=await context.newCDPSession(quotaControl),quota=2*1024**2;
    await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:quota});
    const errors=[];let start,save,ack,input,status;
    function attachControls(){
      page.on('dialog',d=>d.accept());page.on('pageerror',e=>errors.push(e.message));
      start=page.locator('#batch');save=page.locator('#batchsave');ack=page.locator('#ack');
      input=page.locator('#diskhash');status=page.locator('#batchstatus');
    }
    attachControls();await page.bringToFront();await page.goto(entry);
    await page.locator('#start').click();await page.getByText(/LOCAL_DISK_FULL/).waitFor({timeout:180000});
    async function measurements(){
      return page.evaluate(async()=>{
        const estimate=await navigator.storage.estimate(),root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('process-observation-cipher-v1');
        let files=0,bytes=0;for await(const [name,f] of dir.entries())if(name.startsWith('part-')){files++;bytes+=(await f.getFile()).size;}
        return {usage:estimate.usage,quota:estimate.quota,opfsCipherFiles:files,opfsCipherBytes:bytes};
      });
    }
    const before=await measurements();assert(before.opfsCipherFiles>0);
    const effective=await cdp.send('Storage.getUsageAndQuota',{origin});assert(effective.overrideActive);assert.equal(effective.quota,quota);
    t.diagnostic('Isolated DevTools enforced limit and usage '+JSON.stringify({quota,usage:effective.usage}));
    t.diagnostic('Synthetic quota refusal '+JSON.stringify(before));
    const checkpoint=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('process-observation-batch-v1:')))));
    // Lose the very first response after the server processed it. No cursor
    // exists locally, so only a subsequent explicit new-start click may retry.
    let newCaptures=0;
    context.on('request',r=>{
      if(r.method()==='POST'&&r.url()===origin+'/api/site-backup-observation'&&!r.headers()['x-observation-continuation'])newCaptures++;
    });
    loseInitialResponse();await start.click();await status.filter({hasText:'LOCAL_CAPTURE_FAILED'}).waitFor();
    assert.equal(newCaptures,1);assert.equal(await checkpoint(),null);assert(await start.filter({hasText:'開始新的分批擷取'}).isVisible());
    assert.equal(await page.locator('#batchproof').textContent(),'');newCaptures=0;
    const files=[];let proof;
    for(let batch=0;batch<100;batch++){
      if(batch===1){
        const accepted=await checkpoint();assert(accepted.base.count>0&&!accepted.pending);
        const starts=newCaptures;assert.equal(starts,1);
        let reads=0;
        const interrupted=page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&
          r.url()===origin+'/api/site-backup-observation'&&!!r.request().headers()['x-observation-continuation']&&++reads===3);
        const dashboard=await context.newPage();await dashboard.goto(origin+'/api/site-backup?action=page');
        await page.bringToFront();await start.click();await interrupted;await page.close();
        page=dashboard;attachControls();await page.getByRole('button',{name:'下載備份檔'}).click();
        await start.filter({hasText:'繼續這次擷取'}).waitFor();
        assert.deepEqual(await checkpoint(),accepted);assert.equal(await page.locator('#batchproof').textContent(),'');
        assert.equal(newCaptures,starts);
        t.diagnostic('Closed the page during next-batch preparation; same capture ID and acknowledged cursor retained');
      }
      await start.click();
      await page.waitForFunction(()=>!document.querySelector('#batch').disabled&&(!document.querySelector('#batchsave').hidden||document.querySelector('#batchstatus').textContent.includes('未完成')),{},{timeout:300000});
      assert(await save.isVisible(),JSON.stringify([await status.textContent(),errors]));
      if(batch===0){
        const stranger=await context.newPage();
        const denied=await stranger.goto(new URL(await save.getAttribute('href'),origin).href);
        assert.equal(denied.status(),403);await stranger.close();
        // Revoke during streaming, after the first authenticated pull, not
        // while building the batch. Native download must report failure.
        beforeProbe(async()=>{await source.config({OBS_TEST_CLOCK_MS:9*3600000});});
        const interrupted=page.waitForEvent('download');await save.click();assert(await(await interrupted).failure());
        await source.config({OBS_TEST_CLOCK_MS:0});await page.reload();
        assert.equal((await checkpoint()).base.count,0);await start.click();await save.waitFor({timeout:180000});
        const pendingBeforeRenew=await checkpoint();
        const before=traversalCount(),oldUrl=new URL(await save.getAttribute('href'),origin).href;
        if(process.env.OBSERVATION_CIPHER_SCALE!=='1'){
          // Real page and service-worker clocks. Do not extend or mock ticket lifetime.
          await save.waitFor({state:'hidden',timeout:65000});
          await status.filter({hasText:'連結已過期'}).waitFor();
          const probe=await context.newPage();
          const expired=await probe.goto(oldUrl,{referer:origin+'/api/site-backup-observation'});
          assert.equal(expired.status(),403);await probe.close();
        }
        const renewStarted=performance.now();await start.click();await page.waitForFunction(old=>!document.querySelector('#batchsave').hidden&&
          document.querySelector('#batchsave').href!==old,oldUrl);
        assert.deepEqual(await checkpoint(),pendingBeforeRenew);assert.equal(traversalCount(),before);
        t.diagnostic('Identical pending filename, digest and cursor; ticket renewed in '+Math.round(performance.now()-renewStarted)+' ms with zero traversal pages');
      }
      const download=async()=>{
        const event=page.waitForEvent('download');await save.click();return event;
      };
      let landed=await download(),failure=await landed.failure();
      if(failure==='canceled'){
        // A native download can be canceled without delivering its file.
        // Explicitly rearm once through the UI. Never credit the failed attempt.
        const before=await checkpoint();assert(before.pending&&!before.base.complete);
        t.diagnostic('Native transfer canceled at batch '+batch+'; retrying the unacknowledged batch once');
        await page.bringToFront();await start.click();await save.waitFor({timeout:180000});
        assert.deepEqual(await checkpoint(),before);
        landed=await download();failure=await landed.failure();
      }
      assert.equal(failure,null,'Native transfer must land before acknowledgment at batch '+batch);
      const file=path.join(folder,landed.suggestedFilename());await landed.saveAs(file);
      const bytes=await fs.readFile(file),digest=createHash('sha256').update(bytes).digest('hex');
      assert(bytes.length<=28*1024**2+1);
      const pending=(await checkpoint()).pending;assert.equal(bytes.length,pending.bytes);assert.equal(digest,pending.digest);assert.equal(landed.suggestedFilename(),pending.name);files.push(file);
      if(batch===0){
        const before=traversalCount(),accepted=await checkpoint(),split=staff.indexOf('=');
        await context.addCookies([{name:staff.slice(0,split),value:staff.slice(split+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
        await start.click();await status.filter({hasText:'OBS_CONTINUATION'}).waitFor();
        assert(await save.isHidden());assert.deepEqual(await checkpoint(),accepted);assert.equal(traversalCount(),before);
        await page.goto(entry);await input.fill('0'.repeat(64));await ack.click();
        await status.filter({hasText:'LOCAL_DISK_HASH_MISMATCH'}).waitFor();assert.equal((await checkpoint()).base.count,0);
        const sep=staff.indexOf('=');await context.addCookies([{name:staff.slice(0,sep),value:staff.slice(sep+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
        await input.fill(digest);await ack.click();await status.filter({hasText:'OBS_CONTINUATION'}).waitFor();
        assert.equal((await checkpoint()).base.count,0);await page.goto(entry);
      }
      await input.fill(digest);await ack.click();await page.waitForFunction(()=>!document.querySelector('#diskhash').value);
      if((await checkpoint()).base.complete){proof=await page.locator('#batchproof').textContent();break;}
    }
    const match=proof?.match(/ID ([0-9a-f]{32}) · (\d+) bytes · SHA-256 chain ([a-f0-9]{64})/);assert(match);
    assert(files.length>=2&&Number(match[2])>quota);assert.equal(newCaptures,1);
    const enforced=await cdp.send('Storage.getUsageAndQuota',{origin});assert(enforced.overrideActive);assert.equal(enforced.quota,quota);
    const after=await measurements();assert.equal(after.opfsCipherFiles,before.opfsCipherFiles);assert.equal(after.opfsCipherBytes,before.opfsCipherBytes);
    const journal=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('process-observation-batch-v1:')).map(([,v])=>v.length));
    assert(journal.length===1&&journal[0]<18000);
    t.diagnostic('Synthetic disk-confirmed batches '+JSON.stringify({parts:files.length,bytes:Number(match[2]),journalChars:journal[0],...after}));
    await page.evaluate(()=>{
      const key=Object.keys(localStorage).find(k=>k.startsWith('process-observation-batch-v1:'));
      const s=JSON.parse(localStorage.getItem(key));s.base.count=-1;localStorage.setItem(key,JSON.stringify(s));
    });
    await page.reload();await start.click();await status.filter({hasText:'LOCAL_CHECKPOINT'}).waitFor();
    assert.equal(await page.locator('#batchproof').textContent(),'');
    // Reproduce losing the whole process with a ready first batch still in
    // memory. The earlier completed capture above remains a separate fixture.
    await page.locator('#newbatch').click();await start.filter({hasText:'開始新的分批擷取'}).waitFor();
    let lostDownloads=0;page.on('download',()=>lostDownloads++);
    await start.click();await save.waitFor({timeout:180000});
    const unfinished=await checkpoint();
    assert(unfinished.base.id!==match[1]&&unfinished.base.count===0&&unfinished.pending.bytes>0);
    assert.equal(lostDownloads,0);assert.equal(await page.locator('#batchproof').textContent(),'');
    await browser.close();
    const replacement=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--disable-background-networking']});
    try{
      const fresh=await replacement.newContext(),p=await fresh.newPage(),route=origin+'/api/site-backup-observation';
      const noLogin=await fresh.request.get(route);assert.equal(noLogin.status(),401);
      const issued=await freshOwner(),sep=issued.indexOf('=');
      await fresh.addCookies([{name:issued.slice(0,sep),value:issued.slice(sep+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
      const begin=traversalCount();await p.goto(origin+'/api/site-backup?action=page');
      await p.getByRole('button',{name:'下載備份檔'}).click();
      assert(await p.locator('#batch').filter({hasText:'開始新的分批擷取'}).isVisible());
      assert.equal(await p.locator('#batchproof').textContent(),'');
      assert.equal(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('process-observation-batch-v1:')).length),0);
      for(const cursor of [unfinished.base.cursor,unfinished.pending.next.cursor]){
        const result=await p.evaluate(async cursor=>{
          const r=await fetch(location.pathname,{method:'POST',headers:{'X-Observation-Scope':'v150-portable-business-v2',
            'X-Observation-Destination':'private-offline-test-frank-capture','X-Observation-Continuation':cursor,'X-Observation-Batch-Check':'1'}});
          return {status:r.status,body:await r.json()};
        },cursor);
        assert.deepEqual(result.body,{error:'OBS_CONTINUATION',phase:'continuation'});assert.equal(result.status,409);
      }
      assert.equal(traversalCount(),begin);
      t.diagnostic('Fresh browser process and independent Frank login could not resume either old cursor or start a capture on navigation');
    }finally{await replacement.close();}
    return {files,id:match[1],chain:match[3]};
  }finally{await browser.close();}
}
