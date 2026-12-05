// Fixed synthetic medium-sized pages. Do not accept a site, archive or source
// directory. Only this CI's new private fixture file is eligible.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
const sha=v=>createHash('sha256').update(v).digest('hex');
const lines=execFileSync(process.execPath,['tests/windows-observation/smoke.mjs','fixture'],{encoding:'utf8'}).trimEnd().split('\n').map(s=>JSON.parse(s));
const last=lines.pop(),receipt=last.receipt;
const dir=process.env.SMOKE_ROOT;
if(!dir)throw Error('Synthetic private directory required');
const handle=await fs.open(path.join(dir,'large.capture'),'wx',0o600);
let coverage=sha(''),pages=0,bytes=0;
const digest=createHash('sha256');
async function save(p,r=null){
  if(p){pages++;coverage=sha(JSON.stringify([coverage,sha(JSON.stringify(p))]));}
  const data=Buffer.from(JSON.stringify({id:receipt.id,page:p,receipt:r})+'\n');
  bytes+=data.length;digest.update(data);await handle.writeFile(data);
}
try{
  for(const line of lines)await save(line.page);
  for(let i=1;i<=5;i++){
    const part=Buffer.alloc(512*1024,i),first=Buffer.from(part);
    Buffer.from([255,216,255,224,0,16,74,70,73,70,0,255,217]).copy(first);
    const whole=createHash('sha256').update(first);
    for(let n=1;n<54;n++)whole.update(part);
    const hash=whole.digest('hex'),item={key:'routine-equipment/photos/'+hash,type:'image/jpeg',size:part.length*54,sha256:hash,customMetadata:{}};
    for(let n=0;n<54;n++){
      const raw=n?part:first;
      await save({kind:'media-range',item,offset:part.length*n,digest:sha(raw),body:raw.toString('base64')});
    }
  }
  await save(null,{...receipt,id:receipt.id,sourceObjects:6,pages,coverage});await handle.sync();
}finally{await handle.close();}
console.log(JSON.stringify({bytes,sha256:digest.digest('hex')}));
