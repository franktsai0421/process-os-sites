import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {provisionCatalog} from './site-backup-generation.mjs';
import {seedRoutineCalendarFixture} from './routine-fqc-calendar-browser.mjs';

export async function routineCuts(t,{isolated,ok}){
  for(const projected of [false,true])await t.test(projected?'projected':'original',async st=>{
    const site=await isolated(st,'plan'+projected,{},null,false,true,{routeFiles:['routine-fqc','routine-iqc','routine-start-retirement','routine-plan-intent'],rowProbe:()=>new Response(null),projectWrites:projected});
    const signer=site.values.PROCESS_SESSION_SECRET;
    const {cookie,today}=await seedRoutineCalendarFixture({db:site.db,mf:{getR2Bucket:()=>site.bucket}},signer);
    await provisionCatalog(site);
    const request=(url,body,actor='frank')=>site.send(url,{cookie:'process_demo='+cookie(actor),headers:{'X-Process-Expected-Actor':actor},...(body?{method:'POST',body}:{})});
    const call=async(url,body)=>(await ok(await request(url,body))).json();
    const seq=async()=>(await site.db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM backup_cut_commit').first()).n;
    const row=()=>site.db.prepare('SELECT * FROM shared_state WHERE id=1').first();
    for(const scope of ['fqc','iqc']){
      const retire={action:'retire-first-start',scope,expectedRevision:0,operationId:'synthetic-retire-'+scope,confirm:'RETIRE '+scope.toUpperCase()+' START'};
      const before=await seq(),url='/api/routine-start-retirement';
      assert.equal((await request(url,retire,'routine-reader')).status,403);
      await call(url,retire);await call(url,retire);
      assert.equal(await seq(),before+Number(projected));
      const route='/api/routine-'+scope,initial=await call(route);
      const options=scope==='iqc'?{scope:'routine-iqc-only',confirm:'START IQC',startAck:true,start:today,reason:'Synthetic',expectedStateRevision:initial.stateRevision}:{calendarVersion:2,startDate:today};
      await call(route,{action:'configure',expectedRevision:1,operationId:'syn-configure-'+scope,...options});
      assert.equal(await seq(),before+2*Number(projected));
    }
    const state=await call('/api/routine-iqc'),job=state.jobs[0];
    const plan={action:'create-plan',operationId:'plan-iqc-'+randomUUID(),expectedRevision:state.revision,jobIds:[job.id],start:today,end:today};
    const intent='/api/routine-plan-intent?scope=iqc&id='+plan.operationId;
    const intentResult=await request(intent,{action:'register',command:plan});
    assert.equal(intentResult.status,200,await intentResult.clone().text());
    const before=await row(),savedSeq=await seq(),key=JSON.parse(before.values).__processRecords.values.qualityMasterControl.key;
    const object=await site.bucket.get(key),body=await object.arrayBuffer();
    await site.bucket.delete(key); // unrelated to this IQC plan; never lose the only copy
    const r=await request('/api/routine-iqc',plan);
    if(projected){
      assert(r.status>=400,'candidate must refuse an unproved external aggregate');
      assert.deepEqual(await row(),before);assert.equal(await seq(),savedSeq);
    }else{
      await ok(r);assert.equal((await row()).revision,before.revision+1);
    }
    await site.bucket.put(key,body,{httpMetadata:object.httpMetadata});
    if(projected){
      const beforeJob=randomUUID(),afterJob=randomUUID();
      await call('/synthetic/cut',{action:'pin',job:beforeJob});
      await call('/api/routine-iqc',plan);await call('/api/routine-iqc',plan);
      await call('/synthetic/cut',{action:'pin',job:afterJob});assert.equal(await seq(),savedSeq+1);
      for(const [job,revision] of [[beforeJob,before.revision],[afterJob,before.revision+1]]){
        const {rows}=await call('/synthetic/cut',{action:'page',job});assert.equal(rows.find(r=>r.path==='row/shared_state/1').value.revision,revision);
      }
    }
  });
}

export async function routinePage(t,{isolated,ok}){
  const {default:source}=await import('../scripts/test-routine-whole-page.cjs');
  const fixture=source.fixture(),site=await isolated(t,'routinepage',{},null,false,true,{routeFiles:['routine-fqc/page'],rowProbe:()=>new Response(null)});
  const password=randomUUID(),values={routineFqcControl:JSON.stringify(fixture.root),routineFqcEnabled:'1',platformUsers:JSON.stringify([{id:'frank',name:'Owner',role:'admin',enabled:true,authEpoch:1,password}])};
  await provisionCatalog(site);await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),'synthetic').run();
  const cookie=await site.cookie('frank',password),post=(path,body)=>site.send(path,{method:'POST',cookie,body});
  const call=async body=>(await ok(await post('/synthetic/cut',body))).json();
  const before=randomUUID(),after=randomUUID(),first=await call({action:'pin',job:before});
  const command=fixture.save([{id:randomUUID(),type:'plan',jobIds:['job-a']}]);
  const url='/api/routine-fqc/page',saved=await post(url,{command});
  assert.equal(saved.status,200,await saved.clone().text());const result=await saved.json();
  assert.equal((await call({action:'pin',job:after})).seq,first.seq+1);
  const entries=(await call({action:'page',job:after})).rows;
  const root=JSON.parse(JSON.parse(entries.find(r=>r.path==='row/shared_state/1').value.values).routineFqcControl);
  assert(root.page.workflow.saved);assert.equal(root.receipts['legacy-retained'].fingerprint,'unaltered');
  assert.equal((await call({action:'page',job:before})).rows.length,0);
  assert((await(await ok(await post(url,{command}))).json()).replayed);
  assert.equal((await site.db.prepare('SELECT revision FROM shared_state WHERE id=1').first()).revision,result.revision);
}
