// Synthetic browser-only key ceremony. No web server, accounts, supplied keys,
// cloud calls, screenshots, workflow artifacts, or installable setup page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {constants,createCipheriv,createDecipheriv,createHash,createPublicKey,generateKeyPairSync,privateDecrypt,publicEncrypt,randomBytes} from 'node:crypto';
import {chromium,webkit} from 'playwright';

const origin='https://127.0.0.1:39496/';
const hash=bytes=>createHash('sha256').update(bytes).digest();
const b64=bytes=>Buffer.from(bytes).toString('base64url');
const rsaOptions=key=>({key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'});

// Evaluated only inside the disposable, offline, same-origin WebKit document.
function installRehearsal(){
  const w=crypto.subtle;
  const rsa={name:'RSA-OAEP',hash:'SHA-256'};
  const text=new TextEncoder();
  const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  const raw=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  const header=kid=>b64(text.encode(JSON.stringify({alg:'dir',enc:'A128GCM',cty:'application/pkcs8',kid})));
  async function wrappingKey(code,ops){
    if(!/^[0-9a-f]{32}$/.test(code))throw Error('INVALID_RECOVERY_CODE');
    const bytes=Uint8Array.from(code.match(/../g),s=>parseInt(s,16));
    try{return await w.importKey('raw',bytes,{name:'AES-GCM'},false,ops);}finally{bytes.fill(0);}
  }
  async function recover(capsule,code,kid){
    const fields=capsule.split('.');
    if(fields.length!==5||fields[0]!==header(kid)||fields[1]!==''||raw(fields[2]).length!==12||raw(fields[4]).length!==16)throw Error('INVALID_CAPSULE');
    const body=raw(fields[3]),wrapped=new Uint8Array(body.length+16);
    wrapped.set(body);wrapped.set(raw(fields[4]),body.length);
    return w.unwrapKey('pkcs8',wrapped,await wrappingKey(code,['unwrapKey']),{name:'AES-GCM',iv:raw(fields[2]),additionalData:text.encode(fields[0]),tagLength:128},rsa,false,['decrypt']);
  }
  async function storage(operation,key){
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('fixed-synthetic-recovery-test',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('keys');
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('keys',operation==='put'?'readwrite':'readonly');
        const store=tx.objectStore('keys');
        const r=operation==='put'?store.put(key,'owner'):store.get('owner');
        tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
      });
    }finally{db.close();}
  }
  let active;
  window.rehearsal={
    async enroll(){
      const keys=await w.generateKey({...rsa,modulusLength:3072,publicExponent:Uint8Array.of(1,0,1)},true,['encrypt','decrypt']);
      const spki=await w.exportKey('spki',keys.publicKey),kid=b64(await w.digest('SHA-256',spki));
      const code=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
      const h=header(kid),iv=crypto.getRandomValues(new Uint8Array(12));
      const blob=new Uint8Array(await w.wrapKey('pkcs8',keys.privateKey,await wrappingKey(code,['wrapKey']),{name:'AES-GCM',iv,additionalData:text.encode(h),tagLength:128}));
      const capsule=[h,'',b64(iv),b64(blob.subarray(0,-16)),b64(blob.subarray(-16))].join('.');
      active=await recover(capsule,code,kid);
      let storageResult='stored';
      try{await storage('put',active);}catch(e){
        if(!['DataCloneError','NotSupportedError','InvalidStateError','QuotaExceededError','UnknownError','SecurityError'].includes(e.name))throw e;
        storageResult='unavailable:'+e.name;
      }
      return {spki:b64(spki),kid,code,capsule,storageResult};
    },
    async load(){
      active=await storage('get');return !!active;
    },
    async recover({capsule,code,kid}){active=await recover(capsule,code,kid);},
    async rejects({capsule,code,kid}){
      try{await recover(capsule,code,kid);return false;}catch{return true;}
    },
    async cannotExport(){
      try{await w.exportKey('pkcs8',active);return false;}catch(e){return e.name==='InvalidAccessError'&&!active.extractable;}
    },
    async authorize({wrapped,receiver,approvedReceiver,challenge,cipherDigest}){
      const spki=raw(receiver);
      if(b64(await w.digest('SHA-256',spki))!==approvedReceiver)throw Error('RECEIVER_FINGERPRINT');
      const key=await w.importKey('spki',spki,rsa,false,['encrypt']);
      const contentKey=new Uint8Array(await w.decrypt({name:'RSA-OAEP'},active,raw(wrapped)));
      const grant=new Uint8Array(96);
      try{
        if(contentKey.length!==32||raw(challenge).length!==32||raw(cipherDigest).length!==32)throw Error('INVALID_CHALLENGE');
        grant.set(contentKey);grant.set(raw(cipherDigest),32);grant.set(raw(challenge),64);
        return b64(await w.encrypt({name:'RSA-OAEP'},key,grant));
      }finally{contentKey.fill(0);grant.fill(0);}
    }
  };
}

