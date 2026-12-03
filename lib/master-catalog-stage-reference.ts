// Read-only resolution of the active/working catalog URLs issued by the stage
// impact dialog. These sources do not add retired rows to deletion checks.
import {approvedMasterPageCatalog,isLinesOnlyMaster} from './master-approved-pages';
import {masterCatalogRowId,masterDocumentDigest} from './master-document-boundary';
import {DraftConflict, sameDraftValue} from './shared-draft';

type Row = Record<string, unknown>;
type Scope = 'AB' | 'C';
type Target = {scope:Scope; slot:'active'|'working'};
type Selector = {stage:string; source:string; recordId:string; kind:string};
const textId=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value):'';
type Flow = {scope?:string; baseId?:string; active?:{id?:string; content?:Row}; working?:Row};
type Root = {pageDraftLayout?:string; linesDraftLayout?:string; legacyPageSources?:Record<string,string>;
  active:Record<string,Row>; workflowScopes?:Record<string,Flow>; versions:Row[]};
type Inputs = {direct?:Row; page?:Parameters<typeof approvedMasterPageCatalog>[0];
  original?:Row; flowActive?:Row; working?:Row; unpinnedApprovals?:{snapshot:Row}[]; baseline?:{id:string; sourceVersions:unknown; snapshot:Row}};

export function catalogStageTarget(selector:Selector):Target|undefined {
  if (selector.kind !== 'product-route' && selector.kind !== 'group-route') return;
  for (const scope of ['AB','C'] as const) for (const slot of ['active','working'] as const) {
    if (selector.source === 'master:'+slot+':'+scope) return {scope,slot};
  }
}

function unavailable():never { throw new DraftConflict('REFERENCE_NO_LONGER_AVAILABLE',404); }

// Called on the SHA-checked aggregate BEFORE the records decoder hydrates it.
// Only the selected owners' approval evidence and the pinned legacy source can
// reach the decoder. All original IDs remain available for uniqueness checks.
export function catalogStageInputs(root:Root,{scope,slot}:Target):Inputs {
  const mixed=isLinesOnlyMaster(root),flow=root.workflowScopes?.[scope];
  if (mixed) {
    const owners=[scope,'LINES'];
    return {
      ...(slot==='working'?{working:flow?.working}:{}),
      page:{
        linesDraftLayout:root.linesDraftLayout,
        active:Object.fromEntries(owners.map(owner=>[owner,root.active[owner]])),
        workflowScopes:Object.fromEntries(owners.filter(owner=>root.workflowScopes&&Object.hasOwn(root.workflowScopes,owner))
          .map(owner=>[owner,{scope:root.workflowScopes![owner]?.scope,active:root.workflowScopes![owner]?.active}])),
        versions:root.versions.map(v=>owners.includes(String(v.scope))&&v.status==='approved'
          ? {id:v.id,scope:v.scope,status:v.status,snapshot:v.snapshot} : {id:v.id})
      }
    };
  }
  if (root.pageDraftLayout !== 'page-v1') return {direct:slot === 'active' ? root.active[scope] : flow?.working};
  const inputs:Inputs={};
  const pinned=root.legacyPageSources!==undefined;
  const pin=pinned ? root.legacyPageSources?.[scope] : flow?.active?.id;
  if (pinned || flow) {
    const matches=root.versions.filter(version=>version.id===pin);
    if (typeof pin!=='string' || !pin || matches.length!==1 || matches[0].scope!==scope ||
      matches[0].status!=='approved' || !matches[0].snapshot) unavailable();
    inputs.original=matches[0].snapshot as Row;
    if (flow) {
      if (flow.scope!=='master:'+scope || flow.active?.id!==pin || !flow.active.content) unavailable();
      inputs.flowActive=flow.active.content;
      if (slot==='working') {
        if (flow.baseId!==pin || !flow.working) unavailable();
        inputs.working=flow.working;
      }
    }
    if (pinned) {
      const prefix='page-baseline:'+scope+'.catalog:';
      const baselines=root.versions.filter(v=>v.scope===scope+'.catalog' && typeof v.id==='string' && v.id.startsWith(prefix));
      const baseline=baselines[0];
      if (baselines.length!==1 || typeof baseline.id!=='string' || !/^[a-f0-9]{64}$/.test(baseline.id.slice(prefix.length)) ||
        root.versions.filter(v=>v.id===baseline.id).length!==1 || !baseline.snapshot ||
        (baseline.status!=='approved' && baseline.status!=='superseded') ||
        !sameDraftValue(baseline.sourceVersions,[{scope,versionId:pin}])) unavailable();
      inputs.baseline={id:baseline.id,sourceVersions:baseline.sourceVersions,snapshot:baseline.snapshot as Row};
    }
  }
  if (slot==='working') return inputs;

  // Older adopted roots may have approvals but neither a cutover pin nor a
  // retained workflow. These rows can rule out a collision, never supply data.
  if (!pinned && !flow) inputs.unpinnedApprovals=root.versions
    .filter(v=>v.scope===scope && v.status==='approved').map(v=>({snapshot:v.snapshot as Row}));

  const owners=[scope+'.catalog','LINES'];
  inputs.page={
    active:Object.fromEntries(owners.map(owner=>[owner,root.active[owner]])),
    workflowScopes:Object.fromEntries(owners.filter(owner=>root.workflowScopes?.[owner]).map(owner=>
      [owner,{active:root.workflowScopes![owner].active}])),
    versions:root.versions.map(v=>typeof v.scope==='string' && owners.includes(v.scope) && v.status==='approved'
      ? {id:v.id,scope:v.scope,status:v.status,snapshot:v.snapshot} : {id:v.id})
  };
  return inputs;
}

