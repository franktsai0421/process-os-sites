// Dot's private, offline POSIX process. Only data read through the supported
// browser's completed-file path may be proposed. No network or browser cookies.
import fs from 'node:fs/promises';import {constants as F} from 'node:fs';import path from 'node:path';
import {createHash,createPrivateKey,createPublicKey,constants,randomUUID,sign,verify} from 'node:crypto';
import {pathToFileURL} from 'node:url';import {diskStatement,sourceStatement} from '../lib/site-backup-direct.mjs';
const h=b=>createHash('sha256').update(b).digest('hex'),cap=12*1048576+1;
function must(v,code='DOT_DISK_REFUSED'){if(!v)throw Error(code);}
async function directory(dir){const s=await fs.lstat(dir);must(/^\/tmp\/process-dot-job-[a-zA-Z0-9]{6}$/.test(dir)&&await fs.realpath(dir)===dir&&s.isDirectory()&&s.uid===process.getuid()&&(s.mode&511)===448);}
async function syncdir(dir){const f=await fs.open(dir,F.O_RDONLY|F.O_DIRECTORY);try{await f.sync();}finally{await f.close();}}
async function jsonFile(p){
 const f=await fs.open(p,F.O_RDONLY|F.O_NOFOLLOW|F.O_NONBLOCK);try{const st=await f.stat();must(st.isFile()&&st.uid===process.getuid()&&(st.mode&511)===384&&st.size<=50000);return JSON.parse(await f.readFile('utf8'));}finally{await f.close();}
}
async function first(dir,name,value){
 const tmp=path.join(dir,'tmp-'+randomUUID()),dst=path.join(dir,name);
 const f=await fs.open(tmp,'wx',0o600);try{await f.writeFile(JSON.stringify(value));await f.sync();}finally{await f.close();}
 try{try{await fs.link(tmp,dst);}catch(e){if(e.code!=='EEXIST')throw e;}
   await syncdir(dir);return await jsonFile(dst);
 }finally{await fs.unlink(tmp);}
}
async function fileHash(file,out){
 must(await fs.realpath(file)===file);const f=await fs.open(file,F.O_RDONLY|F.O_NOFOLLOW|F.O_NONBLOCK);
 try{const s=await f.stat({bigint:true});must(s.isFile()&&s.nlink===1n&&s.size>0n&&s.size<=BigInt(cap));
   const hash=createHash('sha256');let n=0;
   for await(const b of f.createReadStream({autoClose:false})){n+=b.length;must(n<=cap);hash.update(b);if(out)await out.writeFile(b);}
   const e=await f.stat({bigint:true});must(n===Number(s.size)&&s.ino===e.ino&&s.ctimeNs===e.ctimeNs&&s.mtimeNs===e.mtimeNs);
   return {bytes:n,sha256:hash.digest('hex')};
 }finally{await f.close();}
}
async function privateKey(dir){
 const fd=await fs.open(path.join(dir,'transport.pem'),F.O_RDONLY|F.O_NOFOLLOW|F.O_NONBLOCK);
 try{const st=await fd.stat();must(st.isFile()&&st.uid===process.getuid()&&(st.mode&511)===384&&st.nlink===1&&st.size<=8192);const raw=await fd.readFile();try{return createPrivateKey(raw);}finally{raw.fill(0);}}finally{await fd.close();}
}
const pub=k=>h(createPublicKey(k).export({format:'der',type:'spki'}));
function identity(v){
 must(v&&[v.run,v.id,v.attempt,v.landing].every(x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x))&&
   [v.prior,v.chain,v.kid,v.sha256].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))&&
   Number.isSafeInteger(v.ordinal)&&v.ordinal>=0&&v.ordinal<100000&&Number.isSafeInteger(v.bytes)&&v.bytes>0&&v.bytes<=cap&&
   typeof v.base==='string'&&v.base.length<=12100&&h(v.base)===v.prior&&typeof v.voucher==='string'&&/^[-\w]{40,12000}$/.test(v.voucher)&&
   (v.ordinal===0?v.before==='':typeof v.before==='string'&&/^[a-f0-9]{64}$/.test(v.before))&&h(v.before+v.sha256)===v.chain);
}
const signature=(k,p,phase,receipt)=>sign('sha256',Buffer.from(diskStatement(p,phase,receipt)),{key:k,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64url');
async function previous(dir,p){
 if(p.ordinal===0)return;
 const prev=await jsonFile(path.join(dir,'advance-'+(p.ordinal-1)));
 must(prev.id===p.id&&prev.run===p.run&&prev.ordinal===p.ordinal&&prev.chain===p.before&&!prev.complete,'DOT_PREDECESSOR');
}
async function verifyLocal(dir,p){
 identity(p);must(typeof p.file==='string'&&/^observation-[a-f0-9]{32}-[0-9]+-[a-f0-9-]{36}\.jwel-part$/.test(p.file)&&p.file.startsWith('observation-'+p.id+'-'+p.ordinal+'-'));
 const v=await fileHash(path.join(dir,p.file));must(v.bytes===p.bytes&&v.sha256===p.sha256);return p;
}
export async function disk(action,dir,arg,file){
 await directory(dir);
 if(action==='measure')return fileHash(file);
 function source(verifier,kind,v){must(typeof verifier==='string'&&/^[-\w]{59}$/.test(verifier)&&typeof v.sourceSignature==='string'&&/^[-\w]{86}$/.test(v.sourceSignature));
   const pk=createPublicKey({key:Buffer.from(verifier,'base64url'),type:'spki',format:'der'});must(pk.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(sourceStatement(kind,v)),pk,Buffer.from(v.sourceSignature,'base64url')),'DOT_SOURCE_PROOF');}
 if(action==='bind'){
   must(arg.origin==='https://process-os-test.franktsai0421.chatgpt.site'&&arg.project==='appgprj_6ad9abaff47c8191846eb9821034696b'&&/^[0-9a-f]{40}$/.test(arg.program)&&arg.kid===pub(await privateKey(dir))&&arg.ordinal===0&&typeof arg.base==='string'&&arg.base.length<12000&&[arg.run,arg.id].every(x=>/^[0-9a-f]{32}$/.test(x)));
   source(arg.verifyKey,'start',arg);
   const binding={id:arg.id,run:arg.run,kid:arg.kid,project:arg.project,origin:arg.origin,program:arg.program,verifyKey:arg.verifyKey};
   const previous=await first(dir,'direct-run',binding);must(Object.keys(binding).every(k=>binding[k]===previous[k]),'DOT_OTHER_RUN');return {bound:true};
 }
 const binding=await jsonFile(path.join(dir,'direct-run'));
 if(action==='catalog'){
   const last=arg.ordinal;must(Number.isSafeInteger(last)&&last>=0&&last<100000);
   let chain='';const files=[];
   for(let n=0;n<=last;n++){
     const p=await verifyLocal(dir,await jsonFile(path.join(dir,'winner-'+n)));
     const a=await jsonFile(path.join(dir,'advance-'+n));source(binding.verifyKey,'advance',a);
     must(p.id===binding.id&&p.run===binding.run&&p.kid===binding.kid&&p.ordinal===n&&p.before===chain&&
       a.id===p.id&&a.run===p.run&&a.ordinal===n+1&&a.chain===p.chain&&a.base.startsWith(p.voucher+'.')&&a.complete===(n===last));
     chain=a.chain;files.push(path.join(dir,p.file));
   }
   return {files,id:binding.id,run:binding.run,kid:binding.kid,chain};
 }
 async function finishSelection(n){
   const chosen=await jsonFile(path.join(dir,'choice-'+n)),p=await verifyLocal(dir,chosen.candidate);
   source(binding.verifyKey,'approve',chosen.evidence);
   must(p.run===binding.run&&p.id===binding.id&&p.kid===binding.kid&&p.ordinal===n&&chosen.evidence.voucherHash===h(p.voucher)&&
     diskStatement(chosen.evidence,'','')===diskStatement(p,'',''));
   const k=await privateKey(dir);must(pub(k)===p.kid);
   const approval=chosen.evidence.approval;
   const winner=await first(dir,'winner-'+n,{...p,approval,signature:signature(k,p,'ack',approval)});
   must(winner.landing===p.landing&&winner.voucher===p.voucher,'DOT_ORDINAL_COMMITTED');return verifyLocal(dir,winner);
 }
 if(action==='recover'||action==='advance'||action==='checkpoint'){
   const n=arg.ordinal;must(Number.isSafeInteger(n)&&n>=0&&n<100000);
   let p;try{p=await verifyLocal(dir,await jsonFile(path.join(dir,'winner-'+n)));}
   catch(e){if(e.code!=='ENOENT')throw e;p=await finishSelection(n);}
   if(action==='recover')return p;
   if(action==='checkpoint')return jsonFile(path.join(dir,'advance-'+n));
   const v=arg.response;source(binding.verifyKey,'advance',v);must(v.id===p.id&&v.run===p.run&&v.ordinal===n+1&&v.chain===p.chain&&typeof v.complete==='boolean'&&
     typeof v.base==='string'&&v.base.startsWith(p.voucher+'.')&&/^[-\w]{43}$/.test(v.base.slice(p.voucher.length+1)));
   const a=await first(dir,'advance-'+n,{id:v.id,run:v.run,ordinal:v.ordinal,chain:v.chain,base:v.base,complete:v.complete,sourceSignature:v.sourceSignature});
   must(a.base===v.base&&a.chain===v.chain&&a.complete===v.complete);return a;
 }
 if(action==='propose'){
   const p=arg;identity(p);must(['id','run','kid','origin','project','program'].every(k=>p[k]===binding[k]),'DOT_OTHER_RUN');const k=await privateKey(dir);must(pub(k)===p.kid);await previous(dir,p);
   const held='observation-'+p.id+'-'+p.ordinal+'-'+randomUUID()+'.jwel-part',name=path.join(dir,held);
   const out=await fs.open(name,'wx',0o600);
   try{const v=await fileHash(file,out);must(v.bytes===p.bytes&&v.sha256===p.sha256);await out.sync();}
   catch(e){await fs.unlink(name);throw e;}finally{await out.close();}
   const candidate={...p,file:held,signature:signature(k,p,'approve','')};
   // Durable pending file, no ordinal winner yet. Invalid or missing server
   // approval cannot poison the slot or block a subsequent legitimate download.
   const stored=await first(dir,'candidate-'+p.landing+'-'+h(p.voucher),candidate);
   if(stored.file!==held)await fs.unlink(name);
   must(stored.prior===p.prior&&stored.sha256===p.sha256&&stored.voucher===p.voucher);return await verifyLocal(dir,stored);
 }
 must(action==='commit'||action==='select');const approval=arg;
 source(binding.verifyKey,'approve',approval);must(typeof approval.landing==='string'&&/^[a-f0-9]{32}$/.test(approval.landing));
 const p=await verifyLocal(dir,await jsonFile(path.join(dir,'candidate-'+approval.landing+'-'+approval.voucherHash)));
 const k=await privateKey(dir);must(pub(k)===p.kid);await previous(dir,p);
 must(approval.voucherHash===h(p.voucher)&&/^[-\w]{43}$/.test(approval.approval)&&diskStatement(approval,'','')===diskStatement(p,'',''));
 const chosen=await first(dir,'choice-'+p.ordinal,{candidate:p,evidence:approval});
 must(chosen.candidate.landing===p.landing&&chosen.candidate.voucher===p.voucher,'DOT_ORDINAL_COMMITTED');
 // No alternate final signature is ever generated: first choose durably, then
 // sign that selection only. A crash between the two resumes via recover.
 return action==='select'?{selected:true,ordinal:p.ordinal}:finishSelection(p.ordinal);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [action,dir,file]=process.argv.slice(2);let s='';
 if(['recover','checkpoint','catalog'].includes(action)&&/^(0|[1-9][0-9]{0,4})$/.test(file||''))s=JSON.stringify({ordinal:Number(file)});
 else if(action!=='measure')for await(const c of process.stdin){s+=c;must(s.length<=50000);}
 console.log(JSON.stringify(await disk(action,dir,s?JSON.parse(s):{},file)));
}
