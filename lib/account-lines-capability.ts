// Presentation metadata for the account matrix. Workflow routes enforce the actor's current rights.
import {hasIndependentMasterLines} from './master-layout.mjs';

export function accountLinesAvailable(root:{active?:{LINES?:unknown};versions?:unknown} | null) {
  try {
    return hasIndependentMasterLines(root) && !!root?.active?.LINES && Array.isArray(root.versions);
  } catch {
    return false;
  }
}

export function projectAccountMaster(key:string,raw:string) {
  if (key !== 'masterDataControl') return raw;
  const root=JSON.parse(raw);
  return JSON.stringify({pageDraftLayout:root?.pageDraftLayout,linesDraftLayout:root?.linesDraftLayout,
    active:{LINES:accountLinesAvailable(root)},...(Array.isArray(root?.versions)?{versions:[]}: {})});
}
