import {verifiedEquipmentUsage} from './equipment-usage';
import {fixtureStandardEvidence,type FixtureStandardEvidence} from './equipment-fixture-standards';
import {fixtureRemovalFence,fixtureRemovalActor,testRemovalGrant,verifyFixtureRemoval} from './equipment-test-removal';
import type {State} from './process-state';
import type {DraftContext} from './shared-draft';
import {lockedDateChanges} from './piece-calibration-master';
import {emptyEquipmentControl,hierarchy,checkedSnapshot,submitProblems,reserveMarks,nextPieceMark,manualPieceMark,type EquipmentControl,type EquipmentVersion,type Equipment,type EquipmentGroup,type EquipmentCategory,type EquipmentSubcategory,type EquipmentIssue} from './routine-equipment';
import {env} from 'cloudflare:workers';
import {parse,readSharedStateRow} from './process-state';
import {applyDraftCommand,DraftConflict,cloneDraft,stableDraftJSON,type SharedDraft,type DraftPatch} from './shared-draft';
import {openedVersion,effectiveVersion,type NumericVersion,type WorkflowAdapter} from './versioned-shared-workflow';
import {isImmutableRecordBody,prepareEquipmentWrite} from './state-records';
export type EquipmentSnapshot={equipment:Equipment[];groups:EquipmentGroup[];categories:EquipmentCategory[];subcategories:EquipmentSubcategory[];issues:(EquipmentIssue&{id:string})[]};
export type EquipmentSharedControl=Omit<EquipmentControl,'versions'>&{versions:(EquipmentVersion&NumericVersion<EquipmentSnapshot>)[];workflow?:SharedDraft<EquipmentSnapshot>;reservedCategoryCodes?:string[];catalogRemovals?:Record<string,string>;fixtureRemovals?:Record<string,{caseId:string;creationCaseId:string;programCommit:string;resetCheckpoints?:string[];ledgerSha256?:string}>};
const empty=():EquipmentSnapshot=>({equipment:[],groups:[],categories:[],subcategories:[],issues:[]});
export function parseEquipmentWorkflow(raw?:string,prepared?:unknown):EquipmentSharedControl{
 const control=(prepared||(raw===undefined?emptyEquipmentControl():JSON.parse(raw))) as EquipmentSharedControl;
 if(control.schemaVersion!==1||!Array.isArray(control.versions)||!Array.isArray(control.issues)||!control.reservedMarks)throw new DraftConflict('EQUIPMENT_EXISTING_DATA_INVALID',422);
 for(const v of control.versions){
   if(prepared&&isImmutableRecordBody(v.equipment)&&isImmutableRecordBody(v.groups)){
     const issues=v.issues||control.issues;
     v.snapshot={equipment:v.equipment,groups:v.groups,categories:v.categories||[],subcategories:v.subcategories||[],issues:Array.isArray(issues)?issues.map((issue,index)=>({...issue,id:typeof issue.id==='string'?issue.id:'source-issue-'+index})):issues};continue;
   }
   if(!Array.isArray(v.equipment)||!Array.isArray(v.groups))throw new DraftConflict('EQUIPMENT_EXISTING_DATA_INVALID',422);
   v.snapshot={equipment:cloneDraft(v.equipment),...hierarchy(v),issues:cloneDraft(v.issues||control.issues).map((issue,index)=>({...issue,id:typeof issue.id==='string'?issue.id:'source-issue-'+index}))};}
 return control;
}
const fields:Record<keyof EquipmentSnapshot,string[]>={equipment:['assetCode','pieceMark','name','unit','spec','owner','enabled','calibrationMethod','calibrationCycle','customCycle','calibratedAt','expiresAt','notes','intakeDate','confirmed','photoId','photoHidden','groupId'],groups:['name','nameZh','nameVi','photoId','spec','notes','categoryId','subcategoryId'],categories:['name','photoId'],subcategories:['name','categoryId','photoId'],issues:['status','resolution']};
export function equipmentWorkflowForRequest(request?:Request):WorkflowAdapter<EquipmentSnapshot,EquipmentSharedControl>{
 const grant=request&&testRemovalGrant(request);
 let scanned:FixtureStandardEvidence|undefined;
 let contextState:State|undefined;
 let checked = new Set<string>(), ordinaryEffective:Set<string>|undefined;
 const retired=(control:EquipmentSharedControl,id:string)=>Object.hasOwn(control.catalogRemovals??{},id)||Object.hasOwn(control.fixtureRemovals??{},id);
 let verifiedState:State|undefined,verifiedLineage:import('./equipment-test-lineage').EquipmentLineage|undefined;
 type RemovalContext=DraftContext<EquipmentSnapshot>&{removableFixture?:string};
 const adapter:WorkflowAdapter<EquipmentSnapshot,EquipmentSharedControl>={
 key:'routineEquipmentControl',scope:'routine-equipment',parse:parseEquipmentWorkflow,empty,photoPrefix:'routine-equipment/photos/',
  preparedModel:true,permissionOnlyRead:true,
  commitFence:state=>grant&&verifiedLineage&&verifiedState===state?fixtureRemovalFence(grant,verifiedLineage):undefined,
 async prepareWrite(command){
   checked=new Set();ordinaryEffective=undefined;scanned=undefined;verifiedState=undefined;verifiedLineage=undefined;
   const row=await readSharedStateRow();
   if(!row)return null;
   const referenceHistory=command?.action==='restore'||!!command?.patches?.some(p=>p.op==='remove'&&p.path[0]==='equipment');
   const options={referenceHistory,validateReferences:command?.action==='submit'||command?.action==='approve',
     allocate:!!command?.patches?.some(p=>p.op==='insert'),caseId:command?.caseId,saveId:command?.restoreSaveId};
   const ordinary=()=>prepareEquipmentWrite(env.STATE_ARCHIVE,row,options);
   if(!grant&&command?.action==='restore')return prepareEquipmentWrite(env.STATE_ARCHIVE,row,{...options,separateFixtureStandards:true});
   if(!grant&&command&&['apply','save','submit','approve'].includes(command.action)){
     if(referenceHistory)return prepareEquipmentWrite(env.STATE_ARCHIVE,row,{...options,referenceHistory:false,validateReferences:false});
     if(options.validateReferences)return prepareEquipmentWrite(env.STATE_ARCHIVE,row,{...options,
       needsEffectiveStandards:(model)=>{
         const catalog=model as EquipmentSharedControl,flow=catalog.workflow;
         const proposal=command.action==='approve'?flow?.cases.find(c=>c.id===command.caseId)?.content:flow?.saved?.content;
         if(!proposal)return true;
         const remaining=new Set(proposal.equipment.map(e=>e.id));
         return !catalog.versions.find(v=>v.id===catalog.activeVersionId)?.equipment.some(e=>!remaining.has(e.id));
       }});
   }
   if(!grant||!request||!command||!['apply','save','submit','approve'].includes(command.action))return ordinary();
   const explicit=command.patches?.some(p=>p.op==='remove'&&p.path[0]==='equipment'&&typeof p.path[1]==='object'&&p.path[1].id===grant.pieceId);
   if(command.action==='apply'&&!explicit)return ordinary();
   // Select against the same D1 row before reading any standards. A receipt
   // replay needs the original fingerprint and access checks but no history scan.
   const start=await prepareEquipmentWrite(env.STATE_ARCHIVE,row,{...options,referenceHistory:false,validateReferences:false});
   if(!start)return null;
   const model=start.state.recordStorage.models.get('routineEquipmentControl') as EquipmentSharedControl|undefined;
   const flow=model?.workflow;
   if(flow?.receipts[command.operationId])return start;
   const active=model?.versions.find(v=>v.id===model.activeVersionId);
   const proposal=command.action==='approve'?flow?.cases.find(c=>c.id===command.caseId)?.content:flow?.working;
   if(!flow||!active?.equipment.some(r=>r.id===grant.pieceId)||(!explicit&&(!proposal||proposal.equipment.some(r=>r.id===grant.pieceId)))){
     return options.referenceHistory||options.validateReferences?ordinary():start;
   }
   if(!await fixtureRemovalActor(request,start.state,grant))return ordinary();
   const prepared=await prepareEquipmentWrite(env.STATE_ARCHIVE,row,{...options,referenceHistory:true,separateFixtureStandards:true});
   if(!prepared)return null;
   const state=prepared.state,full=state.recordStorage.models.get('routineEquipmentControl') as EquipmentSharedControl;
   scanned=await fixtureStandardEvidence(state,grant.pieceId,new Set(full.workflow!.working.equipment.map(e=>e.id)));
   const lineage=await verifyFixtureRemoval(request,state,full,grant,scanned);
   if(lineage){verifiedState=state;verifiedLineage=lineage;}
   return prepared;
 },
 needsFullHistory:command=>!!command?.patches?.some(p=>p.op==='insert'),
 needsReferenceHistory:command=>command?.action==='restore'||!!command?.patches?.some(p=>p.op==='remove'),
 photoIds:content=>[...content.equipment,...content.groups,...content.categories,...content.subcategories].flatMap(row=>row.photoId?[row.photoId]:[]),
 serialize(control){
   const ids=new Set(control.workflow?.cases.map(c=>c.id)||[]);for(const v of control.versions)if(v.id.startsWith('shared-')||ids.has(v.id))Object.assign(v,cloneDraft(v.snapshot));
   return JSON.stringify({...control,versions:control.versions.map(({snapshot:_snapshot,...v})=>v)});
 },
 serializeModel(control){
   const ids=new Set(control.workflow?.cases.map(c=>c.id)||[]);
   for(const v of control.versions)if(v.id.startsWith('shared-')||ids.has(v.id))Object.assign(v,v.snapshot);
   return {...control,versions:control.versions.map(({snapshot:_snapshot,...v})=>v)};
 },
 context(control,state,base){
   contextState=state;
   const active=control.versions.find(v=>v.id===control.activeVersionId),version=openedVersion(control)||active;
   const quality=parse(state.values.qualityMasterControl,{}) as {libraries?:Record<string,{activeVersionId?:string;versions?:{id:string;snapshot?:{items?:{equipmentId?:string;deleted?:boolean;isDeleted?:boolean}[]}}[]}>};
   const libraries=[...Object.values(quality.libraries||{}),...['iqcMasterControl','ipqcCMasterControl'].map(key=>parse(state.values[key],{})),...Object.values(parse(state.values.ipqcABMasterControl,{scopes:{}}).scopes||{})] as {activeVersionId?:string;versions?:{id:string;snapshot?:{items?:{equipmentId?:string;deleted?:boolean;isDeleted?:boolean}[]}}[]}[];
   const fixtureStandards=scanned?.state===state?scanned:undefined;
   const referenced=fixtureStandards?.effectiveIds??new Set(libraries.flatMap(lib=>lib.versions?.find(v=>v.id===lib.activeVersionId)?.snapshot?.items?.filter(i=>!i.deleted&&!i.isDeleted&&i.equipmentId).map(i=>i.equipmentId)||[]));
   const asVersion=(content:EquipmentSnapshot):EquipmentVersion=>({...version,id:version?.id||'initial',number:version?.number||1,status:'draft',revision:version?.revision||0,creatorId:base.actor.id,creatorName:base.actor.name,createdAt:base.at,updatedAt:base.at,history:version?.history||[],...content});
   const removableFixture=verifiedState===state&&base.actor.admin&&grant&&Date.now()<Date.parse(grant.expiresAt)?grant.pieceId:undefined;
   const checkRemoval=(content:EquipmentSnapshot)=>{
     const proposed=new Set(content.equipment.map(row=>row.id));
     if([...proposed].some(id=>retired(control,id)))throw new DraftConflict('ENTITY_ID_RESERVED',422);
     if(active?.equipment.some(row=>!proposed.has(row.id)&&row.id!==removableFixture&&!checked.has(row.id)))throw new DraftConflict('EFFECTIVE_EQUIPMENT_DELETE_FORBIDDEN',422);
   };
   return{...base,removableFixture,activeId:control.activeVersionId,
     checkSave:checkRemoval,

     restoreContent(historical,current){
       // Numbered hierarchy and effective/source equipment are protected provenance.
       // Show these retained rows in the preview instead of silently deleting them.
       const retain=<R extends {id:string}>(before:R[],now:R[])=>{for(const row of now)if(!before.some(old=>old.id===row.id))before.push(cloneDraft(row));};
       historical.equipment=historical.equipment.filter(row=>!retired(control,row.id));
       retain(historical.categories,current.categories);retain(historical.subcategories,current.subcategories);retain(historical.groups,current.groups);
       for(const row of current.equipment)if(!historical.equipment.some(old=>old.id===row.id)&&
         (row.sourceRow||row.effectiveAt||active?.equipment.some(e=>e.id===row.id)))historical.equipment.push(cloneDraft(row));
       return historical;
     },
     semantic:content=>({...content,issues:content.issues.map(({resolvedAt:_at,resolvedBy:_by,resolvedById:_id,...issue})=>issue)}),
     structure(content,previous){
       if(lockedDateChanges((active?.equipment||[]).filter(row=>!checked.has(row.id)||content.equipment.some(candidate=>candidate.id===row.id)),content.equipment,state.values.pieceCalibrationLedger).length)throw new DraftConflict('CALIBRATION_DATES_LOCKED',422);
       const removed=previous.equipment.filter(row=>!content.equipment.some(next=>next.id===row.id));
       if(removed.length){
         const references=(value:unknown,id:string):boolean=>!!value&&typeof value==='object'&&(Array.isArray(value)?value.some(row=>references(row,id)):Object.entries(value).some(([key,row])=>['equipmentId','sourceEquipmentId','targetEquipmentId','activeEquipmentId'].includes(key)&&row===id||typeof row==='object'&&references(row,id)));
         for(const row of removed){
           if(checked.has(row.id))continue;
           if(row.id!==removableFixture&&control.versions.some(v=>(v.status==='approved'||v.history?.some(e=>e.action==='approved'||e.action==='approve'))&&v.equipment.some(e=>e.id===row.id)))throw new DraftConflict('EFFECTIVE_EQUIPMENT_DELETE_FORBIDDEN',422);
           if((fixtureStandards?fixtureStandards.historicalIds.has(row.id):['qualityMasterControl','iqcMasterControl','ipqcCMasterControl','ipqcABMasterControl'].some(key=>references(parse(state.values[key],{}),row.id)))||references(control.pendingReplacements,row.id))throw new DraftConflict('EQUIPMENT_STILL_REFERENCED',422);
         }
       }
       try{Object.assign(content,checkedSnapshot(asVersion(previous),content,true,true,checked));}catch(e){throw new DraftConflict(e instanceof Error?e.message:'INVALID_STRUCTURE',422);}
       for(const issue of content.issues){const prior=previous.issues.find(i=>i.id===issue.id);if(prior&&(issue.status!==prior.status||issue.resolution!==prior.resolution)){issue.resolvedBy=base.actor.name;issue.resolvedById=base.actor.id;issue.resolvedAt=base.at;}}
     },
     validate(content){checkRemoval(content);const available=new Map(content.equipment.map(e=>[e.id,e]));return[
       ...submitProblems(asVersion(content),active).map(p=>({kind:p.blocking?'error' as const:'missing' as const,path:['equipment',{id:p.id},p.field],message:p.message})),
        ...lockedDateChanges(active?.equipment||[],content.equipment,state.values.pieceCalibrationLedger).map(id=>({kind:'error' as const,path:['equipment',{id}],message:'CALIBRATION_DATES_LOCKED'})),
       ...[...(ordinaryEffective??referenced)].filter(id=>!available.has(id!)||available.get(id!)?.enabled===false).map(id=>({kind:'error' as const,path:['equipment',{id:id!}],message:'EQUIPMENT_STILL_REFERENCED'}))];}
   };
 },
 apply(control,command,context){
   const flow=control.workflow!;if(flow.receipts[command.operationId])return applyDraftCommand(flow,command,context);
   if(command.action==='save'&&command.moduleAction==='save-local-v1'){
     if(!context.allowed('edit'))throw new DraftConflict('FORBIDDEN',403);
     if(!Array.isArray(command.patches)||!Array.isArray(command.guards))throw new DraftConflict('INVALID_EQUIPMENT_LOCAL_SAVE',422);
     const parentGuard=(key:keyof EquipmentSnapshot,id:unknown)=>{if(typeof id!=='string')throw new DraftConflict('INVALID_PATCH',422);if(flow.working[key].some(row=>row.id===id)&&!command.guards!.some(g=>stableDraftJSON(g.path)===stableDraftJSON([key,{id}])))throw new DraftConflict('DEPENDENCY_GUARD_REQUIRED',422);};
     for(const patch of command.patches){const key=patch.path[0],row=patch.op==='insert'?patch.value:typeof patch.path[1]==='object'&&typeof key==='string'&&Object.hasOwn(fields,key)?flow.working[key as keyof EquipmentSnapshot].find(row=>row.id===(patch.path[1] as {id:string}).id):null;
       if(!row||patch.op!=='insert'&&!(typeof patch.path[2]==='string'&&['groupId','categoryId','subcategoryId'].includes(patch.path[2])))continue;
       const value=(patch.op==='set'?{...row,[patch.path[2] as string]:patch.value}:row) as Record<string,unknown>;
       if(key==='equipment')parentGuard('groups',value.groupId);
       if(key==='groups'){parentGuard('categories',value.categoryId);parentGuard('subcategories',value.subcategoryId);}
       if(key==='subcategories')parentGuard('categories',value.categoryId);
     }
     // Stage allocation, guarded edits and Save in memory; the route persists one CAS.
     const staged={...control,reservedMarks:cloneDraft(control.reservedMarks)},fingerprint=context.commandFingerprint||stableDraftJSON(command);
     const applied=applyVerified(staged,{...command,action:'apply',moduleAction:undefined},{...context,commandFingerprint:fingerprint});
     if(applied instanceof Promise)throw new DraftConflict('INVALID_ADAPTER');
     applied.state.receipts=flow.receipts;applied.state.sequences=flow.sequences;
     const result=applyDraftCommand(applied.state,{...command,expectedRevision:undefined},{...context,commandFingerprint:fingerprint});
     control.reservedMarks=staged.reservedMarks;control.reservedCategoryCodes=staged.reservedCategoryCodes;
     return result;
   }
   if(command.moduleAction)throw new DraftConflict('INVALID_MODULE_ACTION',422);
   if(command.action!=='apply'){
     const result=applyDraftCommand(flow,command,context);
     if(command.action==='approve'&&command.caseId&&checked.size){
       const remaining=new Set(result.state.active.content.equipment.map(row=>row.id));
       for(const id of checked)if(!remaining.has(id))control.catalogRemovals={...control.catalogRemovals,[id]:command.caseId};
     }
     if(command.action==='approve'&&grant&&command.caseId&&(context as RemovalContext).removableFixture===grant.pieceId&&
        !result.state.active.content.equipment.some(row=>row.id===grant.pieceId)){
       control.fixtureRemovals={...control.fixtureRemovals,[grant.pieceId]:{caseId:command.caseId,creationCaseId:grant.creationCaseId,
         programCommit:grant.programCommit,...(grant.resetCheckpoints?{resetCheckpoints:[...grant.resetCheckpoints],ledgerSha256:grant.ledgerSha256}:{})}};
     }
     return result;
   }
   const patches:DraftPatch[]=cloneDraft(command.patches||[]);
   for(const p of patches){const [collection,entity,field]=p.path;if(typeof collection!=='string'||!Object.hasOwn(fields,collection))throw new DraftConflict('INVALID_COLLECTION',422);
     const rows=flow.working[collection as keyof EquipmentSnapshot];
     if(p.op==='insert'){
       if(p.path.length!==1||collection==='issues')throw new DraftConflict('INVALID_INSERT',422);
       if(collection==='equipment'){
         const row=p.value as Equipment;if(retired(control,row.id))throw new DraftConflict('ENTITY_ID_RESERVED',422);const code=String(row.assetCode||'').trim().toUpperCase();reserveMarks(control,context.allocationIndex?.equipment||control.versions.flatMap(v=>v.equipment));reserveMarks(control,flow.working.equipment);
         if(row.sourceRow||row.effectiveAt||row.photoSource)throw new DraftConflict('SOURCE_PROVENANCE_PROTECTED',422);
         try {
           row.pieceMark=Object.hasOwn(row,'pieceMark') ? manualPieceMark(row.pieceMark) : nextPieceMark(control,code);
         } catch(error) { throw new DraftConflict(error instanceof Error ? error.message : 'EQUIPMENT_PIECE_REQUIRED',422); }
         row.assetCode=code;reserveMarks(control,[row]);
       }
       if(collection==='categories'){
         const reserved=new Set([...(control.reservedCategoryCodes||[]),...(context.allocationIndex?context.allocationIndex.categories.map(c=>c.code):control.versions.flatMap(v=>(v.categories||[]).map(c=>c.code))),...flow.working.categories.map(c=>c.code)]);
         const maximum=Math.max(0,...[...reserved].map(c=>Number(c.match(/^C(\d+)$/)?.[1])||0));p.value.code='C'+String(maximum+1).padStart(2,'0');control.reservedCategoryCodes=[...reserved,String(p.value.code)];
       }
     }else{
       if(!entity||typeof entity==='string'||!rows.some(r=>r.id===entity.id))throw new DraftConflict('ENTITY_REMOVED_OR_AMBIGUOUS');
       if(p.op==='remove'){
         if(collection==='issues'||p.path.length!==2)throw new DraftConflict('SOURCE_PROVENANCE_PROTECTED',422);
         if(collection==='equipment'&&!checked.has(entity.id)&&entity.id!==(context as RemovalContext).removableFixture&&effectiveVersion(control)?.snapshot.equipment.some(e=>e.id===entity.id))throw new DraftConflict('EFFECTIVE_EQUIPMENT_DELETE_FORBIDDEN',422);
       }else if(p.op!=='set'||p.path.length!==3||typeof field!=='string'||!fields[collection as keyof EquipmentSnapshot].includes(field))throw new DraftConflict('UNSUPPORTED_ITEM_PATCH',422);
       if (collection==='equipment' && p.op==='set' && (field==='assetCode'||field==='pieceMark')) {
         for (const key of ['assetCode','pieceMark']) if (!command.guards?.some(g=>stableDraftJSON(g.path)===stableDraftJSON([collection,entity,key]))) throw new DraftConflict('DEPENDENCY_GUARD_REQUIRED',422);
       }
       if(!(command.guards||[]).some(g=>stableDraftJSON(g.path)===stableDraftJSON(p.path)))throw new DraftConflict('DEPENDENCY_GUARD_REQUIRED',422);
     }
   }
   const applied=applyDraftCommand(flow,{...command,patches},{...context,commandFingerprint:context.commandFingerprint||stableDraftJSON(command)});
   for (const patch of patches) {
     const [collection,entity,field]=patch.path;
     if (collection!=='equipment'||typeof entity!=='object'||(field!=='assetCode'&&field!=='pieceMark')) continue;
     const before=flow.working.equipment.find(row=>row.id===entity.id),after=applied.state.working.equipment.find(row=>row.id===entity.id);
     if (before && after) reserveMarks(control,[before,after]);
   }
   return applied;
 }
};
 const applyVerified=adapter.apply;
 adapter.apply=(control,command,context)=>{
   const flow=control.workflow;
   if(!flow||flow.receipts[command.operationId]||!['apply','save','submit','approve','restore'].includes(command.action))return applyVerified(control,command,context);
   const explicit=new Set((command.patches??[]).flatMap(p=>p.op==='remove'&&p.path[0]==='equipment'&&typeof p.path[1]==='object'?[p.path[1].id]:[]));
   const ids=new Set(explicit);
   const proposed=command.action==='approve'?flow.cases.find(c=>c.id===command.caseId)?.content:
     command.action==='submit'?flow.saved?.content:command.action==='restore'?undefined:flow.working;
   if(proposed)for(const row of effectiveVersion(control)?.snapshot.equipment??[])if(!proposed.equipment.some(e=>e.id===row.id))ids.add(row.id);
   if(command.action==='restore'){
     const save=flow.saves.find(s=>s.id===command.restoreSaveId);
     if(save&&context.restoreContent){
       const after=context.restoreContent(cloneDraft(save.content),flow.working);
       for(const r of flow.working.equipment)if(!after.equipment.some(e=>e.id===r.id))ids.add(r.id);
     }
   }
   // The independently granted TEST exception has its own lineage, expiry and commit fence.
   if(grant&&ids.has(grant.pieceId)){
     if((context as RemovalContext).removableFixture!==grant.pieceId)throw new DraftConflict('EFFECTIVE_EQUIPMENT_DELETE_FORBIDDEN',422);
     ids.delete(grant.pieceId);
   }
   if(ids.size){
     const role=command.action==='apply'||command.action==='restore'?'edit':command.action;
     if(!context.allowed('view')||!context.allowed(role))throw new DraftConflict('FORBIDDEN',403);
     if(!contextState)throw new DraftConflict('EQUIPMENT_REFERENCES_UNVERIFIED',503);
     return verifiedEquipmentUsage(contextState,ids,command.action as 'apply'|'save'|'submit'|'approve'|'restore').then(evidence=>{
     for(const reason of evidence.blocked.values())throw new DraftConflict('EQUIPMENT_USED_'+reason,422);
     checked=ids;ordinaryEffective=evidence.effectiveIds;
       return applyVerified(control,command,context);
     });
   }
   return applyVerified(control,command,context);
 };
 return adapter;
}
export const equipmentWorkflowAdapter=equipmentWorkflowForRequest();
