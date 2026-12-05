// Linux-only offline ingress for a trusted local pipe. The existing archive
// reader remains responsible for the complete V2 graph, members and footer.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {receiveObservationFile} from './site-backup-observation-receiver.mjs';

function requireThat(value,code){if(!value)throw Error(code);}
const [parent,job,expected,project,origin,program,destination]=process.argv.slice(2);
const limit=1040*1024**2;
async function receive(){
  requireThat(process.platform==='linux'&&process.getuid()>0,'HANDOFF_PRIVATE_LINUX_USER');
  requireThat(parent&&parent===path.resolve(parent)&&parent!=='/'&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(job)&&/^[a-f0-9]{64}$/.test(expected),'HANDOFF_ARGUMENT');
  requireThat(/^appgprj_[a-z0-9_]+$/.test(project)&&new URL(origin).origin===origin&&origin.startsWith('https://')&&/^[a-f0-9]{40}$/.test(program)&&/^private-offline-[a-z0-9-]{1,64}$/.test(destination),'HANDOFF_ARGUMENT');
  const owner=process.getuid(),flags=constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW;
  const at=h=>'/proc/self/fd/'+h.fd;
  const handles=[];
  let working,reserved=false,complete=false;
  try{
    // Each step is relative to a held directory, so later path substitution
    // cannot redirect input, staging, verification or publication.
    let dir=await fs.open('/',flags);handles.push(dir);
    for(const name of parent.split('/').slice(1)){
      dir=await fs.open(at(dir)+'/'+name,flags);handles.push(dir);
      const st=await dir.stat();
      requireThat((st.uid===owner||st.uid===0)&&(st.mode&0o022)===0,'HANDOFF_UNTRUSTED_ANCESTOR');
    }
    const st=await dir.stat();
    requireThat(st.uid===owner&&(st.mode&0o777)===0o700,'HANDOFF_PRIVATE_DIRECTORY');
    // Require the local Linux ext4 mount. Explicitly exclude
    // Windows-drive mounts, FUSE/network shares and overlapping bind mounts.
    const mounts=(await fs.readFile('/proc/self/mountinfo','utf8')).trim().split('\n').map(line=>{
      const [a,b]=line.split(' - ');const fields=a.split(' ');
      const unquote=s=>s.replace(/\\([0-7]{3})/g,(_,v)=>String.fromCharCode(parseInt(v,8)));
      return {fs:b.split(' ')[0],root:unquote(fields[3]),point:unquote(fields[4])};
    }).filter(m=>m.point==='/'||parent===m.point||parent.startsWith(m.point+'/')).sort((a,b)=>b.point.length-a.point.length);
    requireThat(mounts[0]?.root==='/'&&mounts[0].fs==='ext4','HANDOFF_UNSUPPORTED_FILESYSTEM');
    requireThat(await fs.realpath(at(dir))===parent,'HANDOFF_DIRECTORY_CHANGED');
    const slot=at(dir)+'/'+job;
    await fs.mkdir(slot,{mode:0o700});reserved=true;
    const handle=await fs.open(slot,flags);handles.push(handle);working=at(handle);
    const child=await handle.stat();
    requireThat(child.uid===owner&&(child.mode&0o777)===0o700,'HANDOFF_PRIVATE_DIRECTORY');
    const capture=working+'/input.capture',target=working+'/verified';
    const file=await fs.open(capture,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    const digest=createHash('sha256');let count=0;
    try{
      for await(const block of process.stdin){
        count+=block.length;requireThat(count<=limit,'HANDOFF_SIZE');digest.update(block);
        let offset=0;while(offset<block.length){
          const {bytesWritten}=await file.write(block,offset,block.length-offset);requireThat(bytesWritten>0,'HANDOFF_WRITE');offset+=bytesWritten;
        }
      }
      await file.sync();
    }finally{await file.close();}
    requireThat(count>0&&digest.digest('hex')===expected,'HANDOFF_CAPTURE_HASH');
    await fs.mkdir(target,{mode:0o700});
    const result=await receiveObservationFile(capture,{privateDirectory:target,project,origin,program,destination});
    const receipt=result.receipt;
    requireThat(receipt.captureFile.bytes===count&&receipt.captureFile.sha256===expected&&receipt.archiveValidated===true&&receipt.cutCertified===false,'HANDOFF_RECEIPT');
    await fs.unlink(capture);
    complete=true;
    console.log(JSON.stringify({job,id:receipt.id,captureBytes:count,captureSHA256:expected,fileBytes:receipt.fileBytes,fileSHA256:receipt.fileSha256,manifestSHA256:receipt.manifestSha256,cutCertified:false,filesystem:mounts[0].fs}));
  }finally{
    // Only remove content within the pinned private job. On failure retain
    // the empty reservation, so retries cannot overwrite another job.
    if(reserved&&working&&!complete){
      await fs.rm(working+'/input.capture',{force:true});
      await fs.rm(working+'/verified',{recursive:true,force:true});
    }
    for(const h of handles.reverse())await h.close();
  }
}
try{await receive();}catch(e){console.error(/^(HANDOFF_|BACKUP_|OBS_)[A-Z_0-9]+$/.test(e.message)?e.message:('HANDOFF_REFUSED_'+(e.code||'INPUT')));process.exitCode=1;}
