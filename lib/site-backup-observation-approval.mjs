// Source identifies the only eligible site. Its reviewed deployment must pin
// a public recipient separately. A missing or invalid pin never enables export.
const projectId='appgprj_6ad9abaff47c8191846eb9821034696b';
const siteOrigin='https://process-os-test.franktsai0421.chatgpt.site';
export function observationApproval(env,project,origin){
  if(project!==projectId||origin!==siteOrigin)return null;
  return {mode:'owner-session',project,origin,owner:'frank',scope:'v150-portable-business-v2',
    destination:'private-offline-test-frank-capture',recipientSpki:env.PROCESS_BACKUP_OBSERVATION_RECIPIENT_SPKI};
}

export const privateFilePath='/api/site-backup-observation/private-file';
export function privateFileApproval(env,project,origin){
  if(env.PROCESS_BACKUP_PRIVATE_FILE_ENABLED!=='1'||project!==projectId||origin!==siteOrigin)return null;
  return {mode:'owner-private-file',project,origin,owner:'frank',scope:'v150-portable-business-v2',
    destination:'private-offline-dot-receiver'};
}
