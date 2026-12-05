// Private offline receiver. The caller supplies an authenticated same-origin
// transport and approved private directory. Never accepts a remote destination.
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {columns,check,format,schema,sha,currentAuthorityKeys,archivePrefix,end,openArchive} from '../lib/site-backup-format.mjs';
import {recordPath} from '../lib/site-backup-graph.mjs';
import {inspectArchive} from '../lib/site-backup-restore.mjs';

const MiB=1024**2;
export async function receiveObservation({requestPage,project,origin,program,destination,privateDirectory}){
  const parent=await fs.lstat(privateDirectory);
  check(parent.isDirectory()&&(parent.mode&0o077)===0,'OBS_PRIVATE_DIRECTORY');
  const work=await fs.mkdtemp(path.join(privateDirectory,'.preparing-'));
  let output;
  try{
    const members=path.join(work,'members');
    await fs.mkdir(members,{mode:0o700});
    const tables=Object.fromEntries(Object.keys(columns).map(k=>[k,[]]));
    const docs=new Map(),media=new Map(),resources=new Map();
    let cursor=null,id,coverage=sha(''),pages=0,transferred=0,calls=0,receipt;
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
      check(++calls<=4200,'OBS_LOCAL_LIMIT');
      const result=await requestPage(cursor);
      check(result&&/^[0-9a-f]{32}$/.test(result.id)&&(!id||result.id===id),'OBS_JOB_MISMATCH');
      id=result.id;
      if(result.page){
        const p=result.page,serialized=JSON.stringify(p),n=Buffer.byteLength(serialized);
        transferred+=n;check(n<=8*MiB&&transferred<=192*MiB,'OBS_LOCAL_LIMIT');
        pages++;coverage=sha(JSON.stringify([coverage,sha(serialized)]));
        if(p.kind==='row'){
          check(Object.hasOwn(tables,p.table)&&tables[p.table].length<1200,'OBS_TABLE');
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
        }else{
          check(p.kind==='media','OBS_PAGE');
          const raw=Buffer.from(p.body,'base64');
          check(raw.length===p.item.size&&p.item.sha256===sha(raw)&&!media.has(p.item.key),'OBS_MEMBER_CONFLICT');
          await save(media,p.item.key,raw,{item:p.item});
        }
      }
      cursor=result.next;
      if(cursor===null)receipt=result.receipt;
      else check(typeof cursor==='string'&&cursor.length<=3500&&!result.receipt,'OBS_CONTINUATION');
    }while(cursor);
    check(receipt?.protocol==='v150-observation/1'&&receipt.id===id&&receipt.pages===pages&&receipt.coverage===coverage&&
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
    await fs.writeFile(path.join(work,'receipt.json'),JSON.stringify(final,null,2)+'\n',{mode:0o600,flag:'wx'});
    await fs.rm(members,{recursive:true});
    const published=path.join(privateDirectory,id);
    await fs.rename(work,published);
    output=published;return {directory:published,receipt:final};
  }finally{if(!output)await fs.rm(work,{recursive:true,force:true});}
}

// Bounded JSONL reader for the private browser capture. Authentication tokens
// never enter the file. Reject trailing lines, a missing terminal receipt or
// any content exceeding a page before accepting the terminal result.
export async function receiveObservationFile(filename,options){
  const stat=await fs.lstat(filename);
  check(stat.isFile()&&stat.size<=200*MiB,'OBS_LOCAL_LIMIT');
  async function* lines(){
    let parts=[],length=0;
    for await(const chunk of createReadStream(filename)){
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
  }
  const iterator=lines();
  try{
    return await receiveObservation({...options,requestPage:async()=>{
      const {done,value}=await iterator.next();
      check(!done&&!!value.page!==!!value.receipt,'OBS_INCOMPLETE');
      if(value.receipt)check((await iterator.next()).done,'OBS_TRAILING');
      return {...value,next:value.receipt?null:'next'};
    }});
  }finally{await iterator.return();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const [filename,privateDirectory,project,origin,program,destination]=process.argv.slice(2);
  if(!destination)throw Error('Usage: receiver CAPTURE PRIVATE_DIRECTORY SOURCE_PROJECT SOURCE_ORIGIN PROGRAM_SHA APPROVED_DESTINATION_ID');
  const result=await receiveObservationFile(filename,{privateDirectory,project,origin,program,destination});
  console.log(JSON.stringify({directory:result.directory,fileSha256:result.receipt.fileSha256,cutCertified:false}));
}
