// Standalone synthetic comparison. Both variants use the same local native R2.
// The alternate limit exists only in an in-memory test bundle.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
const sha=v=>createHash('sha256').update(v).digest('hex');
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-read-budget-'));
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',compatibilityDate:'2025-01-01',r2Buckets:['SYNTHETIC']});
try{
  const bucket=await mf.getR2Bucket('SYNTHETIC');
  const variants=new Map(),rows=new Map();
  async function put(value){
    const raw=JSON.stringify(value),digest=sha(raw),key='state-records/v1/'+digest+'.json';
    await bucket.put(key,raw,{httpMetadata:{contentType:'application/json'}});return {key,sha256:digest};
  }
  for(const n of [36,80]){
    const versions=[];
    for(let i=0;i<n;i++)versions.push({id:'v'+i,snapshot:{__immutableBody:await put({i,note:'s'.repeat(8192)})}});
    const ref=await put({versions});
    rows.set(n,{id:1,values:JSON.stringify({__processRecords:{version:1,values:{processAuthoringControl:ref}}})});
  }
  for(const limit of [64,80]){
    const outfile=path.join(tmp,limit+'.mjs');
    await build({stdin:{contents:"export {rowPage} from './lib/site-backup-observation.mjs'",resolveDir:process.cwd()},outfile,bundle:true,format:'esm',platform:'node',plugins:[{name:'isolated',setup(b){
      b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'isolated'}));
      b.onLoad({filter:/.*/,namespace:'isolated'},()=>({contents:'export const env={};'}));
      b.onLoad({filter:/site-backup-observation-storage\.mjs$/},async a=>{
        const source=await fs.readFile(a.path,'utf8');assert(source.includes('const graphReadLimit=64;'));
        return {contents:source.replace('const graphReadLimit=64;','const graphReadLimit='+limit+';'),resolveDir:path.dirname(a.path)};
      });
    }}]});
    variants.set(limit,(await import(outfile)).rowPage);
  }
  const commitments=new Map();
  for(let run=0;run<4;run++)for(const [n,row] of rows)for(const limit of (run%2?[80,64]:[64,80])){
    let total=0,requests=0,maxCalls=0,maxBytes=0,maxMs=0,maxSampledHeapGrowth=0,peakSampledHeap=0;
    let pending={},out;const docs=new Map(),start=performance.now();
    do{
      const begin=performance.now(),baseHeap=process.memoryUsage().heapUsed;let reads=0,bytes=0;
      const sample=()=>{const h=process.memoryUsage().heapUsed;maxSampledHeapGrowth=Math.max(maxSampledHeapGrowth,h-baseHeap);peakSampledHeap=Math.max(peakSampledHeap,h);};
      const trace={};for(const name of ['get','head','list'])trace[name]=async(...args)=>{
        reads++;sample();const result=await bucket[name](...args);if(name==='get')bytes+=result.size;return result;
      };
      out=await variants.get(limit)(trace,row,'shared_state',pending);sample();
      for(const [key,raw] of out.page?.documents||[])docs.set(key,sha(raw));
      assert(reads<=limit&&++requests<100);total+=reads;maxCalls=Math.max(maxCalls,reads);maxBytes=Math.max(maxBytes,bytes);
      maxMs=Math.max(maxMs,performance.now()-begin);
    }while(!out.complete);
    const digest=sha(JSON.stringify([out.page.row,[...docs].sort()]));assert.equal(digest,commitments.get(n)??digest);commitments.set(n,digest);
    if(run)console.log(JSON.stringify({n,limit,run,requests,total,maxCalls,maxBytes,elapsedMs:Math.round(performance.now()-start),maxMs:Math.round(maxMs),maxSampledHeapGrowth,peakSampledHeap}));
  }
}finally{await mf.dispose();await fs.rm(tmp,{recursive:true,force:true});}
