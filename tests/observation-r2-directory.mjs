// Synthetic worker bindings only. Nothing here can address a hosted bucket.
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
  const {readDirectoryPage,describeListed,newScan,pageGraph}=await harness(t);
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
    await refuses(()=>readDirectoryPage({list:async()=>page},newScan()),'OBS_DIR_PAGE_'+code);
  }
  for(const [cursor,code] of [[null,'FIRST'],['opaque','RESUME']]){
    await refuses(()=>readDirectoryPage({list:async()=>{throw Error('private provider details');}},{...newScan(),cursor}),'OBS_DIR_LIST_API_'+code);
  }
});

const object=n=>({key:key(n),version:'v1',etag:'fixture',size:n});
function scripted(pages){
  let calls=0;
  return {list:async options=>{
    assert.deepEqual(Object.keys(options).sort(),options.cursor?['cursor','include','limit']:['include','limit']);
    assert.equal(options.limit,128);assert.deepEqual(options.include,['httpMetadata','customMetadata']);
    const i=options.cursor===undefined?0:pages.findIndex((_,n)=>options.cursor==='opaque:'+n);
    assert(i>=0);const pins=pages[i].slice();
    if(++calls%2)pins.reverse();
    return {objects:pins,truncated:i+1<pages.length,...(i+1<pages.length?{cursor:'opaque:'+(i+1)}:{})};
  },get calls(){return calls;}};
}
async function walk(api,bucket,batch){
  let scan=api.newScan();const keys=[];
  for(let step=0;!scan.done;step++){
    assert(step<10000);const calls=bucket.calls;
    const page=await api.readDirectoryPage(bucket,scan);
    if(calls!==undefined)assert(bucket.calls-calls<=2);
    if(page){
      const slice=page.pins.slice(scan.offset,scan.offset+batch);
      keys.push(...slice.map(pin=>pin.key));api.consumeDirectoryPage(scan,page,slice.length);
    }
    scan=JSON.parse(JSON.stringify(scan));
  }
  return {keys,count:scan.count,digest:scan.digest};
}
await test('opaque short pages, partial replay, interleaved boundaries, duplicates, drift and unusable cursors',async t=>{
  const api=await harness(t);
  // Force several short, interleaved pages. An overlap requires exact replay,
  // including duplicates more than one page apart. Raw order varies per LIST.
  const numbers=[[5,0,2],[7],[1,3,6],[8,4]];
  const pages=numbers.map(group=>group.map(object));
  const all=await walk(api,scripted(pages),128);
  assert.deepEqual(all,await walk(api,scripted(pages),1));
  assert.deepEqual([...all.keys].sort(),Array.from({length:9},(_,i)=>key(i)));
  const ordered=numbers.flat().sort((a,b)=>a-b).map(object);
  assert.deepEqual(await walk(api,scripted([ordered.slice(0,2),ordered.slice(2)]),3),
    await walk(api,scripted([ordered.slice(0,5),ordered.slice(5)]),1));
  await assert.rejects(()=>walk(api,scripted([[object(0)],[]]),1),{message:'OBS_DIR_PAGE_NO_PROGRESS'});
  const copy=()=>structuredClone(pages);
  for(const [i,n] of [[0,2],[1,2],[3,0]]){
    const dupe=copy();dupe[i].push({...object(n),version:'different'});
    await assert.rejects(()=>walk(api,scripted(dupe),1),{message:'OBS_DIR_DUPLICATE'});
  }
  for(const edit of [p=>p[0].shift(),p=>p[0].push(object(9)),p=>p[0][1].version='v2',p=>p[0][0].etag='changed']){
    const changing=copy(),bucket=scripted(changing),scan=api.newScan();
    const first=await api.readDirectoryPage(bucket,scan);api.consumeDirectoryPage(scan,first,1);
    edit(changing);
    await assert.rejects(()=>api.readDirectoryPage(bucket,scan),{message:'OBS_SOURCE_CHANGED'});
    assert.notEqual((await walk(api,scripted(changing),2)).digest,all.digest);
  }
  const auditSource=copy(),audited=scripted(auditSource),scan=api.newScan();
  for(let i=0;i<2;i++){const page=await api.readDirectoryPage(audited,scan);api.consumeDirectoryPage(scan,page,page.pins.length);}
  auditSource[0][0].version='replaced';
  assert.equal(await api.readDirectoryPage(audited,scan),null);
  await assert.rejects(()=>api.readDirectoryPage(audited,scan),{message:'OBS_SOURCE_CHANGED'});
  const stable={objects:[object(0)],truncated:true,cursor:'resume'};
  for(const cursor of ['',null,{},'resume']){
    await assert.rejects(()=>api.readDirectoryPage({list:async()=>({...stable,cursor})},{...api.newScan(),cursor:'resume'}),{message:'OBS_DIR_CURSOR'});
  }
  const pending=api.newScan(),first=await api.readDirectoryPage({list:async()=>stable},pending);
  api.consumeDirectoryPage(pending,first,0);
  await assert.rejects(()=>api.readDirectoryPage({list:async()=>({...stable,cursor:'moved'})},pending),{message:'OBS_SOURCE_CHANGED'});
  const cycle={list:async({cursor})=>({objects:[object(cursor==='B'?2:1)],truncated:true,cursor:cursor==='B'?'A':'B'})};
  await assert.rejects(()=>walk(api,cycle,1),{message:'OBS_DIR_DUPLICATE'});
});

