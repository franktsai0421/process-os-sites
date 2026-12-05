import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {archivePrefix,format,schema,sha,columns} from '../lib/site-backup-format.mjs';
import {restoreRetainedFixture} from './site-backup-retained-restore.mjs';
import {provisionCatalog} from './site-backup-generation.mjs';
import {seedRoutineCalendarFixture} from './routine-fqc-calendar-browser.mjs';

export async function routineCuts(t,{isolated,ok}){
  for(const mode of ['original','retained','never-verified'])await t.test(mode,async st=>{
    const projected=mode!=='original',hasProof=mode==='retained';
    let barrier=null;const reads=[];
    const rowProbe=async req=>{
      const key=await req.text();reads.push(key);await barrier?.(key);return new Response(null);
    };
    const site=await isolated(st,'plan'+mode.replace('-',''),{},null,false,true,{routeFiles:['routine-fqc','routine-fqc/photo','routine-iqc','routine-start-retirement','routine-plan-intent'],rowProbe,projectWrites:projected});
    const image=Buffer.from([255,216,255,224,0,1,255,217]),id=sha(image),photo='routine-fqc/photos/'+id,url='/api/routine-fqc/photo?id='+id;
    const {cookie,today}=await seedRoutineCalendarFixture({db:site.db,mf:{getR2Bucket:()=>site.bucket}},site.values.PROCESS_SESSION_SECRET,false,{url,password:'discard-this-synthetic-secret'});
    await provisionCatalog(site);
    const request=(url,body,actor='frank')=>site.send(url,{cookie:'process_demo='+cookie(actor),headers:{'X-Process-Expected-Actor':actor},...(body?{method:'POST',body}:{})});
    const call=async(url,body)=>(await ok(await request(url,body))).json();
    const seq=async()=>(await site.db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM backup_cut_commit').first()).n;
    const row=()=>site.db.prepare('SELECT * FROM shared_state WHERE id=1').first();
    const cut=b=>call('/synthetic/cut',b);
    const pin=async()=>{const job=randomUUID();return {job,...await cut({action:'pin',job})};};
    const refuse=async(body,error)=>{
      const r=await request('/synthetic/cut',body);assert.equal(r.status,409,await r.clone().text());assert.equal((await r.json()).error,error);
    };
    const upload=await site.send('/api/routine-fqc/photo',{cookie:'process_demo='+cookie('frank'),method:'PUT',headers:{'content-type':'image/jpeg'},body:image});
    assert.equal((await(await ok(upload)).json()).id,id);
    assert.deepEqual(Buffer.from(await(await ok(await request(url))).arrayBuffer()),image);
    const enroll=async()=>cut({action:'photo',operation:randomUUID(),expectedSequence:await seq(),path:photo,raw:[...image],type:'image/jpeg'});
    const unenrolled=hasProof?await pin():null;
    if(hasProof)await enroll();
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
    const beforeCut=projected?await pin():null;
    await site.bucket.delete(key);await site.bucket.delete(photo);
    assert.equal((await request(url)).status,404);
    const physical='versions/'+site.project+'/'+id;
    if(hasProof){
      // No GC can release the privately reserved photo even between two pins.
      await assert.rejects(site.db.prepare('DELETE FROM backup_version_hold WHERE sha=?').bind(id).run(),/FOREIGN KEY/);
      await site.privateVersions.delete(physical); // fault injection only
    }
    if(hasProof){
      const count=async()=>(await site.db.prepare('SELECT COUNT(*) AS n FROM backup_cut_row_reference').first()).n;
      const initialLinks=await count();
      await site.db.prepare("CREATE TRIGGER synthetic_iqc_rollback BEFORE UPDATE ON shared_state BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run();
      assert(!(await request('/api/routine-iqc',plan)).ok);
      assert.deepEqual(await row(),before);assert.equal(await seq(),savedSeq);assert.equal(await count(),initialLinks);
      await site.db.prepare('DROP TRIGGER synthetic_iqc_rollback').run();
    }
    reads.length=0;
    const entered=Promise.withResolvers(),release=Promise.withResolvers();
    if(hasProof)barrier=async()=>{barrier=null;entered.resolve();await release.promise;};
    const creating=request('/api/routine-iqc',plan);
    if(hasProof){
      await entered.promise;
      try{
        // Retire while IQC has already read its after-image. The earlier pin
        // still owns the original media. New pins cannot certify the retired path.
        await cut({action:'retire',operation:randomUUID(),expectedSequence:savedSeq,path:photo});
      }finally{release.resolve();}
    }
    await ok(await creating);
    assert.equal((await row()).revision,before.revision+1);
    await call('/api/routine-iqc',plan);assert.equal((await row()).revision,before.revision+1);
    assert.equal(await seq(),savedSeq+Number(projected)+Number(hasProof));
    const afterCut=projected?await pin():null;
    if(hasProof)assert(!reads.includes(key),'retained source was reread by the writer');
    if(projected&&!hasProof){
      for(const c of [beforeCut,afterCut])await refuse({action:'page',job:c.job},'CUT_RETAINED_GAP');
    }
    const stageHeader=async(c,m)=>{
      const h=Buffer.from(JSON.stringify({...m,createdAt:c.cut_at})),raw=Buffer.concat([archivePrefix(h.length),h]),digest=sha(raw);
      await site.privateVersions.put('versions/'+site.project+'/'+digest,raw);return {action:'pack-begin',job:c.job,digest};
    };
    const base={format,schema,site:{project:site.project,origin:site.origin},program:site.values.PROCESS_PROGRAM_COMMIT,tables:Object.fromEntries(Object.keys(columns).map(k=>[k,[]])),documents:{},frames:[],media:[]};
    if(projected&&!hasProof)await refuse(await stageHeader(afterCut,base),'CUT_RETAINED_GAP');
    if(hasProof){
      async function inventory(c){
        const m=structuredClone(base);let after;
        do{
          const result=await cut({action:'page',job:c.job,after});
          for(const {path,value} of result.rows){
            if(path.startsWith('row/'))m.tables[path.split('/')[1]].push(value);
            else if(path.endsWith('.json'))m.frames.push({key:path,size:value.size});
            else m.media.push({key:path,size:value.size,type:value.type,sha256:value.sha256,customMetadata:value.metadata});
          }
          after=result.next;
        }while(after);
        return m;
      }
      const manifest=await inventory(beforeCut),afterManifest=await inventory(afterCut);
      await refuse(await stageHeader(unenrolled,manifest),'CUT_RETAINED_GAP');
      await cut({action:'cancel',job:unenrolled.job});
      assert.equal(manifest.tables.shared_state[0].revision,before.revision);
      assert.equal(afterManifest.tables.shared_state[0].revision,before.revision+1);
      await refuse(await stageHeader(afterCut,afterManifest),'CUT_RETAINED_BINDING');
      await refuse(await stageHeader(beforeCut,{...manifest,media:[]}),'CUT_RETAINED_MEMBER');
      await refuse(await stageHeader(beforeCut,{...manifest,media:[{...manifest.media[0],sha256:'0'.repeat(64)}]}),'CUT_RETAINED_MEMBER');
      const other=structuredClone(manifest),refs=JSON.parse(other.tables.shared_state[0].values);
      refs.__processRecords.values.qualityMasterControl=refs.__processRecords.values.iqcMasterControl;
      other.tables.shared_state[0].values=JSON.stringify(refs);
      await refuse(await stageHeader(beforeCut,other),'CUT_RETAINED_ROW');
      assert(!JSON.stringify(manifest).includes('discard-this-synthetic-secret'));
      const legacy=JSON.parse(manifest.tables.shared_state[0].values).__processRecords.legacySources.qualityMasterControl;
      const retained=await(await ok(await request('/synthetic/cut',{action:'read',job:beforeCut.job,path:legacy.key}))).text();
      assert(retained.includes(url)&&!retained.includes('discard-this-synthetic-secret'));
      let state=await cut(await stageHeader(beforeCut,manifest));
      while(state.indexed<state.members)state=await cut({action:'pack-index',job:beforeCut.job,offset:state.indexed});
      const pack={action:'pack-advance',job:beforeCut.job,part:0};
      await refuse(pack,'CUT_PACK_SOURCE');
      await site.privateVersions.put(physical,Buffer.alloc(image.length));
      await refuse(pack,'CUT_PACK_MEMBER_HASH');
      await refuse({action:'packed',job:beforeCut.job},'CUT_PACK_INCOMPLETE');
      await refuse({action:'ready',job:beforeCut.job},'CUT_NOT_READY');
      await site.privateVersions.put(physical,image);
      do{state=await cut({...pack,part:state.part});}while(!state.fileSha);
      assert.equal((await cut({action:'packed',job:beforeCut.job})).fileSha,state.fileSha);
      // Missing changed source is a new publication, never eligible for the old receipt.
      const current=await row(),edited=JSON.parse(current.values),newId=sha('missing-new-fqc');
      edited.__processRecords.values.qualityMasterControl={key:'state-records/v1/'+newId+'.json',sha256:newId};
      const update={action:'inline-shared',baseRevision:current.revision,row:{...current,values:JSON.stringify(edited),revision:current.revision+1}};
      await refuse(update,'CUT_ROW_SOURCE');assert.deepEqual(await row(),current);
      await site.bucket.put(edited.__processRecords.values.qualityMasterControl.key,'wrong-body');
      await refuse(update,'CUT_ROW_SOURCE_HASH');assert.deepEqual(await row(),current);
      // A re-enrolled identical photo belongs to future cuts. It cannot heal the
      // cut taken after retirement, nor can the failed update change its source.
      const restoredAt=await cut({action:'photo',operation:randomUUID(),expectedSequence:await seq(),path:photo,raw:[...image],type:'image/jpeg'});
      const repaired=await pin();assert.equal(repaired.seq,restoredAt);
      await restoreRetainedFixture(st,{site,cut,request,ok,isolated,pin:repaired,manifest:await inventory(repaired),stageHeader,photo,image});
      await refuse(await stageHeader(afterCut,afterManifest),'CUT_RETAINED_BINDING');
    }
    await site.bucket.put(key,body,{httpMetadata:object.httpMetadata});
    await site.bucket.put(photo,image,{httpMetadata:{contentType:'image/jpeg'}});
    assert.deepEqual(Buffer.from(await(await ok(await request(url))).arrayBuffer()),image);
    if(projected&&!hasProof){
      await enroll();
      const current=await row();
      await cut({action:'inline-shared',baseRevision:current.revision,row:{...current,revision:current.revision+1}});
      const healed=await pin(),page=await cut({action:'page',job:healed.job});
      assert(page.rows.some(r=>r.path==='row/shared_state/1'));
      await refuse({action:'page',job:afterCut.job},'CUT_RETAINED_GAP');
      await refuse({action:'ready',job:afterCut.job},'CUT_RETAINED_GAP');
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
