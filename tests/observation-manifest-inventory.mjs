import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {inventoryRecordNames} from '../lib/site-backup-observation-inventory.mjs';

const flags=(overrides={})=>({conversion:false,editor:false,other:false,complete:true,...overrides});
const records=(values={},legacySources={},allocations={})=>({__processRecords:{version:1,values,legacySources,allocations}});
const secret='synthetic_business_content_sentinel';
const child={key:'state-records/v1/'+'a'.repeat(64)+'.json',sha256:'a'.repeat(64)};
const ref=key=>({[key]:child});
const allowed=name=>name==='publishedProcess';
await test('bounded manifest sampling across D1 rows, native wrappers and source fences',async t=>{
  const mf=new Miniflare({cf:false,modules:true,script:'export default {}',compatibilityDate:'2026-05-15',
    d1Databases:['DB'],r2Buckets:['ARCHIVE'],outboundService:()=>new Response(null,{status:403})});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB'),bucket=await mf.getR2Bucket('ARCHIVE');
  await db.exec('CREATE TABLE shared_state(id INTEGER PRIMARY KEY,revision INTEGER,"values" TEXT);');
  await db.exec('CREATE TABLE state_backups(id TEXT PRIMARY KEY,revision INTEGER,"values" TEXT);');
  const set=(table,id,doc)=>db.prepare('INSERT OR REPLACE INTO '+table+' VALUES(?,1,?)')
    .bind(id,typeof doc==='string'?doc:JSON.stringify(doc)).run();
  const plan=await db.prepare('EXPLAIN QUERY PLAN SELECT id,revision,octet_length("values") FROM state_backups ORDER BY id LIMIT 8').all();
  assert(plan.results.some(r=>r.detail.includes('USING INDEX')));assert(!plan.results.some(r=>r.detail.includes('TEMP B-TREE')));
  const roots=new Set();
  async function root(doc){
    const body=JSON.stringify(doc),sha256=createHash('sha256').update(body).digest('hex'),key='snapshots/'+sha256+'.json';
    roots.add(key);await bucket.put(key,body,{httpMetadata:{contentType:'application/json'}});return {key,sha256};
  }
  let during;
  async function sample(){
    const stats={sql:0,get:0,head:0,bytes:0};
    function read(sql,stmt){
      return {bind:(...args)=>read(sql,stmt.bind(...args)),first:async()=>{
        stats.sql++;const result=await stmt.first();assert(!JSON.stringify(result).includes(secret));return result;
      },all:async()=>{
        stats.sql++;const result=await stmt.all();assert.equal(result.meta.rows_written,0);return result;
      }};
    }
    const reader={prepare(sql){assert(sql.startsWith('SELECT '));return read(sql,db.prepare(sql));}};
    const objects={async head(key){stats.head++;assert(roots.has(key));return bucket.head(key);},async get(key,options){
      stats.get++;assert(roots.has(key));assert(options.onlyIf.etagMatches);
      const o=await bucket.get(key,options);if(o)stats.bytes+=o.size;
      if(during){const hook=during;during=null;await hook(key);}
      return o;
    }};
    const result=await inventoryRecordNames(reader,objects,allowed);
    assert(stats.sql<=20&&stats.get<=4&&stats.head<=8&&stats.bytes<=256*1024);
    for(const area of Object.values(result))for(const f of Object.values(area)){
      assert.deepEqual(Object.keys(f).sort(),['complete','conversion','editor','other']);
      assert(Object.values(f).every(x=>typeof x==='boolean'));
    }
    return {result,stats};
  }
  const writeCurrent=x=>set('shared_state',1,x);
  const protectedLeaf={...ref('privateKey'),...ref('processEditor:syntheticApiKey')};
  await writeCurrent({...records({...ref('processAuthoringRecovery'),...protectedLeaf},ref('processEditor:非公開'),ref('private-business-name')),platformUsers:secret});
  const inner=await root(records(ref('processEditor:非公開'),ref('other-name'),ref('processAuthoringRecovery')));
  const outer=await root({__processR2:inner});
  await set('state_backups','a',{__processR2:outer});await set('state_backups','b',{__processR2:inner});
  await set('state_backups','c',{publishedProcess:secret}); // ordinary inline legacy root, no records-v1 group
  const first=await sample();
  assert.deepEqual(first.result,{current:{values:flags({conversion:true}),legacySources:flags({editor:true}),allocations:flags({other:true})},
    history:{values:flags({editor:true}),legacySources:flags({other:true}),allocations:flags({conversion:true})}});
  assert.equal(first.stats.get,2);assert.equal(first.stats.head,4);
  await set('state_backups','d',records({},'bad',{}));
  assert.equal((await sample()).result.history.legacySources.complete,false);
  await set('state_backups','d','{"__processRecords":{"version":1,"values":{"unknown":null,"unknown":null}}}');
  assert.equal((await sample()).result.history.values.complete,false);
  await set('state_backups','d',{__processChunks:{}});assert.equal((await sample()).result.history.allocations.complete,false);
  await set('state_backups','d',{__processR2:outer});
  during=()=>db.prepare('UPDATE shared_state SET revision=revision+1 WHERE id=1').run();
  const changed=await sample();assert(Object.values(changed.result).every(a=>Object.values(a).every(f=>!f.complete&&!f.editor&&!f.conversion&&!f.other)));
  during=()=>writeCurrent({...records(ref('other-name')),platformUsers:secret});
  assert.equal((await sample()).result.current.values.complete,false);
  await writeCurrent(records(ref('name-A')));
  during=()=>writeCurrent(records(ref('name-B'))); // unchanged revision/byte count; only projected name changes
  assert.equal((await sample()).result.current.values.complete,false);
  during=async key=>{const saved=await bucket.get(key);await bucket.put(key,await saved.text());};
  assert.equal((await sample()).result.history.values.complete,false);
  await bucket.delete(inner.key);
  assert.equal((await sample()).result.history.values.complete,false);
  await bucket.put(inner.key,'{}');assert.equal((await sample()).result.history.values.complete,false);
  await db.exec('DELETE FROM state_backups;');
  const many=Object.fromEntries(Array.from({length:257},(_,i)=>['name'+i,child]));
  await writeCurrent(records(many,{},{}));
  const limited=await sample();assert.equal(limited.result.current.values.complete,false);assert(limited.result.current.allocations.complete);
  for(let i=0;i<8;i++)await set('state_backups',String(i),{__processR2:await root({...records(ref('wrapped-'+i)),label:i})});
  const capped=await sample();assert.equal(capped.stats.get,4);assert.equal(capped.result.history.values.complete,false);
  await db.exec('DELETE FROM state_backups;');
  for(let i=0;i<8;i++)await set('state_backups',String(i),records(i===7?ref('processAuthoringRecovery'):{}));
  const overflow=await sample();assert.deepEqual(overflow.result.history.values,flags({complete:false}));
  await db.exec('DELETE FROM state_backups;');
  await set('state_backups','large',{__processR2:await root({payload:'x'.repeat(256*1024)})});
  const big=await sample();assert.equal(big.stats.get,0);assert.equal(big.result.history.values.complete,false);
  await set('state_backups','large',{publishedProcess:'{}'});
  await set('state_backups','outside','{"__processRecords":{"version":1,"values":{"sensitive\\u0000suffix":null}}}');
  assert.equal((await sample()).result.history.values.complete,false);
  await set('shared_state',2,records());assert.equal((await sample()).result.current.values.complete,false);
  await db.exec('DELETE FROM shared_state WHERE id=2;');
  await writeCurrent({pad:'x'.repeat(256*1024)});assert.equal((await sample()).result.current.values.complete,false);
  t.diagnostic('Mixed sample '+JSON.stringify(first.stats)+'; limited sample '+JSON.stringify(capped.stats));
});
