// Local POSIX helper. Public proof is the only output. No browser access,
// network calls, environment secret, user password or shared-directory key.
import fs from 'node:fs/promises';
import {constants as fileFlags} from 'node:fs';
import {constants,generateKeyPairSync,sign,createHash,createPublicKey} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export async function createDotJob(challenge){
  if(!/^[-\w]{40,512}$/.test(challenge))throw Error('OBS_JOB_CHALLENGE');
  // Use the real host /tmp, never TMPDIR, a workspace, or Downloads.
  const parent='/tmp',st=await fs.lstat(parent);
  if(process.platform==='win32'||await fs.realpath(parent)!==parent||!st.isDirectory())throw Error('OBS_PRIVATE_DIRECTORY');
  const trustedSticky=st.uid===(await fs.stat('/')).uid&&(st.mode&0o1000)!==0;
  const ownerControlled=st.uid===process.getuid()&&(st.mode&0o022)===0;
  if(!trustedSticky&&!ownerControlled)throw Error('OBS_PRIVATE_DIRECTORY');
  const directory=await fs.mkdtemp(path.join(parent,'process-dot-job-'));
  try{
    await fs.chmod(directory,0o700);
    const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
    const der=publicKey.export({format:'der',type:'spki'}),spki=der.toString('base64url');
    const proof=sign('sha256',Buffer.from(JSON.stringify(['process-dot-export-v1',challenge,spki])),
      {key:privateKey,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64url');
    const keyfile=path.join(directory,'transport.pem'),raw=privateKey.export({format:'pem',type:'pkcs8'});
    await fs.writeFile(keyfile,raw,{mode:0o600,flag:'wx'});
    return {directory,publicReply:spki+'.'+proof,kid:createHash('sha256').update(der).digest('hex')};
  }catch(e){await fs.rm(directory,{recursive:true,force:true});throw e;}
}
export async function discardDotKey(directory,kid){
  if(!/^\/tmp\/process-dot-job-[A-Za-z0-9]{6}$/.test(directory)||!/^[0-9a-f]{64}$/.test(kid))throw Error('OBS_JOB_IDENTITY');
  const st=await fs.lstat(directory);
  if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o777)!==0o700||await fs.realpath(directory)!==directory)throw Error('OBS_PRIVATE_DIRECTORY');
  const filename=path.join(directory,'transport.pem'),fd=await fs.open(filename,fileFlags.O_RDONLY|fileFlags.O_NOFOLLOW|fileFlags.O_NONBLOCK);
  try{
    const keyStat=await fd.stat();
    if(!keyStat.isFile()||keyStat.uid!==process.getuid()||(keyStat.mode&0o777)!==0o600||keyStat.nlink!==1||keyStat.size>8192)throw Error('OBS_JOB_IDENTITY');
    const raw=await fd.readFile();
    try{
      const der=createPublicKey(raw).export({type:'spki',format:'der'});
      if(createHash('sha256').update(der).digest('hex')!==kid)throw Error('OBS_JOB_IDENTITY');
    }finally{raw.fill(0);}
    const current=await fs.lstat(filename);
    if(current.dev!==keyStat.dev||current.ino!==keyStat.ino)throw Error('OBS_JOB_IDENTITY');
    await fs.unlink(filename);
  }finally{await fd.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const args=process.argv.slice(2);
  if(args.length===1)console.log(JSON.stringify(await createDotJob(args[0])));
  else if(args.length===3&&args[0]==='discard')await discardDotKey(args[1],args[2]);
  else throw Error('Usage: PUBLIC_CHALLENGE or discard JOB_DIRECTORY PUBLIC_FINGERPRINT');
}
