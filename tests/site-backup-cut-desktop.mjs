import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {chromium} from 'playwright';
import {archivePrefix,openArchive,sha} from '../lib/site-backup-format.mjs';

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

export async function verifyDesktopDelivery(t,{site,owner,employee,file,dir,initialDigest,referenceMs}){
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
  const fileSha=await wholeHash(file),size=(await fs.stat(file)).size;
  // Materialize the independently validated, frozen portable members. The
  // bounded Worker below assembles from members, never by slicing a ready file.
  const retained=async(raw,digest)=>{
    assert.equal(sha(raw),digest);
    await site.privateVersions.put('versions/'+site.project+'/'+digest,raw,{onlyIf:{etagDoesNotMatch:'*'}});
  };
  const headerBody=Buffer.concat([archivePrefix(header.length),header]),locator=sha(headerBody);
  await retained(headerBody,locator);
  const source=await openArchive(Readable.toWeb(createReadStream(file)));
  try{
    for(const item of source.manifest.media)await retained(await source.read(item.size),item.sha256);
    for(const item of source.manifest.frames)await retained(await source.read(item.size),item.key.split('/').at(-1).slice(0,-5));
    await source.finish();
  }finally{await source.close();}
  // Same Site/employee/current state, 128 KiB image bytes, distinct IDs to
  // force creation; both paths run the identical equipment PUT handler.
  const photoTimes={legacy:[],admitted:[],packing:[]};
  async function upload(profile,i){
    const data=Buffer.alloc(128*1024,37);data.set([255,216,255]);data.write(profile+'-'+i,8);
    const t0=performance.now(),route=profile==='legacy'?'/synthetic/legacy-photo':'/api/routine-equipment/photo';
    const r=await site.send(route,{method:'PUT',cookie:employee,headers:{'Content-Type':'image/jpeg'},body:data});
    assert.equal(r.status,200);assert.equal((await r.json()).id,sha(data));photoTimes[profile].push(performance.now()-t0);
  }
  for(let i=0;i<12;i++){
    for(const profile of (i%2?['legacy','admitted']:['admitted','legacy']))await upload(profile,i);
  }
  const packStart=performance.now(),batchMs=[];
  let step=await call({action:'pack-begin',digest:locator}),indexCalls=0;
  while(step.indexed<step.members){step=await call({action:'pack-index',offset:step.indexed});indexCalls++;}
  const corrupt=source.manifest.media[0],vkey='versions/'+site.project+'/'+corrupt.sha256;
  const original=await (await site.privateVersions.get(vkey)).arrayBuffer();
  await site.privateVersions.put(vkey,new Uint8Array(corrupt.size));
  const damaged=await site.send('/synthetic/cut',{method:'POST',cookie:owner,body:{action:'pack-advance',job,part:0}});
  assert.equal(damaged.status,409);assert.equal((await damaged.json()).error,'CUT_PACK_MEMBER_HASH');
  await site.privateVersions.put(vkey,original);
  while(!step.fileSha){
    const from=step.part,t0=performance.now();
    [step]=await Promise.all([call({action:'pack-advance',part:from}),...(from<12?[upload('packing',from)]:[])]);
    batchMs.push(performance.now()-t0);
    if(from===0||from===8){await site.config({});assert.deepEqual(await call({action:'pack-advance',part:from}),step);}
  }
  const packed=await call({action:'packed'}),parts=packed.parts;
  assert.equal(packed.manifestSha,digest);assert.equal(packed.fileSha,fileSha);assert.equal(packed.bytes,size);
  const packMs=Math.round(performance.now()-packStart);
  // This is the isolated verifier's explicit promotion after comparing all
  // bytes to its independent frozen corpus. Production has no such bypass.
  await site.db.prepare('INSERT INTO backup_cut_ready VALUES(?,?,?,?,?)').bind(job,digest,fileSha,size,JSON.stringify(parts)).run();
  const fixturePrepareMs=Math.round(performance.now()-prepareStarted);
  const publicExport=await site.send('/api/site-backup?action=export',{method:'POST',cookie:owner});
  assert.equal(publicExport.status,409);assert.equal((await publicExport.json()).error,'BACKUP_SOURCE_CUT_UNAVAILABLE');
  assert(!publicExport.headers.has('Content-Disposition')&&!publicExport.headers.has('X-Backup-Manifest'));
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
      window.transferClock={first:null,last:null,click:null,readyHeaders:null,handoff:null,bytes:0,server:[]};
      document.addEventListener('click',e=>{if(e.target.closest?.('button.sb-primary'))window.transferClock.click=performance.now();},true);
      const click=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){if(this.download)window.transferClock.handoff=performance.now();return click.call(this);};
      window.fetch=async(...args)=>{
        const r=await fetch(...args);
        const action=new URL(r.url,location.href).searchParams.get('action');
        if(action==='ready')window.transferClock.readyHeaders=performance.now();
        if(action==='download-part'){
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
    const third=page.waitForRequest(r=>new URL(r.url()).searchParams.get('part')==='2');
    await button.click();await third;await page.reload();await button.waitFor();
    assert.deepEqual(await call({action:'ready'}),sealed);
    const start=performance.now(),first=page.waitForResponse(r=>new URL(r.url()).searchParams.get('part')==='0');
    const download=page.waitForEvent('download',{timeout:180000});
    await button.click();await first;const headers=performance.now();
    const d=await download;
    // Deliberately select an unusable local destination. The app has only
    // handed the verified Blob to the browser and has no disk-success receipt.
    await assert.rejects(d.saveAs(dir));
    assert.deepEqual(await call({action:'ready'}),sealed);
    const status=await page.locator('.site-backup').innerText();assert.match(status,/完整檔案已交給瀏覽器下載/);assert(!/已儲存至磁碟|已存入電腦/.test(status));
    await d.saveAs(landed);
    assert.equal(await wholeHash(landed),fileSha);assert.equal((await validateFile(landed,digest)).createdAt,cut.cut_at);
    const clock=await page.evaluate(()=>({...window.transferClock,origin:performance.timeOrigin}));assert.equal(clock.bytes,size);
    const partMs=clock.server.sort((a,b)=>a-b);assert.equal(partMs.length,parts.length);
    const verified=performance.now(),receipts=await Promise.all(observations);assert.equal(receipts.length,2);assert(receipts.every(r=>r.cutId===cut.cut_id&&r.manifestSha===digest&&r.fileSha===fileSha));
    t.diagnostic(JSON.stringify({profile:'isolated Chromium 20ms, 20MiB/s',referenceMs,fixturePrepareMs,packMs,clickToFirstBodyMs:Math.round(clock.first-clock.click),readyHeadersToFirstBodyMs:Math.round(clock.first-clock.readyHeaders),effectiveMBps:+(size/1e6/((clock.last-clock.first)/1000)).toFixed(2),photoPutMs:Object.fromEntries(Object.entries(photoTimes).map(([name,v])=>{v.sort((a,b)=>a-b);return [name,{n:v.length,median:+((v[5]+v[6])/2).toFixed(1),p95:+v[11].toFixed(1)}];})),indexCalls,packBatches:batchMs.length,maxPackBatchMs:Math.round(Math.max(...batchMs)),firstBodyToLastMs:Math.round(clock.last-clock.first),effectiveMiBps:+(size/1024**2/((clock.last-clock.first)/1000)).toFixed(2),serverPartMedianMs:partMs[Math.floor(partMs.length/2)],serverPartMaxMs:partMs.at(-1),bytes:size,parts:parts.length,contentChecked:true,interrupted:true,failedSaveKeptReady:true,stableCutAndDigest:true,landedFileSha:fileSha,
      clickToFirstPartHeadersMs:Math.round(headers-start),clickToBrowserHandoffMs:Math.round(clock.handoff-clock.click),clickToVerifiedDiskMs:Math.round(performance.timeOrigin+verified-clock.origin-clock.click)}));
  }finally{await browser.close();}
  await call({action:'cancel'});
  let freed=0,clean=false;
  for(let i=0;i<=parts.length+indexCalls+16;i++){
    const progress=await call({action:'sweep'});freed+=progress.reclaimedBytes;
    if(progress.done){clean=true;break;}
  }
  assert(clean);assert.equal(await site.db.prepare('SELECT job FROM backup_pack WHERE job=?').bind(job).first(),null);
  const conserved=new Map(parts.map(p=>[p.sha,p.bytes]));
  assert.equal(freed,[...conserved.values()].reduce((a,b)=>a+b,0));
  assert.equal((await site.privateVersions.list({prefix:'deliveries/'+site.project+'/'+job+'/'})).objects.length,0);
  const {measurePackScheduling}=await import('./site-backup-pack-scheduling.mjs');
  await measurePackScheduling(t,{site,owner,employee,manifest});
  const {compareArrivals}=await import('./site-backup-arrivals.mjs');
  await compareArrivals(t,{site,owner,employee,manifest,landed});
  return {digest,file:landed};
}
