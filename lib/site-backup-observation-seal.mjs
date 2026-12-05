// One standard compact JWE per bounded record. Ciphertext and the terminal
// receipt share the ordinary reader's job, ordinal and survey checks.
import {Buffer} from 'node:buffer';
import {createPublicKey,createCipheriv,randomBytes} from 'node:crypto';
import {sha,check} from './site-backup-format.mjs';

export function approvedRecipient(spki){
  try{
    check(typeof spki==='string'&&/^[\w-]{500,850}$/.test(spki),'OBS_DISABLED');
    const der=Buffer.from(spki,'base64url');
    const publicKey=createPublicKey({key:der,type:'spki',format:'der'});
    const details=publicKey.asymmetricKeyDetails;
    check(publicKey.asymmetricKeyType==='rsa'&&[3072,4096].includes(details.modulusLength)&&
      details.publicExponent===65537n&&publicKey.export({type:'spki',format:'der'}).toString('base64url')===spki,'OBS_DISABLED');
    return {der,kid:sha(der)};
  }catch{throw Error('OBS_DISABLED');}
}

export async function sealObservationFrame(recipient,ordinal,part){
  const protectedHeader=Buffer.from(JSON.stringify({alg:'RSA-OAEP-256',enc:'A256GCM',kid:recipient.kid})).toString('base64url');
  const key=randomBytes(32),iv=randomBytes(12);
  try{
    const rsa=await crypto.subtle.importKey('spki',recipient.der,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
    const wrapped=Buffer.from(await crypto.subtle.encrypt({name:'RSA-OAEP'},rsa,key));
    const cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from(protectedHeader,'ascii'));
    const body=Buffer.concat([cipher.update(JSON.stringify({ordinal,...part}),'utf8'),cipher.final()]);
    return [protectedHeader,...[wrapped,iv,body,cipher.getAuthTag()].map(b=>b.toString('base64url'))].join('.');
  }catch{throw Error('OBS_SEAL_FAILED');}finally{key.fill(0);}
}
