import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {chromium} from 'playwright';
import {openArchive,sha} from '../lib/site-backup-format.mjs';

async function validateFile(file,digest){
  const archive=await openArchive(Readable.toWeb(createReadStream(file)));
  try{
    assert.equal(archive.version,2);assert.equal(archive.digest,digest);
    for(const item of archive.manifest.media)assert.equal(sha(await archive.read(item.size)),item.sha256);
    for(const f of archive.manifest.frames)assert.equal(sha(await archive.read(f.size)),f.key.split('/').at(-1).slice(0,-5));
    await archive.finish();return archive.manifest;
  }finally{await archive.close();}
}

async function wholeHash(file){
  const h=createHash('sha256');for await(const part of createReadStream(file))h.update(part);return h.digest('hex');
}

export async function verifyDesktopDelivery(t,{site,owner,file,dir,initialDigest}){
  // Freeze the synthetic fixture (no writers), verify the ENTIRE legacy V2
  // corpus, then publish its known immutable bytes to the experimental reader.
  // This is explicitly not a production enrollment/publisher implementation.
  const prepareStarted=performance.now();
  const manifest=await validateFile(file,initialDigest);
  for(const sql of (await fs.readFile('lib/site-backup-cut-schema.sql','utf8')).split('--> statement-breakpoint'))await site.db.prepare(sql.trim()).run();
  await site.db.prepare('INSERT INTO backup_cut_site VALUES(1,?,?)').bind(site.project,site.values.PROCESS_PROGRAM_COMMIT).run();
  const job=randomUUID(),call=async args=>{
    const r=await site.send('/synthetic/cut',{method:'POST',cookie:owner,body:{job,...args}});
    assert.equal(r.status,200);return r.json();
  };
  const cut=await call({action:'pin'}),oldHeader=Buffer.from(JSON.stringify(manifest));
  manifest.createdAt=cut.cut_at;
  const header=Buffer.from(JSON.stringify(manifest));assert.equal(header.length,oldHeader.length);
  const fd=await fs.open(file,'r+');
  try{const write=await fd.write(header,0,header.length,'PROCESS-OS-BACKUP/2\n00000000\n'.length);assert.equal(write.bytesWritten,header.length);await fd.sync();}finally{await fd.close();}
  const digest=sha(header);await validateFile(file,digest);
  const parts=[],fileSha=await wholeHash(file),size=(await fs.stat(file)).size;
  for await(const raw of createReadStream(file,{highWaterMark:4*1024**2})){
    const h=sha(raw);await site.privateVersions.put('deliveries/'+site.project+'/'+job+'/'+h,raw,{onlyIf:{etagDoesNotMatch:'*'}});
    parts.push({sha:h,bytes:raw.length});
  }
  await site.db.prepare('INSERT INTO backup_cut_ready VALUES(?,?,?,?,?)').bind(job,digest,fileSha,size,JSON.stringify(parts)).run();
  const fixturePrepareMs=Math.round(performance.now()-prepareStarted);
  const sealed=await call({action:'ready'});
  assert.equal(sealed.cutId,cut.cut_id);assert.equal(sealed.fileSha,fileSha);
  const landed=path.join(dir,'verified-desktop.backup');
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--disable-background-networking']});
  try{
    const context=await browser.newContext({acceptDownloads:true});
    const [name,...rest]=owner.split('=');await context.addCookies([{name,value:rest.join('='),url:site.localUrl}]);
    const page=await context.newPage(),client=await context.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions',{offline:false,latency:20,downloadThroughput:20*1024**2,uploadThroughput:-1});
    await page.addInitScript(()=>{
      const fetch=window.fetch.bind(window),original=ReadableStreamDefaultReader.prototype.read,marked=new WeakMap();
      window.transferClock={first:null,last:null,bytes:0,server:[]};
      window.fetch=async(...args)=>{
        const r=await fetch(...args);
        if(new URL(r.url,location.href).searchParams.get('action')==='download-part'){
          const timing=r.headers.get('Server-Timing');if(timing)window.transferClock.server.push(Number(timing.split('=')[1]));
          const get=r.body.getReader.bind(r.body);r.body.getReader=(...args)=>{const reader=get(...args);marked.set(reader,true);return reader;};
        }
        return r;
      };
      ReadableStreamDefaultReader.prototype.read=async function(...args){
        const out=await original.apply(this,args);
        if(marked.has(this)&&out.value?.length){const c=window.transferClock,now=performance.now();c.first??=now;c.last=now;c.bytes+=out.value.length;}
        return out;
      };
    });
    const observations=[];page.on('response',res=>{
      const u=new URL(res.url());if(u.searchParams.get('action')==='ready')observations.push(res.json());
    });
    const button=page.getByRole('button',{name:'下載備份檔'});
    const open=async()=>{await page.goto(site.localUrl+'/api/site-backup?action=page');await button.waitFor();};
    await open();
    // Interrupt a real in-progress fetch and unload the page. No restart or
    // reissue of the ready job is needed to retrieve the same immutable bytes.
    const second=page.waitForRequest(r=>new URL(r.url()).searchParams.get('part')==='1');
    await button.click();await second;await page.reload();await button.waitFor();
    assert.deepEqual(await call({action:'ready'}),sealed);
    const start=performance.now(),first=page.waitForResponse(r=>new URL(r.url()).searchParams.get('part')==='0');
    const download=page.waitForEvent('download',{timeout:180000});
    await button.click();await first;const headers=performance.now();
    const d=await download,handed=performance.now();
    // Deliberately select an unusable local destination. The app has only
    // handed the verified Blob to the browser and has no disk-success receipt.
    await assert.rejects(d.saveAs(dir));
    assert.deepEqual(await call({action:'ready'}),sealed);
    const status=await page.locator('.site-backup').innerText();assert.match(status,/完整檔案已交給瀏覽器下載/);assert(!/已儲存至磁碟|已存入電腦/.test(status));
    await d.saveAs(landed);
    assert.equal(await wholeHash(landed),fileSha);assert.equal((await validateFile(landed,digest)).createdAt,cut.cut_at);
    const clock=await page.evaluate(()=>window.transferClock);assert.equal(clock.bytes,size);
    const partMs=clock.server.sort((a,b)=>a-b);assert.equal(partMs.length,parts.length);
    const verified=performance.now(),receipts=await Promise.all(observations);assert.equal(receipts.length,2);assert(receipts.every(r=>r.cutId===cut.cut_id&&r.manifestSha===digest&&r.fileSha===fileSha));
    t.diagnostic(JSON.stringify({profile:'isolated Chromium 20ms, 20MiB/s',fixturePrepareMs,firstBodyToLastMs:Math.round(clock.last-clock.first),effectiveMiBps:+(size/1024**2/((clock.last-clock.first)/1000)).toFixed(2),serverPartMedianMs:partMs[Math.floor(partMs.length/2)],serverPartMaxMs:partMs.at(-1),bytes:size,parts:parts.length,contentChecked:true,interrupted:true,failedSaveKeptReady:true,stableCutAndDigest:true,landedFileSha:fileSha,
      clickToFirstPartHeadersMs:Math.round(headers-start),clickToBrowserHandoffMs:Math.round(handed-start),clickToVerifiedDiskMs:Math.round(verified-start)}));
  }finally{await browser.close();}
  return {digest,file:landed};
}
