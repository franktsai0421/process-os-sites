import {env} from 'cloudflare:workers';
import {can,identity,linesFirstUseSessionFence,readSharedStateRow} from './process-state';
import {currentLinesFirstUse} from './master-current-lines';
import {stageCodeHistory,stageIdentity} from './master-stage-code-history';
import {prepareLinesOwnerWrite,prepareCurrentLinesFirstUse} from './state-records';
import {checkNewStageReferences,inactiveMasterStages} from './master-stage-availability';
import {displacedStageCodes,stageReferences} from './master-stage-references';
import {approvedMasterPageSource,approvedMasterPageCatalog,isLinesOnlyMaster} from './master-approved-pages';
import {createMasterPageApprovedHistory} from './master-page-approved-history';
import { applyDraftCommand, cloneDraft, DraftConflict, sameDraftValue, stableDraftJSON,
  type DraftContext, type DraftPatch, type DraftPath, type SharedDraft } from './shared-draft';
import {normalizeMasterSnapshot} from './master-snapshot';
import { masterWorkflowAdapter } from './master-workflow';
import { assertMasterPageContent, assertMasterPageSave } from './master-page-boundary';
import { type WorkflowAdapter, type NumericVersion, type VersionedControl } from './versioned-shared-workflow';

type Snapshot = Record<string, unknown>;
type Page = 'AB' | 'C' | 'LINES';
type Version = NumericVersion<Snapshot> & {scope:string;legacyTopologyHistory?:unknown;linesHistoryMode?:string;sourceVersions?:unknown;sourceTopologyDigest?:string};
type Root = {pageDraftLayout?:string;linesDraftLayout?:string;active:Record<string,Snapshot>;versions:Version[];workflowScopes?:Record<string,SharedDraft<Snapshot>>;[key:string]:unknown};
type Control = VersionedControl<Snapshot> & {page:Page;references:Snapshot;rebuildFirstUse?:true};
type RebuildActor=Awaited<ReturnType<typeof identity>>;
const rebuildLayout='private-empty-v1';
const emptyLines=()=>({AB:{lines:[]},C:{lines:[]}});
const emptyCatalog=()=>({products:[],categoryGroups:[],lines:[]});
const owner = (page:Page) => page === 'LINES' ? 'LINES' : page + '.catalog';
const scopes = ['AB', 'C'] as const;
const array = (value:unknown):Record<string,unknown>[] => {
  if (!Array.isArray(value) || value.some(row => !row || typeof row !== 'object' || Array.isArray(row)))
    throw new DraftConflict('MASTER_PAGE_CONTENT_INVALID',422);
  return value;
};
function snapshot(root:Root,page:Page):Snapshot {
  return approvedMasterPageSource(root,page).content;
}
function uniqueSelectors(path:DraftPath) {
  for (const step of path) if (typeof step !== 'string' && (!step || typeof step !== 'object' ||
    Reflect.ownKeys(step).length !== 1 || typeof step.id !== 'string' || !step.id))
    throw new DraftConflict('MASTER_PAGE_SELECTOR_INVALID',422);
}
function admitPatch(page:Page,patch:DraftPatch) {
  const path=patch.path;uniqueSelectors(path);
  const prefix=page==='LINES'?1:0,collection=path[prefix];
  if(page==='LINES'&&((typeof path[0]!=='string'||!['AB','C'].includes(path[0]))||collection!=='lines'))throw new DraftConflict('MASTER_PAGE_OWNERSHIP_VIOLATION',422);
  if(page!=='LINES'&&(typeof collection!=='string'||!['products','categoryGroups'].includes(collection)))throw new DraftConflict('MASTER_PAGE_OWNERSHIP_VIOLATION',422);
  const nested=page==='LINES'&&path[prefix+2]==='stages',base=prefix+(nested?3:1);
  if(patch.op==='set'){
    const fields=page==='LINES'?(nested?['code','name','machine','assetNumber','operators','active']:['code','name']):collection==='products'?['code','name','nameVi','category','line','unit','specification','stages','routeMode']:['line','name','defaultStages'];
    if(page==='LINES' && path.at(-1)==='active' && typeof patch.value!=='boolean')throw new DraftConflict('STAGE_ACTIVE_INVALID',422);
    if(path.length!==base+2||typeof path[base]!=='object'||typeof path.at(-1)!=='string'||!fields.includes(path.at(-1) as string))throw new DraftConflict('UNSUPPORTED_CATALOG_PATCH',422);
  }else if(patch.op==='remove'){
    if(path.length!==base+1||typeof path.at(-1)!=='object')throw new DraftConflict('ENTITY_REMOVAL_REQUIRED',422);
  }else if(!['insert','order'].includes(patch.op)||path.length!==base)throw new DraftConflict('UNSUPPORTED_CATALOG_PATCH',422);
}
function reservedEntity(source:SharedDraft<Snapshot>,path:DraftPath,id:string) {
  const find=(content:unknown):boolean=>{
    let current=content;
    for(const step of path){if(typeof step==='string')current=current&&typeof current==='object'?(current as Snapshot)[step]:undefined;
      else current=Array.isArray(current)?current.find(row=>row?.id===step.id):undefined;}
    return Array.isArray(current)&&current.filter(row=>row?.id===id).length===1;
  };
  if(find(source.active.content))return true;
  if(path.at(-1)==='stages' && source.cases.some(review=>review.status==='approved' && find(review.before) && !find(review.content)))return false;
  return source.saves.some(save=>find(save.content));
}
function insertedSubtree(page:Page,path:DraftPath,value:{id:string;[key:string]:unknown}) {
  const nodes=[{path,value}];
  if(page==='LINES'&&path.length===2&&path[1]==='lines'&&Array.isArray(value.stages))for(const stage of value.stages)
    nodes.push({path:[...path,{id:value.id},'stages'],value:stage});
  return nodes;
}
function restorable(flow:SharedDraft<Snapshot>,path:DraftPath,value:{id:string}) {
  return typeof value?.id==='string'&&flow.tombstones.includes(stableDraftJSON([...path,{id:value.id}]))&&reservedEntity(flow,path,value.id);
}
function atomicSave(page:Page,flow:SharedDraft<Snapshot>, command:Parameters<typeof applyDraftCommand<Snapshot>>[1] & {input?:Record<string,unknown>}, context:DraftContext<Snapshot>) {
  if (flow.receipts[command.operationId]) return applyDraftCommand(flow,command,context);
  // Saving the current shared working body is independently grantable. Any
  // submitted batch still executes Apply and therefore requires fresh Edit.
  if (!context.allowed('view') || !context.allowed('save') || Array.isArray(command.input!.batches) && command.input!.batches.length > 0 && !context.allowed('edit')) throw new DraftConflict('FORBIDDEN',403);
  if(!Number.isSafeInteger(command.expectedRevision)||command.expectedRevision!==flow.revision)throw new DraftConflict('DRAFT_REVISION_CHANGED_RECONFIRM',409);
  const batches=command.input!.batches as {patches:DraftPatch[];guards:{path:DraftPath;value:unknown}[]}[];
  let staged=flow;
  const intents=new Map<string,{before:unknown;after:unknown}>();
  for (const batch of batches) {
    for (const patch of batch.patches) {
      admitPatch(page,patch);
      if(patch.op==='insert'){
        for(const node of insertedSubtree(page,patch.path,patch.value)){
          const key=stableDraftJSON([...node.path,{id:node.value?.id}]);
          if(staged.tombstones.includes(key)){
            if(typeof node.value?.id!=='string'||!reservedEntity(flow,node.path,node.value.id))throw new DraftConflict('ENTITY_ID_RESERVED',409);
            staged={...staged,tombstones:staged.tombstones.filter(marker=>marker!==key)};
          }
        }
      }
      const exact=batch.guards.find(row => row && Array.isArray(row.path) && sameDraftValue(row.path,patch.path));
      const last=patch.path.at(-1),guard=exact || (patch.op==='set'&&typeof last==='string' ? batch.guards.find(row=>row&&sameDraftValue(row.path,patch.path.slice(0,-1))&&row.value&&typeof row.value==='object'&&!Object.hasOwn(row.value,last)):undefined);
      if (patch.op !== 'insert' && !guard) throw new DraftConflict('DEPENDENCY_GUARD_REQUIRED',422);
      if (patch.op === 'set') {
        const key=stableDraftJSON(patch.path),prior=intents.get(key);
        intents.set(key,{before:prior ? prior.before : exact?.value,after:patch.value});
      }
    }
    for (const guard of batch.guards) {
      if(!guard||!Array.isArray(guard.path)||!Object.hasOwn(guard,'value'))throw new DraftConflict('INVALID_LOCAL_SAVE',422);
      uniqueSelectors(guard.path);
      if(page==='LINES'?(typeof guard.path[0]!=='string'||!['AB','C'].includes(guard.path[0]))||guard.path[1]!=='lines':(typeof guard.path[0]!=='string'||!['products','categoryGroups'].includes(guard.path[0])))throw new DraftConflict('MASTER_PAGE_OWNERSHIP_VIOLATION',422);
    }
    if(page!=='LINES'&&batch.patches.some(patch=>patch.path[0]==='categoryGroups'&&(patch.op==='insert'||patch.path.at(-1)==='defaultStages'))&&!batch.guards.some(guard=>sameDraftValue(guard.path,['products'])))throw new DraftConflict('DEPENDENCY_GUARD_REQUIRED',422);
    staged=applyDraftCommand(staged,{...command,action:'apply',patches:batch.patches,guards:batch.guards},context).state;
    staged={...staged,revision:flow.revision,receipts:flow.receipts,sequences:flow.sequences};
  }
  const contributors={...staged.contributors};
  for (const [key,intent] of intents) if (sameDraftValue(intent.before,intent.after)) {
    if (Object.hasOwn(flow.contributors,key)) contributors[key]=flow.contributors[key]; else delete contributors[key];
  }
  const result=applyDraftCommand({...staged,contributors},command,context);
  result.receipt.unchanged=sameDraftValue(flow.working,result.state.working) && result.receipt.unchanged;
  if (!result.receipt.unchanged && result.state.revision === flow.revision) result.state.revision++;
  result.receipt.revision=result.state.revision;
  result.state.receipts[command.operationId].result=cloneDraft(result.receipt);
  return result;
}

