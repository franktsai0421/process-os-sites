import hosting from './.openai/hosting.json';
import {isFreshBackupProject} from './lib/sites-owner-bootstrap.mjs';
import {env} from 'cloudflare:workers';
import {importVisibility} from './lib/snapshot-import-gate.mjs';
export async function proxy(request:Request){
 const path=new URL(request.url).pathname;
 // The isolated first-use page and its program assets are the only extra
 // pre-activation entry. Its handler authenticates before returning any UI.
 if(isFreshBackupProject(hosting.project_id,(env as {PROCESS_BACKUP_FRESH_PROJECT_ID?:string}).PROCESS_BACKUP_FRESH_PROJECT_ID)&&
   ['/api/site-backup','/process/site-backup.mjs','/process/site-backup.css'].includes(path))return;
 return importVisibility(request,{enabled:(env as {PROCESS_IMPORT_ENABLED?:string}).PROCESS_IMPORT_ENABLED==='1',db:env.DB});
}
