// Counterexample only. Each invocation opens a private SQLite checkpoint file,
// performs at most one native R2 LIST, and closes the checkpoint connection.
// No application route loads this module and no business tables are changed.
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const emptyDigest='0'.repeat(64);
export async function readCensusPage(file,bucket,pass,step){
  const before=performance.now(),db=new DatabaseSync(file);
  try{
    db.exec('CREATE TABLE IF NOT EXISTS pages(pass TEXT,step INTEGER,cursor TEXT,digest TEXT,n INTEGER,PRIMARY KEY(pass,step))');
    const read=(index)=>db.prepare('SELECT * FROM pages WHERE pass=? AND step=?').get(pass,index);
    const receipt=read(step);
    if(receipt)return {...receipt,replayed:true,ms:performance.now()-before};
    const prior=step?read(step-1):{cursor:undefined,digest:emptyDigest,n:0};
    if(!prior||(step&&prior.cursor===null))throw Error('Invalid probe checkpoint');
    const page=await bucket.list({cursor:prior.cursor,limit:100,include:['httpMetadata','customMetadata']});
    const hash=createHash('sha256').update(prior.digest);
    for(const obj of page.objects){
      hash.update(JSON.stringify([obj.key,obj.version,obj.size,obj.etag,obj.httpMetadata,obj.customMetadata]));
    }
    const digest=hash.digest('hex'),cursor=page.truncated?page.cursor:null,n=prior.n+page.objects.length;
    db.prepare('INSERT OR IGNORE INTO pages VALUES (?,?,?,?,?)').run(pass,step,cursor,digest,n);
    const stored=read(step);
    if(stored.digest!==digest||stored.n!==n||stored.cursor!==cursor)throw Error('Conflicting probe checkpoint');
    return {...stored,replayed:false,ms:performance.now()-before};
  }finally{db.close();}
}
