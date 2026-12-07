import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

// The Windows receiver separately pins this shared synthetic harness. Extend
// only its disposable route registry and read instrumentation for this test.
export async function nativeFixture(t,standing,stageFixture,twoWorkers=false){
  const original=(await fs.readFile('tests/site-backup-native.test.mjs','utf8')).replaceAll('\r\n','\n');
  assert.equal(createHash('sha256').update(original).digest('hex'),'009f57ebb9c6f8a8c588937862b23c26dc723e4ececc60292d71f48fc25b73db');
  let prefix=original.slice(0,original.indexOf('async function addLargeHistory'));
  if(standing){
    // Dispatch into loopback workerd only. Use the production grant module,
    // an editable fixture clock and the exact routing IDs on disposable stores.
    prefix=prefix.replace('import {observationReadProbe}', 'import {reviewedObservationProbe as observationReadProbe}')
      .replace("const project='appgprj_synthetic_'+name", "const project=name==='encryptedobs'?'appgprj_6ad9abaff47c8191846eb9821034696b':'appgprj_synthetic_'+name")
      .replace("origin='https://'+name+'.synthetic.invalid'", "origin=name==='encryptedobs'?'https://process-os-test.franktsai0421.chatgpt.site':'https://'+name+'.synthetic.invalid'")
      .replace('||p==="/synthetic/obs-control"){', '||p==="/synthetic/obs-control"||p==="/api/site-backup"&&req.method==="GET"){')
      .replace('export default {async fetch(req,env){const p=', 'const clock=Date.now.bind(Date);export default {async fetch(req,env){Date.now=()=>clock()+Number(env.OBS_TEST_CLOCK_MS||0);const p=');
  }
  if(stageFixture)prefix=prefix.replace('pause,probe=false,observation=false){','pause,probe=false,observation=false,stage){')
    .replace('outboundService:denyLocalWorkerOutbound','outboundService:stage?.relay||denyLocalWorkerOutbound')
    .replace('...(pause?[pausePhotoBody()]:[])','...(stage?[stage.plugin]:[]),...(pause?[pausePhotoBody()]:[])');
  if(stageFixture)prefix=prefix
    .replace("const entry=imports+", "const entry='import {AsyncLocalStorage} from \"node:async_hooks\";const tracking=new AsyncLocalStorage();Object.defineProperty(globalThis,\"observationStats\",{get:()=>tracking.getStore()});'+imports+")
    .replace('globalThis.observationStats={sql:0','return tracking.run({sql:0')
    .replace('cacheWrites:0};try{','cacheWrites:0},async()=>{try{')
    .replace('globalThis.observationStats=null;}}','}});}');
  if(twoWorkers){
    const start='const mf=new Miniflare(options);';
    assert(prefix.includes(start));
    prefix=prefix.replace(start,`const both=()=>({...options,upstream:origin,workers:[{...options,name:'one',serviceBindings:{ALT:'two'}},{...options,name:'two'}]});
      function nativeOptions(){const o=both();for(const k of ['script','modules','d1Databases','r2Buckets','bindings','serviceBindings','outboundService'])delete o[k];return o;}
      const mf=new Miniflare(nativeOptions());`)
      .replace('setOptions({...options,bindings:values})','setOptions(nativeOptions())')
      .replaceAll("getD1Database('DB')","getD1Database('DB','one')")
      .replaceAll("getR2Bucket('STATE_ARCHIVE')","getR2Bucket('STATE_ARCHIVE','one')")
      .replace('return {get db()', 'return {mf,get db()')
      .replace('Date.now=()=>clock()', 'if(env.ALT&&req.headers.get("x-fixture-isolate")==="2")return env.ALT.fetch(req);Date.now=()=>clock()');
  }
  const contents=prefix.replaceAll("from './","from '../tests/")
    .replace("const routeFiles=['site-backup-observation',","const routeFiles=['site-backup-observation','site-backup-observation/transfer/worker.js','site-backup-observation/private-file','site-backup-observation/private-file/direct','site-backup-observation/private-file/transfer/worker.js',")
    .replace('p==="/api/site-backup-observation"||p==="/synthetic/obs-control"','p==="/api/site-backup-observation"||p==="/api/site-backup-observation/private-file"||p==="/api/site-backup-observation/private-file/direct"||p==="/api/site-backup-observation/private-file/transfer/worker.js"||p==="/api/site-backup-observation/transfer/worker.js"||p==="/synthetic/obs-control"');
  const dir=await fs.mkdtemp(path.resolve('.synthetic-encrypted-fixture-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const filename=path.join(dir,'fixture.mjs');await fs.writeFile(filename,contents+'\nexport {isolated,seed,secret,hash,jpeg,program,api,ok,refused};',{mode:0o600});
  return import(filename);
}
