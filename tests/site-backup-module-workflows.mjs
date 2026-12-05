import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import quality from '../scripts/v3-quality-growth-fixture.cjs';
import harness from '../scripts/ipqc-ab-import-harness.cjs';
import master from '../scripts/v3-master-permission-fixture.cjs';
import {provisionCatalog} from './site-backup-generation.mjs';
import {sha} from '../lib/site-backup-format.mjs';

export async function moduleWorkflows(t,{isolated,ok,jpeg}){
  const {expandWorkflowPayload}=harness()('lib/workflow-wire.ts');
  for(const key of ['fqc','iqc','ipqc-ab','ipqc-c','routine-equipment','master-AB','master-C','master-PROCESS','authoring','tooling']){
    await t.test(key,async st=>{
      const fixture=key.startsWith('master')||key==='authoring'?master(key):key==='tooling'?{values:{},url:'http://fixture/api/tooling/workflow?caseMetadata=1'}:quality(key,[{id:sha(jpeg),bytes:jpeg.length}],1,3);
      const url=new URL(fixture.url),route=url.pathname+url.search;
      const site=await isolated(st,'wf'+key.replaceAll('-','').toLowerCase(),{},null,false,true,{rowProbe:()=>new Response(null),routeFiles:[url.pathname.slice(5)]});
      await provisionCatalog(site);
      const password=randomUUID(),values={...fixture.values,platformUsers:JSON.stringify([{id:'frank',role:'admin',name:'Frank',authEpoch:1,password}])};
      const encoded=await (await ok(await site.send('/synthetic/encode',{method:'POST',body:values}))).text();
      await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(encoded,'synthetic').run();
      const owner=await site.cookie('frank',password),headers={'X-Process-Expected-Actor':'frank'};
      const post=(route,body)=>site.send(route,{method:'POST',cookie:owner,headers,body});
      const call=async body=>(await ok(await post('/synthetic/cut',body))).json();
      for(const module of ['routine-equipment','iqc','ipqc-ab','ipqc-c','routine-fqc']){
        await site.bucket.put(module+'/photos/'+sha(jpeg),jpeg,{httpMetadata:{contentType:'image/jpeg'}});
        await call({action:'photo',operation:randomUUID(),expectedSequence:0,path:module+'/photos/'+sha(jpeg),raw:[...jpeg],type:'image/jpeg'});
      }
      await ok(await post(route,{action:'begin'}));
      const before=randomUUID(),cut=await call({action:'pin',job:before});
      const baseRow=await site.db.prepare('SELECT revision FROM shared_state WHERE id=1').first();
      const snapshot=expandWorkflowPayload(await (await ok(await site.send(route,{cookie:owner,headers}))).json());
      const flow=snapshot.control?.workflow||snapshot.workflow;
      const field=[...(fixture.rowPath||[fixture.collection,{id:'row0'}]),fixture.field];
      const at=key==='tooling'?null:field.reduce((v,k)=>typeof k==='string'?v?.[k]:v?.find(r=>r.id===k.id),flow.working);
      const change=key==='tooling'?{op:'insert',path:['categories'],value:{id:'fixture-category',nameVi:'Kiểm tra',nameZh:''}}:{op:'set',path:field,value:'Synthetic change'};
      const body={command:{operationId:randomUUID(),clientId:'cycle-client-frank',sequence:1,generation:flow.generation,action:'apply',expectedRevision:flow.revision,
        input:{stateRevision:snapshot.revision},guards:key==='tooling'?[]:[{path:field,value:at}],patches:[change]}};
      const changed=await post(route,body);
      assert.equal(changed.status,200,key+' '+(await changed.clone().text()).slice(0,160));
      const row=await site.db.prepare('SELECT revision FROM shared_state WHERE id=1').first();
      assert(row.revision>1,'apply must commit through the handler');
      const after=randomUUID(),end=await call({action:'pin',job:after});
      assert.equal(end.seq,cut.seq+1,'one business transaction');
      const view=(await call({action:'page',job:after})).rows.find(r=>r.path==='row/shared_state/1');
      assert.equal(view.value.revision,row.revision);assert(!JSON.stringify(view).includes(password));
      const original=(await call({action:'page',job:before})).rows.find(r=>r.path==='row/shared_state/1');
      assert.equal(original?.value.revision,baseRow.revision===1?undefined:baseRow.revision);
      const retry=await post(route,body);await ok(retry);
      const latest=await site.db.prepare('SELECT revision FROM shared_state WHERE id=1').first();
      assert.equal(latest.revision,row.revision);
    });
  }
}
