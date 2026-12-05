import {ArchiveHash} from './site-backup-sha256.mjs';
// The authenticated server supplies only server-owned IDs and digests. No URLs
// or bearer tokens are taken from a receipt. Retry uses the same immutable job.
const hex=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const maxBytes=512*1024**2,maxPart=4*1024**2,tail='\nPROCESS-OS-BACKUP-COMPLETE/2\n';
const check=(v,c)=>{if(!v)throw Error(c);};
async function hash(buffer){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function receiveReady(info,fetchPart,progress){
  check(info?.protocol==='process-backup-ready/1'&&uuid.test(info.job)&&uuid.test(info.cutId)&&
    Number.isFinite(Date.parse(info.cutAt))&&hex.test(info.manifestSha)&&hex.test(info.fileSha)&&
    Number.isSafeInteger(info.bytes)&&info.bytes>0&&info.bytes<=maxBytes&&
    Array.isArray(info.parts)&&info.parts.length>0&&info.parts.length<=512,'BACKUP_READY_RECEIPT');
  let total=0;
  for(const p of info.parts){
    check(p&&hex.test(p.sha)&&Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=maxPart,'BACKUP_READY_RECEIPT');total+=p.bytes;
  }
  check(total===info.bytes,'BACKUP_READY_RECEIPT');
  const fileHash=new ArchiveHash(),blobs=[],start=performance.now();let received=0;
  const cancel=new AbortController();
  async function loadPart(i){
    const p=info.parts[i],response=await fetchPart(info.job,i,cancel.signal);
    check(response.ok&&response.headers.get('X-Backup-Cut')===info.cutId&&response.headers.get('X-Backup-Manifest')===info.manifestSha&&
      response.headers.get('Content-Length')===String(p.bytes),'BACKUP_READY_PART');
    const reader=response.body.getReader(),raw=new Uint8Array(p.bytes);let used=0;
    try{
      while(true){const {done,value}=await reader.read();if(done)break;
        if(used+value.length>p.bytes){await reader.cancel();throw Error('BACKUP_READY_PART');}
        raw.set(value,used);used+=value.length;
      }
    }finally{reader.releaseLock();}
    check(used===p.bytes&&await hash(raw)===p.sha,'BACKUP_READY_PART');
    return raw;
  }
  // Two private authenticated requests at most. A late failure cannot hand
  // off a partial file. Hash and concatenate strictly in manifest order.
  const pending=new Map();
  try{
    for(let i=0;i<info.parts.length;i++){
      for(let j=i;j<=i+1&&j<info.parts.length;j++){
        if(!pending.has(j))pending.set(j,loadPart(j).then(raw=>({raw}),error=>({error})));
      }
      const result=await pending.get(i);pending.delete(i);
      if(result.error)throw result.error;
      fileHash.append(result.raw);blobs.push(new Blob([result.raw]));received+=result.raw.length;
      progress(received,(received/1e6)/Math.max(.001,(performance.now()-start)/1000));
    }
  }finally{cancel.abort();}
  const blob=new Blob(blobs,{type:'application/octet-stream'});
  const prefix='PROCESS-OS-BACKUP/2\n',offset=prefix.length+9,header=await blob.slice(0,offset).text();
  check(header.startsWith(prefix)&&/^\d{8}\n$/.test(header.slice(prefix.length)),'BACKUP_FORMAT');
  const size=Number(header.slice(prefix.length,-1));
  check(size>0&&size<=12*1024**2&&offset+size+tail.length<=blob.size,'BACKUP_FORMAT');
  const manifest=await blob.slice(offset,offset+size).arrayBuffer();
  check(await hash(manifest)===info.manifestSha&&JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifest)).createdAt===info.cutAt,'BACKUP_READY_MANIFEST');
  check(await blob.slice(-tail.length).text()===tail,'BACKUP_TRUNCATED');
  check(fileHash.digest()===info.fileSha,'BACKUP_READY_FILE_HASH');
  return blob;
}
