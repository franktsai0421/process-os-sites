import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,legacyBom} from '../lib/process-bootstrap.mjs';
import {destinationPlan} from '../lib/destination-delivery.mjs';
import {initializeRebuildOwner,permitsUnconfiguredRebuildCatalog,rebuildOwnerConfig,rebuildOwnerProject} from '../lib/sites-rebuild-owner.mjs';

const hosting={project_id:rebuildOwnerProject};
const actor={id:'frank',role:'admin',sessionType:'platform'};
const env={PROCESS_REBUILD_OWNER_SETUP_ENABLED:'1',PROCESS_REBUILD_OWNER_EMAIL:'owner@example.invalid',PROCESS_PROGRAM_COMMIT:'a'.repeat(40),PROCESS_SESSION_SECRET:'b'.repeat(64),PROCESS_SESSION_REVOCATION_ENABLED:'1',PROCESS_RELEASE_DISABLED:'true',DEMO_LOGIN_ENABLED:'false'};
const owner=()=>true;
const emptyRebuild={unconfiguredRebuild:true};
const masterPin={sha256:'a'.repeat(64),bytes:10};
const noObjects={get:async()=>null};

test('an initialized empty rebuild can load the process dashboard without inserting business data',async()=>{
 const p=await destinationPlan('?system=process',owner,['platformUsers']);
 assert.equal(p.destination.module,'dashboard');
 let rawReads=0;
 const c=await runtimeCatalog({},owner,()=>{rawReads++;throw Error('unexpected BOM');},p.catalog,undefined,emptyRebuild);
 assert.equal(rawReads,0);
 assert.equal(c.imported.meta.productCount,0);
 assert.match(c.imported.meta.productSource,/尚未建立/);
 assert.deepEqual(c.routing.lines,[]);
 await assert.rejects(()=>runtimeCatalog({},owner,()=>{},p.catalog),/BOOTSTRAP_CATALOG_UNAVAILABLE/);
});
test('the rebuild exemption never replaces malformed or partially missing authoritative records',async()=>{
 const p={scopes:['AB','C'],includeBom:false};
 for(const masterDataControl of ['not JSON','null','{}','{"active":{"AB":{},"C":{"products":[],"lines":[]}}}']){
   await assert.rejects(()=>runtimeCatalog({masterDataControl},owner,()=>{},p,undefined,emptyRebuild));
 }
 const ok=await runtimeCatalog({masterDataControl:JSON.stringify({active:{AB:{products:[{code:'fixture',name:'Synthetic',line:'A'}],lines:[]},C:{products:[],lines:[]}}})},owner,()=>{},p,undefined,emptyRebuild);
 assert.equal(ok.imported.meta.productCount,1);
});
test('only absent BOM may be empty on the fresh rebuild; size or integrity problems remain errors',async()=>{
 assert.deepEqual(await legacyBom(noObjects,masterPin,{allowAbsent:true}),{});
 await assert.rejects(()=>legacyBom(noObjects,masterPin),/SOURCE_MISSING/);
 await assert.rejects(()=>legacyBom({get:async()=>({size:9})},masterPin,{allowAbsent:true}),/SOURCE_MISSING/);
 await assert.rejects(()=>legacyBom({get:async()=>({size:10,text:async()=>'0123456789'})},masterPin,{allowAbsent:true}),/SOURCE_CORRUPT/);
 const c=await runtimeCatalog({},owner,()=>legacyBom(noObjects,masterPin,{allowAbsent:true}),{scopes:['AB'],includeBom:true},undefined,emptyRebuild);
 assert.equal(c.imported.meta.bomRowCount,0);
 assert.match(c.imported.meta.bomSource,/尚未建立/);
});
test('bounded route permission requires the real first-owner receipt and authenticated rebuild admin',async()=>{
 const config=rebuildOwnerConfig(env,hosting);
 const req=new Request(config.origin+'/api/setup/rebuild-owner',{method:'POST',headers:{Origin:config.origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json','oai-authenticated-user-id':'visitor-fixture','oai-authenticated-user-email':env.PROCESS_REBUILD_OWNER_EMAIL}});
 let saved;
 await initializeRebuildOwner({request:req,config,body:{password:'synthetic-123',confirmation:'synthetic-123'},store:{assertEmpty:async()=>{},initialize:async r=>{saved=r;}},hashPassword:async()=>['scrypt','32768','8','3','a'.repeat(48),'b'.repeat(128)].join('$'),validatePassword:()=>{}});
 const receipt={project_id:saved.projectId,target:saved.target,manifest_sha:saved.manifest,owner_id:saved.ownerId};
 const db={prepare:()=>({first:async()=>receipt})};
 assert.equal(await permitsUnconfiguredRebuildCatalog(env,hosting,actor,db),true);
 assert.equal(await permitsUnconfiguredRebuildCatalog({...env,PROCESS_IMPORT_ENABLED:'1'},hosting,actor,db),false);
 assert.equal(await permitsUnconfiguredRebuildCatalog(env,{project_id:'another-site'},actor,db),false);
 assert.equal(await permitsUnconfiguredRebuildCatalog(env,hosting,{...actor,sessionType:'device'},db),false);
 assert.equal(await permitsUnconfiguredRebuildCatalog(env,hosting,actor,{prepare:()=>({first:async()=>({...receipt,manifest_sha:'fake'})})}),false);
});
