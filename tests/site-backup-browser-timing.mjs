// Real loopback HTTP and a real Chromium download. Probe the response reader
// to distinguish headers/first bytes/last bytes. No Playwright route.fulfill
// interception, full-body buffering proxy or synthetic response timestamps.
import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {performance} from 'node:perf_hooks';
import {chromium} from 'playwright';
import {openArchive} from '../lib/site-backup-format.mjs';

function observeDownload(){
  const trace=window.backupTiming={};
  document.addEventListener('click',event=>{
    if(event.target.closest('.sb-card:first-child button'))trace.click=performance.now();
  },true);
  const fetchOriginal=window.fetch.bind(window);
  window.fetch=async(...args)=>{
    const response=await fetchOriginal(...args);
    if(new URL(args[0],location.href).searchParams.get('action')!=='export')return response;
    trace.headers=performance.now();
    // The native UI only consumes the response body once, via blob().
    const reader=response.body.getReader();
    const body=new ReadableStream({async pull(controller){
      const {value,done}=await reader.read();
      if(done){controller.close();return;}
      const time=performance.now();
      trace.first??=time;trace.last=time;controller.enqueue(value);
    },cancel(reason){return reader.cancel(reason);}});
    return new Response(body,{headers:response.headers,status:response.status});
  };
  const original=URL.createObjectURL.bind(URL);
  URL.createObjectURL=blob=>{trace.handoff=performance.now();return original(blob);};
}

export async function measureBrowserBackup(origin,ownerCookie){
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--disable-background-networking']});
  try{
    const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});
    const i=ownerCookie.indexOf('=');
    await context.addCookies([{url:origin,name:ownerCookie.slice(0,i),value:ownerCookie.slice(i+1)}]);
    await context.addInitScript(observeDownload);
    const page=await context.newPage(),client=await context.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions',{offline:false,latency:20,downloadThroughput:20*1024**2,uploadThroughput:-1});
    await page.goto(origin+'/api/site-backup?action=page');
    const download=page.waitForEvent('download',{timeout:150000}),response=page.waitForResponse(r=>r.url().endsWith('action=export'),{timeout:150000});
    await page.locator('.sb-card').first().getByRole('button').click();
    const file=await download;assert.equal(await file.failure(),null);
    const result=await response,expected=result.headers()['x-backup-manifest'],filename=await file.path(),bytes=(await stat(filename)).size;
    assert.equal(String(bytes),result.headers()['x-backup-bytes']);
    const trace=await page.evaluate(()=>window.backupTiming);
    assert(trace.click<=trace.headers&&trace.headers<=trace.first&&trace.first<trace.last&&trace.last<=trace.handoff);
    const archive=await openArchive(Readable.toWeb(createReadStream(filename)));
    const sha=b=>createHash('sha256').update(b).digest('hex');
    try{
      assert.equal(archive.version,2);assert.equal(archive.digest,expected);
      for(const item of archive.manifest.media)assert.equal(sha(await archive.read(item.size)),item.sha256);
      for(const frame of archive.manifest.frames)assert.equal(sha(await archive.read(frame.size)),frame.key.split('/').at(-1).slice(0,-5));
      await archive.finish();
    }finally{await archive.close();}
    // Epoch clocks are sampled on the same machine. Only the click→disk
    // validation interval crosses processes. Time origin has sub-ms rounding.
    const clickEpoch=await page.evaluate(()=>performance.timeOrigin+window.backupTiming.click);
    // V150 never accepts or marks a durable job ready. A successor must
    // populate those intervals from real acceptance and readiness receipts.
    return {bytes,clickToJobAcceptedMs:null,readyToFirstByteMs:null,clickToHeadersMs:Math.round(trace.headers-trace.click),
      headersToFirstMs:Math.round(trace.first-trace.headers),firstToLastMs:Math.round(trace.last-trace.first),
      clickToBrowserHandoffMs:Math.round(trace.handoff-trace.click),clickToVerifiedOnDiskMs:Math.round(performance.timeOrigin+performance.now()-clickEpoch),
      effectiveMiBps:Number((bytes/1024**2/((trace.last-trace.first)/1000)).toFixed(2))};
  }finally{await browser.close();}
}
