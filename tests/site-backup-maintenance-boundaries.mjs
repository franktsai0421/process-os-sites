import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {importWebImages,imageKey} from '../lib/canonical-images.mjs';
import {randomUUID} from 'node:crypto';
import {sha} from '../lib/site-backup-format.mjs';

// Offline package repair really can leave one physical R2 object after a
// later file fails. This is a stop condition for unattended source adoption.
export async function maintenanceBoundaries(t,{isolated,ok}){
  const token=randomUUID(),site=await isolated(t,'unsealedmaintenance',{PROCESS_RELEASE_TOKEN:token,PROCESS_RELEASE_DISABLED:'false'},null,false,true,{routeFiles:['routine-reset','routine-reset-enrollment'],projectWrites:false,rowProbe:()=>new Response(null)});
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'backup-local-webp-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const images=await Promise.all(['red','blue'].map(async color=>{
    const {default:sharp}=await import('sharp');
    const raw=await sharp({create:{width:2,height:2,channels:3,background:color}}).webp().toBuffer();
    const source=sha(color),digest=sha(raw);
    return {raw,record:{id:'asset:'+source,sha256:source,web:{version:digest,sha256:digest,path:'assets/web/'+digest+'.webp',mime:'image/webp',bytes:raw.length,width:2,height:2}}};
  }));
  const dir=path.join(temp,'data/canonical');await fs.mkdir(path.join(dir,'assets/web'),{recursive:true});
  const write=({record,raw})=>fs.writeFile(path.join(dir,record.web.path),raw,{mode:0o600});
  await write(images[0]);const records=images.map(i=>i.record);
  await assert.rejects(importWebImages(temp,records,site.bucket),{code:'ENOENT'});
  assert(await site.bucket.head(imageKey(records[0])));assert.equal(await site.bucket.head(imageKey(records[1])),null);
  await write(images[1]);assert.deepEqual(await importWebImages(temp,records,site.bucket),{present:1,imported:1,tombstones:0});
  const reset=await site.send('/api/routine-reset-enrollment?status=1',{method:'GET'});
  assert.equal(reset.status,403);assert.equal((await reset.json()).error,'ENROLLMENT_UNAVAILABLE');
  const current=await site.send('/api/routine-reset?scope=fqc&operationId=synthetic-original');
  assert.equal(current.status,403);assert.equal((await current.json()).error,'RESET_UNAVAILABLE');
  const users=JSON.stringify([{id:'admin',role:'admin',enabled:true},{id:'frank',role:'admin',enabled:true}]);
  const values={platformUsers:users,masterDataControl:'{}',approvalVersions:'[]'};
  await site.db.prepare('INSERT INTO shared_state VALUES(1,1,?,?)').bind(JSON.stringify(values),'synthetic').run();
  const request={action:'replace',confirm:'REPLACE_WITH_LOCAL_SNAPSHOT',baseRevision:1,values:{...values,dispatchBoard:'{"new":true}'}};
  const release=()=>site.send('/api/release-state',{method:'POST',headers:{'X-Process-Release-Token':token},body:request});
  const result=await(await ok(await release())).json();assert.equal(result.revision,2);
  assert.equal((await site.db.prepare('SELECT COUNT(*) AS n FROM state_backups WHERE id IN(?,?)').bind(result.oldBackupId,result.newBackupId).first()).n,2);
  assert.equal((await release()).status,409);
}
