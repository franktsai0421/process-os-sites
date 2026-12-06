// Offline only. Supply a private RSA key through inherited fd 3, never an
// argument, environment variable, browser, or file alongside the download.
import fs from 'node:fs/promises';
import {constants as files,readFileSync} from 'node:fs';
import {createHash,createPrivateKey,createPublicKey,privateDecrypt,createDecipheriv,constants} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {receiveObservation} from './site-backup-observation-receiver.mjs';

const digest=b=>createHash('sha256').update(b).digest('hex');
function requireValue(v,code){if(!v)throw Error(code);}
const maxLine=12*1024**2,maxBytes=1500*1024**2;

export async function receiveSealedObservation(filename,{privateKey,...options}){
  const publicKey=createPublicKey(privateKey),kid=digest(publicKey.export({type:'spki',format:'der'}));
  return receiveCheckedFrames(filename,options,kid,privateKey.asymmetricKeyDetails.modulusLength/8,
    (wrapped)=>privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},wrapped));
}
// Private file consumer of the independent receiver's original, immutable JWE.
// unwrap receives the digest of the exact line including its newline.
export async function receiveCheckedFrames(filename,{id,chain:trustedChain,...options},kid,wrapBytes,unwrap){
  requireValue(/^[a-f0-9]{32}$/.test(id)&&/^[a-f0-9]{64}$/.test(trustedChain),'OBS_TRUSTED_RECEIPT');
  requireValue(/^[a-f0-9]{64}$/.test(kid)&&[384,512].includes(wrapBytes),'OBS_TRUSTED_RECEIPT');
  const header=Buffer.from(JSON.stringify({alg:'RSA-OAEP-256',enc:'A256GCM',kid})).toString('base64url');
  const f=await fs.open(filename,files.O_RDONLY|files.O_NOFOLLOW);
  let chain='',total=0,count=0,finished=false;
  const hash=createHash('sha256');
  async function* records(){
    const initial=await f.stat({bigint:true});
    requireValue(initial.isFile()&&initial.size<=BigInt(maxBytes),'OBS_LOCAL_LIMIT');
    let parts=[],size=0;
    for await(const chunk of f.createReadStream({autoClose:false})){
      total+=chunk.length;requireValue(BigInt(total)<=initial.size,'OBS_LOCAL_SOURCE_CHANGED');hash.update(chunk);
      let at=0;
      while(at<chunk.length){
        const lf=chunk.indexOf(10,at),end=lf===-1?chunk.length:lf;
        parts.push(chunk.subarray(at,end));size+=end-at;
        requireValue(size<=maxLine,'OBS_LOCAL_LIMIT');
        if(lf<0)break;
        const line=Buffer.concat(parts,size);parts=[];size=0;at=lf+1;
        const frameDigest=createHash('sha256').update(line).update('\n').digest('hex');chain=digest(chain+frameDigest);
        const fields=line.toString('latin1').split('.');
        requireValue(fields.length===5&&fields[0]===header&&fields.slice(1).every(x=>/^[\w-]+$/.test(x)),'OBS_ENVELOPE');
        const [wrapped,iv,body,tag]=fields.slice(1).map(x=>Buffer.from(x,'base64url'));
        requireValue(iv.length===12&&tag.length===16&&wrapped.length===wrapBytes,'OBS_ENVELOPE');
        let key,part;
        try{
          key=await unwrap(wrapped,count,frameDigest);
          const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAAD(Buffer.from(header));decipher.setAuthTag(tag);
          part=JSON.parse(Buffer.concat([decipher.update(body),decipher.final()]));
        }catch{throw Error('OBS_DECRYPT');}finally{key?.fill(0);}
        requireValue(++count<=100000&&part.ordinal===count-1&&part.id===id&&!!part.page!==!!part.receipt,'OBS_JOB_MISMATCH');
        yield part;
      }
    }
    const end=await f.stat({bigint:true});
    requireValue(!size&&BigInt(total)===initial.size&&end.size===initial.size&&end.ctimeNs===initial.ctimeNs&&end.mtimeNs===initial.mtimeNs,'OBS_LOCAL_SOURCE_CHANGED');
    requireValue(chain===trustedChain,'OBS_TRUSTED_RECEIPT');finished=true;
  }
  const iterator=records();
  try{
    return await receiveObservation({...options,requestPage:async()=>{
      const {done,value}=await iterator.next();requireValue(!done,'OBS_INCOMPLETE');
      if(value.receipt)requireValue((await iterator.next()).done&&finished,'OBS_TRAILING');
      return {...value,next:value.receipt?null:'next'};
    },captureFileReceipt:()=>({bytes:total,sha256:hash.digest('hex'),cipherChain:chain,recipient:kid})});
  }finally{await iterator.return();await f.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const [filename,privateDirectory,project,origin,program,destination,id,chain]=process.argv.slice(2);
  if(!chain)throw Error('Usage: unseal FILE PRIVATE_DIRECTORY PROJECT ORIGIN PROGRAM DESTINATION ID CIPHER_CHAIN (private key on fd 3)');
  const bytes=readFileSync(3);let privateKey;
  try{privateKey=createPrivateKey(bytes);}finally{bytes.fill(0);}
  const result=await receiveSealedObservation(filename,{privateDirectory,project,origin,program,destination,id,chain,privateKey});
  console.log(JSON.stringify({fileSha256:result.receipt.fileSha256,cutCertified:false}));
}
