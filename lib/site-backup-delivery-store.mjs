import {randomUUID} from 'node:crypto';
import {check,sha,limits} from './site-backup-format.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const active='EXISTS(SELECT 1 FROM backup_cut_pin p JOIN backup_cut_site s ON s.singleton=1 AND s.program=p.program WHERE p.job=? AND p.owner=? AND s.project=? AND p.program=? AND p.canceled=0 AND p.expires_at>unixepoch())';
const limitsByJob={parts:512,bytes:limits.total};
const siteLimits={objects:2048,bytes:2*limits.total,writes:4};
export function deliveryStore({db,privateBucket,project,program,owner}){
  const q=(sql,...args)=>db.prepare(sql).bind(...args);
  const key=(job,digest)=>'deliveries/'+project+'/'+job+'/'+digest;
  async function validate(job,id){
    check((await q('SELECT '+active+' AS admitted',job,id,project,program).first())?.admitted===1,'CUT_NOT_ACTIVE');
  }
  // Only an internal assembler supplies these bytes. This admits one immutable
  // object, not a ready file or a source certification. No request-body endpoint.
  async function stage(job,raw){
    const id=await owner();
    check(raw instanceof Uint8Array&&raw.length>0&&raw.length<=4*1024*1024,'CUT_PART_SIZE');
    const digest=sha(raw),size=raw.length,attempt=randomUUID(),scope=[job,id,project,program];
    const reservation=q(`INSERT INTO backup_delivery_object(job,sha,size)
      SELECT ?,?,? WHERE ${active}
      AND (SELECT COUNT(*) FROM backup_delivery_object WHERE job=?)<?
      AND (SELECT COALESCE(SUM(size),0) FROM backup_delivery_object WHERE job=?)+?<=?
      AND (SELECT COUNT(*) FROM backup_delivery_object)<?
      AND (SELECT COALESCE(SUM(size),0) FROM backup_delivery_object)+?<=?
      ON CONFLICT(job,sha) DO NOTHING`,job,digest,size,...scope,job,limitsByJob.parts,job,size,limitsByJob.bytes,siteLimits.objects,size,siteLimits.bytes);
    const grant=q(`INSERT INTO backup_delivery_attempt(job,sha,attempt) SELECT ?,?,?
      WHERE ${active} AND EXISTS(SELECT 1 FROM backup_delivery_object WHERE job=? AND sha=? AND size=? AND stored=0)
      AND (SELECT COUNT(*) FROM backup_delivery_attempt)<?`,job,digest,attempt,...scope,job,digest,size,siteLimits.writes);
    const [,permit]=await db.batch([reservation,grant]);
    if(permit.meta.changes!==1){
      await validate(job,id);
      const prior=await q('SELECT stored,size FROM backup_delivery_object WHERE job=? AND sha=?',job,digest).first();
      check(prior,'CUT_STAGE_QUOTA');check(prior.stored===1&&prior.size===size,'CUT_STAGE_BUSY');
    }else{
      // A lost/ambiguous R2 acknowledgement leaves the attempt and its capacity
      // charged. Expiry alone must never let GC race a still outstanding PUT.
      await privateBucket.put(key(job,digest),raw,{onlyIf:{etagDoesNotMatch:'*'}});
      // R2 settled. On read-back failure the reservation is retained for repair,
      // but there is no longer an in-flight PUT that can resurrect a deleted key.
      try{
        const obj=await privateBucket.get(key(job,digest));
        check(obj&&obj.size===size&&sha(await readBoundedBody(obj.body,size))===digest,'CUT_BLOB_HASH');
        await db.batch([q('UPDATE backup_delivery_object SET stored=1 WHERE job=? AND sha=?',job,digest),q('DELETE FROM backup_delivery_attempt WHERE attempt=?',attempt)]);
      }catch(error){
        await q('DELETE FROM backup_delivery_attempt WHERE attempt=?',attempt).run();throw error;
      }
    }
    await validate(job,await owner());return {sha:digest,bytes:size};
  }
  async function sweepOne(job){
    const id=await owner();
    const closed=await q(`SELECT 1 AS ok FROM backup_cut_pin p JOIN backup_cut_site s ON s.singleton=1 AND s.program=p.program
      WHERE p.job=? AND p.owner=? AND s.project=? AND p.program=? AND (p.canceled=1 OR p.expires_at<=unixepoch())`,job,id,project,program).first();
    check(closed,'CUT_RETENTION');
    // Closed job IDs never reopen. A conflicting admission either committed
    // before closure (has an attempt here), or cannot obtain permission to PUT.
    const obj=await q(`SELECT o.sha,o.size FROM backup_delivery_object o WHERE job=?
      AND NOT EXISTS(SELECT 1 FROM backup_delivery_attempt a WHERE a.job=o.job AND a.sha=o.sha)
      ORDER BY sha LIMIT 1`,job).first();
    if(!obj){
      const remaining=await q('SELECT COUNT(*) AS n FROM backup_delivery_object WHERE job=?',job).first();
      if(remaining.n)return {reclaimedBytes:0,done:false,pending:remaining.n};
      // Bound metadata reclamation too. Keep the original, non-revivable pin
      // tombstone and every source version whose whole graph is uncertified.
      for(const [table,column] of [['backup_pack_member','ordinal'],['backup_pack_part','part'],['backup_cut_page','page']]){
        const pruned=await q('DELETE FROM '+table+' WHERE job=? AND '+column+' IN (SELECT '+column+' FROM '+table+' WHERE job=? ORDER BY '+column+' LIMIT 32)',job,job).run();
        if(pruned.meta.changes)return {reclaimedBytes:0,done:false,pruned:pruned.meta.changes};
      }
      await db.batch([q('DELETE FROM backup_cut_ready WHERE job=?',job),q('DELETE FROM backup_pack WHERE job=?',job)]);
      return {reclaimedBytes:0,done:true,pending:0};
    }
    await privateBucket.delete(key(job,obj.sha));
    const result=await q('DELETE FROM backup_delivery_object WHERE job=? AND sha=?',job,obj.sha).run();
    return {reclaimedBytes:result.meta.changes?obj.size:0,done:false};
  }
  return {stage,sweepOne};
}