export async function resolveCatalogStage(inputs:Inputs,target:Target,selector:Selector) {
  const product=selector.kind==='product-route', collection=product?'products':'categoryGroups';
  const originalKey=(row:Row)=>textId(row.id || (product?row.code:row.name));
  const rows=(snapshot:Row|undefined):Row[]=>Array.isArray(snapshot?.[collection]) ? snapshot[collection] : [];
  const usesStage=(row:Row)=>{
    const stages=product?row.stages:row.defaultStages;
    return Array.isArray(stages) && stages.includes(selector.stage);
  };
  const candidates=(snapshot:Row|undefined)=>rows(snapshot).filter(row=>originalKey(row)===selector.recordId && usesStage(row));
  const unique=(rows:Row[])=>{if(rows.length>1) unavailable();return rows[0] as Row|undefined;};
  if (inputs.flowActive && !sameDraftValue(inputs.flowActive,inputs.original)) unavailable();
  const original=unique(candidates(inputs.original));
  if (original && inputs.baseline) {
    const {id,snapshot,sourceVersions}=inputs.baseline;
    const stableId=masterCatalogRowId(collection,original);
    const baselineRow=unique(rows(snapshot).filter(row=>row.id===stableId));
    if (!baselineRow || !sameDraftValue(baselineRow,{...original,id:stableId})) unavailable();
    const hash=await masterDocumentDigest({sourceVersions,snapshot});
    if (id!=='page-baseline:'+target.scope+'.catalog:'+hash) unavailable();
  }
  let record:Row|undefined;
  if (inputs.page?.linesDraftLayout==='lines-v1') {
    const approved=approvedMasterPageCatalog(inputs.page,target.scope,'full');
    record=unique(candidates(target.slot==='working'?inputs.working:approved.content));
  } else if (inputs.direct) record=unique(candidates(inputs.direct));
  else if (target.slot==='working') {
    if (!inputs.working || !sameDraftValue(inputs.working,inputs.original)) return;
    record=original;
  } else if (inputs.page) {
    const current=approvedMasterPageCatalog(inputs.page,target.scope,'full').content;
    record=unique(candidates(current));
    if (original) {
      // Active links continue to show the current approved row. A pre-cutover
      // code/name can identify it only through that row's original stable ID.
      if (!original.id && !inputs.baseline) return;
      const id=masterCatalogRowId(collection,original);
      if (typeof id!=='string' || record && record.id!==id) return;
      record=unique(rows(current).filter(row=>row.id===id));
      if (record && !usesStage(record)) return;
    } else if (record) {
      const id=record.id;
      if (id) unique(rows(current).filter(row=>row.id===id));
      if (inputs.unpinnedApprovals?.some(({snapshot})=>candidates(snapshot).some(row=>!id || row.id!==id))) return;
    }
  }
  if (!record) return;
  const id=product?textId(record.code||record.id):selector.recordId;
  return {reference:{stage:selector.stage,source:selector.source,id,kind:selector.kind,
    module:target.scope.toLowerCase(),recordId:selector.recordId},record,context:{} as Row};
}
