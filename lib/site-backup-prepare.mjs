// Private, generation-bound staging for trusted calibration and Local package plans.
// A plan is rebuilt by its business handler, never accepted from an HTTP client.
import {randomUUID} from 'node:crypto';
import {check,sha,hex,limits} from './site-backup-format.mjs';
import {verifyAttachment} from './site-backup-attachments.mjs';

const validJob="j.epoch=g.epoch AND j.project=s.project AND j.program=s.program AND j.state='open' AND j.expires>unixepoch()";
const tables='backup_prepare_job j JOIN backup_prepare_generation g ON g.id=1 JOIN backup_cut_site s ON s.singleton=1';
const active='EXISTS(SELECT 1 FROM '+tables+' WHERE j.id=? AND '+validJob+' AND s.project=? AND s.program=?)';
const maxTotal=40*1000*1000;
export function preparationStore({db,privateBucket,project,program,latest,readVersion,verifiedBody}){
  const q=(sql,...args)=>db.prepare(sql).bind(...args);
  const scope=id=>[id,project,program];
  const state=id=>q('SELECT j.* FROM '+tables+' WHERE j.id=? AND s.project=? AND s.program=? AND '+validJob,...scope(id)).first();
  async function open({intent,revision,stored,items}){
    check(hex.test(intent)&&typeof stored==='string'&&Number.isSafeInteger(revision)&&revision>0,'PREP_INTENT');
    const paths=new Set(),hashes=new Map();
    for(const {path,source=null,descriptor:d} of items){
      const canonical=/^canonical-images\/([a-f0-9]{64})\/([a-f0-9]{64})\.webp$/.exec(path);
      const copy=/^piece-calibration\/recovery\/v1\/media\/((?:piece-calibration|routine-equipment)\/photos\/([a-f0-9]{64}))$/.exec(path);
      const restore=/^((?:piece-calibration|routine-equipment)\/photos\/([a-f0-9]{64}))$/.exec(path);
      const manifest=/^piece-calibration\/recovery\/v1\/([a-f0-9]{64})\.json$/.exec(path);
      check(!paths.has(path)&&Number.isSafeInteger(d.size)&&d.size>0&&d.size<=5_000_000&&hex.test(d.sha256),'PREP_MEMBER');
      check(canonical&&!source&&d.type==='image/webp'&&canonical[2]===d.sha256&&d.metadata.sourceSha256===canonical[1]&&d.metadata.webSha256===d.sha256&&Object.keys(d.metadata).length===2
        ||copy&&source===copy[1]&&copy[2]===d.sha256&&Object.keys(d.metadata).length===0
        ||restore&&source==='piece-calibration/recovery/v1/media/'+path&&restore[2]===d.sha256
        ||manifest&&!source&&d.type==='application/json'&&manifest[1]===d.sha256&&Object.keys(d.metadata).length===0,'PREP_MEMBER');
      paths.add(path);hashes.set(d.sha256,d.size);
    }
    check(items.length<=65&&[...hashes.values()].reduce((a,b)=>a+b,0)<=maxTotal,'PREP_QUOTA');
    const stale=await q(`SELECT j.id FROM backup_prepare_job j WHERE j.project=? AND j.program=?
      AND (j.expires<=unixepoch() OR j.state!='open' OR j.epoch!=(SELECT epoch FROM backup_prepare_generation WHERE id=1))
      AND EXISTS(SELECT 1 FROM backup_prepare_member m WHERE m.job=j.id
        AND NOT EXISTS(SELECT 1 FROM backup_prepare_attempt a WHERE a.job=m.job AND a.ordinal=m.ordinal)) LIMIT 1`,project,program).first();
    if(stale)await sweep(stale.id,true);
    const {epoch}=await q('SELECT epoch FROM backup_prepare_generation WHERE id=1').first();
    const id=sha(JSON.stringify([project,program,epoch,intent,revision,sha(stored)]));
    const members=JSON.stringify(items.map(({path,source=null,sourceVersion=null,targetVersion=null,descriptor})=>[path,source,sourceVersion,targetVersion,JSON.stringify(descriptor)]));
    check(new TextEncoder().encode(members).length<=64*1024,'PREP_PLAN_LIMIT');
    const plan=sha(members);
    await q(`INSERT INTO backup_prepare_job(id,epoch,project,program,plan,base,revision,members,expires)
      SELECT ?,?,?,?,?,COALESCE((SELECT MAX(seq) FROM backup_cut_commit),0),?,?,unixepoch()+3600
      WHERE EXISTS(SELECT 1 FROM backup_cut_site WHERE project=? AND program=?)
      AND EXISTS(SELECT 1 FROM backup_prepare_generation WHERE id=1 AND epoch=?)
      AND EXISTS(SELECT 1 FROM shared_state WHERE id=1 AND revision=? AND "values"=?)
      AND (SELECT COUNT(*) FROM backup_prepare_job WHERE state='open' AND expires>unixepoch())<4
      AND (SELECT COUNT(*) FROM backup_prepare_job)<2048 ON CONFLICT(id) DO NOTHING`,
      id,epoch,project,program,plan,revision,items.length,project,program,epoch,revision,stored).run();
    const job=await state(id);check(job&&job.plan===plan,'PREP_STALE_OR_CLOSED');
    const advance=async()=>{
      const current=await state(id);check(current?.plan===plan,'PREP_STALE_OR_CLOSED');
      const n=current.cursor;
      if(n===items.length)return {prepared:n,total:items.length,done:true};
      const {path,source=null,descriptor,load}=items[n],serialized=JSON.stringify(descriptor);
      const existing=await latest(job.base,path);
      if(items[n].targetVersion!==undefined)check(existing?.seq===items[n].targetVersion,'CUT_RECOVERY_LINEAGE');
      if(existing?.descriptor)check(existing.descriptor===serialized||equalDescriptor(JSON.parse(existing.descriptor),descriptor),'PREP_EXISTING_CHANGED');
      const src=source?await latest(job.base,source):null;
      if(source){
        check(src?.descriptor&&src.seq===items[n].sourceVersion,'PREP_SOURCE_CHANGED');
        const d=JSON.parse(src.descriptor);
        check(d.sha256===descriptor.sha256&&d.size===descriptor.size&&d.type===descriptor.type,'PREP_SOURCE_CHANGED');
      }
      const key=existing?.descriptor||source?null:'maintenance/'+project+'/'+id+'/'+n;
      const reservation=q(`INSERT INTO backup_prepare_member(job,ordinal,path,source,descriptor,private_key)
        SELECT ?,?,?,?,?,? WHERE ${active} AND (SELECT cursor FROM backup_prepare_job WHERE id=?)=?
        AND (SELECT COUNT(*) FROM backup_prepare_member)<512
        AND (SELECT COALESCE(SUM(json_extract(descriptor,'$.size')),0) FROM backup_prepare_member WHERE private_key IS NOT NULL)+?<=?
        ON CONFLICT(job,ordinal) DO NOTHING`,id,n,path,source,serialized,key,...scope(id),id,n,key?descriptor.size:0,2*maxTotal);
      const attempt=randomUUID();
      const granted=q(`INSERT INTO backup_prepare_attempt SELECT ?,?,? WHERE ${active}
        AND EXISTS(SELECT 1 FROM backup_prepare_member WHERE job=? AND ordinal=? AND done=0 AND path=? AND descriptor=?)
        AND (SELECT COUNT(*) FROM backup_prepare_attempt)<8`,id,n,attempt,...scope(id),id,n,path,serialized);
      const [,permit]=await db.batch([reservation,granted]);
      if(permit.meta.changes!==1){
        const now=await state(id);check(now&&now.cursor>n,'PREP_BUSY_OR_QUOTA');
        return {prepared:now.cursor,total:items.length,done:now.cursor===items.length};
      }
      let uncertain=false;
      try{
        const raw=key?await load():await readVersion(descriptor);
        check(raw instanceof Uint8Array&&raw.length===descriptor.size&&sha(raw)===descriptor.sha256,'PREP_BODY');
        if(descriptor.type!=='application/json')await verifyAttachment({key:path,size:raw.length,type:descriptor.type,sha256:descriptor.sha256},raw,{});
        if(key){
          uncertain=true;await privateBucket.put(key,raw,{onlyIf:{etagDoesNotMatch:'*'}});uncertain=false;
          await verifiedBody(privateBucket,key,descriptor);
        }
        await db.batch([q('UPDATE backup_prepare_member SET done=1 WHERE job=? AND ordinal=? AND '+active,id,n,...scope(id)),
          q('UPDATE backup_prepare_job SET cursor=cursor+1 WHERE id=? AND cursor=? AND '+active+' AND EXISTS(SELECT 1 FROM backup_prepare_member WHERE job=? AND ordinal=? AND done=1)',id,n,...scope(id),id,n),
          q('DELETE FROM backup_prepare_attempt WHERE attempt=?',attempt)]);
      }catch(e){
        if(!uncertain)await q('DELETE FROM backup_prepare_attempt WHERE attempt=?',attempt).run();
        throw e;
      }
      const now=await state(id);check(now?.cursor>n,'PREP_STALE_OR_CLOSED');
      return {prepared:now.cursor,total:items.length,done:now.cursor===items.length};
    };
    return {id,plan,members,base:job.base,paths:[...paths],advance,
      present:async()=>(await q('SELECT COUNT(*) AS n FROM backup_prepare_member WHERE job=? AND private_key IS NULL AND done=1',id).first()).n};
  }
  function publication(job,operation,revision,stored){
    const {id,plan,base}=job;
    // At most 65 members. Set-based publication keeps the D1 statement and bind counts fixed.
    const predicate=`EXISTS(SELECT 1 FROM ${tables} WHERE j.id=? AND j.plan=? AND j.base=? AND j.revision=?
      AND j.cursor=j.members AND ${validJob} AND j.members=(SELECT COUNT(*) FROM backup_prepare_member m WHERE m.job=j.id AND done=1))
      AND EXISTS(SELECT 1 FROM shared_state WHERE id=1 AND revision=? AND "values"=?)
      AND NOT EXISTS(SELECT 1 FROM json_each(?) p LEFT JOIN backup_prepare_member m ON m.job=? AND m.ordinal=p.key
        WHERE m.path IS NOT json_extract(p.value,'$[0]') OR m.source IS NOT json_extract(p.value,'$[1]')
        OR m.descriptor IS NOT json_extract(p.value,'$[4]') OR m.done IS NOT 1
        OR (m.source IS NOT NULL AND json_extract(p.value,'$[2]') IS NOT (SELECT MAX(seq) FROM backup_cut_entry WHERE path=m.source AND seq<=?))
        OR (json_extract(p.value,'$[3]') IS NOT NULL AND json_extract(p.value,'$[3]') IS NOT (SELECT MAX(seq) FROM backup_cut_entry WHERE path=m.path AND seq<=?))
        OR m.private_key IS NOT CASE WHEN m.source IS NOT NULL OR (SELECT descriptor FROM backup_cut_entry WHERE path=m.path AND seq<=? ORDER BY seq DESC LIMIT 1) IS NOT NULL THEN NULL ELSE ?||m.ordinal END)
      AND NOT EXISTS(SELECT 1 FROM backup_prepare_member m WHERE m.job=? AND
        (EXISTS(SELECT 1 FROM backup_cut_entry e WHERE e.path=m.path AND e.seq>?) OR EXISTS(SELECT 1 FROM backup_cut_entry e WHERE e.path=m.source AND e.seq>?)))
      AND (SELECT COUNT(*) FROM backup_version_hold)+(SELECT COUNT(DISTINCT json_extract(descriptor,'$.sha256')) FROM backup_prepare_member WHERE job=?)<=?
      AND (SELECT COALESCE(SUM(size),0) FROM backup_version_hold)+(SELECT COALESCE(SUM(json_extract(descriptor,'$.size')),0) FROM backup_prepare_member WHERE job=?)<=?`;
    return {predicate,args:[id,plan,base,revision,revision,stored,job.members,id,base,base,base,'maintenance/'+project+'/'+id+'/',id,base,base,id,limits.objects,id,limits.total],
      statements:[
        q("INSERT INTO backup_version_hold SELECT DISTINCT json_extract(descriptor,'$.sha256'),json_extract(descriptor,'$.size') FROM backup_prepare_member WHERE job=? ON CONFLICT(sha) DO NOTHING",id),
        q("INSERT INTO backup_prepare_body SELECT json_extract(descriptor,'$.sha256'),private_key FROM backup_prepare_member WHERE job=? AND private_key IS NOT NULL ORDER BY ordinal ON CONFLICT(sha) DO NOTHING",id),
        q('INSERT INTO backup_cut_path SELECT c.seq,m.path FROM backup_prepare_member m JOIN backup_cut_commit c ON c.operation=? WHERE m.job=? ON CONFLICT(path) DO NOTHING',operation,id),
        q('INSERT INTO backup_cut_entry SELECT m.path,c.seq,m.descriptor FROM backup_prepare_member m JOIN backup_cut_commit c ON c.operation=? WHERE m.job=?',operation,id),
        q("UPDATE backup_prepare_job SET state='published',published=(SELECT seq FROM backup_cut_commit WHERE operation=?) WHERE id=?",operation,id),
        q("UPDATE backup_cut_commit SET valid=(changes()=1) WHERE operation=?",operation)],
      witness:q(`UPDATE backup_cut_commit SET valid=(
        (SELECT COUNT(*) FROM backup_cut_entry e
         JOIN backup_prepare_member m ON m.job=? AND m.path=e.path AND m.descriptor=e.descriptor
         JOIN backup_cut_path p ON p.path=e.path AND p.born<=e.seq
         JOIN backup_version_hold h ON h.sha=json_extract(m.descriptor,'$.sha256') AND h.size=json_extract(m.descriptor,'$.size')
         WHERE e.seq=backup_cut_commit.seq AND (m.private_key IS NULL OR EXISTS(SELECT 1 FROM backup_prepare_body b WHERE b.sha=h.sha)))
        =(SELECT members FROM backup_prepare_job WHERE id=? AND state='published' AND published=backup_cut_commit.seq))
        WHERE operation=?`,id,id,operation)};
  }
  async function sweep(id,cancel=false){
    check(hex.test(id),'PREP_INTENT');
    const closed=await q("UPDATE backup_prepare_job SET state=CASE WHEN state='open' THEN 'closed' ELSE state END WHERE id=? AND project=? AND program=? AND (state!='open' OR expires<=unixepoch() OR ?=1)",...scope(id),Number(cancel)).run();
    check(closed.meta.changes===1,'PREP_RETAINED');
    const row=await q('SELECT m.ordinal,m.private_key,b.sha FROM backup_prepare_member m LEFT JOIN backup_prepare_body b ON b.private_key=m.private_key WHERE m.job=? AND NOT EXISTS(SELECT 1 FROM backup_prepare_attempt a WHERE a.job=m.job AND a.ordinal=m.ordinal) ORDER BY ordinal LIMIT 1',id).first();
    if(row){
      // Closed job IDs never reopen. No other job writes this private key.
      if(row.private_key&&!row.sha)await privateBucket.delete(row.private_key);
      await q('DELETE FROM backup_prepare_member WHERE job=? AND ordinal=?',id,row.ordinal).run();
    }
    const {n}=await q('SELECT COUNT(*) AS n FROM backup_prepare_member WHERE job=?',id).first();
    return {remaining:n,pending:!row&&n>0};
  }
  return {open,publication,sweep};
}
function equalDescriptor(a,b){
  return a.sha256===b.sha256&&a.type===b.type&&a.size===b.size&&Object.keys(a.metadata).length===Object.keys(b.metadata).length&&Object.keys(a.metadata).every(k=>a.metadata[k]===b.metadata[k]);
}
