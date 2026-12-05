import {ArchiveHash} from '../public/process/site-backup-sha256.mjs';
import {archivePrefix,bytes,check,decode,end,format,hex,limits,schema,sha} from './site-backup-format.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const maximumBytes=4*1024*1024,maximumMembers=32;
const initial=JSON.stringify(new ArchiveHash().checkpoint());
const footer=bytes(end(2)),footerSha=sha(footer),prefixSize=archivePrefix(1).length;

// Input is a private, retained projection whose documents/media have ALREADY
// passed the V2 graph and portability checks. No public caller supplies paths.
// This component produces a verified candidate. It has no SQL to publish ready.
export function archivePacker({db,privateBucket,project,program,active,verifyManifest,delivery}){
  const q=(sql,...args)=>db.prepare(sql).bind(...args);
  const pinned='EXISTS(SELECT 1 FROM backup_cut_pin p JOIN backup_cut_site s ON s.singleton=1 AND s.program=p.program WHERE p.job=? AND s.project=? AND p.program=? AND p.canceled=0 AND p.expires_at>unixepoch())';
  const fence=job=>[job,project,program];
  const sourceKey=digest=>'versions/'+project+'/'+digest;
  async function state(job){
    await active(job);const row=await q('SELECT * FROM backup_pack WHERE job=?',job).first();
    check(row,'CUT_PACK_UNKNOWN');return row;
  }
  async function header(job,digest){
    check(hex.test(digest),'CUT_PACK_HEADER');
    const cut=await active(job),obj=await privateBucket.get(sourceKey(digest));
    check(obj&&obj.size>prefixSize&&obj.size<=prefixSize+limits.header,'CUT_PACK_HEADER');
    const raw=await readBoundedBody(obj.body,obj.size),h=raw.subarray(prefixSize);
    check(raw.length===obj.size&&sha(raw)===digest&&decode(raw.subarray(0,prefixSize))===decode(archivePrefix(h.length)),'CUT_PACK_HEADER');
    const m=JSON.parse(decode(h));
    check(m.format===format&&m.schema===schema&&m.site?.project===project&&m.program===program&&m.createdAt===cut.cut_at&&Array.isArray(m.media)&&Array.isArray(m.frames)&&m.media.length+m.frames.length<=limits.objects,'CUT_PACK_MANIFEST');
    await verifyManifest(cut.seq,m);
    const members=[{sha:digest,size:raw.length}];
    for(const v of m.media)members.push({sha:v.sha256,size:v.size});
    for(const v of m.frames){const match=/\/([a-f0-9]{64})\.json$/.exec(v.key);check(match,'CUT_PACK_MANIFEST');members.push({sha:match[1],size:v.size});}
    members.push({sha:footerSha,size:footer.length});
    let total=0;
    for(const v of members){
      check(hex.test(v.sha)&&Number.isSafeInteger(v.size)&&v.size>0&&v.size<=limits.object,'CUT_PACK_MANIFEST');total+=v.size;
    }
    check(total<=limits.total,'CUT_PACK_QUOTA');
    return {manifestSha:sha(h),members,total};
  }
  async function begin(job,digest){
    const plan=await header(job,digest);
    await q('INSERT INTO backup_pack(job,header_sha,manifest_sha,members,total,member_hash,file_hash) SELECT ?,?,?,?,?,?,? WHERE '+pinned+' ON CONFLICT(job) DO NOTHING',
      job,digest,plan.manifestSha,plan.members.length,plan.total,initial,initial,...fence(job)).run();
    const p=await state(job);check(p.header_sha===digest,'CUT_PACK_REPLAY');return summary(p);
  }
  function summary(p){return {indexed:p.indexed,members:p.members,part:p.part,bytes:JSON.parse(p.file_hash).count,total:p.total,manifestSha:p.manifest_sha,fileSha:p.packed_sha};}
  async function index(job,from){
    const p=await state(job);
    check(Number.isSafeInteger(from)&&from>=0&&from<=p.indexed,'CUT_PACK_ORDER');
    if(from<p.indexed||from===p.members)return summary(p);
    const plan=await header(job,p.header_sha);check(plan.manifestSha===p.manifest_sha,'CUT_PACK_MANIFEST');
    const group=plan.members.slice(from,from+maximumMembers);
    await db.batch([...group.map((m,i)=>q('INSERT INTO backup_pack_member SELECT ?,?,?,? WHERE '+pinned+' ON CONFLICT(job,ordinal) DO NOTHING',job,from+i,m.sha,m.size,...fence(job))),
      q('UPDATE backup_pack SET indexed=? WHERE job=? AND indexed=? AND '+pinned,from+group.length,job,from,...fence(job))]);
    return summary(await state(job));
  }
  async function advance(job,part){
    const p=await state(job);
    check(Number.isSafeInteger(part)&&part>=0&&part<=p.part&&p.indexed===p.members,'CUT_PACK_ORDER');
    if(part<p.part||p.packed_sha)return summary(p);
    check(part<512,'CUT_PACK_QUOTA');
    const rows=(await q('SELECT * FROM backup_pack_member WHERE job=? AND ordinal>=? ORDER BY ordinal LIMIT ?',job,p.ordinal,maximumMembers).all()).results;
    // Budget both time spent hashing on the owner's Worker and the number
    // of browser requests. At most ceil(members/32) chunks can end early
    // because of the input-request bound.
    const byCount=Math.ceil(p.total/(512-Math.ceil(p.members/maximumMembers)-1));
    const target=Math.min(maximumBytes,Math.max(1024*1024,byCount));
    const output=new Uint8Array(Math.min(target,p.total-JSON.parse(p.file_hash).count));
    const whole=new ArchiveHash(JSON.parse(p.file_hash));
    let member=new ArchiveHash(JSON.parse(p.member_hash)),ordinal=p.ordinal,offset=p.off,used=0;
    check(member.count===offset&&rows.length,'CUT_PACK_STATE');
    for(const row of rows){
      check(row.ordinal===ordinal&&offset>=0&&offset<row.size,'CUT_PACK_STATE');
      const n=Math.min(output.length-used,row.size-offset);
      let chunk;
      if(ordinal===p.members-1){
        check(row.sha===footerSha&&row.size===footer.length,'CUT_PACK_FOOTER');chunk=footer.subarray(offset,offset+n);
      }else{
        const obj=await privateBucket.get(sourceKey(row.sha),{range:{offset,length:n}});
        check(obj&&obj.size===row.size,'CUT_PACK_SOURCE');chunk=await readBoundedBody(obj.body,n);
      }
      check(chunk.length===n,'CUT_PACK_SOURCE');output.set(chunk,used);
      const completeInRequest=offset===0&&n===row.size;
      if(!completeInRequest)member.append(chunk);
      used+=n;offset+=n;
      if(offset===row.size){
        check((completeInRequest?sha(chunk):member.digest())===row.sha,'CUT_PACK_MEMBER_HASH');ordinal++;offset=0;member=new ArchiveHash();
      }
      if(used===output.length)break;
    }
    const raw=output.subarray(0,used);whole.append(raw);
    const done=ordinal===p.members;check(used>0&&done===(whole.count===p.total),'CUT_PACK_SIZE');
    // Until all input hashes and the footer validate these are private chunks.
    // The quota is reserved before each immutable write. Concurrent attempts at
    // this same cursor can only commit identical bytes or stop.
    const d=await delivery.stage(job,raw),final=done?whole.digest():null;
    const cursor=q('UPDATE backup_pack SET part=part+1,ordinal=?,off=?,member_hash=?,file_hash=?,packed_sha=? WHERE job=? AND part=? AND '+pinned,
      ordinal,offset,JSON.stringify(member.checkpoint()),JSON.stringify(whole.checkpoint()),final,job,part,...fence(job));
    await db.batch([q('INSERT INTO backup_pack_part SELECT ?,?,?,? WHERE '+pinned+' ON CONFLICT(job,part) DO NOTHING',job,part,d.sha,d.bytes,...fence(job)),cursor]);
    const actual=await q('SELECT sha,size FROM backup_pack_part WHERE job=? AND part=?',job,part).first();
    check(actual?.sha===d.sha&&actual.size===d.bytes,'CUT_PACK_REPLAY');return summary(await state(job));
  }
  async function packed(job){
    const p=await state(job);check(p.packed_sha,'CUT_PACK_INCOMPLETE');
    const parts=(await q('SELECT sha,size AS bytes FROM backup_pack_part WHERE job=? ORDER BY part',job).all()).results;
    check(parts.length===p.part&&parts.reduce((n,v)=>n+v.bytes,0)===p.total,'CUT_PACK_SIZE');
    return {manifestSha:p.manifest_sha,fileSha:p.packed_sha,bytes:p.total,parts};
  }
  return {begin,index,advance,packed};
}
