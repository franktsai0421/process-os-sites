// Isolated synthetic browser fixture. No site/base URL, credentials, public
// recipient, archive, or upload destination are accepted from the environment.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

export async function cipherBrowser(t,{source,owner,endpoint,observed,folder,manual}){
  const token=crypto.randomUUID(),port=manual?39646:0;
  let calls=0,largestFrame=0,interrupted=false,failures=0;
  const server=createServer(async(req,res)=>{
    try{
      const headers=new Headers(req.headers);
      if(req.headers.host!==new URL(origin).host)return res.writeHead(403).end();
      if(req.url==='/start/'+token&&req.method==='GET'){
        res.writeHead(303,{'set-cookie':owner+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800',location:endpoint,'Cache-Control':'no-store'});return res.end();
      }
      if(![endpoint,endpoint+'/transfer/worker.js'].includes(req.url)||!['GET','POST'].includes(req.method))return res.writeHead(404).end();
      if(req.method==='POST'){
        if(headers.get('origin')!==origin||headers.get('sec-fetch-site')!=='same-origin')return res.writeHead(403).end();
        headers.set('origin',source.origin);
      }
      // Browser cookie is forwarded as received, without a fallback identity.
      const r=await observed(req.method,headers.get('cookie')||'',Object.fromEntries(headers),req.url),body=await r.text();
      if(!r.ok){let reason;try{const e=JSON.parse(body);reason=[e.phase,e.error].join(' ');}catch{}t.diagnostic('fixture HTTP '+r.status+' '+(reason||'refused'));}
      const out=Object.fromEntries(r.headers);delete out['content-length'];
      if(req.method==='POST'&&r.ok){
        const part=JSON.parse(body);assert.deepEqual(Object.keys(part).sort(),['complete','frame','id','next']);calls++;
        largestFrame=Math.max(largestFrame,part.frame?.length||0);
        if(part.frame&&!interrupted&&calls>15&&failures++<3){
          if(failures===3)interrupted=true;
          return res.writeHead(200,out).end('{');
        }
      }
      if(req.url===endpoint&&req.method==='GET'&&r.ok){
        out['content-security-policy']=out['content-security-policy'].replace('worker-src '+source.origin,'worker-src '+origin);
        // Test-only passive heap sample; no changes to page or transport APIs.
        const sample=";const m=document.createElement('p');document.body.append(m);let lo=Infinity,hi=0;setInterval(()=>{const n=performance.memory?.usedJSHeapSize;if(n){lo=Math.min(lo,n);hi=Math.max(hi,n);m.textContent='Lab sampled JS heap '+lo+' / '+hi;}},100);";
        return res.writeHead(r.status,out).end(body.replace('</script>',sample+'</script>'));
      }
      res.writeHead(r.status,out).end(body);
    }catch{res.writeHead(500).end();}
  });
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;t.after(()=>{server.closeAllConnections();server.close();});
  const entry=origin+'/start/'+token;let file,proof,heap;
  if(manual){
    const input=path.join(folder,'verified-receipt');
    // Synthetic bootstrap URL is for this disposable local source only.
    console.log('MANAGED SYNTHETIC ENTRY',entry,'PROOF INPUT',input);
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
  return {file,id:match[1],chain:match[3],calls,largestFrame,heap};
}
