// Isolated synthetic browser fixture. No site/base URL, credentials, public
// recipient, archive, or upload destination are accepted from the environment.
import {batchBrowser} from './observation-batch-browser.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

export async function cipherBrowser(t,{source,owner,endpoint,observed,folder,manual,standing=false,staff,freshOwner,installRejectedGroup,installReadCap,batches}){
  const token=crypto.randomUUID(),port=manual?(batches?39649:39646):0;
  const manualNames=[];let manualProof;
  const refusalBodies=[];let batchProbe,probeCalls=0,loseInitial=false;
  let calls=0,largestFrame=0,interrupted=false,failures=0;
  let transferChecks=0,afterFrame,denials=0,expired=0,advanced=false;
  const server=createServer(async(req,res)=>{
    try{
      const headers=new Headers(req.headers);
      if(req.headers.host!==new URL(origin).host)return res.writeHead(403).end();
      if(req.url==='/start/'+token&&req.method==='GET'){
        res.writeHead(303,{'set-cookie':owner+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800',location:endpoint,'Cache-Control':'no-store'});return res.end();
      }
      if(manual&&batches&&req.method==='POST'&&req.url==='/fixture-receipt/'+token&&req.headers.origin===origin){
        const name=req.headers['x-synthetic-name'],receipt=req.headers['x-synthetic-proof'];
        if(manualNames.length<128&&typeof name==='string'&&/^observation-[0-9a-f]{32}-[0-9]{1,6}-[a-f0-9-]{36}\.jwel-part$/.test(name)&&!manualNames.includes(name)){
          manualNames.push(name);console.log('SYNTHETIC DISK NAME',name);
        }
        if(typeof receipt==='string'&&/^[0-9a-f]{32} [0-9]{1,10} [0-9a-f]{64}$/.test(receipt))manualProof=receipt.split(' ');
        return res.writeHead(204).end();
      }
      const assets={'/process/site-backup.css':'text/css','/process/site-backup.mjs?v=20261205-owner-capture':'text/javascript'};
      if(standing&&req.method==='GET'&&Object.hasOwn(assets,req.url)){
        return res.writeHead(200,{'Content-Type':assets[req.url]}).end(await fs.readFile('public'+req.url.split('?')[0]));
      }
      const dashboard=standing&&req.method==='GET'&&['/api/site-backup?action=page','/api/site-backup?action=status'].includes(req.url);
      if(!dashboard&&![endpoint,endpoint+'/transfer/worker.js'].includes(req.url)||!['GET','POST'].includes(req.method))return res.writeHead(404).end();
      if(req.method==='POST'){
        if(headers.get('origin')!==origin||headers.get('sec-fetch-site')!=='same-origin'){
          t.diagnostic('synthetic adapter rejected Origin/Sec-Fetch-Site '+String(headers.get('origin')===origin)+'/'+headers.get('sec-fetch-site'));return res.writeHead(403).end();
        }
        headers.set('origin',source.origin);
      }
      // Browser cookie is forwarded as received, without a fallback identity.
      const transfer=headers.get('x-observation-transfer-check')==='1';
      const r=await observed(req.method,headers.get('cookie')||'',Object.fromEntries(headers),req.url),body=await r.text();
      if(headers.get('x-observation-batch-check')==='1'){
        if(r.ok)assert.deepEqual(Object.keys(JSON.parse(body)),['id']);
        if(batchProbe&&++probeCalls===2){await batchProbe();batchProbe=null;}
        return res.writeHead(r.status,Object.fromEntries(r.headers)).end(body);
      }
      if(transfer){
        transferChecks++;
        if(headers.get('cookie')===staff){assert.equal(r.status,403);denials++;}
        if(r.status===401)expired++;
        if(afterFrame){assert(r.ok);await afterFrame();afterFrame=null;}
      }
      if(!r.ok){let reason;try{const e=JSON.parse(body);reason=[e.phase,e.error].join(' ');if(e.error==='OBS_SCOPE_RECORD_VALUES'&&refusalBodies.length<2)refusalBodies.push(e);}catch{}t.diagnostic('fixture HTTP '+r.status+' '+(reason||'refused'));}
      const out=Object.fromEntries(r.headers);delete out['content-length'];
      if(transfer&&r.ok)assert.deepEqual(Object.keys(JSON.parse(body)),['id']);
      if(req.method==='POST'&&r.ok&&!transfer){
        const part=JSON.parse(body);assert.deepEqual(Object.keys(part).sort(),['complete','frame','id','next']);calls++;
        if(loseInitial&&!headers.has('x-observation-continuation')){
          assert(part.id&&part.next&&!part.complete&&!part.frame);loseInitial=false;
          return res.writeHead(200,out).end('{');
        }
        largestFrame=Math.max(largestFrame,part.frame?.length||0);
        if(!batches&&part.frame&&!interrupted&&calls>15&&failures++<3){
          if(failures===3)interrupted=true;
          return res.writeHead(200,out).end('{');
        }
      }
      if(req.url===endpoint&&req.method==='GET'&&r.ok){
        out['content-security-policy']=out['content-security-policy'].replace('worker-src '+source.origin,'worker-src '+origin);
        // Test-only passive heap sample; no changes to page or transport APIs.
        const sample=";const m=document.createElement('p');document.body.append(m);let lo=Infinity,hi=0;setInterval(()=>{const n=performance.memory?.usedJSHeapSize;if(n){lo=Math.min(lo,n);hi=Math.max(hi,n);m.textContent='Lab sampled JS heap '+lo+' / '+hi;}},100);";
        // In manual synthetic QA, only report visible ciphertext filenames and the final
        // public receipt so the harness can open the chosen files on the real download disk.
        const report=manual&&batches?`const notify=async()=>{
          const name=document.querySelector('#batchstatus')?.textContent.match(/^(observation-[^ ]+\\.jwel-part) /)?.[1];
          const proof=document.querySelector('#batchproof')?.textContent.match(/^ID ([a-f0-9]{32}) · ([0-9]+) bytes · SHA-256 chain ([a-f0-9]{64})$/);
          if(name||proof)await fetch('/fixture-receipt/${token}',{method:'POST',headers:name?{'X-Synthetic-Name':name}:{'X-Synthetic-Proof':proof.slice(1).join(' ')}});
        };for(const el of ['#batchstatus','#batchproof'])new MutationObserver(notify).observe(document.querySelector(el),{childList:true,characterData:true,subtree:true});`:'';
        return res.writeHead(r.status,out).end(body.replace('</script>',sample+report+'</script>'));
      }
      res.writeHead(r.status,out).end(body);
    }catch{res.writeHead(500).end();}
  });
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;t.after(()=>{server.closeAllConnections();server.close();});
  const entry=origin+'/start/'+token;let file,proof,heap;
  if(batches&&!manual)return batchBrowser(t,{entry,origin,folder,source,staff,freshOwner,traversalCount:()=>calls,loseInitialResponse:()=>{loseInitial=true;},beforeProbe:fn=>{batchProbe=fn;probeCalls=0;}});
  if(manual){
    const input=path.join(folder,'verified-receipt');
    // Synthetic bootstrap URL is for this disposable local source only.
    console.log('MANAGED SYNTHETIC ENTRY',entry,'PROOF INPUT',input);
    if(batches){
      for(let i=0;i<1200&&!manualProof;i++)await delay(500);
      assert(manualProof,'manual receipt missing');
      const [id,bytes,chain]=manualProof,files=manualNames.map(name=>path.join('/workspace/shared/downloads',name));
      assert(files.length>1);let total=0;
      for(const file of files)total+=(await fs.stat(file)).size;
      assert.equal(total,Number(bytes));
      return {id,files,chain};
    }
    for(let i=0;i<1200;i++){if(await fs.stat(input).catch(()=>null))break;await delay(500);}
    proof=await fs.readFile(input,'utf8');
    const id=proof.match(/ID ([a-f0-9]{32})/)[1];
    file=path.join('/workspace/shared/downloads','observation-'+id+'.jwel');
    for(let i=0;i<80;i++){if(await fs.stat(file).catch(()=>null))break;await delay(500);}
  }else{
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--disable-background-networking']});
    try{
      const context=await browser.newContext({acceptDownloads:true});
      const page=await context.newPage();await page.goto(entry);
      if(standing){
        await page.goto(origin+'/api/site-backup?action=page');
        await page.getByRole('button',{name:'下載備份檔'}).click();
        await page.waitForURL(origin+endpoint);
        const clearReadCap=await installReadCap();
        const terminal=page.waitForResponse(r=>r.url()===origin+endpoint&&r.status()===409,{timeout:120000});
        await page.locator('#start').click();const exhausted=await terminal;
        await page.getByText('未完成 / Chưa hoàn tất: OBS_GRAPH_READ_CALLS',{exact:true}).waitFor();
        assert.equal(await page.locator('#proof').textContent(),'rows / immutable-bodies · HEAD 1 · GET 1 · LIST 62');
        assert(await page.locator('#download').isDisabled());assert(await page.locator('#save').isHidden());
        await clearReadCap(await exhausted.request().headerValue('X-Observation-Continuation'));
        await page.locator('#clear').click();await page.getByText('本機暫存已清除',{exact:false}).waitFor();
        const restoreFixture=await installRejectedGroup();
        const refusal=page.waitForResponse(r=>r.url()===origin+endpoint&&r.status()===409,{timeout:120000});
        await page.locator('#start').click();
        const conflict=await refusal;
        assert.deepEqual(refusalBodies.shift(),{error:'OBS_SCOPE_RECORD_VALUES',phase:'rows',
          classification:{conversion:false,editor:true,other:true,complete:true}});
        await page.getByText('未完成 / Chưa hoàn tất: OBS_SCOPE_RECORD_VALUES',{exact:true}).waitFor();
        assert.equal(await page.locator('#proof').textContent(),
          '編輯器 / Trình biên tập · 其他 / Khác · 此群組已查完 / Đã xét hết nhóm này');
        assert(await page.locator('#download').isDisabled());assert(await page.locator('#save').isHidden());
        await page.locator('#inventory').check();
        const sampled=page.waitForResponse(r=>r.url()===origin+endpoint&&r.status()===409,{timeout:120000});
        await page.locator('#start').click();
        const diagnostic=await sampled,body=refusalBodies.shift();
        assert.deepEqual(Object.keys(body).sort(),['classification','error','inventory','phase']);
        assert.deepEqual(Object.keys(body.inventory),['current','history']);
        assert.deepEqual(body.inventory.current.values,{conversion:false,editor:true,other:true,complete:true});
        assert(body.inventory.history.legacySources.editor);assert(body.inventory.history.allocations.other);
        for(const portion of Object.values(body.inventory))for(const flag of Object.values(portion)){
          assert.deepEqual(Object.keys(flag).sort(),['complete','conversion','editor','other']);
          assert(Object.values(flag).every(v=>typeof v==='boolean'));
        }
        await page.getByText(/歷史 \/ Lịch sử · 分配/).waitFor();
        assert(await page.locator('#download').isDisabled());assert(await page.locator('#save').isHidden());
        await page.locator('#inventory').uncheck();
        await restoreFixture(await diagnostic.request().headerValue('X-Observation-Continuation'));
        await page.locator('#clear').click();await page.getByText('本機暫存已清除',{exact:false}).waitFor();
      }
      await page.locator('#start').click();await page.locator('#status').filter({hasText:'未完成'}).waitFor({timeout:90000});
      assert.match(await page.locator('#status').textContent(),/LOCAL_CAPTURE_FAILED/);
      await page.reload();await page.locator('#start').click();await page.locator('#download:enabled').waitFor({timeout:300000});
      proof=await page.locator('#proof').textContent();heap=await page.getByText('Lab sampled JS heap').textContent();
      await page.locator('#download').click();await page.locator('#save:visible').waitFor({timeout:120000});
      const ticketURL=await page.locator('#save').getAttribute('href');
      const stranger=await page.context().newPage();
      const direct=await stranger.goto(origin+new URL(ticketURL,origin).pathname);
      assert.equal(direct.status(),403);await stranger.close();
      if(process.env.OBSERVATION_CIPHER_SCALE!=='1'){
        await page.context().clearCookies();
        await page.locator('#save').click();
        await page.getByText('LOCAL_DOWNLOAD_REFUSED',{exact:true}).waitFor();
        await page.goto(entry);await page.locator('#start').click();await page.locator('#download:enabled').waitFor();
        await page.locator('#download').click();await page.locator('#save:visible').waitFor();
      }
      if(standing){
        const interrupt=async change=>{
          afterFrame=change;
          const attempt=page.waitForEvent('download');await page.locator('#save').click();
          assert(await(await attempt).failure());
        };
        const rearm=async()=>{
          await page.goto(entry);await page.locator('#start').click();await page.locator('#download:enabled').waitFor();
          await page.locator('#download').click();await page.locator('#save:visible').waitFor();
        };
        await interrupt(async()=>{
          const sep=staff.indexOf('=');
          await context.addCookies([{name:staff.slice(0,sep),value:staff.slice(sep+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
        });
        assert.equal(denials,1);
        await rearm();
        await interrupt(()=>source.config({OBS_TEST_CLOCK_MS:9*3600000}));
        assert.equal(expired,1);
        await source.config({OBS_TEST_CLOCK_MS:0});await rearm();
        afterFrame=async()=>{await source.config({OBS_TEST_CLOCK_MS:70*60000});advanced=true;};
      }
      const done=page.waitForEvent('download',{timeout:120000});await page.locator('#save').click();
      const download=await done;file=path.join(folder,download.suggestedFilename());await download.saveAs(file);
      assert.equal(await download.failure(),null);
      if(process.env.OBSERVATION_CIPHER_SCALE!=='1'){
        const replay=await page.context().newPage();
        const reused=await replay.goto(origin+new URL(await page.locator('#save').getAttribute('href'),origin).pathname,{referer:origin+endpoint});
        assert.equal(reused.status(),403);await replay.close();
      }
      await page.locator('#clear').click();await page.getByText('本機暫存已清除',{exact:false}).waitFor();
    }finally{await browser.close();}
  }
  const match=proof.match(/ID ([0-9a-f]{32}) · (\d+) bytes · SHA-256 chain ([a-f0-9]{64})/);
  assert(match);assert.equal((await fs.stat(file)).size,Number(match[2]));assert(interrupted);
  if(standing&&!manual)assert(denials===1&&expired===1&&advanced&&transferChecks>6);
  return {file,id:match[1],chain:match[3],calls,largestFrame,heap,transferChecks,denials,expired,advanced};
}
