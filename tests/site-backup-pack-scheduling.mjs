// Isolated placement experiment. A sample uses one completely validated V2
// corpus and the same pack cursor in each policy, rotating policy order. No
// prioritisation or extra Worker binding is installed on a production Site.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {archivePrefix,sha} from '../lib/site-backup-format.mjs';

const modes=['employee-only','overlap','separate-worker','employee-first'];
const rounds=48;
function distribution(samples){
  const sorted=samples.slice().sort((a,b)=>a-b),n=sorted.length;
  return {n,medianMs:+((sorted[(n-1)>>1]+sorted[n>>1])/2).toFixed(1),p95Ms:+sorted[Math.ceil(n*.95)-1].toFixed(1)};
}

export async function measurePackScheduling(t,{site,owner,employee,manifest}){
  const data=new Map();
  const prefix='versions/'+site.project+'/';
  const post=async(body,worker)=>{
    const r=await site.send('/synthetic/cut',{method:'POST',cookie:owner,body,worker});
    assert.equal(r.status,200);return r.json();
  };
  for(const mode of modes){
    const group={photo:[],batch:[],wall:[],job:randomUUID()};data.set(mode,group);
    if(mode==='employee-only')continue;
    const cut=await post({action:'pin',job:group.job});
    const header=Buffer.from(JSON.stringify({...manifest,createdAt:cut.cut_at}));
    const raw=Buffer.concat([archivePrefix(header.length),header]),digest=sha(raw);
    await site.privateVersions.put(prefix+digest,raw,{onlyIf:{etagDoesNotMatch:'*'}});
    let state=await post({action:'pack-begin',job:group.job,digest});
    while(state.indexed<state.members)state=await post({action:'pack-index',job:group.job,offset:state.indexed});
  }
  let comparedBytes=0;
  for(let i=0;i<rounds;i++){
    let endByte;
    for(let j=0;j<modes.length;j++){
      const mode=modes[(i+j)%modes.length],group=data.get(mode);
      const raw=Buffer.alloc(128*1024,37);raw.set([255,216,255]);raw.write('schedule-'+mode+'-'+i,8);
      const started=performance.now();
      async function upload(){
        const t0=performance.now();
        const r=await site.send('/api/routine-equipment/photo',{method:'PUT',cookie:employee,headers:{'content-type':'image/jpeg'},body:raw});
        assert.equal(r.status,200);assert.equal((await r.json()).id,sha(raw));group.photo.push(performance.now()-t0);
      }
      async function pack(){
        const t0=performance.now();
        const result=await post({action:'pack-advance',job:group.job,part:i},mode==='separate-worker'?'packing':undefined);
        group.batch.push(performance.now()-t0);assert.equal(result.part,i+1);
        if(endByte===undefined)endByte=result.bytes;else assert.equal(result.bytes,endByte);
      }
      if(mode==='employee-only')await upload();
      else if(mode==='employee-first'){await upload();await pack();}
      else await Promise.all([pack(),upload()]);
      group.wall.push(performance.now()-started);
    }
    comparedBytes=endByte;
  }
  for(const [mode,g] of data){
    if(mode==='employee-only')continue;
    await post({action:'cancel',job:g.job});
    let done=false;
    for(let i=0;i<rounds+32;i++)if((await post({action:'sweep',job:g.job})).done){done=true;break;}
    assert(done);
  }
  t.diagnostic(JSON.stringify({experiment:'matched-pack-scheduling',rounds,comparedBytes,sourceMembers:manifest.media.length+manifest.frames.length,
    modes:Object.fromEntries([...data].map(([mode,g])=>[mode,{photo:distribution(g.photo),batch:g.batch.length?distribution(g.batch):null,wall:distribution(g.wall)}]))}));
}
