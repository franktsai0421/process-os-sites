import {env} from 'cloudflare:workers';
import hosting from '../../../.openai/hosting.json';
import {handleObservation} from '@/lib/site-backup-observation.mjs';

const dispatch=(request:Request)=>handleObservation(request,env,hosting.project_id);
export const GET=dispatch;
export const POST=dispatch;