// Exactly one intercepted blank document per context. The crypto, key store
// and recovery operations run after offline mode is active, with SWs blocked.
async function openOffline(engine,profile){
  const ctx=await engine.launchPersistentContext(profile,{headless:true,serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    ...(engine===chromium&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try{
    let requests=0;
    await ctx.route('**/*',r=>{
      requests++;
      if(r.request().url()===origin&&r.request().method()==='GET')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic offline test</title>'});
      return r.abort();
    });
    const page=ctx.pages()[0]||await ctx.newPage();
    await page.goto(origin);await ctx.setOffline(true);
    await page.evaluate(installRehearsal);
    return {ctx,page,check:()=>assert.equal(requests,1)};
  }catch(e){await ctx.close();throw e;}
}

function syntheticArchive(spki){
  const pub=createPublicKey({format:'der',type:'spki',key:Buffer.from(spki,'base64url')});
  const cek=randomBytes(32),iv=randomBytes(12),plain=Buffer.from('fixed synthetic recovery payload / 合成 / thử');
  try{
    const h=b64(JSON.stringify({alg:'RSA-OAEP-256',enc:'A256GCM'})),cipher=createCipheriv('aes-256-gcm',cek,iv);
    cipher.setAAD(Buffer.from(h));const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
    const wrapped=b64(publicEncrypt(rsaOptions(pub),cek)),tag=cipher.getAuthTag();
    const file=Buffer.from([h,wrapped,b64(iv),b64(encrypted),b64(tag)].join('.'));
    return {file,wrapped,expected:hash(plain)};
  }finally{cek.fill(0);}
}
async function checkRecovery(page,archive){
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072});
  const spki=publicKey.export({format:'der',type:'spki'}),challenge=randomBytes(32);
  const q={wrapped:archive.wrapped,receiver:b64(spki),approvedReceiver:b64(hash(spki)),challenge:b64(challenge),cipherDigest:b64(hash(archive.file))};
  assert(await page.evaluate(()=>window.rehearsal.cannotExport()));
  await assert.rejects(page.evaluate(q=>window.rehearsal.authorize(q),{...q,approvedReceiver:b64(randomBytes(32))}),/RECEIVER_FINGERPRINT/);
  const result=await page.evaluate(q=>window.rehearsal.authorize(q),q);
  const grant=privateDecrypt(rsaOptions(privateKey),Buffer.from(result,'base64url'));
  try{
    assert(grant.length===96&&grant.subarray(32,64).equals(hash(archive.file))&&grant.subarray(64).equals(challenge));
    const [aad,,iv,body,tag]=archive.file.toString().split('.');
    const decipher=createDecipheriv('aes-256-gcm',grant.subarray(0,32),Buffer.from(iv,'base64url'));
    decipher.setAAD(Buffer.from(aad));decipher.setAuthTag(Buffer.from(tag,'base64url'));
    const restored=Buffer.concat([decipher.update(Buffer.from(body,'base64url')),decipher.final()]);
    assert(hash(restored).equals(archive.expected));
  }finally{grant.fill(0);}
}

test('offline synthetic phone recovery, browser restart and complete profile loss',async t=>{
  const engine=process.env.RECOVERY_CHROMIUM_CONTROL==='1'?chromium:webkit;
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-private-recovery-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const primary=path.join(root,'first-profile');
  let p=await openOffline(engine,primary),enrolled,archive;
  try{
    enrolled=await p.page.evaluate(()=>window.rehearsal.enroll());
    assert(b64(hash(Buffer.from(enrolled.spki,'base64url')))===enrolled.kid);
    archive=syntheticArchive(enrolled.spki);
    // Only the encrypted capsule crosses the synthetic file boundary. The
    // independent random recovery code stays in test-controller memory.
    await fs.writeFile(path.join(root,'encrypted-recovery.jwe'),enrolled.capsule,{mode:0o600,flag:'wx'});
    await checkRecovery(p.page,archive);p.check();
  }finally{await p.ctx.close();}
  let restart='storage unavailable';
  if(enrolled.storageResult==='stored'){
    p=await openOffline(engine,primary);
    try{
      if(await p.page.evaluate(()=>window.rehearsal.load())){await checkRecovery(p.page,archive);restart='nonextractable key recovered';}
      else restart='browser did not retain key';
      p.check();
    }finally{await p.ctx.close();}
  }
  await fs.rm(primary,{recursive:true,force:true});
  p=await openOffline(engine,path.join(root,'replacement-profile'));
  try{
    // Deliberately do not use IndexedDB in the replacement path.
    const args={capsule:await fs.readFile(path.join(root,'encrypted-recovery.jwe'),'utf8'),code:enrolled.code,kid:enrolled.kid};
    assert(await p.page.evaluate(q=>window.rehearsal.rejects(q),{...args,code:((args.code[0]==='0')?'1':'0')+args.code.slice(1)}));
    const fields=args.capsule.split('.');fields[3]=(fields[3][0]==='A'?'B':'A')+fields[3].slice(1);
    assert(await p.page.evaluate(q=>window.rehearsal.rejects(q),{...args,capsule:fields.join('.')}));
    await p.page.evaluate(q=>window.rehearsal.recover(q),args);await checkRecovery(p.page,archive);p.check();
  }finally{await p.ctx.close();}
  t.diagnostic(JSON.stringify({engine:engine.name(),regularProfile:enrolled.storageResult,restart,replacementProfile:'authenticated capsule + separate code',serviceWorkers:'blocked',externalRequests:0}));
});
