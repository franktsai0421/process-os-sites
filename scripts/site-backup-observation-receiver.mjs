// Private offline receiver. The caller supplies an authenticated same-origin
// transport and approved private directory. Never accepts a remote destination.
import fs from 'node:fs/promises';
import {constants,createReadStream,createWriteStream} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {columns,check,format,schema,sha,currentAuthorityKeys,archivePrefix,end,openArchive} from '../lib/site-backup-format.mjs';
import {recordPath} from '../lib/site-backup-graph.mjs';
import {inspectArchive} from '../lib/site-backup-restore.mjs';

const MiB=1024**2;
export async function receiveObservation({requestPage,project,origin,program,destination,privateDirectory,captureFileReceipt,beforePublish}){
  const parent=await fs.lstat(privateDirectory);
  check(parent.isDirectory()&&(parent.mode&0o077)===0,'OBS_PRIVATE_DIRECTORY');
  const work=await fs.mkdtemp(path.join(privateDirectory,'.preparing-'));
  let output;
  try{
    const members=path.join(work,'members');
    await fs.mkdir(members,{mode:0o700});
    const tables=Object.fromEntries(Object.keys(columns).map(k=>[k,[]]));
    const docs=new Map(),media=new Map(),resources=new Map();
    let pendingRange,cursor=null,id,coverage=sha(''),pages=0,tableBytes=0,transferred=0,calls=0,receipt;
    async function save(map,key,raw,properties={}){
      const digest=sha(raw);
      if(map.has(key)){
        check(map.get(key).digest===digest,'OBS_MEMBER_CONFLICT');return;
      }
      check(docs.size+media.size+resources.size<10000,'OBS_LOCAL_LIMIT');
      const filename=path.join(members,String(docs.size+media.size+resources.size));
      await fs.writeFile(filename,raw,{flag:'wx',mode:0o600});
      map.set(key,{filename,digest,size:raw.length,...properties});
    }
    do{
      check(++calls<=100000,'OBS_LOCAL_LIMIT');
      const result=await requestPage(cursor);
      check(result&&/^[0-9a-f]{32}$/.test(result.id)&&(!id||result.id===id),'OBS_JOB_MISMATCH');
      id=result.id;
      if(result.page){
        const p=result.page,serialized=JSON.stringify(p),n=Buffer.byteLength(serialized);
        transferred+=n;check(n<=8*MiB&&transferred<=1024*MiB,'OBS_LOCAL_LIMIT');
        pages++;coverage=sha(JSON.stringify([coverage,sha(serialized)]));
        check(!pendingRange||p.kind==='media-range','OBS_INCOMPLETE');
        if(p.kind==='row'){
          check(Object.hasOwn(tables,p.table)&&tables[p.table].length<10000,'OBS_TABLE');
          tableBytes+=Buffer.byteLength(JSON.stringify(p.row));check(tableBytes<=12*MiB,'BACKUP_HEADER_CAPACITY');
          tables[p.table].push(p.row);
        }
        if(p.kind==='row'||p.kind==='resource'){
          for(const [key,text] of p.documents){
            const raw=Buffer.from(text);
            if(recordPath.test(key)){
              check(recordPath.exec(key)[2]===sha(raw),'OBS_MEMBER_CONFLICT');
              await save(docs,key,raw);
            }else{
              check(p.kind==='resource','OBS_RESOURCE');
              await save(resources,key,raw);
            }
          }
        }else if(p.kind==='media-range'){
          const {item,offset}=p,raw=Buffer.from(p.body,'base64');
          check(raw.length>0&&raw.length<=512*1024&&p.digest===sha(raw)&&item.size<=32*MiB&&Number.isSafeInteger(item.size),'OBS_MEMBER_CONFLICT');
          if(!pendingRange){
            check(!media.has(item.key)&&offset===0&&media.size+docs.size+resources.size<10000,'OBS_MEMBER_CONFLICT');
            pendingRange={item,bytes:0,hash:createHash('sha256'),filename:path.join(members,String(docs.size+media.size+resources.size))};
          }
          const r=pendingRange;
          check(JSON.stringify(r.item)===JSON.stringify(item)&&r.bytes===offset&&offset+raw.length<=item.size,'OBS_MEMBER_CONFLICT');
          await fs.writeFile(r.filename,raw,{flag:offset===0?'wx':'a',mode:0o600});r.hash.update(raw);r.bytes+=raw.length;
          if(r.bytes===item.size){
            const digest=r.hash.digest('hex');check(digest===item.sha256,'OBS_MEMBER_CONFLICT');
            media.set(item.key,{filename:r.filename,digest,size:r.bytes,item});pendingRange=null;
          }
        }else{
          const items=p.kind==='media-batch'?p.items:[p];
          check(Array.isArray(items)&&items.length>0&&items.length<=8,'OBS_PAGE');
          for(const member of items){
            check(member.kind==='media','OBS_PAGE');
            const raw=Buffer.from(member.body,'base64'),item=member.item;
            check(raw.length===item.size&&item.sha256===sha(raw)&&!media.has(item.key),'OBS_MEMBER_CONFLICT');
            await save(media,item.key,raw,{item});
          }
        }
      }
      cursor=result.next;
      if(cursor===null)receipt=result.receipt;
      else check(typeof cursor==='string'&&cursor.length<=6300&&!result.receipt,'OBS_CONTINUATION');
    }while(cursor);
    check(!pendingRange,'OBS_INCOMPLETE');
    check(receipt?.protocol==='v150-observation/2'&&receipt.id===id&&receipt.pages===pages&&receipt.coverage===coverage&&
      receipt.site.project===project&&receipt.site.origin===origin&&receipt.program===program&&receipt.scope==='v150-portable-business-v2'&&
      receipt.destination===destination&&receipt.cutCertified===false&&receipt.archiveValidated===false,'OBS_RECEIPT');
    const documents=Object.create(null);
    let inlineBytes=0;
    async function inline(key,d){
      check(d,'BACKUP_REFERENCE_MISSING');
      inlineBytes+=d.size;check(inlineBytes<=12*MiB,'BACKUP_HEADER_CAPACITY');
      documents[key]=await fs.readFile(d.filename,'utf8');
    }
    for(const [key,d] of resources)await inline(key,d);
    for(const key of currentAuthorityKeys(tables)){await inline(key,docs.get(key));docs.delete(key);}
    const ordered=[...docs].reverse(),mediaOrder=[...media.values()];
    const manifest={format,schema,site:receipt.site,program,createdAt:receipt.started,tables,documents,
      frames:ordered.map(([key,d])=>({key,size:d.size})),media:mediaOrder.map(d=>d.item)};
    const header=Buffer.from(JSON.stringify(manifest));
    async function* parts(){
      yield archivePrefix(header.length);yield header;
      for(const d of [...mediaOrder,...ordered.map(([,d])=>d)])yield* createReadStream(d.filename);
      yield Buffer.from(end(2));
    }
    const candidate=path.join(work,'observed.backup');
    await pipeline(Readable.from(parts()),createWriteStream(candidate,{flags:'wx',mode:0o600}));
    const file=await openArchive(Readable.toWeb(createReadStream(candidate)));
    let summary;
    try{
      const validation=await inspectArchive(file,receipt.site);
      await validation.consume();summary=validation.summary;
    }finally{await file.close();}
    const hash=createHash('sha256');
    for await(const block of createReadStream(candidate))hash.update(block);
    const final={...receipt,archiveValidated:true,receiverSteps:calls,rows:Object.fromEntries(Object.entries(tables).map(([t,r])=>[t,r.length])),
      documents:summary.documents,attachments:summary.attachments,manifestSha256:sha(header),
      fileSha256:hash.digest('hex'),fileBytes:(await fs.stat(candidate)).size,localValidation:'V2 graph, members, footer and disk SHA-256 verified'};
    if(captureFileReceipt)final.captureFile=captureFileReceipt();
    await fs.writeFile(path.join(work,'receipt.json'),JSON.stringify(final,null,2)+'\n',{mode:0o600,flag:'wx'});
    await fs.rm(members,{recursive:true});
    const published=path.join(privateDirectory,id);
    if(beforePublish)await beforePublish(id);
    await fs.rename(work,published);
    output=published;return {directory:published,receipt:final};
  }finally{if(!output)await fs.rm(work,{recursive:true,force:true});}
}