await test('native R2 opaque cursor with partial consumption visits every key and pin',async t=>{
  const api=await harness(t),{describeListed,photoRange}=api;
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-native-r2-'));
  const mf=new Miniflare({cf:false,modules:true,script:`export default {async fetch(request,env){
      const page=await env.SYNTHETIC.list(await request.json());
      return Response.json({truncated:page.truncated,cursor:page.cursor,delimitedPrefixes:page.delimitedPrefixes,
        objects:page.objects.map(({key,version,etag,size,httpMetadata,customMetadata})=>({key,version,etag,size,httpMetadata,customMetadata}))});
    }}`,
    compatibilityDate:'2026-05-15',defaultPersistRoot:root,cachePersist:false,host:'127.0.0.1',port:0,log:new Log(LogLevel.NONE),
    r2Buckets:['SYNTHETIC'],outboundService:()=>new Response(null,{status:403})});
  t.after(async()=>{await mf.dispose();await fs.rm(root,{recursive:true,force:true});});
  const bucket=await mf.getR2Bucket('SYNTHETIC');
  // Serialize the native LIST inside workerd. Passing its object proxies to
  // Node would make each metadata property access a separate emulator RPC.
  const nativeList={list:async options=>{
    const response=await mf.dispatchFetch('http://synthetic.invalid/',{method:'POST',body:JSON.stringify(options)});
    assert.equal(response.status,200);return response.json();
  }};
  let count=0;
  for(const size of [0,1,127,128,129,257]){
    while(count<size){
      const end=Math.min(count+16,size);
      await Promise.all(Array.from({length:end-count},(_,i)=>bucket.put(key(count+i),'synthetic',{
        httpMetadata:{contentType:'application/json'},customMetadata:{createdBy:'fixture'}})));
      count=end;
    }
    const want=Array.from({length:size},(_,i)=>key(i));
    const whole=await walk(api,nativeList,128),partial=await walk(api,nativeList,7);
    assert.deepEqual(partial,whole);assert.deepEqual(whole.keys,want);
    if(size){
      const first=await api.readDirectoryPage(nativeList,api.newScan()),pin=first.pins[0],head=await bucket.head(pin.key);
      assert.equal(pin.type,'application/json');assert.equal(pin.customMetadata.createdBy,'fixture');
      assert.equal(pin.version,head.version);assert.equal(pin.etag,head.etag);
    }
  }
  const previous=await describeListed(bucket,await bucket.head(key(0)));
  await bucket.put(key(0),'synthetic',{httpMetadata:{contentType:'application/json'},customMetadata:{createdBy:'fixture'}});
  const current=await bucket.head(key(0));assert.equal(current.etag,previous.etag);assert.notEqual(current.version,previous.version);
  await assert.rejects(()=>photoRange(bucket,{pin:previous,offset:0,item:{}}),{message:'OBS_SOURCE_CHANGED'});
});
