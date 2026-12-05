import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {archivePrefix,sha} from '../lib/site-backup-format.mjs';
import {foregroundFirst} from '../lib/site-backup-pack-scheduler.mjs';
import {createReadStream} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

// Same fixed arrival trace and upload sizes in each run. The clock starts
// when the first real source range of the first pack request is open.
export async function compareArrivals(t,{site,owner,employee,manifest,landed}){
  let seed=1122026,offset=0;
  const arrivals=Array.from({length:64},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;offset+=10+(seed%120);return offset;});
  const post=async(body)=>{
    const r=await site.send('/synthetic/cut',{method:'POST',cookie:owner,body});assert.equal(r.status,200);return r.json();
  };
  const trials=[];
  for(const policy of ['immediate','foreground-first','foreground-first','immediate']){
    const job=randomUUID(),cut=await post({action:'pin',job}),gate=foregroundFirst();
    const h=Buffer.from(JSON.stringify({...manifest,createdAt:cut.cut_at})),raw=Buffer.concat([archivePrefix(h.length),h]),digest=sha(raw);
    await site.privateVersions.put('versions/'+site.project+'/'+digest,raw,{onlyIf:{etagDoesNotMatch:'*'}});
    const expected=createHash('sha256').update(raw);
    for await(const data of createReadStream(landed,{start:raw.length}))expected.update(data);
    const expectedFileSha=expected.digest('hex');
    const begin=performance.now();let state=await post({action:'pack-begin',job,digest});
    while(state.indexed<state.members)state=await post({action:'pack-index',job,offset:state.indexed});
    const sample=[],ranges=[],first=Promise.withResolvers(),release=Promise.withResolvers();let epoch;
    site.onRange(async event=>{
      if(event.job!==job)return;
      const now=performance.now();
      if(event.start){ranges[event.part]=[now,Infinity];if(event.part===0){epoch=now;first.resolve();await release.promise;}}
      else ranges[event.part][1]=now;
    });
    const packing=(async()=>{
      while(!state.fileSha){
        const work=()=>post({action:'pack-advance',part:state.part,job,observeRange:true});
        state=policy==='immediate'?await work():await gate.batch(work);
      }
      return performance.now()-begin;
    })();
    try{
      await Promise.race([first.promise,packing.then(()=>{throw Error('MISSING_RANGE');})]);
      const upload=async(index)=>{
        await sleep(Math.max(0,epoch+arrivals[index]-performance.now()));
        const body=Buffer.alloc(128*1024,37);body.set([255,216,255]);body.write(job+'-'+index,8);
        await gate.foreground(async()=>{
          const start=performance.now(),overlap=ranges.some(([left,right])=>left<=start&&start<right);
          const request=site.send('/api/routine-equipment/photo',{method:'PUT',cookie:employee,headers:{'content-type':'image/jpeg'},body});
          if(index===0)release.resolve();
          const r=await request;assert.equal(r.status,200);assert.equal((await r.json()).id,sha(body));
          sample.push({ms:performance.now()-start,overlap,index,dispatchLag:start-epoch-arrivals[index]});
        });
      };
      const [packMs]=await Promise.all([packing,Promise.all(arrivals.map((_,i)=>upload(i)))]);
      assert(sample.find(s=>s.index===0).overlap);assert(sample.some(s=>s.index>0&&s.overlap));
      const packed=await post({action:'packed',job});assert.equal(packed.fileSha,expectedFileSha);assert.equal(packed.fileSha,state.fileSha);
      assert.equal(packed.bytes,state.total);assert.equal(packed.parts.length,ranges.length);
      const sorted=sample.map(s=>s.ms).sort((a,b)=>a-b),q=p=>+sorted[Math.ceil(p*sorted.length)-1].toFixed(1);
      trials.push({policy,uploads:sample.length,naturalOverlap:sample.filter(s=>s.index>0&&s.overlap).length,
        medianMs:q(.5),p95Ms:q(.95),packMs:Math.round(packMs),maxDispatchLagMs:Math.round(Math.max(...sample.map(s=>s.dispatchLag))),bytes:packed.bytes,parts:packed.parts.length});
    }finally{release.resolve();site.onRange(null);}
    await post({action:'cancel',job});
    let clean=false;for(let i=0;i<state.part+64;i++)if((await post({action:'sweep',job})).done){clean=true;break;}
    assert(clean);
  }
  t.diagnostic(JSON.stringify({experiment:'random-arrivals-full-pack',seed:1122026,traceMs:arrivals.at(-1),trials}));
}
