import {processV10StageAction,processV10PhotoAction,rebuildProcessV10Stage,rebuildProcessV10PhotoBatch,rebuildProcessPhotoKey} from './master-rebuild-process';
import {rebuildABManifest} from './master-rebuild-ab';
import {env} from 'cloudflare:workers';
import {identity,linesFirstUseSessionFence,readSharedStateRow} from './process-state';
import {isImmutableRecordBody,prepareCatalogReview,prepareProcessMasterWrite,preparePrivateProcessDraftWrite} from './state-records';
import {normalizeMasterSnapshot} from './master-snapshot';
export {normalizeMasterSnapshot} from './master-snapshot';
import {approvedMasterPageCatalog,approvedMasterProcessSource,isLinesOnlyMaster,hasIndependentMasterLines} from './master-approved-pages';
import {checkNewStageReferences,inactiveMasterStages} from './master-stage-availability';
import {removedProcessMasterTargets,processMasterReferences} from './process-master-references';
import {applyDraftCommand,DraftConflict,cloneDraft,stableDraftJSON,sameDraftValue,type SharedDraft,type DraftContext,type DraftIssue,type DraftPatch,type DraftPath} from './shared-draft';
import {type WorkflowAdapter,type NumericVersion} from './versioned-shared-workflow';
import {removedMasterStages,stageReferences,removesLineWithStages} from './master-stage-references';
import {removedCatalogReferences,visibleCatalogReferences} from './master-product-references';
import {effectiveAccess,type AccessUser} from './user-access';
import {assertStageTemplateAvailable} from './master-process-lock';
import {stageProcessLink,assertProcessLinkAvailable,checkPinnedStageProcessLink,activateStageProcessLink,type StageProcessLink} from './master-stage-link';
type Entity=Record<string,unknown>&{id:string};
type Snapshot=Record<string,unknown>;
type Version=NumericVersion<Snapshot>&{scope:string;parentVersionId?:string|null};
const processPhotoFenceAction='rebuild-process-v10-seal-uncommitted';
type ProcessPhotoFence={actorId:string;generation:string;receiptId:string;beforeRevision:number};
type ProcessPhotoWorkflow=SharedDraft<Snapshot>&{rebuildPhotoFences?:Record<string,ProcessPhotoFence>};
type Library={activeVersionId:string|null;versions:Version[];workflow?:SharedDraft<Snapshot>;references?:{lines:unknown};rebuildFirstUse?:true};
type Root={pageDraftLayout?:string;linesDraftLayout?:string;rebuildFirstUse?:string;active:Record<string,Snapshot>;versions:Version[];workflowScopes?:Record<string,SharedDraft<Snapshot>>};
type WorkflowAccess = NonNullable<WorkflowAdapter<Snapshot,Library>['access']>;
type RebuildActor = Awaited<ReturnType<typeof identity>>;
const firstUseLayout='private-empty-v1';
const blankMaster=(scope:string):Snapshot=>scope==='PROCESS'?{}:{products:[],lines:[],categoryGroups:[]};
const rows=(v:unknown):Entity[]=>{if(!Array.isArray(v))throw new DraftConflict('CATALOG_ARRAY_REQUIRED',422);return v;};
const str=(v:unknown)=>typeof v==='string'?v:'';
function keepsCatalogTargets(previous:Snapshot,content:Snapshot){
 const codes=new Set(rows(content.products||[]).map(product=>product.code));
 const groups=rows(content.categoryGroups||[]);
 return rows(previous.products||[]).every(product=>codes.has(product.code))&&
   rows(previous.categoryGroups||[]).every(group=>groups.some(next=>next.line===group.line&&next.name===group.name));
}
const presets=['entry','manual','manual-inspection','machine-assembly','exit'];
export function masterWorkflowAdapter(scope:string,options:{legacyArchive?:boolean;independentTopology?:boolean;rebuildOwner?:(actor:RebuildActor)=>Promise<boolean>}={}):WorkflowAdapter<Snapshot,Library>{
 let root:Root,legacy=new Map<string,Version>(),values:Record<string,string>,linkedActivated=false,checkEnteredFields=false;
 let mayReadFirst=false,mayBeginFirst=false,firstSession:Awaited<ReturnType<typeof linesFirstUseSessionFence>>=null;
 const access:WorkflowAccess=async(request,state,p)=>{
  mayReadFirst=false;mayBeginFirst=false;firstSession=null;
  if(!p.view||!options.rebuildOwner)return p;
  const actor=await identity(request,state);
  if(!actor||!await options.rebuildOwner(actor))return p;
  mayReadFirst=true;
  if(request.method==='POST'&&p.edit&&request.headers.get('Origin')===new URL(request.url).origin&&request.headers.get('Sec-Fetch-Site')==='same-origin'){
   firstSession=await linesFirstUseSessionFence(request,actor.id);mayBeginFirst=!!firstSession;
  }
  return {...p,submit:false,approve:false,withdraw:false,return:false,restore:false};
 };
 function serializeModel(control:Library){if(options.legacyArchive)throw new DraftConflict('MASTER_LEGACY_ARCHIVE_READ_ONLY',409);const cases=new Set(control.workflow?.cases.map(c=>c.id)||[]);
   root.versions=[...root.versions.filter(v=>v.scope!==scope),...control.versions.map(v=>({...v,scope,parentVersionId:v.baseVersionId??v.parentVersionId,
    snapshot:!v.id.startsWith('shared-')&&!cases.has(v.id)&&legacy.has(v.id)?legacy.get(v.id)!.snapshot:v.snapshot}))];
   if(control.activeVersionId)root.active[scope]=root.versions.find(v=>v.id===control.activeVersionId)!.snapshot;
   root.workflowScopes={...root.workflowScopes,[scope]:control.workflow!};return root;
  }
 return{key:'masterDataControl',scope:'master:'+scope,empty:()=>blankMaster(scope),photoIds:()=>[],photoPrefix:'master/photos/',
   ...(options.rebuildOwner?{access,commitFence:()=>root?.rebuildFirstUse===firstUseLayout?firstSession||{predicate:'0=1',params:[]}:undefined}:{}),
   preparedModel:true,permissionOnlyRead:true,
  receiptOnlyWrite:command=>scope==='PROCESS'&&!!options.rebuildOwner&&command?.action==='save'&&command.moduleAction===processPhotoFenceAction,
  async prepareWrite(command){
   if(scope==='PROCESS'&&options.rebuildOwner&&command?.action==='save'&&
      [processV10StageAction,processV10PhotoAction,processPhotoFenceAction].includes(command.moduleAction||'')&&
      !command.patches?.length&&!command.guards?.length){
    const row=await readSharedStateRow();
    return row&&await preparePrivateProcessDraftWrite(env.STATE_ARCHIVE,row,command.moduleAction===processPhotoFenceAction);
   }
   // Returning a fixed case to its saved draft does not activate a catalog
   // or a linked PROCESS version. The ordinary adapter still owns the command,
   // permissions, receipt, full master projection and revision-checked commit.
   if((scope==='AB'||scope==='C')&&command?.caseId&&
      (command.action==='withdraw'||command.action==='return')&&!command.moduleAction){
    const row=await readSharedStateRow();
    return row&&await prepareCatalogReview(env.STATE_ARCHIVE,row,command.caseId);
   }
   if((scope==='AB'||scope==='C')&&command&&(command.action==='submit'||command.action==='approve')){
    const row=await readSharedStateRow();
    const prepared=row&&await prepareCatalogReview(env.STATE_ARCHIVE,row);
    const master=prepared?.state.recordStorage.models.get('masterDataControl') as Root|undefined;
    const flow=master?.workflowScopes?.[scope],active=master?.active?.[scope];
    const review=command.action==='approve'?flow?.cases.find(c=>c.id===command.caseId):undefined;
    const target=command.action==='submit'?flow?.saved?.content:review?.content;
    // Decide from the exact CAS row on every attempt. Linked/changed topology
    // and any removed product or category retain the full reference reader.
    if(!prepared||!active||!target||review&&'linkedProcess' in review||
       [active,target].some(catalog=>['products','categoryGroups'].some(key=>{
         const list=catalog[key];return !Array.isArray(list)||list.some(row=>!row||typeof row!=='object');
       }))||
       !keepsCatalogTargets(active,target)||removedMasterStages(active,target).length||removedMasterStages(target,active).length)return null;
    return prepared;
   }
   if(scope!=='PROCESS'||!command||options.rebuildOwner)return null;
   // Inserting, reordering and editing descriptive fields preserve target IDs.
   // For review transitions prove that property from the server-owned case.
   const equipmentSave=command.action==='save'&&command.moduleAction==='save-local-v1'&&
    Array.isArray(command.patches)&&command.patches.length>0&&command.patches.every(p=>{
     if(!Array.isArray(p?.path)||p.path[2]!=='equipment')return false;
     return p.path.length===3&&(p.op==='insert'||p.op==='order')||
      p.op==='set'&&p.path.length===5&&['name','nameVi','number','note','purpose','purposeVi','machineType'].includes(String(p.path[4]));
    });
   if(!equipmentSave&&command.action!=='submit'&&command.action!=='approve')return null;
   const row=await readSharedStateRow();
   const prepared=row&&await prepareProcessMasterWrite(env.STATE_ARCHIVE,row,command.caseId);
   if(!prepared)return null;
   const master=prepared.state.recordStorage.models.get('masterDataControl') as Root;
   const flow=master?.workflowScopes?.PROCESS;
   if(!flow)return null;
   if(!equipmentSave){
    const next=command.action==='submit'?flow.saved?.content:flow.cases.find(c=>c.id===command.caseId)?.content;
    if(!next||removedProcessMasterTargets(master.active.PROCESS,next).length)return null;
   }
   return prepared;
  },
  needsReferenceHistory:command=>scope!=='PROCESS'&&!!command&&(['restore','submit','approve'].includes(command.action)||['apply','save'].includes(command.action)&&(command.patches||[]).some(p=>p.op==='remove'||p.op==='set'&&(p.path[0]==='products'&&p.path.at(-1)==='code'||p.path[0]==='categoryGroups'&&(p.path.at(-1)==='name'||p.path.at(-1)==='line')))),
  parse(raw,prepared){if(!['AB','C','PROCESS'].includes(scope))throw new DraftConflict('SCOPE_INVALID',422);
   if(raw===undefined){
    if(!mayReadFirst)throw new DraftConflict('MASTER_INITIALIZATION_REQUIRED',422);
    throw new DraftConflict('REBUILD_SAVED_LINES_REQUIRED',409);
   }
   // Empty strings, malformed or partly imported records are not first-use.
   if(!raw)throw new DraftConflict('MASTER_INITIALIZATION_REQUIRED',422);
   root=(prepared||JSON.parse(raw)) as Root;if(!root?.active?.[scope]||!Array.isArray(root.versions))throw new DraftConflict('MASTER_EXISTING_DATA_INVALID',422);
   if(Object.hasOwn(root,'rebuildFirstUse')&&(root.rebuildFirstUse!==firstUseLayout||!mayReadFirst||root.pageDraftLayout!==undefined||root.linesDraftLayout!==undefined))throw new DraftConflict('MASTER_EXISTING_DATA_INVALID',422);
   const linesOnly=isLinesOnlyMaster(root);
   if(scope!=='PROCESS'&&root.pageDraftLayout==='page-v1'){
    if(!options.legacyArchive)throw new DraftConflict('MASTER_LEGACY_WRITER_RETIRED',409);
    // Some original catalogs have versions but never had a shared workflow.
    // Their pinned original source remains readable after the compatibility
    // mirror advances. This branch is reachable only by archive GETs.
    const flow=root.workflowScopes?.[scope];
    const id=flow?.active.id??(root as Root & {legacyPageSources?:Record<string,string>}).legacyPageSources?.[scope];
    const matches=id?root.versions.filter(version=>version.id===id):[];
    const original=matches.length===1&&matches[0].scope===scope&&matches[0].status==='approved'?matches[0]:undefined;
    if(!original)throw new DraftConflict('MASTER_LEGACY_ARCHIVE_UNAVAILABLE',409);
    const source=flow?flow.active.content:original.snapshot;
    if(prepared&&flow&&isImmutableRecordBody(original.snapshot)){
      // After the mirror moves, the retired version may be deferred. The raw
      // aggregate and hydrated flow came from the same verified records read.
      const stored=JSON.parse(raw) as Root;
      const proof=stored.workflowScopes?.[scope]?.active;
      if(!proof||proof.id!==id||!isImmutableRecordBody(proof.content)||!sameDraftValue(original.snapshot,proof.content))
        throw new DraftConflict('MASTER_EFFECTIVE_BASELINE_CONFLICT',409);
      root={...root,versions:root.versions.map(v=>v===original?{...v,snapshot:source}:v)};
    }else if(!sameDraftValue(original.snapshot,source))throw new DraftConflict('MASTER_EFFECTIVE_BASELINE_CONFLICT',409);
    root={...root,active:{...root.active,[scope]:source}};
   }
   // Each adapter belongs to one request. Keep untouched legacy snapshots by
   // reference; deep-copying every historical version here multiplies heap use.
   if(scope==='PROCESS'&&hasIndependentMasterLines(root))approvedMasterProcessSource(root);
   const versions=root.versions.filter(v=>v.scope===scope);legacy=new Map(versions.map(v=>[v.id,v]));
   const matchingActive=(v:Version)=>v.status==='approved'&&sameDraftValue(v.snapshot,root.active[scope]);
   const active=versions.find(v=>v.id===root.workflowScopes?.[scope]?.active.id&&matchingActive(v))||versions.find(matchingActive);
   if(!active&&root.rebuildFirstUse===firstUseLayout){
    const flow=root.workflowScopes?.[scope],base=blankMaster(scope);
    if(!sameDraftValue(root.active[scope],base)||versions.some(v=>['approved','superseded'].includes(v.status))||
      (!flow&&versions.length)||(flow&&(flow.scope!=='master:'+scope||flow.active.id!==null||flow.baseId!==null||!sameDraftValue(flow.active.content,base))))
      throw new DraftConflict('MASTER_EFFECTIVE_BASELINE_CONFLICT',409);
    const topology=root.workflowScopes?.LINES;
    if(!topology||topology.scope!=='master:LINES'||topology.active.id!==null||topology.baseId!==null||topology.pendingId!==null||
        !topology.saved||!sameDraftValue(topology.saved.content,topology.working))
      throw new DraftConflict('REBUILD_SAVED_LINES_REQUIRED',409);
    if(scope==='C'){
      const ab=root.workflowScopes?.AB;
      if(!ab||ab.scope!=='master:AB'||ab.active.id!==null||ab.baseId!==null||ab.pendingId!==null||
          !ab.saved||!sameDraftValue(ab.saved.content,ab.working)||!rows(ab.saved.content.products).length)
        throw new DraftConflict('REBUILD_SAVED_AB_REQUIRED',409);
    }
    if(scope==='PROCESS'){
      for(const part of ['AB','C']){
        const catalog=root.workflowScopes?.[part];
        if(!catalog||catalog.scope!=='master:'+part||catalog.active.id!==null||catalog.baseId!==null||catalog.pendingId!==null||
            !catalog.saved||!sameDraftValue(catalog.saved.content,catalog.working)||!rows(catalog.saved.content.products).length)
          throw new DraftConflict('REBUILD_SAVED_CATALOG_REQUIRED',409);
      }
    }
    const topologyParts=scope==='PROCESS'?['AB','C']:[scope];
    const lines=topologyParts.flatMap(part=>rows((topology.saved!.content[part] as Snapshot)?.lines));
    return{activeVersionId:null,versions,workflow:flow,rebuildFirstUse:true,references:{lines}};
   }
   if(!active)throw new DraftConflict('MASTER_EFFECTIVE_BASELINE_CONFLICT',409);
   return{...(linesOnly && (scope==='AB'||scope==='C') ? {references:{lines:approvedMasterPageCatalog(root,scope,'full').content.lines}} : {}),activeVersionId:active.id,versions:versions.map(v=>({...v,snapshot:v.id===active.id||['draft','pending'].includes(v.status)?normalizeMasterSnapshot(v.snapshot,scope):v.snapshot})),workflow:root.workflowScopes?.[scope]};
  },
  serialize:control=>JSON.stringify(serializeModel(control)),
  serializeModel,
  projectValues(control):Record<string,string>{return scope==='PROCESS'&&(!control.rebuildFirstUse||control.activeVersionId)||linkedActivated?{processMasterData:JSON.stringify(root.active.PROCESS)}:{};},
  beforeBegin(_control,_state,begin){
   if(root.rebuildFirstUse===firstUseLayout&&(!mayBeginFirst||!begin))throw new DraftConflict('REBUILD_MASTER_DURABLE_BEGIN_REQUIRED',409);
   if(scope==='PROCESS')assertProcessLinkAvailable(root);
  },
  beforeCommand(control,command){
   const photoFlow=control.workflow as ProcessPhotoWorkflow|undefined;
   if(scope==='PROCESS'&&control.rebuildFirstUse&&photoFlow?.rebuildPhotoFences&&
      Object.hasOwn(photoFlow.rebuildPhotoFences,command.operationId))throw new DraftConflict('REBUILD_PROCESS_OPERATION_FENCED',409);
   if(root.rebuildFirstUse===firstUseLayout&&(!mayBeginFirst||!control.rebuildFirstUse||
     !['save','apply'].includes(command.action)))throw new DraftConflict('FORBIDDEN',403);
  },
  requiresCreate(control,command){return scope==='PROCESS'&&command.moduleAction===processV10StageAction||(scope==='AB'||scope==='C')&&control.rebuildFirstUse===true&&command.moduleAction==='rebuild-'+scope.toLowerCase()+'-v1'||scope==='PROCESS'&&!!command.patches?.some(patch=>patch.op==='set'&&patch.path.length===1&&typeof patch.path[0]==='string'&&!Object.hasOwn(control.workflow?.working||{},patch.path[0]));},
  requiresDelete(control,command){
   if(command.action==='restore')return true;
   if(command.moduleAction==='save-local-v1'&&Array.isArray(command.input?.batches))for(const batch of command.input.batches as {patches:DraftPatch[];guards:{path:DraftPath;value:unknown}[]}[]){
    if(!batch||!Array.isArray(batch.patches)||!Array.isArray(batch.guards))throw new DraftConflict('INVALID_LOCAL_SAVE',422);
    if(batch.patches?.some(p=>p.op==='remove'||p.op==='set'&&['stages','defaultStages'].includes(str(p.path.at(-1)))&&batch.guards?.some(g=>stableDraftJSON(g.path)===stableDraftJSON(p.path)&&Array.isArray(g.value)&&g.value.some(code=>!Array.isArray(p.value)||!p.value.includes(code)))))return true;
   }
   if((command.patches||[]).some(p=>p.op==='set'&&p.path[0]==='categoryGroups'&&p.path.at(-1)==='defaultStages'&&rows(control.workflow!.working.categoryGroups).some(g=>typeof p.path[1]==='object'&&g.id===p.path[1].id&&Array.isArray(g.defaultStages)&&g.defaultStages.some(code=>!Array.isArray(p.value)||!p.value.includes(code)))))return true;
   return (command.patches||[]).some(p=>p.op==='set'&&p.path[0]==='products'&&p.path.at(-1)==='stages'&&
    rows(control.workflow!.working.products).some(row=>typeof p.path[1]==='object'&&row.id===p.path[1].id&&
     Array.isArray(row.stages)&&row.stages.some(stage=>!Array.isArray(p.value)||!p.value.includes(stage))));
  },
  context(control,state,base){
   values=state.values;
   const master=root;
   const checkReferences=(previous:Snapshot,content:Snapshot)=>{
    if(keepsCatalogTargets(previous,content))return;
    const impact=removedCatalogReferences(state.values,previous,content);
    if(!impact.total)return;
    const user=(JSON.parse(state.values.platformUsers||'[]') as AccessUser[]).find(u=>u.id===base.actor.id),cells=user?effectiveAccess(user,state.values).cells:{};
    // Do not leak names/IDs/paths from modules this actor cannot view.
    throw new DraftConflict('CATALOG_IN_USE',409,visibleCatalogReferences(impact,cells));
   };
   const independent=hasIndependentMasterLines(master);
   const rebuildAB=(scope==='AB'||scope==='C')&&control.rebuildFirstUse===true;
   const catalogOnly=rebuildAB||isLinesOnlyMaster(master)&&(scope==='AB'||scope==='C');
   const rebuildProcess=scope==='PROCESS'&&control.rebuildFirstUse===true;
   const linesForValidation=(part:'AB'|'C')=>rebuildAB&&part===scope?control.references!.lines:rebuildProcess?
      rows(control.references!.lines).filter(line=>part==='C'?line.code==='C':line.code==='A'||line.code==='B'):independent?approvedMasterPageCatalog(master,part,'full').content.lines:master.active[part]?.lines;
   const liveLines={AB:linesForValidation('AB'),C:linesForValidation('C')};
   const inactive=independent||rebuildAB||rebuildProcess?inactiveMasterStages([...rows(liveLines.AB),...rows(liveLines.C)]):new Set<string>();
   const stageBindings=(before:Snapshot,after:Snapshot)=>checkNewStageReferences(scope,before,after,inactive);
   const stages=new Set((['AB','C'] as const).flatMap(s=>rows(liveLines[s]||[]).flatMap(l=>rows(l.stages).map(s=>str(s.code)))));
   const validateCatalogOwner=(content:Snapshot)=>{
    if(!catalogOnly)return;
    const original=master.active[scope];
    if(!sameDraftValue(content.lines,original.lines)&&!sameDraftValue(content.lines,normalizeMasterSnapshot(original,scope).lines))
     throw new DraftConflict('MASTER_LINES_OWNER_REQUIRED',409);
   };
   const context:DraftContext<Snapshot>={...base,activeId:control.activeVersionId,
    ...(independent||rebuildAB?{checkSave:(proposed:Snapshot)=>{validateCatalogOwner(proposed);stageBindings(control.workflow!.active.content,proposed);},checkApproval:stageBindings}:{}),
    semantic(content){const strip=(v:unknown):unknown=>Array.isArray(v)?v.map(strip):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>k!=='id').map(([k,x])=>[k,strip(x)])):v;return scope==='PROCESS'?content:strip(content);},
    structure(content,previous){
     stageBindings(previous,content);
     const unique=(list:Entity[],field='id')=>{const seen=new Set<string>();for(const row of list){const key=str(row?.[field]);if(!key||seen.has(key))throw new DraftConflict('CATALOG_IDENTITY_INVALID',422);seen.add(key);}return seen;};
     if(scope==='PROCESS'){
      assertProcessLinkAvailable(root);
      const removed=removedProcessMasterTargets(previous,content);
      if(removed.length){const impact=processMasterReferences(values,removed);if(impact.total)throw new DraftConflict('PROCESS_MASTER_IN_USE',409,{total:impact.total});}
      const equipmentIds=new Set<string>();
      const previousEquipment=new Map(Object.values(previous).flatMap(v=>rows(v).flatMap(t=>rows(t.equipment||[]))).map(e=>[e.id,e]));
      for(const [stage,value]of Object.entries(content)){const templates=rows(value);if(!stages.has(stage) && !(independent && !templates.length && Array.isArray(previous[stage]) && !(previous[stage] as unknown[]).length))throw new DraftConflict('STAGE_INVALID',422);unique(templates);
       for(const template of templates){const old=rows(previous[stage]||[]).find(t=>t.id===template.id);if(old&&(old.presetKey!==template.presetKey||old.presetVersion!==template.presetVersion))throw new DraftConflict('PRESET_PROVENANCE_PROTECTED',422);
        if(template.editorType!==undefined&&!['entry','manual','inspection','machine','exit','custom'].includes(str(template.editorType)))throw new DraftConflict('PROCESS_TEMPLATE_TYPE_INVALID',422);
        if(typeof template.name!=='string'||template.mediaItems!==undefined&&!Array.isArray(template.mediaItems))throw new DraftConflict('PROCESS_TEMPLATE_INVALID',422);
        if(template.equipment!==undefined){if(!['machine-assembly','machine-setting'].includes(str(template.presetKey)))throw new DraftConflict('EQUIPMENT_PARENT_INVALID',422);const equipment=rows(template.equipment);unique(equipment);if(equipment.some(e=>e.stageCode!==stage||e.line!==stage.split('-')[0]||e.kind!==template.presetKey||typeof e.name!=='string'||typeof e.number!=='string'||!Array.isArray(e.mediaItems)||e.mediaItems.some(p=>!p||typeof p.src!=='string')))throw new DraftConflict('EQUIPMENT_PARENT_INVALID',422);
         for(const e of equipment){if(equipmentIds.has(e.id))throw new DraftConflict('EQUIPMENT_ID_RESERVED',422);equipmentIds.add(e.id);
          const priorEquipment=previousEquipment.get(e.id);
          if(priorEquipment&&stableDraftJSON(priorEquipment.source)!==stableDraftJSON(e.source))throw new DraftConflict('EQUIPMENT_SOURCE_PROTECTED',422);
         }
        }
       }
      }
     }else{
      if(catalogOnly){
       validateCatalogOwner(content);
       // Original working and version bodies retain their own lines, including
       // the native deterministic IDs. Only reference validation sees LINES.
       const approvedLines=control.references!.lines;
       content={...content,lines:approvedLines};previous={...previous,lines:approvedLines};
      }
      checkReferences(previous,content);
      // A line removal never implicitly removes its children, even when those
      // stages have no external references. Rechecked on each CAS attempt.
      if(removesLineWithStages(previous,content))
       throw new DraftConflict('LINE_HAS_STAGES',409);
      const removed=removedMasterStages(previous,content),impact=stageReferences(state.values,removed,previous,root);
      if(impact.total)throw new DraftConflict('STAGE_IN_USE',409,impact);
      if(!catalogOnly&&!options.independentTopology)assertStageTemplateAvailable(master,previous,content);
      const products=rows(content.products),lines=rows(content.lines),categories=rows(content.categoryGroups);unique(products);unique(products,'code');unique(lines);const lineCodes=unique(lines,'code');unique(categories);
      // Match the existing line/stage form rules for new or changed fields.
      // Untouched legacy identifiers/names remain readable and are not migrated.
      if(checkEnteredFields){
      const previousLines=new Map(rows(previous.lines).map(line=>[line.id||line.code,line]));
      for(const line of lines){
       const prior=previousLines.get(line.id||line.code);
       if((!prior||line.code!==prior.code)&&!/^[A-Za-z0-9_-]+$/.test(str(line.code)))throw new DraftConflict('LINE_CODE_INVALID',422);
       if((!prior||line.name!==prior.name)&&!str(line.name).trim())throw new DraftConflict('NAME_REQUIRED',422);
       const previousStages=new Map((prior?rows(prior.stages):[]).map(stage=>[stage.id||stage.code,stage]));
       for(const stage of rows(line.stages)){
        const old=previousStages.get(stage.id||stage.code);
        if((!old||stage.code!==old.code)&&!/^[A-Za-z0-9_-]+$/.test(str(stage.code)))throw new DraftConflict('STAGE_CODE_INVALID',422);
        if((!old||stage.name!==old.name)&&!str(stage.name).trim())throw new DraftConflict('NAME_REQUIRED',422);
       }
      }
      }
      // UI duplicate checks are advisory. Recheck other scopes in the same CAS read,
      // including saved/pending/working values, so stale pages cannot claim their codes.
      const otherScope=scope==='AB'?'C':'AB';
      const otherCatalogs=[master.active[otherScope],master.workflowScopes?.[otherScope]?.working,
       master.workflowScopes?.[otherScope]?.saved?.content,
       ...master.versions.filter(v=>v.scope===otherScope&&['draft','pending'].includes(v.status)).map(v=>v.snapshot)].filter(Boolean) as Snapshot[];
      const otherProducts=new Set(otherCatalogs.flatMap(c=>rows(c.products||[]).map(p=>str(p.code))));
      const topologySources=catalogOnly?[{lines:liveLines[otherScope]}]:otherCatalogs;
      const otherLines=new Set(topologySources.flatMap(c=>rows(c.lines||[]).map(l=>str(l.code))));
      const otherStages=new Set(topologySources.flatMap(c=>rows(c.lines||[]).flatMap(l=>rows(l.stages||[]).map(s=>str(s.code)))));
      if(products.some(p=>otherProducts.has(str(p.code))))throw new DraftConflict('PRODUCT_CODE_USED_IN_OTHER_SCOPE',409);
      if(lines.some(l=>otherLines.has(str(l.code))||rows(l.stages).some(s=>otherStages.has(str(s.code)))))throw new DraftConflict('LINE_STAGE_USED_IN_OTHER_SCOPE',409);
      const stageCodes=new Set<string>();for(const line of lines){if(typeof line.name!=='string')throw new DraftConflict('LINE_INVALID',422);const list=rows(line.stages);unique(list);for(const stage of list){if(typeof stage.code!=='string'||!stage.code||stageCodes.has(stage.code)||typeof stage.name!=='string')throw new DraftConflict('STAGE_INVALID',422);stageCodes.add(stage.code);}}
      for(const product of products){if(typeof product.name!=='string'||typeof product.category!=='string'||!lineCodes.has(str(product.line))||!Array.isArray(product.stages)||product.stages.some(code=>typeof code!=='string'||!rows(lines.find(l=>l.code===product.line)!.stages).some(s=>s.code===code)))throw new DraftConflict('PRODUCT_ROUTE_INVALID',422);}
      const categoryKeys=new Set<string>();for(const category of categories){const key=JSON.stringify([category.line,category.name]);if(typeof category.name!=='string'||!lineCodes.has(str(category.line))||categoryKeys.has(key))throw new DraftConflict('CATEGORY_INVALID',422);categoryKeys.add(key);
       if(category.defaultStages!==undefined&&category.defaultStages!==null){
        const route=category.defaultStages,available=rows(lines.find(l=>l.code===category.line)!.stages);
        if(!Array.isArray(route)||new Set(route).size!==route.length||route.some(code=>typeof code!=='string'||!available.some(s=>s.code===code)))throw new DraftConflict('GROUP_ROUTE_INVALID',422);
       }
      }
      for(const product of products){
       if(new Set(product.stages as string[]).size!==(product.stages as string[]).length)throw new DraftConflict('PRODUCT_ROUTE_INVALID',422);
       const group=categories.find(g=>g.line===product.line&&g.name===product.category);
       if(product.routeMode!==undefined&&!['group','exception'].includes(str(product.routeMode)))throw new DraftConflict('PRODUCT_ROUTE_MODE_INVALID',422);
       if(Array.isArray(group?.defaultStages)&&product.routeMode===undefined)throw new DraftConflict('GROUP_ROUTE_MEMBERSHIP_REQUIRED',409);
       if(product.routeMode==='group'&&(!Array.isArray(group?.defaultStages)||stableDraftJSON(product.stages)!==stableDraftJSON(group.defaultStages)))throw new DraftConflict('GROUP_ROUTE_PROJECTION_MISMATCH',409);
      }
     }
    },
    validate(content){const issues:DraftIssue[]=[];
     stageBindings(control.workflow?.active.content??master.active[scope],content);
     if(scope==='PROCESS'){
      for(const stage of stages){if(inactive.has(stage)||(independent||rebuildProcess)&&!Object.hasOwn(content,stage))continue;const templates=rows(content[stage]||[]);if(presets.some(key=>!templates.some(t=>t.presetKey===key)))issues.push({kind:'missing',path:[stage],message:'REQUIRED_PROCESS_PRESETS_MISSING'});for(const template of templates){if(!str(template.name).trim())issues.push({kind:'missing',path:[stage,{id:template.id},'name'],message:'NAME_REQUIRED'});for(const e of rows(template.equipment||[]))if(!str(e.name).trim())issues.push({kind:'missing',path:[stage,{id:template.id},'equipment',{id:e.id},'name'],message:'NAME_REQUIRED'});}}
     }else{
      if(catalogOnly){
       context.structure(content,master.active[scope]);
       content={...content,lines:control.references!.lines};
      }
      checkReferences(master.active[scope],content);
      if(!catalogOnly&&!options.independentTopology)assertStageTemplateAvailable(master,master.active[scope],content,control.workflow?.pendingId||undefined);
      for(const product of rows(content.products))if(!str(product.name).trim()||!rows(content.lines).some(l=>l.code===product.line)||!Array.isArray(product.stages)||!product.stages.length)issues.push({kind:'missing',path:['products',{id:product.id}],message:'PRODUCT_NAME_ROUTE_REQUIRED'});
      // Only necessary topology changes are linked. PROCESS drafts/pending and
      // another linked case remain authoritative locks, never automatically cleared.
      if(!catalogOnly)stageProcessLink(root,scope,content,values,control.workflow?.pendingId||undefined);
     }
     return issues;}
   };
   return context;
  },
  apply:async function applyMaster(control,command,context){
   // Route authorization precedes this module invariant; old committed receipts remain replayable.
   if(scope==='PROCESS'&&command.action==='restore'&&!control.workflow?.receipts[command.operationId])throw new DraftConflict('APPROVED_HISTORY_READ_ONLY',409);
   const original=control.workflow!;
   if(command.moduleAction===processPhotoFenceAction){
    if(scope!=='PROCESS'||!control.rebuildFirstUse||!mayBeginFirst||command.action!=='save'||
       !context.allowed('view')||!context.allowed('edit')||!context.allowed('save'))throw new DraftConflict('FORBIDDEN',403);
    const input=command.input,photoFlow=original as ProcessPhotoWorkflow,originId=input?.priorOperationId,before=input?.beforeRevision;
    if(!input||Object.keys(input).sort().join()!=='beforeRevision,priorOperationId'||
       typeof originId!=='string'||!/^[a-zA-Z0-9_-]{8,100}$/.test(originId)||originId===command.operationId||
       typeof before!=='number'||!Number.isSafeInteger(before)||before<0||before>original.revision||
       command.patches?.length||command.guards?.length)throw new DraftConflict('REBUILD_PROCESS_FENCE_INPUT_INVALID',422);
    if(original.receipts[originId])throw new DraftConflict('REBUILD_PROCESS_ORIGINAL_RECEIPT_AVAILABLE',409);
    const map=photoFlow.rebuildPhotoFences||{};
    if(Object.hasOwn(map,originId)){
     if(map[originId].actorId!==context.actor.id||map[originId].generation!==original.generation)throw new DraftConflict('FORBIDDEN',403);
     if(map[originId].receiptId===command.operationId&&original.receipts[command.operationId])return applyDraftCommand(original,command,context);
     throw new DraftConflict('REBUILD_PROCESS_FENCE_ALREADY_EXISTS',409);
    }
    if(command.expectedRevision!==original.revision||original.pendingId||original.cases.length||!original.saved||
       !sameDraftValue(original.saved.content,original.working)||Object.keys(map).length>=64)
      throw new DraftConflict('REBUILD_PROCESS_FENCE_BASIS_CHANGED',409);
    const result=applyDraftCommand(original,command,context);
    if(!result.receipt.unchanged||result.receipt.savedId!==original.saved.id)throw new DraftConflict('REBUILD_PROCESS_FENCE_BASIS_CHANGED',409);
    const fence:ProcessPhotoFence={actorId:context.actor.id,generation:original.generation,receiptId:result.receipt.operationId,beforeRevision:before};
    (result.state as ProcessPhotoWorkflow).rebuildPhotoFences={...map,[originId]:fence};
    return result;
   }
   if(command.moduleAction===processV10StageAction||command.moduleAction===processV10PhotoAction){
    if(scope!=='PROCESS'||!control.rebuildFirstUse||!mayBeginFirst||command.action!=='save'||
       !context.allowed('view')||!context.allowed('edit')||!context.allowed('save'))throw new DraftConflict('FORBIDDEN',403);
    if(original.receipts[command.operationId])return applyDraftCommand(original,command,context);
    if(command.expectedRevision!==original.revision||original.pendingId||original.cases.length||
       command.patches?.length||command.guards?.length)throw new DraftConflict('DRAFT_REVISION_CHANGED_RECONFIRM',409);
    const photo=command.moduleAction===processV10PhotoAction?await rebuildProcessV10PhotoBatch(command.input,original.working,async id=>{
     const object=await env.STATE_ARCHIVE.head(rebuildProcessPhotoKey(id));
     return !!object&&object.customMetadata?.contentSha256===id&&object.httpMetadata?.contentType==='image/jpeg'&&object.size>0;
    }):null;
    const working=photo?.working||rebuildProcessV10Stage(command.input,original.working);
    context.structure(working,original.working);
    const result=applyDraftCommand({...original,working},{...command,source:'PROCESS approved source V10'},context);
    for(const item of photo?.photos||[]){
     const key=rebuildProcessPhotoKey(item.id),bucket=env.STATE_ARCHIVE;
     const existing=await bucket.head(key);
     if(existing){
      if(existing.customMetadata?.contentSha256!==item.id||existing.size!==item.bytes.length)throw new DraftConflict('REBUILD_PROCESS_PHOTO_INTEGRITY',409);
     }else await bucket.put(key,item.bytes,{httpMetadata:{contentType:'image/jpeg'},customMetadata:{contentSha256:item.id,width:String(item.size.width),height:String(item.size.height)}});
    }
    return result;
   }
   if(command.moduleAction==='rebuild-ab-v1'||command.moduleAction==='rebuild-c-v1'){
    if((scope!=='AB'&&scope!=='C')||command.moduleAction!=='rebuild-'+scope.toLowerCase()+'-v1'||!control.rebuildFirstUse||!mayBeginFirst||command.action!=='save'||
       !context.allowed('edit')||!context.allowed('save'))
      throw new DraftConflict('FORBIDDEN',403);
    if(original.receipts[command.operationId])return applyDraftCommand(original,command,context);
    if(command.expectedRevision!==original.revision||!Number.isSafeInteger(command.expectedRevision)||
       original.saved||original.pendingId||original.cases.length||
       !sameDraftValue(original.working,blankMaster(scope))||
       command.patches?.length||command.guards?.length)
      throw new DraftConflict('REBUILD_AB_EMPTY_DRAFT_REQUIRED',409);
    const {products,categoryGroups,source}=rebuildABManifest(command.input,context.id,scope);
    const working={...original.working,products,categoryGroups};
    context.structure(working,original.working);
    return applyDraftCommand({...original,working},{...command,source},context);
   }
   if(command.action==='save'&&command.moduleAction==='save-local-v1'){
    if(original.receipts[command.operationId])return applyDraftCommand(original,command,context);
    if(!context.allowed('view')||!context.allowed('edit')||!context.allowed('save'))throw new DraftConflict('FORBIDDEN',403);
    const batches=command.input?.batches as {patches:DraftPatch[];guards:{path:DraftPath;value:unknown}[]}[];
    if(!Array.isArray(batches)||batches.length>256||batches.some(b=>!b||!Array.isArray(b.patches)||!Array.isArray(b.guards))||batches.reduce((n,b)=>n+b.patches.length,0)>256||stableDraftJSON(batches.flatMap(b=>b.patches))!==stableDraftJSON(command.patches||[]))throw new DraftConflict('INVALID_LOCAL_SAVE',422);
    const fingerprint=context.commandFingerprint||stableDraftJSON(command),internal={...context,commandFingerprint:fingerprint};
    let next=original;
    for(const batch of batches){
     if(batch.patches.some(p=>p.path[0]==='categoryGroups'&&(p.path.at(-1)==='defaultStages'||p.op==='insert'))&&!['products','lines'].every(key=>batch.guards.some(g=>g.path.length===1&&g.path[0]===key)))throw new DraftConflict('DEPENDENCY_GUARD_REQUIRED',422);
     next=(await applyMaster({...control,workflow:next},{...command,action:'apply',moduleAction:undefined,input:undefined,patches:batch.patches,guards:batch.guards},internal)).state;
     // Intermediate Apply exists only in this request; one outer Save owns the
     // sequence, revision and immutable receipt persisted by the route's CAS.
     next={...next,revision:original.revision,receipts:original.receipts,sequences:original.sequences};
    }
    const result=applyDraftCommand(next,command,internal);
    result.receipt.unchanged=sameDraftValue(original.working,result.state.working)&&result.receipt.unchanged;
    if(!result.receipt.unchanged&&result.state.revision===original.revision)result.state.revision++;
    result.receipt.revision=result.state.revision;
    result.state.receipts[command.operationId].result=cloneDraft(result.receipt);
    return result;
   }
   if(command.moduleAction&&(scope!=='PROCESS'||command.moduleAction==='save-local-v1'))throw new DraftConflict('INVALID_MODULE_ACTION',422);
   checkEnteredFields=command.action==='apply';if(command.action==='apply')for(const p of command.patches||[]){
   const path=p.path,first=path[0],field=path.at(-1);
   if(scope!=='PROCESS'&&first==='lines'&&(control.rebuildFirstUse&&(scope==='AB'||scope==='C')||isLinesOnlyMaster(root))&&!original.receipts[command.operationId])throw new DraftConflict('MASTER_LINES_OWNER_REQUIRED',409);
   if(typeof first!=='string'||scope!=='PROCESS'&&!['products','lines','categoryGroups'].includes(first))throw new DraftConflict('INVALID_COLLECTION',422);
   const newStage=scope==='PROCESS'&&p.op==='set'&&path.length===1&&!Object.hasOwn(control.workflow!.working,first)&&Array.isArray(p.value);
   if(p.op==='set'&&!newStage&&(path.length<3||typeof path[1]!=='object'))throw new DraftConflict('COLLECTION_REPLACEMENT_FORBIDDEN',422);
   if(p.op==='set'&&(first==='lines'&&path.length===3&&field==='stages'||scope==='PROCESS'&&field==='equipment'))throw new DraftConflict('COLLECTION_REPLACEMENT_FORBIDDEN',422);
   if(p.op==='remove'&&(path.length<2||typeof field!=='object'))throw new DraftConflict('ENTITY_REMOVAL_REQUIRED',422);
   if(p.op==='set'&&(typeof field!=='string'||['id','presetKey','presetVersion'].includes(field)))throw new DraftConflict('IMMUTABLE_IDENTITY',422);
   if(p.op==='set'&&scope!=='PROCESS'){
    const allowed=first==='products'?['code','name','nameVi','category','line','unit','specification','stages','routeMode']:
     first==='categoryGroups'?['line','name','defaultStages']:path.length===5?['code','name','machine','assetNumber','operators']:['code','name'];
    if(!allowed.includes(str(field))||first!=='lines'&&path.length!==3||first==='lines'&&path.length!==3&&!(path.length===5&&path[2]==='stages'&&typeof path[3]==='object'))throw new DraftConflict('UNSUPPORTED_CATALOG_PATCH',422);
   }
   // Every existing-field update must retain its original value as a dependency guard.
   if(!control.workflow!.receipts[command.operationId]&&p.op!=='insert'){
    const guarded=(command.guards||[]).some(g=>{
     if(sameDraftValue(g.path,path))return true;
     if(newStage)return g.path.length===0&&sameDraftValue(g.value,control.workflow!.working);
     // Older templates can lack optional fields. The merge client pins the entire
     // original row for a first write, and applyDraftCommand checks its value.
     return scope==='PROCESS'&&p.op==='set'&&path.length===3&&typeof field==='string'&&
      sameDraftValue(g.path,path.slice(0,-1))&&g.value!==null&&typeof g.value==='object'&&
      !Array.isArray(g.value)&&!Object.hasOwn(g.value,field);
    });
    if(!guarded)throw new DraftConflict('DEPENDENCY_GUARD_REQUIRED',422);
   }
  }
   if(scope==='PROCESS')assertProcessLinkAvailable(root);
   const flow=control.workflow!,already=flow.receipts[command.operationId];
   if(scope==='PROCESS'&&!already&&['submit','approve'].includes(command.action)&&context.allowed(command.action==='approve'?'approve':'submit')){
    const candidate=command.action==='submit'?flow.saved?.content:flow.cases.find(c=>c.id===command.caseId)?.content;
    if(candidate){const removed=removedProcessMasterTargets(root.active.PROCESS,candidate),impact=processMasterReferences(values,removed);if(impact.total)throw new DraftConflict('PROCESS_MASTER_IN_USE',409,{total:impact.total});}
   }
   type LinkedCase=typeof flow.cases[number]&{linkedProcess?:StageProcessLink};
   let link:StageProcessLink|null=null;
   if(!already&&scope!=='PROCESS'){
    if(command.action==='submit'&&flow.saved&&!isLinesOnlyMaster(root))link=stageProcessLink(root,scope,flow.saved.content,values);
    if(command.action==='approve'){
     const review=flow.cases.find(c=>c.id===command.caseId) as LinkedCase|undefined;
     if(review?.linkedProcess){if(isLinesOnlyMaster(root))throw new DraftConflict('MASTER_LEGACY_LINK_REQUIRES_WITHDRAWAL',409);link=review.linkedProcess;checkPinnedStageProcessLink(root,link,review.id);}
    }
   }
   const result=applyDraftCommand(flow,command,context);
   if(!already&&link&&command.action==='submit')(result.state.cases.at(-1) as LinkedCase).linkedProcess=link;
   if(!already&&link&&command.action==='approve'){activateStageProcessLink(root,link,command.caseId!,context.actor,context.at);linkedActivated=true;}
   return result;}
 };
}
