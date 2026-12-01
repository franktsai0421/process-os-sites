import hosting from '../.openai/hosting.json';
import {env} from 'cloudflare:workers';
// The existing Tooling adapter invokes the site-owned switch internally.
// Every bootstrap/HTTP route handler passes its exact request origin.
export function moldInspectionAvailable(request?:Request){
 const origin='https://process-os-test.franktsai0421.chatgpt.site';
 return hosting.project_id==='appgprj_6ad9abaff47c8191846eb9821034696b'&&(!request||new URL(request.url).origin===origin)&&
  (env as typeof env & {MOLD_INSPECTION_ENABLED?:string}).MOLD_INSPECTION_ENABLED==='1';
}
export function moldInspectionResetAvailable(request:Request){
 return moldInspectionAvailable(request)&&(env as typeof env & {MOLD_INSPECTION_RESET_ENABLED?:string}).MOLD_INSPECTION_RESET_ENABLED==='1';
}
