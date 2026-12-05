import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {writerGuardDDL} from '../lib/site-backup-writer-guard.mjs';
import {sourceInventory,enrollmentDDL} from '../lib/site-backup-enrollment.mjs';

// SQLite adapter for the existing actual-handler harness. This measures
// application wall time on a single local process, not hosted D1 latency.
export function costFixture(db,objects,profile){
  const modes=['legacy','admitted','admitted-census'];
  if(!modes.includes(profile))throw Error('Unknown synthetic profile');
  const guarded=profile!=='legacy',samples={save:[],submit:[],approve:[],replace:[]};
  let installed=false,census,job,current,scans=0;
  function atomic(work,write=true){
    db.exec('BEGIN');
    try{
      if(guarded&&installed&&write)db.prepare('UPDATE backup_source_gate SET ticket=? WHERE id=1').run(randomUUID());
      const v=work();
      if(guarded&&installed&&write)db.exec('UPDATE backup_source_gate SET ticket=NULL WHERE id=1');
      db.exec('COMMIT');return v;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function prepare(sql){
    let args=[];
    const result=()=>({success:true,results:db.prepare(sql).all(...args)});
    return {readOnly:/^\s*SELECT\b/i.test(sql),bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return result();},
      async run(){return atomic(()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}}));},result};
  }
  const binding={prepare,async batch(statements){return atomic(()=>statements.map(s=>s.result()),statements.some(s=>!s.readOnly));}};
  const metadata={async list({limit,cursor}){
    const keys=[...objects.keys()].sort().filter(k=>!cursor||k>cursor),selected=keys.slice(0,limit);
    return {objects:selected.map(key=>({key,size:Buffer.byteLength(String(objects.get(key))),etag:'fixture',version:'fixture'})),truncated:keys.length>limit,cursor:selected.at(-1)};
  }};
  async function start(){
    if(!guarded)return;
    db.exec(writerGuardDDL.join(';'));db.exec(enrollmentDDL);installed=true;
    if(profile==='admitted-census'){census=sourceInventory({db:binding,bucket:metadata,project:'fixture',program:'f'.repeat(40)});job=randomUUID();current=await census.begin(job);}
  }
  async function work(){
    if(!census)return;
    try{current=await census.step(job,current.page);scans++;}
    catch(e){if(!['BACKUP_BASELINE_INVALID','BACKUP_BASELINE_SOURCE_CHANGED'].includes(e.message))throw e;current=null;}
    if(!current||current.phase>5){job=randomUUID();current=await census.begin(job);}
  }
  async function measure(action,perform){
    if(!Object.hasOwn(samples,action))return perform();
    const t=performance.now();const [response]=await Promise.all([perform(),work()]);
    if(response.ok)samples[action].push(performance.now()-t);
    return response;
  }
  function report(module){return {module,profile,censusSteps:scans,samples};}
  return {binding,atomic,start,measure,report};
}
