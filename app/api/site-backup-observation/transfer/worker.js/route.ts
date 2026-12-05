import {env} from 'cloudflare:workers';
import hosting from '../../../../../.openai/hosting.json';
import {handleObservation} from '@/lib/site-backup-observation.mjs';

export const GET=(request:Request)=>handleObservation(request,env,hosting.project_id);
