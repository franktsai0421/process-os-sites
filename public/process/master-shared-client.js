(function(host){
  'use strict';
  const copy=value=>JSON.parse(JSON.stringify(value)),equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const t=(zh,vi)=>document.documentElement.lang==='vi'?vi:zh;
  host.createMasterSharedBridge=({control,onChange,processLocalSave=false})=>{
    const clients=new Map(),clientOwners=new Map(),bases=new Map(),generations=new Map(),permissions=new Map(),readTokens=new Map(),readOwners=new Map();let busy=false;
    const pageScopes=new Map([['AB.catalog','AB'],['C.catalog','C'],['LINES','LINES']]);
    const readOnlyLeases=new Map(),approvedLineReferences=new Map();
    const nativeCatalogReferences=scope=>control.linesDraftLayout==='lines-v1'&&control.pageDraftLayout===undefined&&['AB','C'].includes(scope);
    function routeLines(scope){
      const reference=approvedLineReferences.get(scope);
      return reference && ownerMatches(reference.owner) ? reference.lines : [];
    }
    const approvedOwnerReads=new Map();
    // A signed owner read can supersede this tab's older entry projection. A newer
    // bootstrap or a delivery/account change retires it without touching any owner data.
    function approvedOwner(scope){
      const read=approvedOwnerReads.get(scope),sync=host.ProcessSync;
      return read&&ownerMatches(read.owner)&&read.revision>=Math.max(sync?.revision||0,sync?.catalogRevision||0)?read.content:null;
    }
    async function refreshRestoredLines(before,after,revision){
      const sync=host.ProcessSync;
      if(!before||!after||!sync?.deliveryProjection||!sync.refreshApprovedCatalog)return;
      const restored=['AB','C'].some(part=>(before[part]?.lines||[]).some(line=>{
        const active=new Set((after[part]?.lines||[]).find(next=>next.code===line.code)?.stages.filter(stage=>stage.active!==false).map(stage=>stage.code));
        return line.stages.some(stage=>stage.active===false&&active.has(stage.code));
      }));
      if(!restored)return;
      // The entry catalog intentionally omitted dormant product/group links. Read their approved composition once after restoration.
      try{await sync.refreshApprovedCatalog(revision);}
      catch(error){if(error.status===401||error.message==='DELIVERY_SUPERSEDED')throw error;throw Error(t('工段已核准；請重新載入以取得最新產品與類別路線。','Công đoạn đã được duyệt; tải lại để xem tuyến sản phẩm và nhóm mới nhất.'));}
    }
    function assertWritable(scope){const lease=readOnlyLeases.get(scope);if(lease&&ownerMatches(lease.owner))throw Object.assign(Error('APPROVED_HISTORY_READ_ONLY'),{notSent:true});}
    function holdReadOnly(scope){const lease={owner:captureOwner()};readOnlyLeases.set(scope,lease);readOwners.delete(scope);return Object.freeze({release(){if(readOnlyLeases.get(scope)===lease)readOnlyLeases.delete(scope);}});}
    const localScopes=new Set(['AB','C',...(processLocalSave?['PROCESS']:[])]),locals=new Map(),stateRevisions=new Map(),firstUse=new Set();let processSaving=false,processSave=null;
    const client=scope=>{const actor=host.ProcessSync?.identity?.id;if(!actor)throw Error('LOGIN_REQUIRED');const key=actor+':'+scope;
      if((scope==='PROCESS'||localScopes.has(scope)||pageScopes.has(scope))&&clients.has(key)&&(!ownerMatches(clientOwners.get(key))||clients.get(key).isRuntimeCurrent?.()===false||(localScopes.has(scope)||pageScopes.has(scope))&&clients.get(key).isBeginRuntimeCurrent?.()===false)){clients.delete(key);clientOwners.delete(key);readTokens.delete(key);}
      if(!clients.has(key)){clients.set(key,host.createSharedDraftClient({endpoint:(pageScopes.has(scope)?'/api/master/pages?scope='+pageScopes.get(scope):'/api/master/workflow?scope='+encodeURIComponent(scope))+'&caseMetadata=1',legacyArchive:true,actorId:actor,headers:()=>host.ProcessSync?.platformHeaders?.()||{'Content-Type':'application/json'},...(scope==='PROCESS'?{externalDurableBounded:{scope:'PROCESS'},...(processLocalSave?{durableBegin:true,allowUnknownDeparture:true,guardAccessResults:true,processLocalSave:true}:{})}:localScopes.has(scope)||pageScopes.has(scope)?{durableBegin:true,allowUnknownDeparture:true,guardAccessResults:true}:{})}));if(scope==='PROCESS'||localScopes.has(scope)||pageScopes.has(scope))clientOwners.set(key,captureOwner());}return clients.get(key);
    };
    let processIntakeObserver=null,processIntakePending=null;
    const intakeAvailable=()=>firstUse.has('PROCESS')&&host.ProcessSync?.identity?.id==='frank'&&
      !!flow('PROCESS')&&!flow('PROCESS').pendingId&&permissions.get('PROCESS')?.edit===true&&permissions.get('PROCESS')?.save===true;
    function updateProcessIntake(){
      if(!intakeAvailable()){processIntakeObserver?.stop();processIntakeObserver=null;return;}
      if(processIntakeObserver){processIntakeObserver.sync();return;}
      if(processIntakePending)return;
      processIntakePending=import('./rebuild-process-v10-intake.mjs').then(({observeProcessV10Intake})=>{
        if(!intakeAvailable())return;
        processIntakeObserver=observeProcessV10Intake({eligible:intakeAvailable,
          save:(input,photo)=>execute('PROCESS','save',{moduleAction:photo?'rebuild-process-v10-photo':'rebuild-process-v10-stage',input}),
          recover:()=>recover('PROCESS'),pending:()=>client('PROCESS').hasUnknown(),
          seal:async()=>{const result=await client('PROCESS').sealPrivateProcessPhotoUnknown();if(result?.control)adopt('PROCESS',result);return result;},
          repaint:()=>host.repaintProcessMasterPage?.(),message:error=>host.sharedDraftErrorMessage?.(error)||error.message});
      }).finally(()=>{processIntakePending=null;});
      processIntakePending.catch(error=>console.error('[process-v10-intake]',error.name));
    }
    const flow=scope=>control.workflowScopes?.[scope];
    const draft=scope=>control.versions.find(v=>v.scope===scope&&v.status==='draft');
    function adopt(scope,result){if(!result.control)return;
      if((localScopes.has(scope)||pageScopes.has(scope))&&Number.isSafeInteger(result.revision)){if(result.revision<(stateRevisions.get(scope)??-1))return;stateRevisions.set(scope,result.revision);}
      const c=result.control;
      if(c.rebuildFirstUse===true)firstUse.add(scope);
      else firstUse.delete(scope);
      control.versions=control.versions.filter(v=>v.scope!==scope).concat(c.versions.map(v=>({...v,scope,warnings:v.warnings||[]})));
      const active=c.versions.find(v=>v.id===c.activeVersionId);if(active)control.active[scope]=copy(active.snapshot);
      if((pageScopes.has(scope)||nativeCatalogReferences(scope))&&active?.status==='approved'&&Number.isSafeInteger(result.revision)){
        approvedOwnerReads.set(scope,{owner:captureOwner(),revision:result.revision,content:control.active[scope]});
      }
      if(c.workflow)control.workflowScopes={...control.workflowScopes,[scope]:c.workflow};
      if(nativeCatalogReferences(scope)||c.rebuildFirstUse===true){
        if(Array.isArray(c.references?.lines))approvedLineReferences.set(scope,{owner:captureOwner(),lines:c.references.lines});
        else approvedLineReferences.delete(scope);
      }
      if(control.linesDraftLayout===undefined&&pageScopes.has(scope)){for(const part of ['AB','C']){const catalog=control.active[part+'.catalog'],lines=control.active.LINES?.[part]?.lines;if(catalog)control.active[part]={...control.active[part],...copy(catalog)};if(lines)control.active[part]={...control.active[part],lines:copy(lines)};}}
      bases.set(scope,copy(c.workflow?.working||draft(scope)?.snapshot||active?.snapshot||{}));generations.set(scope,c.workflow?.generation);
      if(scope==='PROCESS')updateProcessIntake();
      const local=locals.get(scope),version=draft(scope);if(local&&ownerMatches(local.owner)&&version){if(scope==='PROCESS')local.snapshot=projectLocal(c.workflow.working,local.batches);version.snapshot=copy(local.snapshot);}
    }
    async function load(scope){const loadOwner=captureOwner(),actor=host.ProcessSync?.identity,key=actor?.id+':'+scope,current=flow(scope),owner={};readOwners.set(scope,owner);
      let result;try{
        const c=client(scope),reference=approvedLineReferences.get(scope);
        // A conditional read cannot repopulate a projection retired with the previous view.
        const token=(nativeCatalogReferences(scope)||firstUse.has(scope))&&(!reference||!ownerMatches(reference.owner))?'':readTokens.get(key)||(current?current.generation+':'+current.revision:'');
        result=await c.read(token);
      }
      catch(error){if(!ownerMatches(loadOwner)||readOwners.get(scope)!==owner)return{unchanged:true,permissionsChanged:false};throw error;}
      if(!ownerMatches(loadOwner))return{unchanged:true,permissionsChanged:false};
      if(readOwners.get(scope)!==owner)return{unchanged:true,permissionsChanged:false};
      if(result.revision!==undefined)readTokens.set(key,'state:'+result.revision);
      const permissionsChanged=!equal(permissions.get(scope),result.permissions);if(result.permissions)permissions.set(scope,result.permissions);adopt(scope,result);return{...result,permissionsChanged};}
    // Recovery-enabled name Apply uses the same transport/attribution path,
    // but exposes preparation so a receipt-only local marker precedes dispatch.
    const preparedPatches=new WeakMap();
    const captureOwner=()=>({actor:host.ProcessSync?.identity,epoch:host.ProcessSync?.identityGeneration?.(),delivery:host.ProcessSync?.captureDelivery?.()});
    const ownerMatches=pin=>pin.actor===host.ProcessSync?.identity&&pin.epoch===host.ProcessSync?.identityGeneration?.()&&(!pin.delivery||host.ProcessSync?.isCurrentDelivery?.(pin.delivery)!==false);
    const captureVersion=scope=>({generation:flow(scope)?.generation,revision:flow(scope)?.revision});
    function requireRecoveryVersion(scope,pin,next){
      const current=flow(scope);
      // Identity alone does not own a workflow: a new generation or a newer
      // poll may arrive while this request is pending. Never adopt backwards.
      if(!pin.generation||current?.generation!==pin.generation||next?.generation!==pin.generation||!Number.isSafeInteger(pin.revision)||!Number.isSafeInteger(current.revision)||!Number.isSafeInteger(next.revision)||next.revision<Math.max(pin.revision,current.revision))throw Error('RECOVERY_READBACK_REQUIRED');
    }
    function preparePatch(scope,patches,guards=[]){assertWritable(scope);
      const current=flow(scope);if(!current)throw Error('BEGIN_REQUIRED');
      const c=client(scope);if(c.permission('edit')!==true)throw Object.assign(Error('FORBIDDEN'),{notSent:true});if(current.pendingId)throw Object.assign(Error('PENDING_LOCKED'),{notSent:true});
      const command=c.prepareRecovery(current.generation,{patches,guards});
      preparedPatches.set(command,{scope,client:c,owner:captureOwner(),generation:current.generation,revision:current.revision,raw:JSON.stringify(command)});return command;
    }
    function rejectionCapability(scope,command){
      const pin=preparedPatches.get(command);if(!pin||pin.scope!==scope||!ownerMatches(pin.owner)||flow(scope)?.generation!==pin.generation||JSON.stringify(command)!==pin.raw)throw Object.assign(Error('ACCOUNT_CHANGED_REOPEN_REQUIRED'),{notSent:true});
      return pin.client.rejectionCapability(command);
    }
    function rejectionClient(scope,command){const pin=preparedPatches.get(command);if(!pin||pin.scope!==scope||!ownerMatches(pin.owner)||JSON.stringify(command)!==pin.raw)throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');return pin.client;}
    const hasConfirmedRejection=(scope,command)=>rejectionClient(scope,command).hasConfirmedRejection(command);
    const isConfirmedRejection=(scope,error,command)=>rejectionClient(scope,command).isConfirmedRejection(error,command);
    const finalizeRejected=(scope,command)=>rejectionClient(scope,command).finalizeRejected(command);
    function dispatchPreparedPatch(scope,command,dispatchOptions){assertWritable(scope);
      const pin=preparedPatches.get(command);
      if(!pin||pin.scope!==scope||!ownerMatches(pin.owner)||flow(scope)?.generation!==pin.generation)throw Object.assign(Error('ACCOUNT_CHANGED_REOPEN_REQUIRED'),{notSent:true});
      if(JSON.stringify(command)!==pin.raw)throw Object.assign(Error('OPERATION_ID_PAYLOAD_MISMATCH'),{notSent:true});
      if(pin.flight)return pin.flight;readOwners.delete(scope);
      pin.flight=pin.client.sendPrepared(command,dispatchOptions);void pin.flight.then(result=>{pin.response=result;},()=>{});return pin.flight;
    }
    async function finishPreparedPatch(scope,command,result){
      const pin=preparedPatches.get(command);if(!pin||pin.scope!==scope||result!==pin.response||!pin.flight)throw Error('PREPARED_RESPONSE_REQUIRED');
      if(pin.promise)return pin.promise;
      pin.promise=(async()=>{
        if(!ownerMatches(pin.owner)||flow(scope)?.generation!==pin.generation)throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
        const fresh=result.control?result:await pin.client.read();
        if(!ownerMatches(pin.owner))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
        requireRecoveryVersion(scope,pin,fresh.control?.workflow);
        readOwners.delete(scope);readTokens.delete(pin.owner.actor?.id+':'+scope);adopt(scope,fresh);
        return {...result,control:fresh.control};
      })();return pin.promise;
    }
    async function sendPreparedPatch(scope,command,dispatchOptions){const result=await dispatchPreparedPatch(scope,command,dispatchOptions);return finishPreparedPatch(scope,command,result);}
    async function patch(scope,patches,guards=[]){assertWritable(scope);
      if(scope==='PROCESS'&&processLocalSave)return localPatch(scope,patches,guards);
      if(!flow(scope))throw Error('BEGIN_REQUIRED');
      const actor=host.ProcessSync?.identity,epoch=host.ProcessSync?.identityGeneration?.(),delivery=host.ProcessSync?.captureDelivery?.();
      readOwners.delete(scope);
      const c=client(scope),result=await c.command(flow(scope).generation,'apply',{patches,guards});
      const fresh=result.control?result:await c.read();if(actor!==host.ProcessSync?.identity||epoch!==host.ProcessSync?.identityGeneration?.()||delivery&&host.ProcessSync?.isCurrentDelivery?.(delivery)===false)throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      readOwners.delete(scope);readTokens.delete(actor?.id+':'+scope);adopt(scope,fresh);return result;
    }
    async function readRecovery(scope){
      const pin=captureOwner(),version=captureVersion(scope),c=client(scope),result=await c.read();
      if(!ownerMatches(pin))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      if(!result.control?.workflow||!result.permissions)throw Error('RECOVERY_READBACK_REQUIRED');
      requireRecoveryVersion(scope,version,result.control.workflow);
      readOwners.delete(scope);readTokens.delete(pin.actor?.id+':'+scope);permissions.set(scope,result.permissions);adopt(scope,result);return result;
    }
    async function receiptRecovery(scope,reference){
      const pin=captureOwner(),version=captureVersion(scope),c=client(scope),result=await c.receipt(reference.operationId,reference.generation);
      if(!ownerMatches(pin))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      const r=result?.receipt;
      if(r?.operationId!==reference.operationId||r.generation!==reference.generation||r.generation!==version.generation||!Number.isSafeInteger(r.revision)||typeof r.unchanged!=='boolean')throw Error('RECOVERY_READBACK_REQUIRED');
      requireRecoveryVersion(scope,version,flow(scope));
      const verified=c.isVerifiedReadback?.(result)===true,readback=verified?result:await readRecovery(scope);if(!ownerMatches(pin))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      const f=readback.control.workflow;requireRecoveryVersion(scope,version,f);
      if(f.generation!==r.generation||f.revision<r.revision)throw Error('RECOVERY_READBACK_REQUIRED');
      if(verified){readOwners.delete(scope);readTokens.delete(pin.actor?.id+':'+scope);permissions.set(scope,readback.permissions);adopt(scope,readback);}
      return {...result,control:readback.control,permissions:readback.permissions};
    }
    function identify(value,previous){
      if(Array.isArray(value)){
        // First-match indexes preserve the legacy lookup rules without scanning
        // every previous product once for each current product on every Apply.
        const ids=new Map(),codes=new Map(),groups=new Map();
        for(const p of previous||[]){if(!p||typeof p!=='object')continue;if(!ids.has(p.id))ids.set(p.id,p);if(!codes.has(p.code))codes.set(p.code,p);if(!groups.has(p.line))groups.set(p.line,new Map());const names=groups.get(p.line);if(!names.has(p.name))names.set(p.name,p);}
        for(const row of value)if(row&&typeof row==='object'){
          const old=row.id?ids.get(row.id):row.code?codes.get(row.code):groups.get(row.line)?.get(row.name);
          row.id ||= old?.id||crypto.randomUUID();identify(row,old);
        }
      }else if(value&&typeof value==='object')for(const [key,next]of Object.entries(value))if(key==='products'||key==='lines'||key==='categoryGroups'||key==='stages'&&Array.isArray(next)&&next.some(r=>typeof r==='object'))identify(next,previous?.[key]);
    }
    function diff(before,after,path=[],patches=[],guards=[]){
      if(equal(before,after))return{patches,guards};
      if(Array.isArray(before)&&Array.isArray(after)&&[...before,...after].every(r=>r&&typeof r==='object'&&typeof r.id==='string')){
        const old=new Map(before.map(r=>[r.id,r])),next=new Map(after.map(r=>[r.id,r]));
        for(const [id,row]of old)if(!next.has(id)){const p=[...path,{id}];patches.push({op:'remove',path:p});guards.push({path:p,value:row});}
        for(const [id,row]of next)if(!old.has(id))patches.push({op:'insert',path,value:row});else diff(old.get(id),row,[...path,{id}],patches,guards);
        // Persist order only when membership is unchanged; inserted rows retain stable identities.
        if(before.length===after.length&&before.every(r=>next.has(r.id))&&!equal(before.map(r=>r.id),after.map(r=>r.id))){patches.push({op:'order',path,ids:after.map(r=>r.id)});guards.push({path,value:before});}
      }else if(before&&after&&typeof before==='object'&&typeof after==='object'&&!Array.isArray(before)&&!Array.isArray(after)){
        for(const key of Object.keys(after))if(key!=='id')diff(before[key],after[key],[...path,key],patches,guards);
      }else{patches.push({op:'set',path,value:after});guards.push({path,value:before});}
      return{patches,guards};
    }
    function localValue(snapshot,path){let value=snapshot;for(const part of path)value=typeof part==='string'?value?.[part]:value?.find(row=>row.id===part.id);return value;}
    function projectLocal(snapshot,batches){const next=copy(snapshot);for(const batch of batches)for(const p of batch.patches){const parent=localValue(next,p.path.slice(0,-1)),last=p.path.at(-1);if(p.op==='insert'){const list=localValue(next,p.path);if(Array.isArray(list)&&!list.some(row=>row.id===p.value.id))list.push(copy(p.value));}else if(p.op==='order'){const list=localValue(next,p.path);if(Array.isArray(list)){const order=new Map(p.ids.map((id,i)=>[id,i]));list.sort((a,b)=>(order.get(a.id)??p.ids.length)-(order.get(b.id)??p.ids.length));}}else if(parent){if(typeof last==='string')parent[last]=p.value===undefined?undefined:copy(p.value);else if(Array.isArray(parent)){const i=parent.findIndex(row=>row.id===last.id);if(i>=0&&p.op==='remove')parent.splice(i,1);}}}return next;}
    function localPatch(scope,patches,guards=[]){assertWritable(scope);
      const current=flow(scope),c=client(scope),previous=locals.get(scope),owner=previous?.owner||captureOwner();
      if(scope!=='PROCESS')throw Error('PROCESS_LOCAL_SCOPE_REQUIRED');if(!current)throw Error('BEGIN_REQUIRED');
      if(!ownerMatches(owner)||previous&&previous.generation!==current.generation)throw Error('STALE_GENERATION');
      if(c.hasUnknown()&&!processSaving)throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');if(c.permission('edit')!==true)throw Error('FORBIDDEN');if(current.pendingId)throw Error('PENDING_LOCKED');
      const before=previous?.snapshot||current.working;
      for(const g of guards)if(!equal(localValue(before,g.path),g.value))throw Error('DEPENDENCY_CHANGED_RECONFIRM');
      if(!patches.length)return null;const batch=copy({patches,guards}),batches=[...(previous?.batches||[]),batch],snapshot=projectLocal(before,[batch]);
      locals.set(scope,{owner,generation:current.generation,base:previous?.base||copy(current.working),snapshot,batches});draft(scope).snapshot=copy(snapshot);return {local:true};
    }
    const localDirty=scope=>!!locals.get(scope)?.batches.length;
    const unsavedLocal=scope=>localDirty(scope)||scope==='PROCESS'&&processLocalSave&&(host.ProcessMasterVersioning?.departureNames.dirty()||host.ProcessEquipment?.hasUnappliedChanges?.());
    function isLocalProcessInsert(kind,key){
      const local=locals.get('PROCESS'),current=flow('PROCESS');
      if(!local||!ownerMatches(local.owner)||local.generation!==current?.generation||!['template','equipment'].includes(kind))return false;
      const collect=snapshot=>Object.values(snapshot||{}).flatMap(list=>list.flatMap(row=>kind==='template'?[row]:row.equipment||[]));
      const matches=row=>kind==='template'?(row.catalogKey||row.presetKey||row.id)===key:row.id===key;
      if(collect(current.working).some(matches))return false;
      const inserted=new Set(local.batches.flatMap(batch=>batch.patches.flatMap(p=>p.op!=='insert'?[]:kind==='template'&&p.path.length===1?[p.value.id]:kind==='equipment'&&p.path.at(-1)==='equipment'?[p.value.id]:kind==='equipment'&&p.path.length===1?(p.value.equipment||[]).map(row=>row.id):[])));
      const targets=collect(local.snapshot).filter(matches);return targets.length>0&&targets.every(row=>inserted.has(row.id));
    }
    function productReferenceCode(scope,product){const existing=flow(scope)?.working?.products?.find(p=>p.id===product?.id);if(existing)return existing.code;return locals.get(scope)?.batches.some(b=>b.patches.some(p=>p.op==='insert'&&p.path.length===1&&p.path[0]==='products'&&p.value.id===product?.id))?null:product?.code;}

    function discardLocal(scope){locals.delete(scope);const version=draft(scope);if(version&&flow(scope))version.snapshot=copy(flow(scope).working);}
    function stageLocal(scope){assertWritable(scope);
      const current=flow(scope),c=client(scope);if(!current)throw Error('BEGIN_REQUIRED');
      if(c.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
      if(c.permission('edit')!==true)throw Error('FORBIDDEN');if(current.pendingId)throw Error('PENDING_LOCKED');
      const previous=locals.get(scope),owner=previous?.owner||captureOwner();
      if(!ownerMatches(owner)||previous&&previous.generation!==current.generation)throw Error('STALE_GENERATION');
      const before=previous?.snapshot||bases.get(scope)||current.working,next=copy(draft(scope).snapshot);identify(next,before);
      const batch=diff(before,next);if(!batch.patches.length)return null;
      if(scope!=='PROCESS'&&batch.patches.some(p=>p.path[0]==='categoryGroups'&&(p.path.at(-1)==='defaultStages'||p.op==='insert')))batch.guards.push({path:['products'],value:copy(before.products)},{path:['lines'],value:copy(before.lines)});
      locals.set(scope,{owner,generation:current.generation,snapshot:next,batches:[...(previous?.batches||[]),batch]});draft(scope).snapshot=copy(next);
      return {local:true};
    }
    function retireProcessSave(result){
      const pin=processSave;if(!pin)return;
      if(typeof result?.receipt?.operationId!=='string')throw Error('SAVE_READBACK_REQUIRED');
      if(result.receipt.operationId!==pin.operationId)return;
      if(!ownerMatches(pin.owner)||result.receipt.generation!==pin.generation)throw Error('SAVE_READBACK_REQUIRED');
      const remaining=locals.get('PROCESS');
      // This is this runtime's immutable sent prefix, not all current input.
      // A reload has no RAM pin; departure may have abandoned/replaced the local
      // batches. Neither case grants permission to discard or resurrect input.
      if(remaining&&ownerMatches(remaining.owner)&&remaining.generation===pin.generation&&remaining.batches.length>=pin.batches.length&&pin.batches.every((batch,i)=>remaining.batches[i]===batch)){
        const suffix=remaining.batches.slice(pin.batches.length);remaining.batches=suffix;
        if(host.ProcessPageDraftMerge&&pin.intentSnapshot&&pin.acceptedSnapshot){
          // PR #102: late whole-photo setters retain the original intent basis.
          // Rebase only conflict-free suffix intent onto the accepted choice.
          remaining.base=copy(pin.intentSnapshot);
          if(suffix.length){const intent=projectLocal(pin.intentSnapshot,suffix),comparison=host.ProcessPageDraftMerge.compare(pin.intentSnapshot,intent,pin.acceptedSnapshot,'PROCESS');
            if(!comparison.conflicts.length){remaining.base=copy(pin.acceptedSnapshot);remaining.batches=comparison.materialize('mine').filter(batch=>batch.patches.length);}}
        }else remaining.base=copy(result.control.workflow.working);
        if(!remaining.batches.length)discardLocal('PROCESS');
      }
      processSave=null;
    }
    async function saveLocal(scope,detail){assertWritable(scope);
      if(document.querySelector(scope==='PROCESS'?'#equipment-editor-dialog[open]':'#master-edit-dialog[open]'))throw Error('UNAPPLIED_CHANGES_APPLY_REQUIRED');
      const local=locals.get(scope),current=flow(scope),c=client(scope),saveOwner=captureOwner();
      if(!current)throw Error('BEGIN_REQUIRED');
      if(local&&(!ownerMatches(local.owner)||local.generation!==current.generation))throw Error('STALE_GENERATION');
      if(c.permission('save')!==true)throw Error('FORBIDDEN');
      await c.flush();if(!ownerMatches(saveOwner))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      let batches=copy(local?.batches||[]),observed=current;const intentSnapshot=copy(local?.snapshot||current.working);let acceptedSnapshot=copy(current.working);
      if(scope==='PROCESS'&&host.ProcessPageDraftMerge){
        const base=copy(local?.base||current.working),mine=copy(local?.snapshot||current.working),pin=JSON.stringify(local?.batches||[]);
        let settled=false;
        for(let attempt=0;attempt<8;attempt++){
          const fresh=await c.read();if(!ownerMatches(saveOwner))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
          observed=fresh.control?.workflow;if(!observed||observed.generation!==current.generation)throw Error('STALE_GENERATION');
          if(observed.pendingId)throw Error('PENDING_LOCKED');
          if(!fresh.permissions?.view||!fresh.permissions.save||local&&fresh.permissions.edit!==true)throw Error('FORBIDDEN');
          const comparison=host.ProcessPageDraftMerge.compare(base,mine,observed.working,'PROCESS');
          const choice=comparison.conflicts.length?await host.ProcessPageDraftMerge.choose(comparison.conflicts,{current:()=>ownerMatches(saveOwner)}):'mine';
          if(choice==='cancel')return null;if(!ownerMatches(saveOwner))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
          if(JSON.stringify(locals.get(scope)?.batches||[])!==pin)throw Error('UNAPPLIED_CHANGES_APPLY_REQUIRED');
          const checked=comparison.conflicts.length?await c.read():fresh;if(!ownerMatches(saveOwner))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
          if(!equal(checked.control?.workflow,observed))continue;
          if(!checked.permissions?.view||!checked.permissions.save||local&&checked.permissions.edit!==true)throw Error('FORBIDDEN');
          batches=comparison.materialize(choice).filter(batch=>batch.patches.length||batch.guards.length);acceptedSnapshot=projectLocal(observed.working,batches);settled=true;break;
        }
        if(!settled)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
      }
      const command=c.prepare(current.generation,'save',{...detail,...(scope==='PROCESS'?{expectedRevision:observed.revision}:{}),moduleAction:'save-local-v1',patches:batches.flatMap(b=>b.patches),input:{batches}}),owner=captureOwner();
      if(scope==='PROCESS')processSave={operationId:command.operationId,generation:current.generation,owner,batches:local?.batches.slice()||[],intentSnapshot,acceptedSnapshot};
      let result;processSaving=scope==='PROCESS';try{result=await c.sendPrepared(command);}catch(error){if(scope==='PROCESS'&&!c.hasUnknown()&&processSave?.operationId===command.operationId)processSave=null;throw error;}finally{processSaving=false;}
      if(!ownerMatches(owner))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      // Transport validates the original receipt and readback before clearing its
      // durable sent command. Retire its prefix, retaining later/replacement input.
      if(scope==='PROCESS')retireProcessSave(result);else discardLocal(scope);readOwners.delete(scope);readTokens.delete(owner.actor?.id+':'+scope);adopt(scope,result);return result;
    }
    async function execute(scope,action,detail={}){assertWritable(scope);
      if(busy)throw Error('OPERATION_IN_PROGRESS');busy=true;
      const actor=host.ProcessSync?.identity,epoch=host.ProcessSync?.identityGeneration?.(),delivery=host.ProcessSync?.captureDelivery?.();
      const owned=()=>actor===host.ProcessSync?.identity&&epoch===host.ProcessSync?.identityGeneration?.()&&(!delivery||host.ProcessSync?.isCurrentDelivery?.(delivery)!==false);
      readOwners.delete(scope);
      readTokens.delete(host.ProcessSync?.identity?.id+':'+scope);
      try{const c=client(scope);if(localScopes.has(scope)&&action==='submit'&&(unsavedLocal(scope)||document.querySelector(scope==='PROCESS'?'#equipment-editor-dialog[open]':'#master-edit-dialog[open]')))throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');if(localScopes.has(scope)&&action==='apply')return stageLocal(scope);if(c.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
        if(['rebuild-process-v10-stage','rebuild-process-v10-photo'].includes(detail.moduleAction)){
          const current=flow(scope);
          if(scope!=='PROCESS'||!firstUse.has(scope)||action!=='save'||!current||current.pendingId||localDirty(scope)||
             c.permission('edit')!==true||c.permission('save')!==true)throw Error('REBUILD_PROCESS_DRAFT_REQUIRED');
          const command=c.prepare(current.generation,'save',{expectedRevision:current.revision,moduleAction:detail.moduleAction,input:detail.input});
          const result=await c.sendPrepared(command);
          if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
          adopt(scope,result);return result;
        }
        if(detail.moduleAction==='rebuild-ab-v1'||detail.moduleAction==='rebuild-c-v1'){
          const current=flow(scope);
          if(!['AB','C'].includes(scope)||!firstUse.has(scope)||action!=='save'||detail.moduleAction!=='rebuild-'+scope.toLowerCase()+'-v1'||!current||current.saved||unsavedLocal(scope))throw Error('REBUILD_AB_EMPTY_DRAFT_REQUIRED');
          const command=c.prepare(current.generation,'save',{expectedRevision:current.revision,moduleAction:detail.moduleAction,input:detail.input});
          const result=await c.sendPrepared(command);
          if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
          adopt(scope,result);return result;
        }
        if(localScopes.has(scope)&&action==='save')return await saveLocal(scope,detail);
        if(action==='begin'){const result=await c.begin();if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');readOwners.delete(scope);adopt(scope,result);return result;}
        const before=action==='apply'||action==='save'&&(!flow(scope)||document.querySelector('#master-edit-dialog[open]'))?copy(bases.get(scope)||draft(scope)?.snapshot||{}):null,next=action==='apply'?copy(draft(scope)?.snapshot||before):null,generation=generations.get(scope);
        if(!flow(scope)){const begun=await c.begin();if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');adopt(scope,begun);}
        if(action==='apply'){identify(next,before);detail=diff(before,next);if(!detail.patches.length)return null;
          // A group route update includes every inheriting member. Guard membership
          // too: a concurrent insert must not silently miss the group-wide change.
          if(detail.patches.some(p=>p.path[0]==='categoryGroups'&&(p.path.at(-1)==='defaultStages'||p.op==='insert')))detail.guards.push({path:['products'],value:before.products},{path:['lines'],value:before.lines});
        }
        const formVersion=action==='save'&&document.querySelector('#master-edit-dialog[open]')?draft(scope):null;
        if(action==='save'){await c.flush();if(formVersion&&host.ProcessNavigationForms?.dirty(document.querySelector('#master-edit-dialog[open]')))throw Error('UNAPPLIED_CHANGES_APPLY_REQUIRED');}
        const previousLines=action==='approve'&&scope==='LINES'?flow(scope)?.active.content:null;
        const linkedApproval=action==='approve'&&flow(scope)?.cases.find(row=>row.id===detail.caseId)?.linkedProcess;
        const result=await c.command(generation||flow(scope).generation,action,detail),fresh=result.control?result:await c.read();if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');readOwners.delete(scope);readTokens.delete(host.ProcessSync?.identity?.id+':'+scope);adopt(scope,fresh);
        if(previousLines)await refreshRestoredLines(previousLines,control.active.LINES,fresh.revision);
        if(linkedApproval)await load('PROCESS');
        if(formVersion){const index=control.versions.findIndex(v=>v.id===formVersion.id);if(index>=0)control.versions[index]=formVersion;bases.set(scope,before);generations.set(scope,generation);}
        return result;
      }catch(error){if(action==='apply'&&(error.notSent||error.status&&error.status<500))error.rejectedDraftPaths=detail.patches?.map(patch=>patch.path)||[];throw error;}finally{busy=false;}
    }
    async function submit(scope){assertWritable(scope);if(localScopes.has(scope)&&unsavedLocal(scope))throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');const current=flow(scope),submission=host.captureSharedDraftSubmission(current);
      if(host.ProcessNavigationForms?.dirty(document.querySelector('#master-edit-dialog[open]')))throw Error('UNAPPLIED_CHANGES_APPLY_REQUIRED');
      const generation=current.generation,actor=host.ProcessSync?.identity,epoch=host.ProcessSync?.identityGeneration?.(),delivery=host.ProcessSync?.captureDelivery?.();
      const reason=await host.VersionDraftUI.confirmSubmit(host.VersionDraftUI.reasonFor(draft(scope),current),scope,{masterSnapshot:{dirty:false,changes:host.VersionDraftUI.masterChanges(current.active?.content,current.saved.content)},savedVersion:{id:submission.savedId,revision:submission.expectedRevision,at:current.saved.at,actor:current.saved.actor?.name}});if(!reason)return null;
      if(actor!==host.ProcessSync?.identity||epoch!==host.ProcessSync?.identityGeneration?.()||delivery&&host.ProcessSync?.isCurrentDelivery?.(delivery)===false)throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      if(localScopes.has(scope)&&(unsavedLocal(scope)||document.querySelector(scope==='PROCESS'?'#equipment-editor-dialog[open]':'#master-edit-dialog[open]')))throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');
      if(flow(scope)?.generation!==generation||flow(scope)?.saved?.id!==submission.savedId)throw Error('SAVED_VERSION_CHANGED_RECONFIRM');
      if(flow(scope)?.revision!==submission.expectedRevision)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
      return execute(scope,'submit',{...submission,reason});
    }
    async function review(scope,action,caseId){assertWritable(scope);const c=flow(scope)?.cases.find(row=>row.id===caseId);if(!c)throw Error('CASE_NOT_FOUND');
      if(action==='approve'&&c.linkedProcess&&!confirm(t('此案件同步核准必要 PROCESS 範本。來源 '+c.linkedProcess.baseVersionId+'；新增 '+c.linkedProcess.added.join(', ')+'；刪除 '+c.linkedProcess.removed.join(', ')+'。確認？','Hồ sơ này đồng thời duyệt các mẫu PROCESS bắt buộc. Nguồn '+c.linkedProcess.baseVersionId+'; thêm '+c.linkedProcess.added.join(', ')+'; xóa '+c.linkedProcess.removed.join(', ')+'. Xác nhận?')))return null;
      const answer=await host.VersionDraftUI.confirmReview({action:action==='return'?'reject':action,scope:(scope==='LINES'?t('線別與工段','Chuyền và công đoạn'):pageScopes.get(scope)||scope)+' · '+caseId,selfReview:action==='approve'&&c.actor.id===host.ProcessSync?.identity?.id});if(!answer)return null;
      return execute(scope,action,{caseId,...answer});
    }
    async function history(scope){if(scope==='PROCESS')throw Error('APPROVED_HISTORY_USE_PAGE_SELECTOR');await host.openSharedDraftHistory({client:client(scope),masterScope:['AB','C'].includes(scope)?scope:null,editable:()=>!!draft(scope)&&['history','edit','restore'].every(key=>client(scope).permission(key)===true),onApplied:async()=>{await load(scope);onChange?.();}});}
    async function recover(scope){
      if(busy)throw Error('OPERATION_IN_PROGRESS');busy=true;
      const actor=host.ProcessSync?.identity,epoch=host.ProcessSync?.identityGeneration?.();
      const owned=()=>actor===host.ProcessSync?.identity&&epoch===host.ProcessSync?.identityGeneration?.();
      try{const c=client(scope);if(localScopes.has(scope)||pageScopes.has(scope)){const result=await c.resolveUnknown();if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');if(result?.recoveryKind!=='begin-v1'&&result?.receipt){if(scope==='PROCESS')retireProcessSave(result);else if(localScopes.has(scope))discardLocal(scope);}readTokens.delete(actor?.id+':'+scope);if(result?.control)adopt(scope,result);else await load(scope);if(owned())onChange?.();return result;}try{await c.resolveUnknown();}catch(error){if(error.status!==404)throw error;if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');if(!confirm(t('伺服器尚未找到此操作。以同一操作編號重試？','Máy chủ chưa tìm thấy thao tác. Thử lại với cùng mã thao tác?')))return;await c.retryUnknown();}
        if(!owned())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');readTokens.delete(actor?.id+':'+scope);await load(scope);if(owned())onChange?.();
      }finally{busy=false;}
    }
    return{holdReadOnly,routeLines,approvedOwner,refreshRestoredLines,isLocalProcessInsert,localProcess:processLocalSave,localDirty,productReferenceCode,discardLocal,resetReads(){approvedOwnerReads.clear();approvedLineReferences.clear();readOnlyLeases.clear();processSave=null;locals.clear();stateRevisions.clear();readOwners.clear();bases.clear();generations.clear();permissions.clear();readTokens.clear();firstUse.clear();updateProcessIntake();},client,load,patch,preparePatch,rejectionCapability,hasConfirmedRejection,isConfirmedRejection,finalizeRejected,dispatchPreparedPatch,finishPreparedPatch,sendPreparedPatch,readRecovery,receiptRecovery,execute,submit,review,history,recover,flow,discardRejected:(scope,paths)=>client(scope).discardRejected(paths),renderValidation:(scope,options)=>host.ProcessSync?.identity?.id&&host.renderSharedDraftValidation({...options,client:client(scope),flow:flow(scope),language:document.documentElement.lang==='vi'?'vi':'zh'}),permissions:scope=>permissions.get(scope),rebuildFirstUse:scope=>firstUse.has(scope),busy:()=>busy,adopted:scope=>!!flow(scope),diff};
  };
})(window);
