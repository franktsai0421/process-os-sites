// Only the pinned demonstration file can enter this disposable Miniflare target.
import { readFileSync, statSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const hash = data => createHash('sha256').update(data).digest('hex');
const file = resolve(process.argv[2] || '');
assert.equal(statSync(file).size,2530,'Use only the synthetic fixture');
assert.equal(hash(readFileSync(file)), '67b424835b197d1e9b7d1dc828adc5f31d054a33c4e77fda614f67076c031642');
const harness=readFileSync('tests/site-backup-native.test.mjs','utf8').replace(/\r\n/g,'\n');
assert.equal(hash(harness),'009f57ebb9c6f8a8c588937862b23c26dc723e4ececc60292d71f48fc25b73db','Use the pinned checkout');
const prefix=harness.slice(0,harness.indexOf('const jpeg=')).replaceAll("from './observation-read-probe.mjs'","from '../tests/observation-read-probe.mjs'").replaceAll("from './site-backup-export-probe.mjs'","from '../tests/site-backup-export-probe.mjs'");
const rehearsal=`
await test('fixed synthetic Windows fixture to a fresh local D1/R2',async t=>{
  const sourceFile=process.env.LOCAL_SYNTHETIC_SMOKE;
  const bytes=await fs.readFile(sourceFile);
  assert.equal(bytes.length,2530);
  assert.equal(hash(bytes),'67b424835b197d1e9b7d1dc828adc5f31d054a33c4e77fda614f67076c031642');
  const project='appgprj_synthetic_windowssmoke',origin='https://windowssmoke.synthetic.invalid';
  const digest='0ae1b0b01c10f426b5986ef59c066e784c248789e9ea173eee14516036f20cc5';
  const fingerprint=secret(),bootstrap=secret(),password=secret();
  const target=await isolated(t,'windowssmoke',{PROCESS_BACKUP_FRESH_PROJECT_ID:project,PROCESS_IMPORT_ENABLED:'1',PROCESS_IMPORT_ORIGIN:origin,
    PROCESS_IMPORT_MANIFEST_SHA256:digest,PROCESS_IMPORT_TARGET_FINGERPRINT:fingerprint,PROCESS_OWNER_BOOTSTRAP_ENABLED:'1',PROCESS_OWNER_BOOTSTRAP_SECRET:bootstrap,
    PROCESS_OWNER_BOOTSTRAP_EXPIRES_AT:new Date(Date.now()+300000).toISOString(),
    PROCESS_IMPORT_CAPACITY_JSON:JSON.stringify({projectId:project,targetFingerprint:fingerprint,checkedAt:new Date().toISOString(),reference:'synthetic',d1AvailableBytes:1e8,r2AvailableBytes:3e9})});
  await ok(await target.send('/api/setup/owner',{method:'POST',body:{bootstrapKey:bootstrap,password,confirmation:password}}));
  await target.config({PROCESS_OWNER_BOOTSTRAP_ENABLED:'0',PROCESS_OWNER_BOOTSTRAP_SECRET:''});
  const cookie=await target.cookie('frank',password);
  const headers={'Content-Type':'application/octet-stream','X-Backup-Mode':'fresh','X-Backup-Confirm-Site':origin};
  const send=action=>target.send(api+action,{method:'POST',cookie,body:bytes,headers});
  const preview=await(await ok(await send('preview'))).json();
  assert.equal(preview.digest,digest);headers['X-Backup-Confirmation']=preview.confirmation;
  assert((await(await ok(await send('restore'))).json()).restored);
  assert.equal((await target.db.prepare('SELECT count(*) AS n FROM state_backups').first()).n,9);
  const src=await openArchive(new Response(bytes).body);
  try{
    for(const row of src.manifest.tables.state_backups)assert.deepEqual(await target.db.prepare('SELECT * FROM state_backups WHERE id=?').bind(row.id).first(),row);
    const current=JSON.parse((await target.db.prepare('SELECT * FROM shared_state WHERE id=1').first()).values);
    assert.equal(JSON.parse(current.publishedProcess).message,'synthetic / 合成 / thử');
    const item=src.manifest.media[0];assert.equal(hash(Buffer.from(await(await target.bucket.get(item.key)).arrayBuffer())),item.sha256);
  }finally{await src.close();}
});
`;
const staging=mkdtempSync(resolve('.synthetic-windows-restore-'));
try {
  const entry=resolve(staging,'rehearsal.mjs');
  writeFileSync(entry,prefix+rehearsal,{flag:'wx',mode:0o600});
  const result=spawnSync(process.execPath,[entry],{stdio:'inherit',timeout:95000,env:{...process.env,LOCAL_SYNTHETIC_SMOKE:file}});
  if(result.error)throw result.error;
  process.exitCode=result.status??1;
} finally { rmSync(staging,{recursive:true,force:true}); }
