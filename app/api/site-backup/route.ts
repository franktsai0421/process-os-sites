import {env} from 'cloudflare:workers';
import hosting from '../../../.openai/hosting.json';
import {handleSiteBackup} from '@/lib/site-backup-handler.mjs';

const dispatch=(request:Request)=>handleSiteBackup(request,env,hosting.project_id);
export const GET=dispatch;
export const POST=dispatch;