// Bounded JSONL reader for the private browser capture. Authentication tokens
// never enter the file. Reject trailing lines, a missing terminal receipt or
// any content exceeding a page before accepting the terminal result.
export async function receiveObservationFile(filename,options){
  const disk=await fs.open(filename,constants.O_RDONLY|constants.O_NOFOLLOW);
  const digest=createHash('sha256');let count=0,evidence;
  async function* lines(){
    const baseline=await disk.stat({bigint:true});
    check(baseline.isFile()&&baseline.size<=1040n*1024n*1024n,'OBS_LOCAL_LIMIT');
    let parts=[],length=0;
    for await(const chunk of disk.createReadStream({autoClose:false})){
      count+=chunk.length;check(BigInt(count)<=baseline.size,'OBS_LOCAL_SOURCE_CHANGED');digest.update(chunk);
      let at=0;
      while(at<chunk.length){
        const newline=chunk.indexOf(10,at),stop=newline===-1?chunk.length:newline;
        const part=chunk.subarray(at,stop);
        length+=part.length;check(length<=8*MiB+2048,'OBS_LOCAL_LIMIT');parts.push(part);
        if(newline===-1)break;
        yield JSON.parse(Buffer.concat(parts,length).toString('utf8'));
        parts=[];length=0;at=stop+1;
      }
    }
    check(length===0,'OBS_INCOMPLETE');
    const end=await disk.stat({bigint:true});
    check(BigInt(count)===baseline.size&&end.size===baseline.size&&end.ctimeNs===baseline.ctimeNs&&end.mtimeNs===baseline.mtimeNs,'OBS_LOCAL_SOURCE_CHANGED');
    evidence={bytes:count,sha256:digest.digest('hex')};
  }
  const iterator=lines();
  try{
    return await receiveObservation({...options,captureFileReceipt:()=>{check(evidence,'OBS_INCOMPLETE');return evidence;},requestPage:async()=>{
      const {done,value}=await iterator.next();
      check(!done&&!!value.page!==!!value.receipt,'OBS_INCOMPLETE');
      if(value.receipt)check((await iterator.next()).done,'OBS_TRAILING');
      return {...value,next:value.receipt?null:'next'};
    }});
  }finally{await iterator.return();await disk.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const [filename,privateDirectory,project,origin,program,destination]=process.argv.slice(2);
  if(!destination)throw Error('Usage: receiver CAPTURE PRIVATE_DIRECTORY SOURCE_PROJECT SOURCE_ORIGIN PROGRAM_SHA APPROVED_DESTINATION_ID');
  const result=await receiveObservationFile(filename,{privateDirectory,project,origin,program,destination});
  console.log(JSON.stringify({directory:result.directory,fileSha256:result.receipt.fileSha256,cutCertified:false}));
}
