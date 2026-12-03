import {cloneDraft,DraftConflict,sameDraftValue} from './shared-draft';
import {assertMasterPageContent} from './master-page-boundary';
import {isLinesOnlyMaster} from './master-layout.mjs';
import {selectableMasterCatalog} from './master-stage-availability';
import {normalizeMasterSnapshot} from './master-snapshot';
export {isLinesOnlyMaster,hasIndependentMasterLines} from './master-layout.mjs';
type Page='AB'|'C'|'LINES';
type Root={pageDraftLayout?:string;linesDraftLayout?:string;active?:Record<string,Record<string,unknown>>;versions?:Record<string,unknown>[];workflowScopes?:Record<string,{scope?:string;active?:{id?:string|null;content?:unknown}}>};
// Every referenced owner is independently resolved against its own original
// approved body, pointer and unique version identity. A companion active value
// alone is never approval evidence, even when the requested page is consistent.
export function approvedMasterPageSource(root:Root,page:Page) {
 const mixed=isLinesOnlyMaster(root),legacyCatalog=mixed&&page!=='LINES';
 const scope=page==='LINES'||legacyCatalog?page:page+'.catalog',content=root.active?.[scope],flow=root.workflowScopes?.[scope],id=flow?.active?.id;
 const fail=():never=>{throw new DraftConflict('MASTER_EFFECTIVE_BASELINE_CONFLICT',409);};
 if(mixed&&root.workflowScopes&&Object.hasOwn(root.workflowScopes,scope)&&flow?.scope!=='master:'+scope)fail();
 if(flow&&(!flow.active||typeof id!=='string'||!id||!Object.hasOwn(flow.active,'content')))fail();
 const versions=root.versions?.filter(version=>version.scope===scope&&version.status==='approved'&&sameDraftValue(version.snapshot,content))||[];
 const version=id?versions.find(entry=>entry.id===id):versions.length===1?versions[0]:null;
 if(!content||!version||typeof version.id!=='string'||!version.id||root.versions!.filter(entry=>entry.id===version.id).length!==1)fail();
 // A legacy Begin can add deterministic working IDs to its active workflow copy.
 // The immutable approval and the persisted active catalog above must still agree exactly.
 if(flow&&!sameDraftValue(flow.active!.content,content)&&
    !(legacyCatalog&&sameDraftValue(flow.active!.content,normalizeMasterSnapshot(content!,scope))))fail();
 const projected=legacyCatalog?{products:content!.products,categoryGroups:Object.hasOwn(content!,'categoryGroups')?content!.categoryGroups:[]}:content!;
 assertMasterPageContent(page,projected);
 return {scope:'master:'+scope,content:cloneDraft(projected),versionId:version!.id as string};
}
// This reference composition is not a new immutable approved version.
export function approvedMasterPageCatalog(root:Root,page:'AB'|'C',view:'selectable'|'full'|'validation'='selectable') {
 const catalog=approvedMasterPageSource(root,page),lines=approvedMasterPageSource(root,'LINES'),partition=lines.content[page] as Record<string,unknown>;
 const full={...catalog.content,lines:partition.lines};
 return {kind:'approved-page-composition-v1' as const,sources:{catalog:{scope:catalog.scope,versionId:catalog.versionId},
   lines:{scope:lines.scope,versionId:lines.versionId}},content:cloneDraft(view==='full'?full:selectableMasterCatalog(full,view==='validation'))};
}

// PROCESS has a separate approval pointer. Active JSON or a companion page's
// approval cannot substitute for its own immutable, uniquely identified source.
export function approvedMasterProcessSource(root:Root) {
 const content=root.active?.PROCESS,flow=root.workflowScopes?.PROCESS,id=flow?.active?.id;
 const mixed=isLinesOnlyMaster(root);
 const candidates=root.versions?.filter(version=>version.scope==='PROCESS'&&version.status==='approved'&&sameDraftValue(version.snapshot,content))||[];
 const source=flow?candidates.find(version=>version.id===id):candidates.length===1?candidates[0]:undefined;
 if(!content||!source||typeof source.id!=='string'||!source.id||root.versions!.filter(version=>version.id===source.id).length!==1||
    mixed&&root.workflowScopes&&Object.hasOwn(root.workflowScopes,'PROCESS')&&flow?.scope!=='master:PROCESS'||
    flow&&(!flow.active||!sameDraftValue(flow.active.content,content)&&!(mixed&&sameDraftValue(flow.active.content,normalizeMasterSnapshot(content,'PROCESS')))))
  throw new DraftConflict('PROCESS_EFFECTIVE_BASELINE_CONFLICT',409);
 return {scope:'master:PROCESS',versionId:source.id,content:cloneDraft(content)};
}
