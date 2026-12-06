// POSIX offline receiver. Only explicitly selected, regular ciphertext files
// are read. No network, browser credentials or automatic directory discovery.
import fs from 'node:fs/promises';
import {constants,readFileSync} from 'node:fs';
import {createHash,createPrivateKey} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {receiveSealedObservation} from './site-backup-observation-unseal.mjs';
const pattern=/^observation-([a-f0-9]{32})-(0|[1-9][0-9]{0,5})-([a-f0-9-]{36})\.jwel-part$/;
const check=(ok,code)=>{if(!ok)throw Error(code);};
async function readPart(file,consume){
  const m=pattern.exec(path.basename(file));check(m,'OBS_PART_NAME');
  const fd=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const start=await fd.stat({bigint:true});check(start.isFile()&&start.size>0n&&start.size<=BigInt(28*1024**2+1),'OBS_PART_SIZE');
    const digest=createHash('sha256');let bytes=0,lines=0,last;
    for await(const buf of fd.createReadStream({autoClose:false})){
      bytes+=buf.length;check(BigInt(bytes)<=start.size,'OBS_LOCAL_SOURCE_CHANGED');
      digest.update(buf);for(const b of buf)if(b===10)lines++;last=buf.at(-1);
      if(consume)await consume(buf);
    }
    const end=await fd.stat({bigint:true});
    check(end.size===start.size&&end.ctimeNs===start.ctimeNs&&end.mtimeNs===start.mtimeNs&&BigInt(bytes)===end.size,'OBS_LOCAL_SOURCE_CHANGED');
    check(last===10&&lines>0&&lines<=128,'OBS_PART_LAYOUT');
    return {id:m[1],offset:Number(m[2]),lines,bytes,digest:digest.digest('hex')};
  }finally{await fd.close();}
}
export async function partDigest(file){return (await readPart(file)).digest;}
export async function receiveCipherParts(files,options){
  const {privateDirectory,id,chain}=options,dir=path.resolve(privateDirectory);
  check(/^[a-f0-9]{32}$/.test(id)&&/^[a-f0-9]{64}$/.test(chain),'OBS_TRUSTED_RECEIPT');
  const stat=await fs.lstat(dir);
  check(stat.isDirectory()&&stat.uid===process.getuid()&&(stat.mode&0o077)===0&&await fs.realpath(dir)===dir,'OBS_PRIVATE_DIRECTORY');
  check(files.length>0&&files.length<=100000,'OBS_PART_COUNT');
  const work=await fs.mkdtemp(path.join(dir,'.joining-'));
  const candidate=path.join(work,'ciphertext');let out;
  try{
    out=await fs.open(candidate,'wx',0o600);let bytes=0,count=0;
    for(const file of files){
      const m=pattern.exec(path.basename(file));
      check(m&&m[1]===id&&Number(m[2])===count,'OBS_PART_ORDER');
      const part=await readPart(file,async buf=>{
        bytes+=buf.length;check(bytes<=1500*1024**2,'OBS_LOCAL_LIMIT');await out.writeFile(buf);
      });
      count+=part.lines;check(count<=100000,'OBS_LOCAL_LIMIT');
    }
    await out.sync();await out.close();out=null;
    const result=await receiveSealedObservation(candidate,options);
    const ciphertext=path.join(result.directory,'observation-'+id+'.jwel');
    await fs.link(candidate,ciphertext);
    return {...result,ciphertext};
  }finally{await out?.close();await fs.rm(work,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const [op,...args]=process.argv.slice(2);
  if(op==='hash'&&args.length===1)console.log(await partDigest(args[0]));
  else{
    const [privateDirectory,project,origin,program,destination,id,chain,...files]=args;
    check(op==='receive'&&files.length,'Usage: hash FILE or receive PRIVATE_DIR PROJECT ORIGIN PROGRAM DESTINATION ID CHAIN PART... (private key on fd 3)');
    const raw=readFileSync(3);let privateKey;
    try{privateKey=createPrivateKey(raw);}finally{raw.fill(0);}
    const r=await receiveCipherParts(files,{privateDirectory,project,origin,program,destination,id,chain,privateKey});
    console.log(JSON.stringify({ciphertext:r.ciphertext,cipherSHA:r.receipt.captureFile.sha256,v2SHA:r.receipt.fileSha256,cutCertified:false}));
  }
}
