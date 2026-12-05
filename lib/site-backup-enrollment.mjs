// Restartable pre-enrollment inventory. No business body is copied, no
// cut ID is minted, and a completed census never certifies R2 exclusivity.
import {columns,check,sha} from './site-backup-format.mjs';
import {inspectWriterGuard} from './site-backup-writer-guard.mjs';
const business=Object.entries(columns),pageSize=16;
export const enrollmentDDL=`CREATE TABLE backup_source_inventory (
  job TEXT PRIMARY KEY, project TEXT NOT NULL, program TEXT NOT NULL, generations TEXT NOT NULL,
  phase INTEGER NOT NULL, cursor TEXT, page INTEGER NOT NULL, items INTEGER NOT NULL,
  bytes INTEGER NOT NULL, chain TEXT NOT NULL, invalid INTEGER NOT NULL DEFAULT 0
)`;
export function sourceInventory({db,bucket,project,program}){
  const q=(s,...a)=>db.prepare(s).bind(...a);
  async function status(job){
    const row=await q('SELECT * FROM backup_source_inventory WHERE job=? AND project=? AND program=?',job,project,program).first();
    check(row&&!row.invalid,'BACKUP_BASELINE_INVALID');
    return row;
  }
  async function begin(job){
    check(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(job),'BACKUP_BASELINE_JOB');
    const gen=JSON.stringify(await inspectWriterGuard(db));
    await q('INSERT INTO backup_source_inventory(job,project,program,generations,phase,page,items,bytes,chain) VALUES(?,?,?,?,0,0,0,0,?) ON CONFLICT(job) DO NOTHING',job,project,program,gen,sha('inventory-v1')).run();
    return status(job);
  }
  async function step(job,expected){
    let row=await status(job);
    check(Number.isSafeInteger(expected)&&expected>=0&&expected<=row.page,'BACKUP_BASELINE_ORDER');
    const guard=JSON.stringify(await inspectWriterGuard(db));
    if(row.generations!==guard){
      await q('UPDATE backup_source_inventory SET invalid=1 WHERE job=? AND project=? AND program=?',job,project,program).run();
      throw Error('BACKUP_BASELINE_SOURCE_CHANGED');
    }
    if(row.page!==expected||row.phase>business.length)return row;
    let items,next;
    if(row.phase<business.length){
      const [table,fields]=business[row.phase];
      const size=fields.map(f=>'COALESCE(length(CAST("'+f+'" AS BLOB)),0)').join('+');
      // Whitelisted tables, actual PK type. A continuation after an integer
      // singleton must keep its sqlite type instead of sorting as text.
      const continuation=row.cursor!==null;
      const sql='SELECT id,'+size+' AS bytes FROM "'+table+'"'+(continuation?' WHERE id>?':'')+' ORDER BY id LIMIT '+(pageSize+1);
      const res=await (continuation?q(sql,JSON.parse(row.cursor)):db.prepare(sql)).all();
      check(res.success===true&&Array.isArray(res.results),'BACKUP_BASELINE_DATABASE');
      items=res.results.slice(0,pageSize).map(r=>[r.id,r.bytes]);
      next=res.results.length>pageSize?JSON.stringify(items.at(-1)[0]):null;
    }else{
      const res=await bucket.list({limit:pageSize,...(row.cursor?{cursor:row.cursor}:{})});
      check(Array.isArray(res.objects)&&res.objects.length<=pageSize,'BACKUP_BASELINE_INVENTORY');
      items=res.objects.map(o=>[o.key,o.size,o.etag,o.version]);
      next=res.truncated?res.cursor:null;
      check(!res.truncated||typeof next==='string'&&next.length>0&&next!==row.cursor,'BACKUP_BASELINE_CURSOR');
    }
    let bytes=0;
    for(const item of items){check(Number.isSafeInteger(item[1])&&item[1]>=0,'BACKUP_BASELINE_BYTES');bytes+=item[1];}
    const chain=sha(JSON.stringify([row.chain,row.phase,items]));
    const sameGenerations=business.map((_,i)=>'(SELECT generation FROM backup_source_change WHERE source='+i+')=?').join(' AND ');
    const fence=business.map(([t])=>JSON.parse(row.generations)[t]);
    const saved=await q('UPDATE backup_source_inventory SET phase=?,cursor=?,page=page+1,items=items+?,bytes=bytes+?,chain=? WHERE job=? AND project=? AND program=? AND page=? AND invalid=0 AND '+sameGenerations,
      row.phase+(next===null?1:0),next,items.length,bytes,chain,job,project,program,expected,...fence).run();
    if(!saved.meta.changes&&JSON.stringify(await inspectWriterGuard(db))!==row.generations){
      await q('UPDATE backup_source_inventory SET invalid=1 WHERE job=? AND project=? AND program=?',job,project,program).run();
      throw Error('BACKUP_BASELINE_SOURCE_CHANGED');
    }
    row=await status(job);return row;
  }
  return {begin,step,status};
}
