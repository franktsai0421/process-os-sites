// Request-local, owner export only. Never pass names, keys, error text, byte
// contents, hashes or user-supplied correlation IDs to the log sink.
import {BackupError} from './site-backup-format.mjs';

const failures={
  database:'BACKUP_EXPORT_DATABASE_FAILED',
  inventory:'BACKUP_EXPORT_INVENTORY_FAILED',
  graph:'BACKUP_EXPORT_GRAPH_FAILED',
  media:'BACKUP_EXPORT_MEDIA_FAILED',
  manifest:'BACKUP_EXPORT_MANIFEST_FAILED',
  stream:'BACKUP_EXPORT_STREAM_FAILED',
  completion:'BACKUP_EXPORT_COMPLETION_FAILED'
};
export function createExportTrace({now=Date.now,write=event=>console.info(JSON.stringify(event))}={}){
  const id=crypto.randomUUID(),start=now();
  let phase,phaseStart=start,lastReport=start,progressReports=0,closed=false,counts;
  function report(status,error){
    const at=now();
    write({event:'SITE_BACKUP_EXPORT',run:id,phase,status,phaseMs:Math.max(0,at-phaseStart),
      elapsedMs:Math.max(0,at-start),...counts,...(error?{error}:{})});
    lastReport=at;
  }
  return {
    id,
    begin(next){
      if(closed)return;
      if(phase)report('finished');
      phase=next;phaseStart=now();progressReports=0;
      counts={d1Calls:0,d1Statements:0,r2Lists:0,listed:0,r2Gets:0,readBytes:0,documents:0,media:0,archiveBytes:0};
      report('started');
    },
    count(key,n=1){counts[key]+=n;},
    progress(){
      if(!closed&&progressReports<8&&now()-lastReport>=15000){progressReports++;report('progress');}
    },
    finish(){if(!closed){closed=true;report('finished');}},
    cancel(){if(!closed){closed=true;report('cancelled','BACKUP_EXPORT_CANCELLED');}},
    fail(error){
      const safe=error instanceof BackupError?error:new BackupError(failures[phase]);
      if(!closed){closed=true;report('failed',safe.message);}
      return safe;
    }
  };
}
