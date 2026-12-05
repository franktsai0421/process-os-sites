// Synthetic worker bindings only. Compare the production resume option with
// the documented opaque cursor. Nothing here can address a hosted bucket.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import {build} from 'esbuild';
import {Miniflare,Log,LogLevel} from 'miniflare';

async function harness(t){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-directory-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const module=path.join(directory,'storage.mjs');
  await build({entryPoints:['lib/site-backup-observation-storage.mjs'],bundle:true,format:'esm',platform:'node',outfile:module,logLevel:'silent'});
  return import(module);
}
const key=n=>'delivery/v1/'+n.toString(16).padStart(64,'0')+'.json';
await test('R2 metadata and partial-page boundary diagnostics refuse without emitting data',async t=>{
  const {listAfter,describeListed,newScan,advanceScan,pageGraph}=await harness(t);
  const pin={key:key(0),etag:'opaque-etag',version:'opaque-version',size:0};
  let heads=0;
  const bucket={head:async()=>{heads++;return pin;}};
  await describeListed(bucket,pin);assert.equal(heads,0);
  const refuses=async(fn,code)=>assert.rejects(fn,error=>error.message===code);
  for(const [obj,code] of [[null,'KEY'],[{...pin,key:null},'KEY'],[{...pin,key:'s'.repeat(513)},'KEY_LIMIT'],
    [{...pin,etag:null},'ETAG'],[{...pin,size:1.5},'SIZE'],[{...pin,size:-1},'SIZE']]){
    await refuses(()=>describeListed(bucket,obj),'OBS_DIR_LIST_'+code);
  }
  await refuses(()=>describeListed(bucket,{...pin,key:'unclassified-key'}),'OBS_UNKNOWN_OBJECT');
  await refuses(()=>describeListed(bucket,{...pin,key:'unclassified-key',version:''}),'OBS_DIR_LIST_VERSION');
  await refuses(()=>describeListed(bucket,{...pin,key:''}),'OBS_UNKNOWN_OBJECT');
  assert.equal(heads,0);
  const missing={...pin,version:''};
  const variants=[[async()=>pin,'HAS_VERSION'],[async()=>missing,'NO_VERSION'],[async()=>null,'MISSING'],
    [async()=>({...pin,size:1}),'DIFFERS'],[async()=>{throw Error('private sentinel');},'FAILED']];
  for(const [head,code] of variants){
    let calls=0;
    await refuses(()=>describeListed({head:async k=>{calls++;assert.equal(k,pin.key);return head();}},missing),'OBS_DIR_LIST_VERSION_HEAD_'+code);
    assert.equal(calls,1);
  }
  await refuses(()=>pageGraph({head:async()=>missing}).lookup(pin.key),'OBS_DIR_HEAD_VERSION');
  for(const [page,code] of [[null,'SHAPE'],[{objects:[],truncated:1},'TRUNCATED_FLAG'],
    [{objects:Array(129),truncated:true},'LIMIT'],[{objects:[],truncated:true},'NO_PROGRESS']]){
    await refuses(()=>listAfter({list:async()=>page},''),'OBS_DIR_PAGE_'+code);
  }
  for(const [after,code] of [['','FIRST'],[key(4),'RESUME']]){
    await refuses(()=>listAfter({list:async()=>{throw Error('private provider details');}},after),'OBS_DIR_LIST_API_'+code);
  }
  const shortPage={objects:[pin],truncated:true,cursor:'fixture'};
  assert.equal(await listAfter({list:async()=>shortPage},''),shortPage);
  const scan=newScan();advanceScan(scan,await describeListed(bucket,pin),true);
  assert.throws(()=>advanceScan(scan,pin,false),{message:'OBS_DIR_ORDER_WITHIN_PAGE'});
  assert.throws(()=>advanceScan(scan,pin,true),{message:'OBS_DIR_ORDER_BOUNDARY'});
});

await test('synthetic native R2 page sizes, startAfter and opaque cursor agree on every key and pin',async t=>{
  const {listAfter,describeListed,advanceScan,newScan,photoRange}=await harness(t);
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-native-r2-'));
  const mf=new Miniflare({cf:false,modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',
    compatibilityDate:'2026-05-15',defaultPersistRoot:root,cachePersist:false,host:'127.0.0.1',port:0,log:new Log(LogLevel.NONE),
    r2Buckets:['SYNTHETIC'],outboundService:()=>new Response(null,{status:403})});
  t.after(async()=>{await mf.dispose();await fs.rm(root,{recursive:true,force:true});});
  const bucket=await mf.getR2Bucket('SYNTHETIC');
  let count=0;
  for(const size of [0,1,127,128,129,257]){
    while(count<size){
      const end=Math.min(count+16,size);
      await Promise.all(Array.from({length:end-count},(_,i)=>bucket.put(key(count+i),'synthetic',{
        httpMetadata:{contentType:'application/json'},customMetadata:{createdBy:'fixture'}})));
      count=end;
    }
    const want=Array.from({length:size},(_,i)=>key(i));
    for(const mode of ['cursor','startAfter','partial']){
      const scan=newScan(),keys=[];let cursor;
      do{
        const page=mode==='cursor'?await bucket.list({limit:128,cursor,include:['httpMetadata','customMetadata']}):await listAfter(bucket,scan.after);
        const slice=mode==='partial'?page.objects.slice(0,7):page.objects;
        for(const [index,obj] of slice.entries()){
          const pin=await describeListed(bucket,obj);advanceScan(scan,pin,index===0);keys.push(pin.key);
          assert.equal(pin.type,'application/json');assert.equal(pin.customMetadata.createdBy,'fixture');
          if(index===0){const head=await bucket.head(pin.key);assert.equal(pin.version,head.version);assert.equal(pin.etag,head.etag);}
        }
        if(slice.length===page.objects.length&&!page.truncated)break;
        if(mode==='cursor'){assert(page.cursor);cursor=page.cursor;}
      }while(keys.length<=size);
      assert.deepEqual(keys,want);
    }
  }
  const previous=await describeListed(bucket,await bucket.head(key(0)));
  await bucket.put(key(0),'synthetic',{httpMetadata:{contentType:'application/json'},customMetadata:{createdBy:'fixture'}});
  const current=await bucket.head(key(0));assert.equal(current.etag,previous.etag);assert.notEqual(current.version,previous.version);
  await assert.rejects(()=>photoRange(bucket,{pin:previous,offset:0,item:{}}),{message:'OBS_SOURCE_CHANGED'});
});