// Existing page owners retain their stored layout. Only the permitted native
// LINES Begin can persist the request-local baseline derived from current approvals.
export function masterPageWorkflowAdapter(page:Page,allowFirstUse=false,rebuildOwner?:(actor:RebuildActor)=>Promise<boolean>):WorkflowAdapter<Snapshot,Control> {
  let root:Root,firstUse=false,firstOperation:string|undefined;
  let rebuildRead=false,rebuildDraft=false,rebuildFence:Awaited<ReturnType<typeof linesFirstUseSessionFence>>=null;
  const scope=owner(page);
  let histories:ReturnType<typeof stageCodeHistory>|undefined;
  function originalIdentityExists(id:string){
    return root.versions.some(version=>version.id===id)||Object.values(root.workflowScopes||{}).some(flow=>
      flow.generation===id||Object.hasOwn(flow.receipts,id)||flow.saves.some(save=>save.id===id)||flow.cases.some(review=>review.id===id)||
      Object.values(flow.receipts).some(({result})=>[result.operationId,result.savedId,result.caseId,result.generation].includes(id)));
  }
  function serializeModel(control:Control) {
    if(rebuildDraft){
      if(control.activeVersionId!==null||control.workflow?.active.id!==null||control.versions.some(version=>version.status!=='draft'))
        throw new DraftConflict('REBUILD_LINES_APPROVAL_NOT_CONFIGURED',409);
      root.versions=[...root.versions.filter(version=>version.scope!==scope),...control.versions.map(version=>({...version,scope}))];
      root.workflowScopes={...root.workflowScopes,LINES:control.workflow!};
      return root;
    }
    if(firstUse){
      const flow=control.workflow;
      if(!firstOperation||!flow||!Object.hasOwn(flow.receipts,firstOperation))throw new DraftConflict('LINES_FIRST_USE_BEGIN_REQUIRED',409);
      const draftId='shared-'+flow.generation;
      if(flow.generation===firstOperation||originalIdentityExists(flow.generation)||originalIdentityExists(draftId))
        throw new DraftConflict('MASTER_PAGE_OWNER_MISMATCH',409);
    }
    const privateHistory=new Map<string,Partial<Version>>();
    if(isLinesOnlyMaster(root))for(const version of root.versions.filter(v=>v.scope===scope)){
      if(version.linesHistoryMode==='current-only')privateHistory.set(version.id,{
        linesHistoryMode:version.linesHistoryMode,sourceVersions:version.sourceVersions,sourceTopologyDigest:version.sourceTopologyDigest
      });
      else if(Object.hasOwn(version,'legacyTopologyHistory'))privateHistory.set(version.id,{legacyTopologyHistory:version.legacyTopologyHistory});
    }
    root.versions=[...root.versions.filter(version => version.scope !== scope),...control.versions.map(version => ({
      ...version,scope,...privateHistory.get(version.id)
    }))];
    root.workflowScopes={...root.workflowScopes,[scope]:control.workflow!};
    const active=control.versions.find(version => version.id === control.activeVersionId);
    if (!active || active.status !== 'approved') throw new DraftConflict('MASTER_PAGE_BASELINE_REQUIRED',409);
    root.active[scope]=active.snapshot;
    // Under the separate LINES layout AB/C retain their native approved
    // documents and writers. Do not manufacture compatibility mirrors.
    if(isLinesOnlyMaster(root))return root;
    // Reference consumers see only the independently approved page projections.
    // Never compose from either page's working/saved/pending body.
    const topology=snapshot(root,'LINES');
    for (const part of scopes) root.active[part]={...root.active[part],...snapshot(root,part),lines:(topology[part] as Snapshot).lines};
    return root;
  }
  return {
    key:'masterDataControl',scope:'master:'+scope,preparedModel:true,permissionOnlyRead:true,approvedHistory:createMasterPageApprovedHistory(page,()=>root),
    async access(request,state,permissions,check=(key:string)=>can(request,state,key)){
      const permissionModule=page==='LINES'?'lines':page.toLowerCase(),exchange=permissions.view&&await check(permissionModule+'.exchange');
      rebuildRead=false;rebuildFence=null;
      if(rebuildOwner&&permissions.view){
        const actor=await identity(request,state);
        if(actor&&await rebuildOwner(actor)){
          rebuildRead=true;
          if(request.method==='POST'&&permissions.edit&&request.headers.get('Origin')===new URL(request.url).origin&&request.headers.get('Sec-Fetch-Site')==='same-origin')
            rebuildFence=await linesFirstUseSessionFence(request,actor.id);
        }
      }
      const returns={...permissions,import:exchange&&await check('master.import'),export:exchange&&await check('master.export')};
      // A draft on this deliberately empty private site is not publishable.
      if(rebuildRead)return {...returns,submit:false,approve:false,withdraw:false,return:false};
      return returns;
    },
    ...(rebuildOwner?{commitFence:()=>rebuildDraft?rebuildFence||{predicate:'0=1',params:[]}:undefined}:{}),
    ...(page==='LINES'&&allowFirstUse?{async prepareFirstUse(){
      const row=await readSharedStateRow();
      if(!row)throw new DraftConflict('MASTER_PAGE_CUTOVER_REQUIRED',409);
      return prepareCurrentLinesFirstUse(env.STATE_ARCHIVE,row);
    }}:{}),
    async prepareWrite(command){
      if(page!=='LINES'||command&&!['save','submit','approve','withdraw','return'].includes(command.action))return null;
      const row=await readSharedStateRow();
      if(!row)return null;
      return prepareLinesOwnerWrite(env.STATE_ARCHIVE,row,model=>{
        if(!command||command.action==='withdraw'||command.action==='return')return false;
        const current=model as Root,flow=current.workflowScopes?.LINES;
        const approved=current.active?.LINES;
        if(command.action==='save'){
          if(!approved||!flow||scopes.some(part=>displacedStageCodes(approved[part],flow.working[part]).length))return true;
          const edits=command.input?.batches;
          // Consult the same batches that atomicSave applies. Unknown inputs
          // use the full reference reader before ordinary validation rejects them.
          return !Array.isArray(edits)||edits.some(batch=>!Array.isArray(batch?.patches)||batch.patches.some((patch:DraftPatch)=>
            !patch||!Array.isArray(patch.path)||patch.op==='remove'||patch.op==='set'&&patch.path.at(-1)==='code'));
        }
        const review=command.action==='approve'&&Array.isArray(flow?.cases)?flow.cases.find(item=>item?.id===command.caseId):undefined;
        const target=command.action==='submit'?flow?.saved?.content:review?.content;
        // Selection alone confers no approval. The signed phase below will
        // validate this exact active slot against its version and workflow.
        if(!target||!approved)return true;
        return scopes.some(part=>displacedStageCodes(approved[part],target[part]).length>0);
      });
    },
    needsReferenceHistory:()=>true,needsFullHistory:()=>true,
    empty:()=>page === 'LINES' ? emptyLines() : {products:[],categoryGroups:[]},
    photoIds:()=>[],photoPrefix:'master/photos/',
    parse(raw,prepared,loadFirstUse=false) {
      if (!['AB','C','LINES'].includes(page)) throw new DraftConflict('SCOPE_INVALID',422);
      root=(prepared || (raw ? JSON.parse(raw) : {})) as Root;
      firstUse=loadFirstUse;firstOperation=undefined;rebuildDraft=false;
      if(page==='LINES'&&rebuildRead&&(raw===undefined||root?.rebuildFirstUse===rebuildLayout)){
        if(raw===undefined)root={rebuildFirstUse:rebuildLayout,active:{AB:emptyCatalog(),C:emptyCatalog(),PROCESS:{},LINES:emptyLines()},versions:[]};
        if(root.pageDraftLayout!==undefined||root.linesDraftLayout!==undefined||!root.active?.AB||!root.active.C||!root.active.PROCESS||!Array.isArray(root.versions))
          throw new DraftConflict('MASTER_EXISTING_DATA_INVALID',422);
        if(!Object.hasOwn(root.active,'LINES')&&!root.versions.some(version=>version.scope==='LINES')&&!root.workflowScopes?.LINES)
          root={...root,active:{...root.active,LINES:emptyLines()}};
        const versions=root.versions.filter(version=>version.scope===scope),flow=root.workflowScopes?.LINES;
        if(!sameDraftValue(root.active.LINES,emptyLines())||versions.length!==(flow?1:0)||
           flow&&(flow.scope!=='master:LINES'||flow.active.id!==null||flow.baseId!==null||!sameDraftValue(flow.active.content,root.active.LINES)||
             flow.pendingId!==null||flow.cases.length||versions[0]?.id!=='shared-'+flow.generation||versions[0]?.status!=='draft'||
             versions[0].revision!==flow.revision||!sameDraftValue(versions[0].snapshot,flow.working)))
          throw new DraftConflict('MASTER_PAGE_OWNER_MISMATCH',409);
        if(flow)assertMasterPageContent(page,flow.working);
        rebuildDraft=true;
        return {page,activeVersionId:null,versions,workflow:flow,references:{},rebuildFirstUse:true};
      }
      if(firstUse){
        if(!allowFirstUse||page!=='LINES')throw new DraftConflict('MASTER_PAGE_CUTOVER_REQUIRED',409);
        root=currentLinesFirstUse(root) as Root;
      }
      const linesOnly=isLinesOnlyMaster(root);
      if (root.pageDraftLayout !== 'page-v1' && !(linesOnly&&page==='LINES')) throw new DraftConflict('MASTER_PAGE_CUTOVER_REQUIRED',409);
      if (!root.active || !Array.isArray(root.versions)) throw new DraftConflict('MASTER_EXISTING_DATA_INVALID',422);
      if(linesOnly){
        for(const part of scopes)approvedMasterPageCatalog(root,part,'full');
      }else for (const target of ['AB','C','LINES'] as const) snapshot(root,target);
      if(!linesOnly&&(['AB','C'].some(scope=>root.workflowScopes?.[scope]?.pendingId||root.workflowScopes?.[scope]?.cases.some(review=>review.status==='pending'))||root.versions.some(version=>['AB','C'].includes(version.scope)&&['pending','pending-test'].includes(version.status))))
        throw new DraftConflict('MASTER_LEGACY_PENDING_REQUIRES_RESOLUTION',409);
      const versions=root.versions.filter(version => version.scope === scope),flow=root.workflowScopes?.[scope];
      const active=versions.filter(version => version.status === 'approved' && sameDraftValue(version.snapshot,snapshot(root,page)));
      const selected=flow ? active.find(version => version.id === flow.active.id) : active.length === 1 ? active[0] : undefined;
      if (!selected || root.versions.filter(version=>version.id===selected.id).length!==1 || new Set(versions.map(version => version.id)).size !== versions.length || flow && (flow.scope !== 'master:'+scope || !sameDraftValue(flow.active.content,selected.snapshot)))
        throw new DraftConflict('MASTER_PAGE_BASELINE_REQUIRED',409);
      if (flow) for (const content of [flow.active.content,flow.working,...(flow.saved ? [flow.saved.content] : [])]) assertMasterPageContent(page,content);
      const open=versions.filter(version=>['draft','pending','pending-test'].includes(version.status));
      if(open.length>1||flow&&(flow.pendingId?(open[0]?.id!==flow.pendingId||open[0].status!=='pending'||!sameDraftValue(open[0].snapshot,flow.working)):open.length>0&&(open[0].status!=='draft'||open[0].revision!==flow.revision||!sameDraftValue(open[0].snapshot,flow.working))))throw new DraftConflict('MASTER_PAGE_OWNER_MISMATCH',409);
      // The cutoff index is server-owned. It does not belong in version DTOs.
      const visibleVersions=linesOnly?versions.map(version=>{
        if(!Object.hasOwn(version,'legacyTopologyHistory')&&version.linesHistoryMode!=='current-only')return version;
        const visible={...version};delete visible.legacyTopologyHistory;
        if(version.linesHistoryMode==='current-only'){delete visible.linesHistoryMode;delete visible.sourceVersions;delete visible.sourceTopologyDigest;}
        return visible;
      }):versions;
      return {page,activeVersionId:selected.id,versions:visibleVersions,workflow:flow,
        references:page === 'LINES' ? {} : {lines:cloneDraft((snapshot(root,'LINES')[page] as Snapshot).lines)}};
    },
    serialize:control=>JSON.stringify(serializeModel(control)),serializeModel,
    projectValues:():Record<string,string>=>({}),
    beforeBegin(_control,_state,begin){
      if(rebuildDraft&&!rebuildFence)throw new DraftConflict('FORBIDDEN',403);
      if(rebuildDraft&&!begin)throw new DraftConflict('REBUILD_MASTER_DURABLE_BEGIN_REQUIRED',409);
      if(!firstUse)return;
      if(!begin)throw new DraftConflict('LINES_FIRST_USE_BEGIN_REQUIRED',409);
      if(originalIdentityExists(begin.operationId))throw new DraftConflict('OPERATION_ID_REUSED',409);
      firstOperation=begin.operationId;
    },
    beforeCommand(control,command) {
      if(rebuildDraft&&!rebuildFence)throw new DraftConflict('FORBIDDEN',403);
      if(rebuildDraft&&command.action!=='save')throw new DraftConflict('REBUILD_LINES_APPROVAL_NOT_CONFIGURED',409);
      if(firstUse)throw new DraftConflict('LINES_FIRST_USE_BEGIN_REQUIRED',409);
      if (control.workflow && control.workflow.scope !== 'master:'+scope) throw new DraftConflict('MASTER_PAGE_OWNER_MISMATCH',409);
      if (command.action === 'save') assertMasterPageSave(page,command);
      else if (command.action === 'apply' || command.action === 'restore' || command.moduleAction || command.input || command.patches?.length)
        throw new DraftConflict('MASTER_PAGE_EXPLICIT_SAVE_REQUIRED',422);
    },
    requiresCreate:(control,command)=>!!command.patches?.some(patch=>patch.op==='insert'&&(!control.workflow||
      insertedSubtree(page,patch.path,patch.value).some(node=>!restorable(control.workflow!,node.path,node.value)))),
    requiresDelete:(_control,command)=>!!command.patches?.some(patch=>patch.op==='remove'||patch.op==='set'&&['stages','defaultStages'].some(field=>field===patch.path.at(-1))&&
      Array.isArray(command.input?.batches)&&(command.input.batches as {guards:{path:DraftPath;value:unknown}[]}[]).some(batch=>batch.guards.some(guard=>sameDraftValue(guard.path,patch.path)&&Array.isArray(guard.value)&&guard.value.some(value=>!Array.isArray(patch.value)||!patch.value.includes(value))))),
    context(control,state,base) {
      if(firstUse){
        // Opening the fresh owner needs a UUID only. Its first request must
        // never run edit validators over historical bodies or apply a command.
        const unavailable=():never=>{throw new DraftConflict('LINES_FIRST_USE_BEGIN_REQUIRED',409);};
        return {...base,activeId:control.activeVersionId,semantic:unavailable,structure:unavailable,validate:unavailable};
      }
      const topology=rebuildDraft?root.active.LINES:snapshot(root,'LINES'),linesOnly=isLinesOnlyMaster(root);
      const catalogForValidation=(part:'AB'|'C')=>linesOnly
        ? normalizeMasterSnapshot(approvedMasterPageCatalog(root,part,'full').content,part)
        : rebuildDraft?normalizeMasterSnapshot(root.active[part],part):snapshot(root,part);
      const companions={AB:catalogForValidation('AB'),C:catalogForValidation('C')};
      const inactive=page==='LINES'?new Set<string>():inactiveMasterStages((topology[page] as Snapshot).lines);
      // Reuse established catalog/source/reference checks with approved
      // companion content. Validation copies never enter persistence or receipts.
      const validators=scopes.map(part => {
        const legacy=masterWorkflowAdapter(part,{independentTopology:true}),validation=cloneDraft(root);
        delete validation.pageDraftLayout;delete validation.linesDraftLayout;delete validation.rebuildFirstUse;
        for(const target of scopes)validation.active[target]={...companions[target],lines:(topology[target] as Snapshot).lines};
        validation.versions=validation.versions.filter(version=>!['AB','C'].includes(version.scope)||!['draft','pending','pending-test'].includes(version.status));
        // Structural validators ignore only this exact fixed case's own link;
        // the actual approval separately rechecks its pinned PROCESS source.
        // Other page/case links remain locks. Nothing is removed from real root.
        const own=control.workflow?.pendingId;
        if(own&&validation.workflowScopes?.[scope])for(const review of validation.workflowScopes[scope].cases)
          if(review.id===own)delete (review as typeof review&{linkedProcess?:unknown}).linkedProcess;
        const active={...companions[part],lines:(topology[part] as Snapshot).lines};
        validation.active[part]=active;
        const version:Version={id:'validation:'+scope+':'+part,scope:part,number:0,status:'approved',snapshot:active,revision:0,
          creatorId:'',creatorName:'',createdAt:'',updatedAt:'',history:[]};
        validation.versions=[...validation.versions.filter(row=>row.scope !== part),version];
        // Legacy workflows are retained for receipts/history in the real root;
        // cutover must have resolved their reviews, not made their drafts current.
        if (validation.workflowScopes) {
          delete validation.workflowScopes.AB;delete validation.workflowScopes.C;
          const other=part==='AB'?'C':'AB';
          if(root.workflowScopes?.[other+'.catalog'])validation.workflowScopes[other]=root.workflowScopes[other+'.catalog'];
        }
        const parsed=legacy.parse(JSON.stringify(validation),validation);
        const ctx=legacy.context(parsed,{...state,values:{...state.values,masterDataControl:JSON.stringify(validation)}},base);
        return {part,ctx,combine:(content:Snapshot)=>page === 'LINES'
          ? {...companions[part],lines:(content[part] as Snapshot).lines}
          : {...content,lines:(topology[part] as Snapshot).lines}};
      });
      const checkBindings=(before:Snapshot,after:Snapshot)=>{
        if(page!=='LINES'){checkNewStageReferences(page,before,after,inactive);return;}
        const removed=scopes.flatMap(part=>displacedStageCodes(before[part],after[part]));
        if(removed.length){
          const impact=stageReferences(state.values,removed,undefined,root);
          if(impact.total)throw new DraftConflict('STAGE_IN_USE',409,impact);
        }
      };
      histories=page==='LINES'?stageCodeHistory(root,control,state.recordStorage):undefined;
      const validateStructure=(after:Snapshot,before:Snapshot) => {
        assertMasterPageContent(page,after); assertMasterPageContent(page,before);
        checkBindings(before,after);
        if (page === 'LINES') {
          const codes=new Set<string>(),stageCodes=new Set<string>();
          const changedCodes=new Set<string>(),normalized=new Set<string>(),duplicates=new Set<string>();
          for (const part of scopes) for (const line of array((after[part] as Snapshot).lines)) {
            const prior=array((before[part] as Snapshot).lines).find(row=>row.id === line.id);
            if (typeof line.code !== 'string' || codes.has(line.code) || (!prior || prior.code !== line.code) && !/^[A-Za-z0-9_-]+$/.test(line.code)) throw new DraftConflict('LINE_CODE_INVALID',422);
            if (typeof line.name !== 'string' || (!prior || prior.name !== line.name) && !line.name.trim()) throw new DraftConflict('NAME_REQUIRED',422);
            codes.add(line.code);
            for (const stage of array(line.stages)) {
              if(Object.hasOwn(stage,'active') && typeof stage.active!=='boolean')throw new DraftConflict('STAGE_ACTIVE_INVALID',422);
              const old=prior && array(prior.stages).find(row=>row.id === stage.id);
              if (typeof stage.code !== 'string' || stageCodes.has(stage.code) || (!old || old.code !== stage.code) && !/^[A-Za-z0-9_-]+$/.test(stage.code)) throw new DraftConflict('STAGE_CODE_INVALID',422);
              if (typeof stage.name !== 'string' || (!old || old.name !== stage.name) && !stage.name.trim()) throw new DraftConflict('NAME_REQUIRED',422);
              const key=stage.code.trim().toUpperCase();
              if(!old||old.code!==stage.code){
                const owners=histories!.codes().get(key);
                if(owners && (owners.size!==1 || !owners.has(stageIdentity(part,line,stage))))throw new DraftConflict('STAGE_CODE_RESERVED',409);
                changedCodes.add(key);
              }
              if(normalized.has(key))duplicates.add(key);
              normalized.add(key);stageCodes.add(stage.code);
            }
          }
          if([...changedCodes].some(key=>duplicates.has(key)))throw new DraftConflict('STAGE_CODE_INVALID',422);
        }
        for (const {part,ctx,combine} of validators) if (page === 'LINES' || part === page) ctx.structure(combine(after),combine(before));
      };
      return {...base,activeId:control.activeVersionId,commandFingerprint:undefined,
        allowed:permission=>permission === 'save' ? base.allowed('save') || base.allowed('edit') : base.allowed(permission),
        semantic:content=>page === 'LINES' ? content : validators.find(row=>row.part === page)!.ctx.semantic({...content,lines:[]}),
        structure:validateStructure,
        checkSave:proposed=>checkBindings(control.workflow!.active.content,proposed),
        ...(page!=='LINES'?{checkApproval:checkBindings}:{}),
        validate(content) {
          validateStructure(content,rebuildDraft?topology:snapshot(root,page));
          const issues=page === 'LINES' ? [] : validators.find(row=>row.part === page)!.ctx.validate(validators.find(row=>row.part === page)!.combine(content));
          return issues;
        }};
    },
    apply(control,command,context) {
      if (command.action === 'save') assertMasterPageSave(page,command);
      const flow=control.workflow!,already=flow.receipts[command.operationId];
      const assertIDs=(rows:{id:string}[])=>{if(rows.some(row=>typeof row?.id!=='string'||!row.id)||new Set(rows.map(row=>row.id)).size!==rows.length)throw new DraftConflict('MASTER_PAGE_OWNER_MISMATCH',409);};
      assertIDs(flow.saves);assertIDs(flow.cases);
      if(flow.saved&&!flow.saves.some(save=>sameDraftValue(save,flow.saved)))throw new DraftConflict('MASTER_PAGE_CASE_SAVE_MISMATCH',409);
      for(const content of [flow.active.content,flow.working,...flow.saves.map(save=>save.content),...flow.cases.flatMap(review=>[review.before,review.content])])assertMasterPageContent(page,content);
      for(const review of flow.cases){const saved=flow.saves.find(save=>save.id===review.savedId);if(!saved||!sameDraftValue(saved.content,review.content))throw new DraftConflict('MASTER_PAGE_CASE_SAVE_MISMATCH',409);}
      const pending=flow.cases.filter(review=>review.status==='pending');
      if(flow.pendingId?(pending.length!==1||pending[0].id!==flow.pendingId||pending[0].savedId!==flow.saved?.id||!sameDraftValue(pending[0].content,flow.working)):pending.length>0)throw new DraftConflict('MASTER_PAGE_CASE_SAVE_MISMATCH',409);
      // Existing cross-page linked cases require explicit withdrawal/review return.
      // Never silently approve their old PROCESS snapshot under the new policy.
      if (!already && command.action === 'approve' && flow.cases.some(review=>review.id===command.caseId&&Object.hasOwn(review,'linkedProcess')))
        throw new DraftConflict('MASTER_LEGACY_LINK_REQUIRES_WITHDRAWAL',409);
      if (!already && command.action === 'save') context.structure(flow.working,flow.working);
      const execute=()=>command.action === 'save' ? atomicSave(page,flow,command,{...context,commandFingerprint:context.commandFingerprint||stableDraftJSON(command)}) : applyDraftCommand(flow,command,context);
      // The pure draft kernel can request verified, deferred original approvals
      // only after normal permissions, CAS/field guards and a real code change.
      // Retry the same in-memory operation before any serialization or writes.
      try{return execute();}
      catch(error){
        if(histories && error===histories.needsBodies)return histories.prepare().then(execute);
        throw error;
      }
    },
  };
}
