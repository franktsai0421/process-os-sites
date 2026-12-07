// An authenticated redemption may be repeated. Only the local recipient chooses
// its canonical disk proof. No per-owner mutable state lives in this handler.
import {timingSafeEqual,createPrivateKey,createPublicKey,createCipheriv,createDecipheriv,createHash,createHmac,randomBytes} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {directBudgetCode} from './site-backup-direct-budget.mjs';
import {directAdmission} from './site-backup-direct-rate.mjs';
import {oneCookie} from './site-backup-observation-job.mjs';

const MiB=2**20,life=45000,cap=12*MiB+1,root='/api/site-backup-observation/private-file',path=root+'/direct';
const hash=b=>createHash('sha256').update(b).digest('hex'),rnd=()=>randomBytes(16).toString('hex');
function must(v,code='DIRECT_REFUSED'){if(!v)throw Error(code);}
const admission=directAdmission();
const sameTag=(a,b)=>typeof a==='string'&&/^[-\w]{43}$/.test(a)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function extract(key,token){
  must(typeof token==='string'&&/^[-\w]{40,12000}$/.test(token));const b=Buffer.from(token,'base64url');
  must(b.toString('base64url')===token);const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(12,-16)),d.final()]));
}
function pack(key,data){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
  const v=Buffer.concat([iv,c.update(Buffer.from(JSON.stringify(data))),c.final(),c.getAuthTag()]).toString('base64url');must(v.length<=12000,'DIRECT_CAPACITY');return v;
}
function put(h,v){for(let i=0;i<4;i++){const s=v.slice(i*3000,i*3000+3000);
  h.append('Set-Cookie','__Secure-processDirect'+i+'='+s+'; Path='+path+'; HttpOnly; Secure; SameSite=Strict; Max-Age='+(s?28800:0));}}
