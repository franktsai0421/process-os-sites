import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setup,pixel,endpoint,photoEndpoint} from './piece-calibration-native-fixture.mjs';

const makeLoader=createRequire(import.meta.url)('../scripts/ipqc-ab-import-harness.cjs');
test('Reset route refuses partial source and archive I/O, keeps the D1 receipt absent and reuses verified staging on retry',async()=>{
 const f=await setup('1','1',{transfer:false});
 try{
  const today=(await f.state()).today;
  const {doc}=await f.send('operator',{action:'newPlan',ids:['source']});
  await f.send('operator',{action:'save',doc,start:today,end:today});
  await f.send('operator',{action:'submit',doc});await f.send('reviewer',{action:'approve',doc});
  const report=(await f.state()).docs.find(d=>d.kind==='initial'),ids=[];
  for(const red of [37,48,59]){
   const res=await f.request(photoEndpoint,'operator','PUT',pixel(red),{'content-type':'image/png'});
   assert.equal(res.status,200);ids.push((await res.json()).id);
  }
  await f.send('operator',{action:'save',doc:report.id,rows:[{id:'source',date:today,outcome:'pass',photos:ids}]});
  const preview=await f.send('frank',{action:'resetPreview',id:null});
  const command={action:'reset',id:null,confirm:'RESET all',revision:preview.revision,token:preview.token};
  const bucket=await f.mf.getR2Bucket('STATE_ARCHIVE'),second='piece-calibration/photos/'+ids.toSorted()[1],vault='piece-calibration/recovery/v1/media/'+second;
  const snap=()=>f.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
  const before=await snap();let mode='drop',heads=0;const committed=[];
  const store={
   async head(key){
    const data=await bucket.head(key);
    if(mode==='last-fence'&&key===second&&++heads===3)return {...data,version:'changed-at-final-fence'};
    return data;
   },
   async get(key,options){
    const object=await bucket.get(key,options);
    if(mode==='drop'&&key===second){
     const reader=object.body.getReader();
     return {...object,body:new ReadableStream({async start(c){const first=await reader.read();c.enqueue(first.value.subarray(0,4));},async pull(c){await reader.cancel();c.error(Error('SIMULATED_IO_LOSS'));}})};
    }
    return object;
   },
   async put(key,value,options){
    const result=await bucket.put(key,value,options);committed.push(key);
    if(mode==='ack'&&key===vault)throw Error('SIMULATED_ACK_LOSS');
    return result;
   }
  };
  const {POST}=makeLoader({...f.settings.syntheticBindings,PROCESS_PROGRAM_COMMIT:process.env.PROCESS_PROGRAM_COMMIT,DB:f.db,STATE_ARCHIVE:store})('app/api/piece-calibration/route.ts');
  const run=async()=>POST(new Request(f.url.origin+endpoint,{method:'POST',headers:{origin:f.url.origin,cookie:'process_demo='+f.cookie('frank'),'content-type':'application/json'},body:JSON.stringify(command)}));
  for(const fault of ['drop','ack','last-fence']){
   mode=fault;heads=0;const r=await run();assert([422,503].includes(r.status),JSON.stringify(await r.json()));
   assert.deepEqual(await snap(),before);
  }
  mode='none';const r=await run();assert.equal(r.status,200,JSON.stringify(await r.json()));
  assert.equal((await snap()).revision,before.revision+1);assert.equal(committed.filter(k=>k===vault).length,1);
  const after=await snap(),count=committed.length;const replay=await run();assert.equal(replay.status,200);
  assert.deepEqual(await snap(),after);assert.equal(committed.length,count);
 }finally{await f.close();}
});
