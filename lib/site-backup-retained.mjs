// Server-private proofs for the FQC record slots of the current shared row.
// Neither a client-supplied digest nor a pointer from another table/slot is a receipt.
import {bytes,check,hex,sameKeys,sha} from './site-backup-format.mjs';
import {recordPath} from './site-backup-graph.mjs';

const groups=['values','legacySources','allocations'];
const slots=['qualityMasterControl','routineFqcControl'];
const shared='row/shared_state/1';

export function slotRefs(manifest,slot){
  const refs={};
  for(const group of groups){
    if(!Object.hasOwn(manifest?.[group]??{},slot))continue;
    const ref=manifest[group][slot],match=recordPath.exec(ref?.key);
    check(match&&sameKeys(ref,['key','sha256'])&&match[2]===ref.sha256,'CUT_RETAINED_REF');
    refs[group]={key:ref.key,sha256:ref.sha256};
  }
  return refs;
}

export function retainedSlots(manifest){
  return slots.filter(slot=>groups.some(group=>Object.hasOwn(manifest?.[group]??{},slot)));
}

export function retainedRecords({stmt,project,program}){
  const currentSeq='(SELECT seq FROM backup_cut_entry WHERE path=? AND seq<=? ORDER BY seq DESC LIMIT 1)';
  async function links(seq){
    const {results}=await stmt('SELECT l.slot,l.receipt,r.proof FROM backup_cut_row_reference l LEFT JOIN backup_cut_reference r ON r.id=l.receipt WHERE l.seq='+currentSeq,shared,seq).all();
    return new Map(results.map(({slot,receipt,proof})=>{
      check(slots.includes(slot),'CUT_RETAINED_SLOT');
      if(receipt===null)return [slot,null];
      check(typeof proof==='string'&&sha(proof)===receipt,'CUT_RETAINED_PROOF');
      const p=JSON.parse(proof);
      check(p.project===project&&p.program===program&&p.slot===slot,'CUT_RETAINED_PROOF');
      return [slot,{id:receipt,proof:p}];
    }));
  }
  async function prepare(before,after,seq,lookup){
    const prior=JSON.parse(before.values).__processRecords;
    const previous=await links(seq),saved=new Map();
    const ordered=retainedSlots(after),unchangedSlots=new Set(ordered.filter(slot=>
      JSON.stringify(slotRefs(after,slot))===JSON.stringify(slotRefs(prior,slot))));
    async function resolve(slot,source,render){
      const unchanged=unchangedSlots.has(slot);
      const previousProof=previous.get(slot);
      if(unchanged&&previousProof&&JSON.stringify(previousProof.proof.source)===JSON.stringify(source)){
        saved.set(slot,{id:previousProof.id});
        return previousProof.proof.portable;
      }
      try{
        const {portable,frames,required}=await render();
        check(required.size<=24&&new Set([...frames.keys(),...required]).size<=35,'CUT_RETAINED_LIMIT');
        const members=new Map([...frames].map(([path,f])=>[path,f.descriptor]));
        for(const path of required){
          const item=await lookup(path);
          check(item?.descriptor,'CUT_RETAINED_MISSING');
          members.set(path,JSON.parse(item.descriptor));
        }
        const proof=JSON.stringify({project,program,slot,source,portable,members:[...members]});
        check(proof.length<=65536,'CUT_RETAINED_LIMIT');
        saved.set(slot,{id:sha(proof),proof,members,frames,required:unchanged?[]:required});
        return portable;
      }catch(error){
        // Missing/corrupt old content has no authority over an unrelated business
        // CAS. Record the gap durably. Changed references and other errors fail closed.
        if(!unchanged||!['CUT_ROW_SOURCE','CUT_ROW_SOURCE_HASH','CUT_ROW_SOURCE_UNAVAILABLE','CUT_ROW_SOURCE_LIMIT','CUT_ROW_FRAME_LIMIT','CUT_RETAINED_LIMIT','CUT_RETAINED_MISSING','BACKUP_REFERENCE_MISSING'].includes(error.message))throw error;
        saved.set(slot,null);
        return null;
      }
    }
    function statements(operation){
      // Assert the exact source of the "unchanged" comparison before the original
      // business statement. Its own actor/session/revision guards remain intact.
      const result=[stmt('UPDATE backup_cut_commit SET no_match=NOT EXISTS(SELECT 1 FROM shared_state WHERE id=1 AND revision=? AND "values"=?) WHERE operation=?',before.revision,before.values,operation)];
      for(const [slot,record] of saved){
        if(record?.proof){
          result.push(stmt('INSERT INTO backup_cut_reference(id,proof) VALUES(?,?) ON CONFLICT(id) DO NOTHING',record.id,record.proof));
          const hashes=[...new Set([...record.members.values()].map(v=>v.sha256))];
          result.push(stmt('INSERT INTO backup_cut_reference_hold(id,sha) SELECT ?,value FROM json_each(?) WHERE 1 ON CONFLICT(id,sha) DO NOTHING',record.id,JSON.stringify(hashes)));
        }
        result.push(stmt('INSERT INTO backup_cut_row_reference SELECT seq,?,? FROM backup_cut_commit WHERE operation=?',slot,record?.id??null,operation));
      }
      return result;
    }
    ordered.sort((a,b)=>Number(unchangedSlots.has(a))-Number(unchangedSlots.has(b)));
    return {slots:ordered,resolve,saved,statements};
  }
  async function readable(seq){
    const gap=await stmt('SELECT 1 AS gap FROM backup_cut_row_reference WHERE seq='+currentSeq+' AND receipt IS NULL LIMIT 1',shared,seq).first();
    check(!gap,'CUT_RETAINED_GAP');
  }
  async function verifyManifest(seq,manifest){
    const receiptSet=await links(seq);
    const row=await stmt('SELECT descriptor FROM backup_cut_entry WHERE path=? AND seq='+currentSeq,shared,shared,seq).first();
    check(row?.descriptor!==null&&![...receiptSet.values()].includes(null),'CUT_RETAINED_GAP');
    const pinned=row&&JSON.parse(row.descriptor);
    const requiredSlots=retainedSlots(pinned&&JSON.parse(pinned.values).__processRecords);
    check(requiredSlots.length===receiptSet.size&&requiredSlots.every(s=>receiptSet.has(s)),'CUT_RETAINED_GAP');
    const current=manifest.tables?.shared_state;
    // A self-consistent header from a different revision cannot introduce FQC
    // pointers into a cut taken before those slots were originally verified.
    const declared=current?.[0]&&JSON.parse(current[0].values).__processRecords;
    check(retainedSlots(declared).every(slot=>receiptSet.has(slot)),'CUT_RETAINED_GAP');
    if(!receiptSet.size)return;
    const expected=new Map();
    check(current?.length===1&&current[0].id===1,'CUT_RETAINED_ROW');
    for(const [slot,entry] of receiptSet){
      const refs=slotRefs(declared,slot);
      check(JSON.stringify(refs)===JSON.stringify(entry.proof.portable),'CUT_RETAINED_ROW');
      for(const [path,d] of entry.proof.members){
        const prior=expected.get(path);
        check(!prior||JSON.stringify(prior)===JSON.stringify(d),'CUT_RETAINED_CONFLICT');
        expected.set(path,d);
      }
    }
    // The pinned row includes the original revision, other modules and actors.
    check(pinned&&sameKeys(current[0],Object.keys(pinned))&&Object.entries(pinned).every(([k,v])=>current[0][k]===v),'CUT_RETAINED_ROW');
    const paths=[...expected.keys()];
    check(paths.length>0&&paths.length<=70,'CUT_RETAINED_LIMIT');
    const {results}=await stmt('SELECT p.path,(SELECT descriptor FROM backup_cut_entry e WHERE e.path=p.path AND e.seq<=? ORDER BY seq DESC LIMIT 1) AS descriptor FROM backup_cut_path p WHERE p.path IN ('+paths.map(()=>'?').join(',')+')',seq,...paths).all();
    check(results.length===paths.length&&results.every(r=>r.descriptor===JSON.stringify(expected.get(r.path))),'CUT_RETAINED_BINDING');
    const seen=new Set();
    for(const [path,text] of Object.entries(manifest.documents??{})){
      const d=expected.get(path);if(!d)continue;
      check(recordPath.test(path)&&typeof text==='string'&&bytes(text).length===d.size&&sha(text)===d.sha256,'CUT_RETAINED_MEMBER');
      seen.add(path);
    }
    for(const [kind,items] of [['frames',manifest.frames],['media',manifest.media]])for(const file of items){
      const d=expected.get(file.key);if(!d)continue;
      check(!seen.has(file.key)&&file.size===d.size,'CUT_RETAINED_MEMBER');
      const frame=recordPath.exec(file.key);
      if(frame)check(kind==='frames'&&frame[2]===d.sha256,'CUT_RETAINED_MEMBER');
      else{
        const meta=file.customMetadata;
        check(kind==='media'&&hex.test(file.sha256)&&file.sha256===d.sha256&&file.type===d.type&&
          meta&&sameKeys(meta,Object.keys(d.metadata))&&Object.entries(d.metadata).every(([k,v])=>meta[k]===v),'CUT_RETAINED_MEMBER');
      }
      seen.add(file.key);
    }
    check(seen.size===expected.size,'CUT_RETAINED_MEMBER');
  }
  return {prepare,readable,verifyManifest};
}