function get(r){let t='',end=false;for(let i=0;i<4;i++){const s=oneCookie(r,'__Secure-processDirect'+i);if(!s)end=true;else{must(!end&&s.length<=3000);t+=s;}}return t;}
export function diskStatement(info,phase,approval){
  return JSON.stringify(['dot-direct-disk/v1',phase,approval,info.project,info.origin,info.program,info.kid,info.id,info.run,info.ordinal,info.prior,info.before,info.attempt,info.landing,info.bytes,info.sha256,info.chain]);
}
export function sourceStatement(kind,v){
 const item=kind==='approve'?[diskStatement(v,'',''),v.voucherHash,v.approval]:[v.id,v.run,v.ordinal,v.chain??'',v.complete??false,hash(v.base),v.kid??'',v.origin??'',v.project??'',v.program??''];
 return JSON.stringify(['dot-direct-source-attestation/v1',kind,item]);
}
function attestKey(key){
 const seed=createHmac('sha256',key).update('dot-direct/receipt-attestation/ed25519/v1').digest();
 const der=Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]);seed.fill(0);
 try{const privateKey=createPrivateKey({key:der,format:'der',type:'pkcs8'});return {der:Buffer.from(der),publicDer:createPublicKey(privateKey).export({format:'der',type:'spki'})};}finally{der.fill(0);}
}
async function stamped(key,kind,value){
 const pair=attestKey(key);try{const k=await crypto.subtle.importKey('pkcs8',pair.der,'Ed25519',false,['sign']);
 const signature=await crypto.subtle.sign('Ed25519',k,Buffer.from(sourceStatement(kind,value)));
 return {...value,sourceSignature:Buffer.from(signature).toString('base64url'),...(kind==='start'?{verifyKey:pair.publicDer.toString('base64url')}:{})};}finally{pair.der.fill(0);}
}
async function smallBody(request){
  must(request.headers.get('Content-Type')==='application/json');const reader=request.body?.getReader();must(reader);let n=0;const list=[];
  try{for(;;){const p=await reader.read();if(p.done)break;n+=p.value.length;if(n>32*1024){await reader.cancel();throw Error('DIRECT_CAPACITY');}list.push(p.value);}}finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(list,n));
}
export async function directRequest(request,{key,recipient,permit,observe,authorize,headers}){
 const url=new URL(request.url),mac=t=>createHmac('sha256',key).update('advance\0').update(t).digest('base64url');
 const context={project:permit.project,origin:permit.origin,program:permit.program,kid:recipient.kid,id:permit.job};
 const read=(token,kind)=>{const v=extract(key,token);must(v.kind===kind&&v.id===permit.job&&v.until>Date.now());return v;};
 const reply=(v,cookie)=>{const h=new Headers(headers);if(cookie)put(h,cookie);return Response.json(v,{headers:h});};
 const baseState=t=>{
   must(typeof t==='string'&&t.length<=12100);
   if(!t.includes('.'))return read(t,'base');
   const [v,tag,...extra]=t.split('.');must(!extra.length&&sameTag(tag,mac(v)));const r=read(v,'receipt');
   return {kind:'base',id:r.id,run:r.run,ordinal:r.ordinal+1,cursor:r.cursor,chain:r.chain,done:r.done,until:r.until};
 };
 const info=r=>({...context,run:r.run,ordinal:r.ordinal,prior:r.prior,before:r.before,attempt:r.attempt,landing:r.landing,bytes:r.bytes,chain:r.chain});
 const leave=admission.enter();if(!leave)return Response.json({error:'DIRECT_BUSY'},{status:429,headers:{...headers,'Retry-After':'1'}});
 let streaming=false;
 try{
   must(url.pathname===path&&!url.search&&!request.headers.has('Range')&&request.headers.get('Sec-Fetch-Site')==='same-origin');
   if(request.method==='GET'){
     must(request.headers.get('Referer')===url.origin+root&&request.headers.get('Sec-Fetch-Mode')==='navigate'&&request.headers.get('Sec-Fetch-Dest')==='document');
     const t=read(get(request),'ticket'),x=await observe(t.cursor,'file');
     must(x.present&&x.ordinal===t.ordinal&&x.pin===t.pin&&x.id===t.id,'DIRECT_SOURCE_CHANGED');
     const bytes=Buffer.from(x.frame+'\n');must(bytes.length<=cap,'DIRECT_CAPACITY');
     const sha256=hash(bytes),landing=rnd(),chain=hash(t.before+sha256);
     const r={kind:'receipt',id:t.id,run:t.run,attempt:t.attempt,landing,prior:t.prior,before:t.before,ordinal:t.ordinal,cursor:x.next,done:x.complete,
       chain,sha256,bytes:bytes.length,until:permit.deadline};
     const h=new Headers(headers);put(h,pack(key,r));h.set('Content-Type','application/octet-stream');h.set('Content-Length',String(bytes.length));
     h.set('Content-Disposition','attachment; filename="observation-'+t.id+'-'+t.ordinal+'-'+landing+'.jwel-part"');
     await authorize();must(t.until>Date.now()&&r.until>Date.now());
     // One bounded frame per real attachment. Check again immediately before
     // making these bytes available; a failed stream can never prove landing.
     const fixed=new FixedLengthStream(bytes.length),writer=fixed.writable.getWriter();
     streaming=true;
     const timer=setTimeout(()=>{void writer.abort().catch(()=>{});leave();},Math.max(1,t.until-Date.now()));
     void (async()=>{try{await authorize();must(t.until>Date.now()&&r.until>Date.now());await writer.write(bytes);await writer.close();}catch{await writer.abort().catch(()=>{});}finally{clearTimeout(timer);writer.releaseLock();leave();}})();
     return new Response(fixed.readable,{headers:h});
   }
   must(request.method==='POST'&&request.headers.get('Origin')===url.origin);
   const q=await smallBody(request);
   if(q.action==='start'){
     const run=rnd(),b={kind:'base',id:permit.job,run,cursor:null,ordinal:0,chain:'',done:false,until:permit.deadline};
     return reply(await stamped(key,'start',{...context,run,ordinal:0,base:pack(key,b)}));
   }
   if(q.action==='plan'){
     const b=baseState(q.base);must(!b.done);const x=await observe(b.cursor,'plan');must(x.id===b.id);
     if(!x.present){must(x.next&&!x.complete);return reply({advance:pack(key,{...b,kind:'base',cursor:x.next})});}
     must(x.ordinal===b.ordinal);const attempt=rnd();
     return reply({attempt,id:b.id,run:b.run,ordinal:b.ordinal},pack(key,{kind:'ticket',id:b.id,run:b.run,ordinal:b.ordinal,cursor:b.cursor,prior:hash(q.base),before:b.chain,attempt,pin:x.pin,until:Math.min(b.until,Date.now()+life)}));
   }
   const voucher=['approve','ack'].includes(q.action)?q.voucher:get(request),r=read(voucher,'receipt');
   must(r.prior===hash(q.base)&&r.attempt===q.attempt);
   const b=baseState(q.base);must(b.run===r.run&&b.ordinal===r.ordinal&&b.chain===r.before&&!b.done);
   if(q.action==='status')return reply(info(r));
   must(q.bytes===r.bytes&&q.sha256===r.sha256&&q.landing===r.landing);
   if(q.action==='check')return reply({...info(r),sha256:r.sha256,voucher});
   must(Object.entries(info(r)).every(([name,value])=>q[name]===value));
   must(['approve','ack'].includes(q.action)&&typeof q.signature==='string'&&/^[-\w]{512,683}$/.test(q.signature));
   const approval=createHmac('sha256',key).update('approved\0').update(voucher).digest('base64url');
   if(q.action==='ack')must(sameTag(q.approval,approval));
   const pub=await crypto.subtle.importKey('spki',recipient.der,{name:'RSA-PSS',hash:'SHA-256'},false,['verify']);
   must(await crypto.subtle.verify({name:'RSA-PSS',saltLength:32},pub,Buffer.from(q.signature,'base64url'),Buffer.from(diskStatement({...info(r),sha256:r.sha256},q.action,q.action==='ack'?approval:''))));
   await authorize();must(r.until>Date.now());
   if(q.action==='approve')return reply(await stamped(key,'approve',{...info(r),sha256:r.sha256,approval,voucherHash:hash(voucher)}));
   return reply(await stamped(key,'advance',{id:r.id,run:r.run,ordinal:r.ordinal+1,chain:r.chain,base:voucher+'.'+mac(voucher),complete:r.done}));
 }catch(e){const code=directBudgetCode(e?.message)||/^(DIRECT_(CAPACITY|SOURCE_CHANGED)|OBS_[A-Z_]{1,60}|BACKUP_[A-Z_]{1,60})$/.test(e?.message)?e.message:'DIRECT_REFUSED';return Response.json({error:code},{status:409,headers});}finally{if(!streaming)leave();}
}
