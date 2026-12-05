import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import setup from '../scripts/fqc-reset-request-fixture.cjs';
import authority from '../scripts/routine-reset-authority-fixture.cjs';
import {provisionCatalog} from './site-backup-generation.mjs';

export async function protectedReset(t,{isolated,ok}){
  const harness=await setup(t,{format:'inline'}),{f}=harness;
  const {siteOwnerIdSha256,scopes,...common}=JSON.parse(authority.enable(f));
  const enrollmentId=randomUUID(),secret=randomBytes(32).toString('hex');
  const bindings={PROCESS_PROGRAM_COMMIT:common.programCommit,PROCESS_SESSION_SECRET:f.env.PROCESS_SESSION_SECRET,
    PROCESS_ROUTINE_RESET_ENROLLMENT:JSON.stringify({...common,enrollmentId,secret}),
    PROCESS_ROUTINE_RESET_ACTIVATION:JSON.stringify({...common,scopes,enrollmentId})};
  const site=await isolated(t,'protectedreset',bindings,null,false,true,{resetFixture:authority.origin,
    routeFiles:['routine-reset','routine-reset-enrollment'],rowProbe:()=>new Response(null)});
  await provisionCatalog(site);
  // Only seed rows from the local authorization harness, including its independent
  // target, transfer and owner-bootstrap receipts. No network source or storage client.
  for(const table of ['shared_state','process_snapshot_transfers','process_snapshot_target','process_owner_bootstrap']){
    const row=f.db.prepare('SELECT * FROM '+table).get(),keys=Object.keys(row);
    await site.db.prepare('INSERT INTO '+table+'('+keys.map(k=>'"'+k+'"').join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').bind(...Object.values(row)).run();
  }
  const cookie=await harness.cookie('frank'),enroll='/api/routine-reset-enrollment',reset='/api/routine-reset?scope=fqc';
  const call=(url,body,headers=authority.headers)=>site.send(url,{resetFixture:true,headers,cookie,...(body?{method:'POST',body}:{})});
  const row=()=>site.db.prepare('SELECT * FROM shared_state WHERE id=1').first();
  const seq=async()=>(await site.db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM backup_cut_commit').first()).n;
  const begin={action:'begin',confirm:'BEGIN OWNER ENROLLMENT'},before=await row();
  assert.equal((await call(enroll,begin,{})).status,403);
  assert.equal((await(await ok(await call(reset+'&capability=1'))).json()).available,false);
  const proof=await(await ok(await call(enroll,begin))).json();
  const confirm={action:'confirm',confirm:'ENROLL CURRENT SIGNED-IN OWNER',token:proof.token};
  const ack=await(await ok(await call(enroll,confirm))).json();assert.equal(ack.status,'confirmed');
  const confirmed=await seq(),c=await(await ok(await call(reset+'&capability=1'))).json();
  assert.equal(c.actorId,'frank');assert(c.available);assert.equal((await row()).revision,before.revision+2);
  const decision={id:randomUUID(),scope:'fqc',confirm:'RESET FQC',irreversibleAck:true,reason:'Synthetic retained history',pendingCount:c.pendingCount,revision:c.revision};
  await site.db.prepare("CREATE TRIGGER stop_reset BEFORE UPDATE ON shared_state BEGIN SELECT RAISE(ABORT,'fixture write failed'); END").run();
  assert(!(await call(reset,decision)).ok);assert.equal(await seq(),confirmed);
  await site.db.prepare('DROP TRIGGER stop_reset').run();
  await ok(await call(reset,decision));const done=await row();
  assert.equal(done.revision,c.revision+1);assert.equal(await seq(),confirmed+1);
  await ok(await call(reset,decision));assert.equal(await seq(),confirmed+1);
  const rows=(await site.db.prepare("SELECT descriptor FROM backup_cut_entry WHERE path='row/shared_state/1' ORDER BY seq").all()).results;
  assert.equal(rows.length,3);
  for(const {descriptor} of rows){
    assert(descriptor);for(const excluded of ['routineResetEnrollments',secret,proof.token,siteOwnerIdSha256])assert(!descriptor.includes(excluded));
  }
}
