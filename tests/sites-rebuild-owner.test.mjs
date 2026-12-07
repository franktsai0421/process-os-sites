import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {d1,fakeR2} from './hosted-import-fixtures.mjs';
import {createOwnerBootstrapStore} from '../lib/sites-owner-bootstrap-store.mjs';
import {passwordHash,verifyPassword,validatePassword} from '../lib/passwords.ts';
import {authorizeRebuildOwner,initializeRebuildOwner,rebuildOwnerConfig,rebuildOwnerProject} from '../lib/sites-rebuild-owner.mjs';
const settings={PROCESS_REBUILD_OWNER_SETUP_ENABLED:'1',PROCESS_REBUILD_OWNER_EMAIL:'owner@example.invalid',PROCESS_PROGRAM_COMMIT:'a'.repeat(40),PROCESS_SESSION_SECRET:'b'.repeat(64),PROCESS_SESSION_REVOCATION_ENABLED:'1',PROCESS_RELEASE_DISABLED:'true',DEMO_LOGIN_ENABLED:'false'};
const hosting={project_id:rebuildOwnerProject},config=rebuildOwnerConfig(settings,hosting),password='Synthetic-new-owner-password';
const body={password,confirmation:password};
const request=(headers={},url=config.origin+'/api/setup/rebuild-owner')=>new Request(url,{method:'POST',headers:{Origin:config.origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json','oai-authenticated-user-id':'fixture-owner-777','oai-authenticated-user-email':'owner@example.invalid',...headers}});
function fixture(t){
 const sqlite=new DatabaseSync(':memory:'),bucket=fakeR2();
 for(const file of fs.readdirSync(new URL('../drizzle-sites-fresh/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())sqlite.exec(fs.readFileSync(new URL('../drizzle-sites-fresh/'+file,import.meta.url),'utf8'));
 const store=createOwnerBootstrapStore(d1(sqlite),bucket);
 t.after(()=>sqlite.close());
 return {sqlite,bucket,run:args=>initializeRebuildOwner({request:request(),config,body,store,hashPassword:passwordHash,validatePassword,...args})};
}
test('only explicit private rebuild config is on, never TEST or an import target',()=>{
 for(const hosting of [{project_id:'appgprj_6ad9abaff47c8191846eb9821034696b'},{}, {project_id:'unrelated'}])assert.throws(()=>rebuildOwnerConfig(settings,hosting));
 for(const change of [{PROCESS_REBUILD_OWNER_SETUP_ENABLED:''},{PROCESS_REBUILD_OWNER_EMAIL:''},{PROCESS_SESSION_SECRET:'a'},{DEMO_LOGIN_ENABLED:'true'},{PROCESS_IMPORT_ENABLED:'1'},{PROCESS_OWNER_BOOTSTRAP_ENABLED:'1'},{PROCESS_RELEASE_DISABLED:'false'}])assert.throws(()=>rebuildOwnerConfig({...settings,...change},hosting));
});
test('reject unidentified/other account, cross-origin requests and wrong path',()=>{
 for(const change of [{'oai-authenticated-user-id':''},{'oai-authenticated-user-email':'wrong@example.invalid'},{Origin:'https://wrong.example'},{'Sec-Fetch-Site':'cross-site'},{'Content-Type':'text/plain'}])assert.throws(()=>authorizeRebuildOwner(request(change),config));
 assert.throws(()=>authorizeRebuildOwner(request({},config.origin+'/api/setup/owner'),config));
 assert.throws(()=>authorizeRebuildOwner(request({},config.origin+'/api/setup/rebuild-owner?attempt=1'),config));
});
test('creates a single login-capable owner with no copied passwords, draft or maintenance mode',async t=>{
 const f=fixture(t);
 const result=await f.run();
 assert.deepEqual(result,{initialized:true,loginRequired:true});
 const value=JSON.parse(f.sqlite.prepare('SELECT "values" value FROM shared_state').get().value),users=JSON.parse(value.platformUsers);
 assert.deepEqual(Object.keys(value),['platformUsers']);
 assert.equal(users.length,1);
 assert.equal(users[0].id,'frank');
 assert.equal(users[0].role,'admin');
 assert.equal(users[0].enabled,true);
 assert.equal(await verifyPassword(users[0],password),true);
 assert.equal(await verifyPassword(users[0],'wrong'),false);
 assert.doesNotMatch(JSON.stringify(value),/Synthetic-new-owner-password/);
 const receipt=f.sqlite.prepare('SELECT * FROM process_owner_bootstrap').get();
 assert.equal(receipt.project_id,rebuildOwnerProject);
 assert.doesNotMatch(JSON.stringify(receipt),/Synthetic-new-owner-password/);
 await assert.rejects(f.run(),/OWNER_SETUP_OCCUPIED/);
 f.sqlite.exec('DELETE FROM shared_state');
 await assert.rejects(f.run(),/OWNER_SETUP_OCCUPIED/);
});
test('bad body and existing media do not set the owner',async t=>{
 const f=fixture(t);
 await assert.rejects(f.run({body:{...body,role:'staff'}}),/REBUILD_OWNER_INPUT/);
 await assert.rejects(f.run({body:{...body,confirmation:'wrong'}}),/PASSWORD_MISMATCH/);
 await f.bucket.put('synthetic-media',new Uint8Array([1]));
 await assert.rejects(f.run(),/OWNER_SETUP_OCCUPIED/);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM process_owner_bootstrap').get().n,0);
});
test('concurrent requests cannot overwrite credentials',async t=>{
 const f=fixture(t);
 const results=await Promise.allSettled([f.run(),f.run()]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM shared_state').get().n,1);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM process_owner_bootstrap').get().n,1);
});
