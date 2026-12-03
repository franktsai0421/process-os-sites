(() => {
  const displayDraftError = error => window.sharedDraftErrorMessage?.(error) ?? (typeof error === 'string' ? error : error?.message || String(error ?? ''));
  const API = '/api/ipqc-c';
  const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
  const copy = value => JSON.parse(JSON.stringify(value));
  const fold = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
  let language = document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'vi';
  const t = (vi, zh) => language === 'zh' ? zh : vi;
  const date = value => window.VersionDraftUI?.date(value) || '—';
  const status = value => ({ draft:t('Bản nháp','草稿'), pending:t('Chờ duyệt','待審'),
    approved:t('Có hiệu lực','已生效'), superseded:t('Lịch sử','歷史版'),
    returned:t('Đã trả lại','已發回'), withdrawn:t('Đã rút lại','已撤回') })[value] || value;
  const lastEdit = version => [...(version?.history||[])].reverse().find(event=>!['submit','approve','reject','withdraw'].includes(event.action));
  const identity = () => window.ProcessSync?.identity || (typeof currentUser !== 'undefined' ? currentUser : null);
  const permitted = key => ['approval.approve','approval.reject','approval.withdraw'].includes(key)?operationAllowed(key==='approval.reject'?'return':key.split('.')[1]):!readAccessBlocked()&&(window.sharedDraftPermissionAllowed?.(sharedClient,key)??true)&&(typeof window.hasPermission === 'function' ? window.hasPermission(key==='approval.submit'?'view:data':key) : identity()?.role === 'admin');
  const headers = () => ({...(window.ProcessSync?.platformHeaders?.() || { 'Content-Type':'application/json' }),'X-IPQC-C-Save-Projection':'1'});
  let host = null, reviewHost = null, control = null, catalog = { products:[], stages:[] }, equipmentGroups = [], equipment = [], revision = null;
  let working = null, selectedVersionId = '', productCode = '', stageCode = '', errorId = '', search = '';
  let localSaveAttempt=null;
  let localChanges=[],localGeneration=null;const localPhotos=new Map();
  function clearLocal(){localSaveAttempt=null;localChanges=[];localGeneration=null;for(const photo of localPhotos.values())if(photo.preview)URL.revokeObjectURL(photo.preview);localPhotos.clear();}
  let busy = false, message = '', modal = null, viewer = null, conflict = null;
  const productForms = new Map();
  function clearProductForms(){
    for(const saved of productForms.values())for(const photo of saved.modal?.photos||[])
      if(photo.preview&&![...localPhotos.values()].some(row=>row.preview===photo.preview))URL.revokeObjectURL(photo.preview);
    productForms.clear();
  }
  let equipmentCategories = [], equipmentSubcategories = [], picker = null;
  let caseHistory=null;
  let sharedClient=null, sharedActor='';let mountSequence=0, readSequence=0, readRecoveryNeeded=false, readAccessBlock=null, readAckContext=null, readQuarantinedDraft=null, saveInputNotice=null;
  const saveInputNoticePending=()=>{if(saveInputNotice&&!saveInputNotice.noticeOwns())saveInputNotice=null;return !!saveInputNotice;};
  const ownsQuarantinedDraft=()=>!!readQuarantinedDraft&&readQuarantinedDraft.actor===identity()&&readQuarantinedDraft.id===identity()?.id&&readQuarantinedDraft.epoch===window.ProcessSync?.identityGeneration?.();
  const readAccessBlocked=()=>!!readAccessBlock;
  const readBlockedHTML=()=>`<section class="ipqcc-page" id="ipqcc-page"><div class="ipqcc-message" role="alert">${sharedClient?.confirmedOperation?.()?t('Biên nhận gốc đã xác nhận; chưa đọc xong bản nháp / quyền. Không gửi lại.','原操作收據已確認；草稿／權限讀回尚未完成，請勿重送。'):sharedClient?.hasUnknown()?t('Kết quả thao tác mới nhất chưa xác định; không gửi lại.','最新操作結果尚未確認；請勿重送。'):readAckContext&&readAckContext.actor===identity()&&readAckContext.id===identity()?.id&&readAckContext.epoch===window.ProcessSync?.identityGeneration?.()?t('Thao tác đã được máy chủ xác nhận, nhưng đọc lại bị từ chối. Không gửi lại thao tác.','操作已由伺服器確認，但重新讀取遭拒；請勿重送操作。'):t('Đọc dữ liệu bị từ chối; dữ liệu riêng được giữ lại nhưng tạm khóa.','讀取資料遭拒；私有草稿保留但暫時隔離。')} ${t('Đọc lại dữ liệu và quyền để tiếp tục.','請重新讀取資料與權限後繼續。')} <button type="button" id="ipqcc-read-retry" class="button ghost">${t('Đọc lại dữ liệu và quyền','重新讀取資料與權限')}</button></div></section>`;
  function bindReadRetry(root){root?.querySelector('#ipqcc-read-retry')?.addEventListener('click',async(event)=>{
    if(busy)return;const button=event.currentTarget;if(button.disabled)return;if(saveInputNoticePending()&&!confirm(t('Tải lại sẽ bỏ nội dung chưa áp dụng. Tiếp tục?','重新載入將放棄未套用輸入，是否繼續？')))return;button.disabled=true;
    try{await read(false,()=>true,false,true);message='';draw();reviewDraw();}catch(error){if(isReadSuperseded(error))return;message=error.message;draw();reviewDraw();}
    finally{if(button.isConnected)button.disabled=false;}
  });}
  const readErrorOwners=new WeakMap();
  const isReadSuperseded=error=>(error?.code||error?.message)==='IPQCC_READ_SUPERSEDED'||
    !!(error&&typeof error==='object'&&readErrorOwners.has(error)&&!readErrorOwners.get(error)());
  // Server-confirmed operation cells; unknown, revoked or another actor fails closed.
  const operationAllowed = operation => !readAccessBlocked()&&!!identity()?.id && sharedActor===identity().id &&
    !window.ProcessSync?.requiresReload && sharedClient?.permission(operation)===true;
  function syncWriteButtons(){
    const locked=busy||saveInputNoticePending()||sharedClient?.hasUnknown()===true;
    for(const [id,operation]of [['#ipqcc-save','save'],['#ipqcc-submit','submit']]){
      const button=host?.querySelector?.(id);if(!button)continue;
      button.disabled=locked||!draftOpen()||!operationAllowed(operation);
      if(busy)button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy');
    }
  }
  function mountVersionState(){
    window.VersionDraftUI?.mount(host,{header:'.ipqcc-header',historyClient:approvedHistoryClient,historyVersionStatuses:['approved','superseded'],selectVersion:selectPageVersion,module:'IPQC-C',scope:t('Toàn bộ IPQC-C','IPQC-C 全庫'),version:version(),versions:control?.versions,active:control?.versions.find(v=>v.id===control.activeVersionId),flow:control?.workflow,localUnsaved:!!localChanges.length||!!modal?.dirty,busy,failed:!busy&&sharedClient?.hasUnknown()&&!sharedClient?.confirmedOperation?.(),syncNotice:sharedClient?.confirmedOperation?.()?t('Biên nhận gốc đã xác nhận; đang kiểm tra bản nháp và quyền','原操作收據已確認；核對草稿與權限中'):'',actions:{begin:'#ipqcc-begin',save:'#ipqcc-save',submit:'#ipqcc-submit',withdraw:'#ipqcc-withdraw'},review:()=>{state.view='approval';state.approvalTab='quality';window.render();},errors:'[data-shared-issue-kind="error"]',missing:'.ipqcc-pending,[data-shared-issue-kind="missing"]',checked:{missing:true},history:['.ipqcc-history','#ipqcc-case-history','[data-shared-issue-kind="warning"]'],status:['#ipqcc-shared-status'],remove:['.ipqcc-meta']});
    syncWriteButtons();
  }
  function sharedTransport() {
    const actor=identity()?.id;
    if(!actor)throw Error(t('Cần đăng nhập','請先登入'));
    if(sharedActor!==actor||sharedClient?.isRuntimeCurrent?.()===false){sharedActor=actor;sharedClient=window.createSharedDraftClient({durableBegin:true,endpoint:`${API}/workflow?caseMetadata=1`,externalDurableBounded:{scope:'IPQC-C'},allowUnknownDeparture:true,legacyArchive:true,actorId:actor,headers,guardAccessResults:true,permissionGates:{restore:'#ipqcc-case-restore',edit:'#ipqcc-begin,#ipqcc-case-restore,[data-ipqcc-add],#ipqcc-editor button[type=submit],[data-ipqcc-edit-item],[data-ipqcc-edit-error]',save:'#ipqcc-save',submit:'#ipqcc-submit',withdraw:'#ipqcc-withdraw,[data-ipqcc-review="withdraw"]',approve:'[data-ipqcc-review="approve"]',return:'[data-ipqcc-review="reject"]',history:'#ipqcc-case-history',delete:'[data-ipqcc-delete-item],[data-ipqcc-delete-error]'}});const observed=sharedClient,ownerMount=mountSequence;observed.watchOperationOutcome?.(()=>{if(observed===sharedClient&&ownerMount===mountSequence&&host?.isConnected)mountVersionState();});}
    return sharedClient;
  }
  // Bounded recovery v2: only existing error name/note/reason. Items, new rows,
  // files and photo edits remain RAM-only; no mount-time payload hydration.
  const errorRecoveryFields=['name','note','reason'];
  const errorRecoveryScope='IPQC-C:error-form';
  let errorRecovery=null,errorRecoveryVerified=null,errorRecoveryRevision=0,errorRecoveryPending=null,errorRecoveryMessage='';
  let errorRecoveryBaseCache=null;
  function errorRecoveryBase(flow=control?.workflow,id=selectedVersionId){
    const tuple=[flow?.generation,flow?.revision,flow?.saved?.id||null,id];
    if(!errorRecoveryBaseCache||tuple.some((value,index)=>value!==errorRecoveryBaseCache.tuple[index]))errorRecoveryBaseCache={tuple,value:JSON.stringify(tuple)};
    return errorRecoveryBaseCache.value;
  }
  const errorRecoverySupported=()=>false; // Unsent forms have no durable recovery.
  function errorRecoveryOwner(){
    const actor=identity(),epoch=window.ProcessSync?.identityGeneration?.(),mount=mountSequence,delivery=window.ProcessSync?.captureDelivery?.();
    return()=>identity()===actor&&identity()?.id===actor?.id&&window.ProcessSync?.identityGeneration?.()===epoch&&mountSequence===mount&&!window.ProcessSync?.requiresReload&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));
  }
  function paintErrorRecovery(){
    const node=host?.querySelector('[data-ipqcc-recovery-status]');if(!node)return;
    if(!errorRecoveryPending){node.textContent='';return;}
    const state=errorRecovery?.session.status();
    node.textContent=[t('Chỉ khôi phục tên/ghi chú mã lỗi hiện có; mục mới, hạng mục và ảnh chưa được lưu cục bộ.','僅恢復既有錯誤代碼名稱／備註；新增列、檢查項目與照片尚未本機保存。'),errorRecoveryMessage,
      state&&!state.canRecover?t('Không thể khôi phục từ phiên khác khi thiếu khóa độc quyền.','缺少獨占鎖時，不能恢復其他執行階段的紀錄。'):'',errorRecoveryPending?t('Kết quả chưa xác định; chỉ kiểm tra biên nhận gốc, không gửi lại.','結果待確認；僅查原回執，不重送。'):''].filter(Boolean).join(' ');
  }
  function errorRecoveryContext(owned){
    const verified=errorRecoveryVerified?.owned()===true?errorRecoveryVerified:null,flow=verified?.flow||control?.workflow;
    return {actorId:identity()?.id,scope:errorRecoveryScope,epoch:window.ProcessSync?.identityGeneration?.(),baseVersion:verified?.baseVersion||errorRecoveryBase(),
      canView:owned()&&!readAccessBlocked()&&sharedClient?.permission('view')===true,canEdit:sharedClient?.permission('edit')===true&&draftOpen(),pending:!!flow?.pendingId,verified:!!verified,
      hasLocalChanges:!!modal||!!conflict||!!saveInputNotice||!!readQuarantinedDraft,localRevision:errorRecoveryRevision,writeState:errorRecoveryPending||sharedClient?.hasUnknown()?'unknown':'idle'};
  }
  function prepareErrorRecovery(){
    if(!identity()?.id||!control?.workflow||!selectedVersionId)return null;
    const base=errorRecoveryBase();
    if(errorRecovery?.owned()&&(errorRecovery.base===base||errorRecoveryPending||errorRecoverySupported(modal)&&modal.dirty))return errorRecovery;
    errorRecovery?.session.close();errorRecoveryPending=null;errorRecoveryVerified=null;
    const owned=errorRecoveryOwner(),state={owned,base,session:null};
    state.session=window.LocalDraftRecoverySession.create({getContext:()=>errorRecoveryContext(owned),current:owned,onStatus:result=>{
      if(errorRecovery!==state||!owned()||result.code==='SCHEDULED')return;
      errorRecoveryMessage=result.ok||result.code==='EMPTY'?'':t('Không lưu được bản khôi phục; giữ trang mở: ','本機恢復尚未保存，請勿關閉頁面：')+result.code;paintErrorRecovery();
    }});errorRecovery=state;
    void state.session.ready.then(()=>{if(errorRecovery===state&&owned())paintErrorRecovery();});return state;
  }
  function errorRecoveryProjection(target=modal){
    if(!errorRecoverySupported(target))throw Error('ERROR_FORM_RECOVERY_UNSUPPORTED');
    if(target.recoveryOwned?.()===false)throw Error('RECOVERY_CONTEXT_CHANGED');
    const base={},fields={};for(const key of errorRecoveryFields){
      const before=target.base[key],value=target.fields[key]??'';
      if(before!==undefined&&typeof before!=='string'||typeof value!=='string'||value.length>32768)throw Error('INVALID_ERROR_FORM_RECOVERY');
      base[key]=before===undefined?null:before;fields[key]=value;
    }
    return {versionId:selectedVersionId,errorId:target.existingId,base,fields};
  }
  function queueErrorRecovery(){} // Unsubmitted input is RAM-only; old receipts remain recoverable.
  function checkErrorRecoveryRead(result,requireEdit=true){
    const flow=result?.workflow;
    if(result?.permissions?.view!==true||!flow||flow.scope!=='ipqc-c'||typeof flow.generation!=='string'||!Number.isSafeInteger(flow.revision)||!flow.working||!Array.isArray(flow.working.errors))throw Error('AUTHORITATIVE_READBACK_REQUIRED');
    const current=control?.workflow;
    if(current&&(flow.generation!==current.generation||flow.revision<current.revision))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
    if(requireEdit&&(result.permissions.edit!==true||flow.pendingId||flow.editable!==true))throw Error(flow.pendingId?'PENDING_LOCKED':'FORBIDDEN');
    if(selectedVersionId!=='shared-'+flow.generation||version()?.status!=='draft')throw Error('STALE_GENERATION');
    return flow;
  }
  function validateErrorRecovery(payload,flow){
    if(!payload||Object.keys(payload).sort().join(',')!=='base,errorId,fields,versionId'||payload.versionId!==selectedVersionId||typeof payload.errorId!=='string')throw Error('INVALID_ERROR_FORM_RECOVERY');
    for(const object of [payload.base,payload.fields])if(!object||Object.keys(object).sort().join(',')!=='name,note,reason')throw Error('INVALID_ERROR_FORM_RECOVERY');
    const row=flow.working.errors.find(item=>item.id===payload.errorId&&!item.deleted);if(!row)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
    for(const key of errorRecoveryFields){if(typeof payload.fields[key]!=='string'||payload.fields[key].length>32768||payload.base[key]!==null&&typeof payload.base[key]!=='string')throw Error('INVALID_ERROR_FORM_RECOVERY');if(row[key]!==undefined&&typeof row[key]!=='string')throw Error('ERROR_FORM_RECOVERY_UNSUPPORTED');if((row[key]===undefined?null:row[key])!==payload.base[key])throw Error('ERROR_FORM_RECOVERY_BASE_CONFLICT');}
    return row;
  }
  function adoptErrorRecoveryRead(result){
    const flow=result.workflow,id='shared-'+flow.generation;
    // The workflow endpoint deliberately has no control/versions response. Only
    // project its current working snapshot into the already-owned draft row.
    control={...control,workflow:{...control.workflow,...flow},versions:control.versions.map(row=>row.id===id?{...row,snapshot:copy(flow.working),revision:flow.revision}:row)};
    revision=result.revision;working=copy(flow.working);
  }
  async function readyErrorRecovery(state=prepareErrorRecovery()){
    if(!state||state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');
    await state.session.ready;if(state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');if(state.session.status().ready)return null;
    const read=await sharedTransport().read();if(state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');const flow=checkErrorRecoveryRead(read,false);
    errorRecoveryVerified={owned:state.owned,flow,baseVersion:errorRecoveryBase(flow)};
    try{const resumed=await state.session.resume();if(!resumed.ok||!resumed.ready)throw Error(resumed.code);return read;}finally{errorRecoveryVerified=null;}
  }
  async function restoreErrorRecovery(key,confirmPreview){
    if(busy||modal||errorRecoveryPending||conflict||saveInputNotice||readQuarantinedDraft)throw Error('LOCAL_CHANGES_PRESENT');
    const state=prepareErrorRecovery(),localRevision=errorRecoveryRevision,versionId=selectedVersionId;
    const check=()=>{if(state!==errorRecovery||!state.owned()||modal||errorRecoveryRevision!==localRevision||selectedVersionId!==versionId)throw Error('RECOVERY_CONTEXT_CHANGED');};
    try{
      const resumed=await readyErrorRecovery(state);check();const claimed=await state.session.claim(key);check();if(!claimed.ok)throw Error(claimed.code);
      let preview=state.session.preview(key);if(!preview.ok||preview.kind!=='local')throw Error(preview.code||'RECEIPT_REQUIRED');
      const first=resumed||await sharedTransport().read();check();const flow=checkErrorRecoveryRead(first),baseVersion=errorRecoveryBase(flow);
      errorRecoveryVerified={owned:state.owned,flow,baseVersion};preview=state.session.preview(key);if(!preview.ok||!preview.canRestore)throw Error(preview.reason||preview.code);validateErrorRecovery(preview.payload,flow);
      if(!await confirmPreview(preview))return false;check();
      const latest=await sharedTransport().read();check();const next=checkErrorRecoveryRead(latest);if(errorRecoveryBase(next)!==baseVersion)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');validateErrorRecovery(preview.payload,next);
      errorRecoveryVerified={owned:state.owned,flow:next,baseVersion};const restored=state.session.restore(preview.token);if(!restored.ok)throw Error(restored.code);check();
      const row=validateErrorRecovery(restored.payload,next);adoptErrorRecoveryRead(latest);
      productCode=row.productCode;stageCode=row.stageCode;errorId=row.id;
      modal={kind:'error',existingId:row.id,generation:next.generation,base:copy(row),fields:{...copy(row),...restored.payload.fields},photos:[],pendingInsert:null,dirty:true,readonly:false,recoveryOwned:state.owned};
      state.base=baseVersion;errorRecoveryRevision++;queueErrorRecovery();errorRecoveryMessage=t('Đã khôi phục cục bộ; vẫn cần bấm Áp dụng.','已明確恢復至本機，仍須另按套用。');draw();return true;
    }finally{errorRecoveryVerified=null;}
  }
  function discardCurrentErrorRecovery(){
    if(!errorRecovery?.owned())return;
    if(errorRecoveryPending||sharedClient?.hasUnknown())throw Error('RECEIPT_REQUIRED');
    const session=errorRecovery.session,cancelled=session.cancelScheduled();if(!cancelled.ok)throw Error(cancelled.code);
    for(const source of ['memory','storage']){const preview=session.preview(session.key,source);if(preview.code==='NOT_FOUND')continue;if(!preview.ok||preview.kind!=='local')throw Error(preview.code||'RECEIPT_REQUIRED');const result=session.discard(preview.token);if(!result.ok)throw Error(result.code);}
  }
  async function discardErrorRecovery(key,confirmPreview){
    const state=prepareErrorRecovery(),target=modal,localRevision=errorRecoveryRevision,versionId=selectedVersionId;if(busy||errorRecoveryPending)throw Error('OPERATION_IN_PROGRESS');
    const check=()=>{if(state!==errorRecovery||!state.owned()||modal!==target||errorRecoveryRevision!==localRevision||selectedVersionId!==versionId)throw Error('RECOVERY_CONTEXT_CHANGED');};
    await readyErrorRecovery(state);check();const claimed=await state.session.claim(key);check();if(!claimed.ok)throw Error(claimed.code);
    const preview=state.session.preview(key);if(!preview.ok||!preview.canDiscard)throw Error(preview.reason||preview.code||'RECEIPT_REQUIRED');if(!await confirmPreview(preview))return false;
    check();const result=state.session.discard(preview.token);if(!result.ok)throw Error(result.code);
    if(key===state.session.key&&errorRecoverySupported(modal)){discardCurrentErrorRecovery();modal=null;errorRecoveryRevision++;draw();}return true;
  }
  async function settleErrorRecovery(result,state,pending,key=state.session.key,expectedOperationId=pending?.command.operationId){
    if(state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');
    const client=sharedTransport(),read=client.verifiedReadback?.(result,expectedOperationId)||(client.isVerifiedReadback?.(result)===true?result:await client.read());
    if(state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');const flow=checkErrorRecoveryRead(read,false);
    errorRecoveryVerified={owned:state.owned,flow,baseVersion:errorRecoveryBase(flow)};
    try{const preview=state.session.preview(key);if(!preview.ok||preview.kind!=='unknown'&&!(preview.kind==='resolved'&&preview.outcome==='receipt'))throw Error(preview.code||'RECEIPT_REQUIRED');
      const settled=preview.kind==='resolved'?state.session.finalizeDisposition(preview.token):state.session.settleReceipt(preview.token,{receipt:result.receipt,workflow:{...flow,scope:errorRecoveryScope}});if(!settled.ok)throw Error(settled.code);
      if(key===state.session.key){state.base=errorRecoveryBase(flow);if(errorRecoveryPending===pending)errorRecoveryPending=null;}return read;
    }finally{errorRecoveryVerified=null;}
  }
  async function sendErrorRecovery(fields,target){
    const state=prepareErrorRecovery(),client=sharedTransport(),localRevision=errorRecoveryRevision,versionId=selectedVersionId;
    await readyErrorRecovery(state);
    const check=()=>{if(state!==errorRecovery||!state.owned()||target.recoveryOwned?.()===false||modal!==target||selectedVersionId!==versionId)throw Error('RECOVERY_CONTEXT_CHANGED');};check();
    if(errorRecoveryPending||client.hasUnknown())throw Error('RECEIPT_REQUIRED');
    queueErrorRecovery();const flushed=state.session.flush();if(!flushed.ok)throw Error(flushed.code);
    const command=client.prepareRecovery(target.generation,fields),rejectionProof=client.rejectionCapability(command),prepared=state.session.prepareWrite({operationId:command.operationId,generation:command.generation});
    if(!prepared.ok||!prepared.durable){if(prepared.reservation)state.session.cancelPrepared(prepared.reservation);throw Error(prepared.code||'RECOVERY_STORAGE_UNAVAILABLE');}
    const pending={command,reservation:prepared.reservation,target,submitted:copy(errorRecoveryProjection(target)),localRevision,client,rejection:null};errorRecoveryPending=pending;
    try{
      const result=await state.session.dispatchPrepared(prepared.reservation,command,sent=>client.sendPrepared(sent,{assertDispatch:sent=>{
        check();return errorRecoveryRevision===localRevision&&state.session.assertDispatch(sent);
      }}),{rejectionProof});check();await settleErrorRecovery(result,state,pending);return {result,command};
    }catch(error){
      if(state===errorRecovery&&state.owned()&&errorRecoveryPending===pending){
        if(client.isConfirmedRejection(error,command)){if(state.session.wasRejected(prepared.reservation,error)&&!client.hasConfirmedRejection(command))errorRecoveryPending=null;else pending.rejection=error;}
        else if(state.session.wasRejected(prepared.reservation,error))errorRecoveryPending=null;
        if(!errorRecoveryPending)queueErrorRecovery();
      }throw error;
    }
  }
  function finalizeErrorRecoveryRejection(){
    const state=errorRecovery,pending=errorRecoveryPending;if(!state?.owned()||!pending?.rejection||!pending.client.isConfirmedRejection(pending.rejection,pending.command))throw Error('CONFIRMED_REJECTION_REQUIRED');
    if(!state.session.wasRejected(pending.reservation,pending.rejection)){const result=state.session.retryRejected(pending.reservation,pending.rejection);if(!result.ok)throw Error(result.code);}
    if(pending.client.hasConfirmedRejection(pending.command))pending.client.finalizeRejected(pending.command);
    if(!state.owned()||pending.client.hasConfirmedRejection(pending.command))throw Error('REJECTION_CLEANUP_REQUIRED');errorRecoveryPending=null;queueErrorRecovery();paintErrorRecovery();return true;
  }
  async function resolveErrorRecovery(key){
    const state=prepareErrorRecovery(),pending=errorRecoveryPending,localRevision=errorRecoveryRevision,target=modal;await readyErrorRecovery(state);
    const claimed=await state.session.claim(key);if(state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');if(!claimed.ok)throw Error(claimed.code);
    const preview=state.session.preview(key);if(!preview.ok||!preview.receipt)throw Error(preview.code||'RECEIPT_REQUIRED');
    if(pending&&(key!==state.session.key||preview.receipt.operationId!==pending.command.operationId))throw Error('DIFFERENT_OPERATION_UNRESOLVED');
    const result=await sharedTransport().receipt(preview.receipt.operationId,preview.receipt.generation);
    const read=await settleErrorRecovery(result,state,pending,key,preview.receipt.operationId);
    if(key===state.session.key&&pending){
      if(modal!==target)throw Error('RECOVERY_CONTEXT_CHANGED');adoptErrorRecoveryRead(read);
      if(target&&target===pending.target&&localRevision===pending.localRevision&&errorRecoveryRevision===localRevision){modal=null;errorRecoveryRevision++;}
      else if(errorRecoverySupported(target)){const row=read.workflow.working.errors.find(row=>row.id===target.existingId&&!row.deleted);if(row){target.base=copy(row);target.generation=read.workflow.generation;queueErrorRecovery();}}
    }errorRecoveryMessage=t('Đã kiểm tra biên nhận; không gửi lại.','已查證原回執，沒有重新送出。');draw();return true;
  }
  async function reconcileErrorRecovery(confirmPreview){
    const state=prepareErrorRecovery(),target=modal,localRevision=errorRecoveryRevision;if(busy||!errorRecoverySupported(target)||errorRecoveryPending)throw Error('LOCAL_CHANGES_PRESENT');
    const check=()=>{if(state!==errorRecovery||!state.owned()||modal!==target||errorRecoveryRevision!==localRevision)throw Error('RECOVERY_CONTEXT_CHANGED');};
    await readyErrorRecovery(state);const first=await sharedTransport().read();check();const flow=checkErrorRecoveryRead(first),row=flow.working.errors.find(row=>row.id===target.existingId&&!row.deleted);if(!row)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
    if(!await confirmPreview({before:target.base,latest:row,local:errorRecoveryProjection(target).fields}))return false;check();
    const second=await sharedTransport().read();check();const latest=checkErrorRecoveryRead(second),baseVersion=errorRecoveryBase(latest);if(baseVersion!==errorRecoveryBase(flow))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
    const payload=errorRecoveryProjection({...target,base:row});errorRecoveryVerified={owned:state.owned,flow:latest,baseVersion};
    try{const rebased=await state.session.rebaseLocal({baseVersion,workflow:{...latest,scope:errorRecoveryScope},localRevision,payload});if(!rebased.ok||!rebased.durable)throw Error(rebased.code||'RECOVERY_STORAGE_UNAVAILABLE');check();adoptErrorRecoveryRead(second);target.base=copy(row);target.generation=latest.generation;state.base=baseVersion;errorRecoveryRevision++;return true;}finally{errorRecoveryVerified=null;}
  }
  async function openErrorRecovery(){
    if(busy)return;const state=prepareErrorRecovery();await readyErrorRecovery(state);const inventory=state.session.discover();
    const overlay=document.createElement('div');overlay.className='ipqcc-overlay';overlay.innerHTML=`<section class="ipqcc-dialog" role="dialog" aria-modal="true"><header><h3>${t('Khôi phục cục bộ','本機恢復')}</h3></header><div class="ipqcc-dialog-body"><p>${t('Không tự điền hoặc gửi; lấy khóa trước khi xem.','不自動填入或送出；取得來源鎖後才預覽。')}</p><p data-recovery-message role="status"></p><div data-recovery-list></div><pre data-recovery-preview style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></div><footer><button type="button" data-recovery-close>${t('Đóng','關閉')}</button></footer></section>`;document.body.append(overlay);
    const note=overlay.querySelector('[data-recovery-message]'),list=overlay.querySelector('[data-recovery-list]'),detail=overlay.querySelector('[data-recovery-preview]');note.textContent=inventory.ok?'':inventory.code;
    if(sharedTransport().legacyRecoveryUnsupported?.()){const legacy=document.createElement('p');legacy.textContent=t('Bản lệnh đầy đủ cũ được giữ nguyên: không đọc, không xóa và chưa hỗ trợ khôi phục an toàn.','舊版完整命令暫存保留原樣：不讀取、不刪除，尚不支援安全恢復。');list.append(legacy);}
    const action=(label,run)=>{const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=async()=>{button.disabled=true;try{if(state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');await run();}catch(error){note.textContent=error.message;}finally{button.disabled=false;}};return button;};
    for(const item of inventory.items||[]){const row=document.createElement('p');row.textContent=item.runtimeId+' ';row.append(action(t('Xem','預覽'),async()=>{const claim=await state.session.claim(item.key);if(state!==errorRecovery||!state.owned())throw Error('RECOVERY_CONTEXT_CHANGED');if(!claim.ok)throw Error(claim.code);const preview=state.session.preview(item.key);if(!preview.ok)throw Error(preview.code);detail.textContent=JSON.stringify(preview.payload||preview.receipt,null,2);note.textContent=preview.reason||preview.kind;}),action(t('Khôi phục','恢復'),async()=>{if(await restoreErrorRecovery(item.key,async preview=>confirm(t('Khôi phục bản này vào biểu mẫu cục bộ?','將此副本恢復至本機表單？')+'\n'+JSON.stringify(preview.payload.fields))))overlay.remove();}),action(t('Bỏ bản này','放棄此副本'),async()=>{if(await discardErrorRecovery(item.key,async()=>confirm(t('Xóa đúng bản cục bộ này?','僅刪除此本機副本？'))))row.remove();}),action(t('Kiểm tra biên nhận','查原回執'),()=>resolveErrorRecovery(item.key)));list.append(row);}
    if(errorRecoveryPending?.rejection)list.append(action(t('Hoàn tất dọn thao tác bị từ chối','完成已拒絕操作清理'),()=>{finalizeErrorRecoveryRejection();overlay.remove();}));
    overlay.querySelector('[data-recovery-close]').onclick=()=>overlay.remove();overlay.querySelector('[data-recovery-close]').focus();
  }
  const workflowErrors={
    PENDING_LOCKED:['Hồ sơ đang chờ duyệt; không thể chỉnh sửa','待審中，禁止修改'],
    SAVED_VERSION_CHANGED_RECONFIRM:['Bản đã lưu thay đổi. Vui lòng xác nhận lại','已儲存版本改變，請重新確認'],
    SUCCESSFUL_SAVE_REQUIRED:['Cần lưu thành công trước khi gửi duyệt','請先成功儲存再送審'],
    NO_SUBSTANTIVE_CHANGE:['Không có thay đổi so với bản có hiệu lực','相對正式版沒有實質差異'],
    VALIDATION_FAILED:['Bản đã lưu chưa đủ điều kiện gửi duyệt','已儲存快照尚未通過送審驗證'],
    STALE_GENERATION:['Vòng chỉnh sửa đã thay đổi; giữ lại phần nhập để đối chiếu','編輯輪次已改變，保留輸入供核對'],
    
    RESULT_UNKNOWN_CHECK_BEFORE_RETRY:['Chưa xác định kết quả. Kiểm tra thao tác trước khi thử lại','結果未知，請先查證操作再重試'],
  };
  const savePermissionKeys=['view','edit','save','submit','withdraw','approve','return','history','delete','create','restore'];
  function captureSaveProjection(transport){
    const actor=identity(),epoch=window.ProcessSync?.identityGeneration?.(),delivery=window.ProcessSync?.captureDelivery?.(),base=control,flow=control?.workflow,local=working,
      mount=mountSequence,read=readSequence,baseRevision=revision,flowJSON=JSON.stringify(flow?.working),localJSON=JSON.stringify(local),snapshot=flowJSON?JSON.parse(flowJSON):null,
      permissions=Object.fromEntries(savePermissionKeys.map(key=>[key,transport.permission(key)])),input=modal,inputJSON=JSON.stringify(modal&&{fields:modal.fields,photos:modal.photos,pendingInsert:modal.pendingInsert,dirty:modal.dirty});
    return {base,flow,snapshot,permissions,actorId:actor?.id,revision:baseRevision,generation:flow?.generation,
      noticeOwns:()=>identity()===actor&&identity()?.id===actor?.id&&window.ProcessSync?.identityGeneration?.()===epoch&&!window.ProcessSync?.requiresReload&&mountSequence===mount&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery)),
      inputsChanged:()=>working!==local||JSON.stringify(working)!==localJSON||modal!==input||JSON.stringify(modal&&{fields:modal.fields,photos:modal.photos,pendingInsert:modal.pendingInsert,dirty:modal.dirty})!==inputJSON,
      owns:()=>identity()===actor&&identity()?.id===actor?.id&&window.ProcessSync?.identityGeneration?.()===epoch&&!window.ProcessSync?.requiresReload&&mountSequence===mount&&readSequence===read&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery)),
      current:()=>control===base&&control?.workflow===flow&&revision===baseRevision&&working===local&&JSON.stringify(flow?.working)===flowJSON&&JSON.stringify(working)===localJSON};
  }
  function showSaveInputNotice(capture){
    saveInputNotice=capture;
    host?.querySelector('[data-ipqcc-save-input-notice]')?.remove();
    const note=document.createElement('div');note.dataset.ipqccSaveInputNotice='1';note.setAttribute('role','alert');
    note.textContent=t('Bản chụp trước đã được lưu. Nội dung mới đang nhập chưa được lưu; không gửi lại thao tác cũ.','先前快照儲存已確認；等待期間的新輸入尚未儲存，請勿重送舊操作。');
    const button=document.createElement('button');button.type='button';button.textContent=t('Kiểm tra và tải lại','核對並重新載入');
    button.addEventListener('click',async()=>{if(busy||!capture.noticeOwns()||control?.workflow?.generation!==capture.generation)return;if(!confirm(t('Tải lại sẽ bỏ nội dung chưa áp dụng. Hãy sao chép hoặc đối chiếu trước. Tiếp tục?','重新載入將放棄尚未套用的新輸入，請先複製或核對內容。是否繼續？')))return;button.disabled=true;
      try{await read(false,()=>capture.noticeOwns()&&control?.workflow?.generation===capture.generation,false,true);if(!capture.noticeOwns())return;modal=null;viewer=null;picker=null;message='';draw();reviewDraw();}catch(error){if(isReadSuperseded(error)||!capture.noticeOwns())return;message=error.message;draw();reviewDraw();if(!readAccessBlocked())showSaveInputNotice(capture);}finally{button.disabled=false;}
    });note.append(button);host?.append(note);
  }
  function acceptSaveProjection(result,capture,command,transport){
    const p=result?.cSaveProjection,r=result?.receipt,f=capture.flow,d=p?.draft,s=p?.saved;
    if(!capture.owns()||!capture.current()||transport.hasUnknown()||!p||p.version!==1||!f||!capture.snapshot||!r||
      r.operationId!==command.operationId||r.generation!==f.generation||r.caseId!==null||typeof r.unchanged!=='boolean'||
      p.baseStateRevision!==capture.revision||p.baseFlowRevision!==command.expectedRevision||p.baseFlowRevision!==f.revision||p.generation!==f.generation||
      !Number.isSafeInteger(result.revision)||result.revision!==capture.revision+1||p.flowRevision!==r.revision||r.revision!==f.revision+(r.unchanged?0:1)||
      p.activeVersionId!==capture.base.activeVersionId||!s||typeof s.id!=='string'||s.id!==r.savedId||!Number.isSafeInteger(s.revision)||
      !d||d.id!=='shared-'+f.generation||d.status!=='draft'||d.revision!==r.revision||f.pendingId!==null||
      'content' in s||'snapshot' in d||!p.contributors||typeof p.contributors!=='object'||
      !savePermissionKeys.every(key=>typeof capture.permissions[key]==='boolean'&&result.permissions?.[key]===capture.permissions[key]&&transport.permission(key)===capture.permissions[key]))return false;
    const drafts=capture.base.versions.filter(v=>v.status==='draft'||v.status==='pending');
    if(drafts.length!==1||drafts[0].id!==d.id||drafts[0].status!=='draft'||typeof d.updatedAt!=='string'||
      ['number','baseVersionId','creatorId','creatorName','createdAt'].some(key=>d[key]!==drafts[0][key])||JSON.stringify(d.history)!==JSON.stringify(drafts[0].history)||
      typeof s.at!=='string'||!s.actor||typeof s.actor.id!=='string'||typeof s.actor.name!=='string'||!s.contributors||typeof s.contributors!=='object'||
      !r.unchanged&&(s.revision!==f.revision||s.actor.id!==capture.actorId))return false;
    if(r.unchanged&&(!f.saved||f.saved.id!==s.id||JSON.stringify({...f.saved,content:undefined})!==JSON.stringify({...s,content:undefined})))return false;
    const next={...capture.base,versions:capture.base.versions.map(v=>v.id===d.id?{...d,snapshot:copy(capture.snapshot)}:v),workflow:{...f,revision:r.revision,saved:{...s,content:copy(capture.snapshot)},contributors:copy(p.contributors)}};
    control=next;revision=result.revision;return true;
  }
  function captureOperationQuery(){
    const client=sharedTransport(),actor=identity(),epoch=window.ProcessSync?.identityGeneration?.(),mount=mountSequence,delivery=window.ProcessSync?.captureDelivery?.(),attempt=localSaveAttempt;
    let changes=localChanges,input=JSON.stringify({localChanges,working}),generation=localGeneration;
    const owner=()=>client===sharedClient&&actor===identity()&&epoch===window.ProcessSync?.identityGeneration?.()&&mount===mountSequence&&!window.ProcessSync?.requiresReload&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));
    let pinnedGeneration=generation;
    const current=()=>owner()&&localChanges===changes&&JSON.stringify({localChanges,working})===input&&localGeneration===pinnedGeneration;
    return {client,owner,current,assert(){if(!current())throw Error('IPQCC_READ_SUPERSEDED');},settleSave(recovered){
      this.assert();const receipt=recovered?.receipt;
      if(!attempt||receipt?.operationId!==attempt.operationId||!receipt.savedId||receipt.generation!==attempt.generation||!client.verifiedReadback?.(recovered,attempt.operationId)||
        attempt.changes!==localChanges||attempt.raw!==JSON.stringify(localChanges))return;
      clearLocal();working=open()?.status==='draft'?copy(open().snapshot):null;
      changes=localChanges;input=JSON.stringify({localChanges,working});generation=localGeneration;pinnedGeneration=localGeneration;
    },pin(recovered){this.assert();if(localChanges.length&&!localGeneration)localGeneration=recovered.receipt.generation;pinnedGeneration=localGeneration;}};
  }
  async function checkPreviousOperation(retry=false){
    if(busy)return;const query=captureOperationQuery(),recoveringBegin=query.client.hasUnknownBegin?.()===true;busy=true;syncWriteButtons();
    try{const recovered=await (retry?query.client.retryUnknown():query.client.resolveUnknown());query.assert();if(recoveringBegin)query.pin(recovered);else query.settleSave(recovered);await read(false,query.current);if(!query.owner())throw Error('IPQCC_READ_SUPERSEDED');message=t('Đã xác minh kết quả từ máy chủ','已向伺服器查證結果');}
    catch(error){if(query.owner()&&!isReadSuperseded(error))message=error.message;}
    finally{if(query.owner()){busy=false;draw();}}
  }
  async function writeShared(action,detail={},closeModal=false) {
    if(busy)return null;if(errorRecoveryPending){message=t('Thao tác trước chưa được xác nhận; hãy kiểm tra biên nhận gốc trước khi lưu.','前次操作尚未確認，請先查證原回執再存取。');draw();return null;}if(['save','submit'].includes(action)&&modal&&!modal.readonly){message=t('Hãy áp dụng hoặc hủy biểu mẫu trước khi lưu hoặc gửi duyệt.','請先套用或取消目前表單，再儲存或送審。');toast(message);return null;}if(saveInputNoticePending()){showSaveInputNotice(saveInputNotice);return null;}readAckContext=null;busy=true;message='';const restoreView=window.VersionDraftUI.preserveView(host,reviewHost),requestActor=identity(),requestActorId=requestActor?.id,requestEpoch=window.ProcessSync?.identityGeneration?.(),requestMount=mountSequence,delivery=window.ProcessSync?.captureDelivery?.(),
      targetModal=closeModal?modal:null,
      editorState=()=>targetModal?JSON.stringify({fields:targetModal.fields,photos:targetModal.photos,pendingInsert:targetModal.pendingInsert}):'',
      submittedState=editorState(),sameActor=()=>identity()===requestActor && identity()?.id===requestActorId&&requestEpoch===window.ProcessSync?.identityGeneration?.()&&requestMount===mountSequence&&!window.ProcessSync?.requiresReload&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));let cancelled=false,refreshCurrent=false,readWasSuperseded=false,preserveInputs=false;
    const cancelResponse=()=>{cancelled=true;refreshCurrent=sameActor();return null;};
    syncWriteButtons();
    if(action==='save'){const button=host?.querySelector('#ipqcc-save');if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent=t('Đang lưu…','存取中…');}}
    try {
      if(readAccessBlocked())throw Error('READ_ACCESS_RECHECK_REQUIRED');
      const transport=sharedTransport();
      if(closeModal&&modal?.generation&&modal.generation!==control.workflow?.generation)throw Error('STALE_GENERATION');
      if(transport.hasUnknown()) {
        if(!transport.hasUnknownBegin?.()&&closeModal && targetModal && !targetModal.existingId && ['create-item','create-error'].includes(action))targetModal.creationIdentityUnknown=true;
        const recoveringBegin=transport.hasUnknownBegin?.()===true,query=recoveringBegin?captureOperationQuery():null;
        const recovered=await transport.resolveUnknown();
        if(!sameActor() || closeModal && modal!==targetModal){return cancelResponse();}
        if(recoveringBegin)query.pin(recovered);
        if(!recoveringBegin)clearLocal();await read(false,recoveringBegin?query.current:sameActor);
        if(recoveringBegin)return null; // Begin acknowledgement never continues the interrupted action.
        if(action==='save')return null; // Recovery is receipt-only; never replay the local batch.
        if(!sameActor() || closeModal && modal!==targetModal){return cancelResponse();}
        if(closeModal)throw Error('STALE_GENERATION');
      }
      const operation=['save','submit'].includes(action)?action:['approve','reject','withdraw'].includes(action)?null:'edit';
      if(operation&&!operationAllowed(operation))throw Error('FORBIDDEN');
      if(!control.workflow||action==='begin') {
        if(!operationAllowed('edit'))throw Error('FORBIDDEN');
        const beginQuery=captureOperationQuery(),started=await transport.begin();if(!sameActor() || closeModal && (modal!==targetModal || editorState()!==submittedState)){return cancelResponse();}beginQuery.assert();
        if(started.control){control=started.control;revision=started.revision;}else await read(false,beginQuery.current);
        if(!sameActor())return cancelResponse();
        if(started.recoveryKind==='begin-v1'&&control.workflow?.generation!==started.receipt.generation)throw Error('STALE_GENERATION');
        selectedVersionId=open()?.id||active()?.id||selectedVersionId;
        if(!localChanges.length)working=open()?.status==='draft'?copy(open().snapshot):null;
        if(localChanges.length&&!localGeneration)localGeneration=control.workflow?.generation;
        if(modal&&!modal.generation)modal.generation=control.workflow?.generation;
        if(action==='begin'){toast(t('Đang sửa bản nháp chung · toàn bộ IPQC-C','正在編輯共用草稿 · 全部 IPQC-C'));return started;}
      }
      const flow=control.workflow;let commandAction=action,fields={},submissionGeneration=null;
      if(action==='save') {
        await transport.flush();
        if(localChanges.length)fields=await compareBeforeSave(sameActor);
      } else if(action==='submit') {
        if(localChanges.length)throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');
        const submission=window.captureSharedDraftSubmission(flow);submissionGeneration=flow.generation;
        const reason=await window.VersionDraftUI.confirmSubmit(window.VersionDraftUI.reasonFor(version(),flow), 'IPQC-C',{savedVersion:{id:submission.savedId,revision:submission.expectedRevision,at:flow.saved.at,actor:flow.saved.actor?.name}});if(!reason)return null;
        if(!sameActor())return cancelResponse();
        if(control?.workflow?.generation!==submissionGeneration||control.workflow.revision!==submission.expectedRevision||control.workflow.saved?.id!==submission.savedId)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
        fields={...submission,reason};
      } else if(['approve','reject','withdraw'].includes(action)) {
        commandAction=action==='reject'?'return':action;
        const caseId=detail.versionId||flow.pendingId;
        const reviewCase=flow.cases.find(row=>row.id===caseId);
        const selfReview=action!=='withdraw'&&reviewCase?.actor.id===requestActor.id;
        const answer=await window.VersionDraftUI.confirmReview({action,scope:`IPQC-C · ${caseId}`,reason:detail.comment||'',selfReview});if(!answer){cancelled=true;return null;}
        if(identity()!==requestActor)throw Error('IDENTITY_CHANGED');fields={caseId,...answer};
      } else if(action==='apply') fields=detail;
      else {commandAction='apply';fields={moduleAction:action,input:detail};}
      const requestWorking=working,requestGeneration=control?.workflow?.generation,
        createdCollection=action==='create-item'?'items':action==='create-error'?'errors':null;
      if(!sameActor())return cancelResponse();
      if(operation&&!operationAllowed(operation))throw Error('FORBIDDEN');
      if(['save','submit'].includes(action)&&modal&&!modal.readonly)throw Error(t('Hãy áp dụng hoặc hủy biểu mẫu trước khi lưu hoặc gửi duyệt.','請先套用或取消目前表單，再儲存或送審。'));
      const saveCapture=action==='save'?captureSaveProjection(transport):null;
      if(saveCapture&&!fields.localChanges)fields={...fields,expectedRevision:saveCapture.flow.revision};
      const recovered=closeModal&&action==='apply'&&errorRecoverySupported(targetModal);
      let command,result;
      if(recovered)({command,result}=await sendErrorRecovery(fields,targetModal));
      else {
        const originalInput=JSON.stringify({working,localChanges,localGeneration});
        for(;;){
          command=transport.prepare(submissionGeneration||saveCapture?.flow.generation||flow.generation,commandAction,fields);
          if(action==='save'&&fields.localChanges)localSaveAttempt={operationId:command.operationId,generation:command.generation,changes:localChanges,raw:JSON.stringify(localChanges)};
          try{result=await transport.sendPrepared(command);break;}
          catch(error){
            // Only this transport's exact original, proven non-writing response
            // permits a fresh comparison/command. UNKNOWN never retries a write.
            if(action!=='save'||!fields.localChanges||!sameActor()||transport.hasUnknown()||
              !['DRAFT_REVISION_CHANGED_RECONFIRM','DEPENDENCY_CHANGED_RECONFIRM'].includes(error.message)||
              !transport.isConfirmedRejection(error,command)||originalInput!==JSON.stringify({working,localChanges,localGeneration}))throw error;
            fields=await compareBeforeSave(sameActor);
          }
        }
      }
      if(saveCapture&&!saveCapture.owns()){readWasSuperseded=true;return null;}
      if(saveCapture&&control?.workflow?.generation!==saveCapture.generation){readWasSuperseded=true;return null;}
      if(saveCapture&&saveCapture.inputsChanged()){
        preserveInputs=true;readAckContext={actor:requestActor,id:requestActorId,epoch:window.ProcessSync?.identityGeneration?.(),action,operationId:result.receipt?.operationId};
        message=t('Bản chụp trước đã lưu; nội dung mới chưa lưu.','先前快照已儲存；新輸入尚未儲存。');showSaveInputNotice(saveCapture);return result;
      }
      if(!sameActor() || closeModal && (working!==requestWorking || control?.workflow?.generation!==requestGeneration)){return cancelResponse();}
      const operationId=result.receipt?.operationId,
        createdId=createdCollection && typeof operationId==='string' && /^[a-zA-Z0-9_-]{8,100}$/.test(operationId)?
          (createdCollection==='errors'?'error-':'item-')+operationId:null;
      if(closeModal && result.control?.workflow?.generation && result.control.workflow.generation!==requestGeneration)return cancelResponse();
      const verifiedReadback=transport.verifiedReadback?.(result,command.operationId),postFlow=result.control?.workflow;
      const postIsStale=verifiedReadback&&(postFlow&&(verifiedReadback.workflow.generation!==postFlow.generation||verifiedReadback.workflow.revision>postFlow.revision)||result.cSaveProjection&&(verifiedReadback.workflow.generation!==result.cSaveProjection.generation||verifiedReadback.workflow.revision>result.cSaveProjection.flowRevision));
      if(action==='save')clearLocal();
      if(postIsStale)await read(false,sameActor);
      else if(saveCapture&&acceptSaveProjection(result,saveCapture,command,transport)){}
      else if(result.control){control=result.control;revision=result.revision;}
      else {if(result.receipt)readAckContext={actor:requestActor,id:requestActorId,epoch:window.ProcessSync?.identityGeneration?.(),action,operationId:result.receipt.operationId};await read(false,sameActor);}
      if(!sameActor() || closeModal && control?.workflow?.generation!==requestGeneration)return cancelResponse();
      selectedVersionId=open()?.id||active()?.id||selectedVersionId;working=open()?.status==='draft'?copy(open().snapshot):null;
      if(action==='create-error' && createdId && working?.errors.some(row=>row.id===createdId))errorId=createdId;
      if(closeModal && modal===targetModal){
        if(editorState()===submittedState)closeEditor(true,false);
        else {
          const rows=targetModal.kind==='error'?working?.errors:working?.items;
          if(!targetModal.existingId && createdCollection){
            if(createdId)targetModal.existingId=createdId;
            else targetModal.creationIdentityUnknown=true;
          }
          const row=rows?.find(item=>item.id===targetModal.existingId);
          if(row)targetModal.base=copy(row);
          targetModal.generation=control?.workflow?.generation;
          if(recovered)queueErrorRecovery();
        }
      }
      syncSelection();window.dispatchEvent(new CustomEvent('quality-equipment-references-updated'));
      const success=action==='save'?t('Đã lưu bản chụp chung trên máy chủ','共用快照已成功儲存至伺服器'):
        ['apply','create-item','create-error','delete-item','delete-error'].includes(action)?t('Đã đồng bộ · chưa lưu','已同步 · 尚未手動儲存'):t('Thao tác đã được máy chủ xác nhận','操作已由伺服器確認');
      message='';toast(success);return result;
    } catch(error) {if(isReadSuperseded(error)){readWasSuperseded=true;return null;}if(sameActor()){
      if(closeModal && targetModal && !targetModal.existingId && ['create-item','create-error'].includes(action) &&
        !sharedClient?.hasUnknownBegin?.()&&(sharedClient?.hasUnknown() || error.message==='RESULT_UNKNOWN_CHECK_BEFORE_RETRY'))targetModal.creationIdentityUnknown=true;
      const terms=workflowErrors[error.message];message=error.message==='LOCAL_SAVE_CANCELLED'?'':terms?t(...terms):displayDraftError(error);
    }return null;}
    finally {if(requestMount===mountSequence)busy=false;if(!readWasSuperseded&&!preserveInputs&&sameActor()){
      if(!cancelled || refreshCurrent){draw();reviewDraw();}
      if(!closeModal || !modal || modal===targetModal && editorState()===submittedState)restoreView();
    }if(sameActor())syncWriteButtons();}
  }
  const open = () => control?.versions.find(v => v.status === 'draft' || v.status === 'pending');
  const active = () => control?.versions.find(v => v.id === control.activeVersionId);
  const version = () => control?.versions.find(v => v.id === selectedVersionId) || open() || active() || control?.versions[0];
  const snapshot = () => version()?.status === 'draft' && working && version()?.id === open()?.id ? working : version()?.snapshot;
  const draftOpen = () => version()?.status === 'draft' && !!working && !control?.workflow?.pendingId;
  const editing = () => draftOpen() && operationAllowed('edit');
  const pendingItems = () => (version()?.status === 'draft' ? snapshot()?.items || [] : []).filter(item=>!item.deleted).map(item=>{
    const missing=[];
    if(!item.description?.trim())missing.push(t('Mô tả cách kiểm tra','檢查方式敘述'));
    if(!item.standard?.trim()&&!item.notApplicable)missing.push(t('Tiêu chuẩn','檢查標準'));
    if((!item.frequency?.trim()&&!item.rule||item.rule?.cadence==='none')&&!item.notApplicable)missing.push(t('Tần suất (không chặn gửi/duyệt)','檢查頻率（不阻擋送審／核准）'));
    return {item,missing};
  }).filter(row=>row.missing.length);
  const coverageIssues=()=>{
    if(version()?.status!=='draft')return [];
    const items=snapshot()?.items||[];
    // Preserve the former strict-equality behavior for malformed/non-string keys.
    if(items.some(item=>typeof item.productCode!=='string'||typeof item.stageCode!=='string')||
      catalog.products.some(product=>typeof product.code!=='string'||(product.stages||[]).some(stage=>typeof stage!=='string')))
      return catalog.products.flatMap(p=>(p.stages||[]).filter(stage=>!(snapshot()?.items||[]).some(i=>!i.deleted&&i.standardEnabled&&!i.notApplicable&&i.productCode===p.code&&i.stageCode===stage)).map(stage=>({product:p.code,stage})));
    // Rebuild per call: working edits, product routes and permissions may change.
    // Nested Sets preserve exact product/stage identity without delimiter collisions.
    const covered=new Map();
    for(const item of items) {
      if(item.deleted||!item.standardEnabled||item.notApplicable)continue;
      let stages=covered.get(item.productCode);
      if(!stages){stages=new Set();covered.set(item.productCode,stages);}
      stages.add(item.stageCode);
    }
    return catalog.products.flatMap(product=>(product.stages||[])
      .filter(stage=>!covered.get(product.code)?.has(stage))
      .map(stage=>({product:product.code,stage})));
  };
  const photoUrl = photo => photo.preview || localPhotos.get(photo.id)?.preview || `${API}/photo?id=${encodeURIComponent(photo.id)}`;
  const same = (left,right) => JSON.stringify(left) === JSON.stringify(right);
  function mergeDraft(base, local, latest) {
    const clashes = [];
    const mergeRows = kind => {
      const before = new Map((base?.[kind]||[]).map(row=>[row.id,row]));
      const changed = new Map((local?.[kind]||[]).map(row=>[row.id,row]));
      const rows = (latest?.[kind]||[]).map(remote=>{
        const old=before.get(remote.id), mine=changed.get(remote.id);
        if(!old||!mine)return remote;
        const mineChanged=!same(mine,old), serverChanged=!same(remote,old);
        if(mineChanged&&serverChanged&&!same(mine,remote))
          clashes.push({kind,id:remote.id,code:remote.code,local:copy(mine),remote:copy(remote)});
        return mineChanged?mine:remote;
      });
      for(const mine of changed.values())if(!rows.some(row=>row.id===mine.id))
        clashes.push({kind,id:mine.id,code:mine.code,local:copy(mine),remote:null});
      return rows;
    };
    return {snapshot:{errors:mergeRows('errors'),items:mergeRows('items')},clashes};
  }
  const product = () => catalog.products.find(p => p.code === productCode);
  function retainedStages() {
    const route = new Set(product()?.stages || []);
    return [...new Set((snapshot()?.errors || []).filter(row => !row.deleted && row.productCode === productCode && !route.has(row.stageCode)).map(row => row.stageCode))];
  }
  const canAssignStage = () => !!product()?.stages.includes(stageCode);
  const errorsFor = () => (snapshot()?.errors || []).filter(e => !e.deleted && e.productCode === productCode && e.stageCode === stageCode);
  const itemsFor = () => (snapshot()?.items || []).filter(i => !i.deleted && i.errorId === errorId);
  const chosenError = () => (snapshot()?.errors || []).find(e => e.id === errorId && !e.deleted);
  const formatted = value => value || `<span class="ipqcc-missing">${t('Chờ bổ sung','待補')}</span>`;
  const paragraphs = value => String(value||'').split(/\n\s*\n/);
  function instructionHTML(item) {
    const chunks=paragraphs(item.description), end=chunks.length, photos=item.mediaItems||[];
    const photoAt=index=>{
      const content=photos.filter(photo=>Math.min(Number.isInteger(photo.afterParagraph)?photo.afterParagraph:end,end)===index)
        .map(photo=>`<button type="button" data-ipqcc-view="${h(item.id)}" data-index="${photos.indexOf(photo)}"><img decoding="async" loading="lazy" src="${h(photoUrl(photo))}" alt="${h(photo.name)}"><small>${h(photo.note||photo.name)}</small></button>`).join('');
      return content?`<div class="ipqcc-photos">${content}</div>`:'';
    };
    return `<div class="ipqcc-instruction"><b>${t('Mô tả cách kiểm tra','檢查方式敘述')}</b>${photoAt(0)}${chunks.map((chunk,index)=>`<p data-i18n-skip="true">${formatted(h(chunk))}</p>${photoAt(index+1)}`).join('')}</div>`;
  }

  function syncSelection() {
    const data = snapshot();
    if (!catalog.products.some(p => p.code === productCode))
      productCode = data?.errors.find(e => !e.deleted)?.productCode || catalog.products[0]?.code || '';
    const routes = product()?.stages || [];
    if (!routes.includes(stageCode) && !retainedStages().includes(stageCode)) stageCode = routes.find(code => data?.errors.some(e => !e.deleted && e.productCode === productCode && e.stageCode === code)) || routes[0] || '';
    if (!errorsFor().some(e => e.id === errorId)) errorId = errorsFor()[0]?.id || '';
  }
  // The entry response uses the established workflow wire format. Only these C
  // snapshot slots carry live references. Every form still gets an independent copy.
  function expandEntry(body) {
    if(body.wireVersion===undefined)return body;
    const {wireVersion,liveContent,...entry}=body;
    if(wireVersion!==1)throw Error('INVALID_WORKFLOW_RESPONSE');
    const {control}=entry,flow=control.workflow;
    const resolve=(value,field)=>{
      if(!value||typeof value!=='object'||!Object.hasOwn(value,'__liveContent'))return value;
      const ref=value.__liveContent;
      if(typeof ref!=='string'||Object.keys(value).length!==1)throw Error('INVALID_WORKFLOW_RESPONSE');
      const [key,member,...extra]=ref.split('#');
      if(member!==field||extra.length||!liveContent||!Object.hasOwn(liveContent,key))throw Error('INVALID_WORKFLOW_RESPONSE');
      const snapshot=liveContent[key];
      if(!Array.isArray(snapshot?.errors)||!Array.isArray(snapshot?.items)||field&&!Object.hasOwn(snapshot,field))throw Error('INVALID_WORKFLOW_RESPONSE');
      return copy(field?snapshot[field]:snapshot);
    };
    for(const version of control.versions){
      version.snapshot=resolve(version.snapshot);
      // Older versions may also mirror these fields at the version level.
      for(const field of ['equipment','groups','categories','subcategories','issues']){
        if(Object.hasOwn(version,field))version[field]=resolve(version[field],field);
      }
    }
    flow.working=resolve(flow.working);
    flow.active.content=resolve(flow.active.content);
    if(flow.saved)flow.saved.content=resolve(flow.saved.content);
    return entry;
  }
  async function read(preserve = false, isCurrent=()=>true, parallelAccess=false,allowSaveNotice=false) {
    if(saveInputNoticePending()&&!allowSaveNotice)throw Error('IPQCC_SAVE_INPUT_RECHECK_REQUIRED');
    const sequence=++readSequence,mount=mountSequence,priorControl=control,priorRevision=revision,requestActor=identity(),requestActorId=requestActor?.id,requestEpoch=window.ProcessSync?.identityGeneration?.(),
      delivery=window.ProcessSync?.captureDelivery?.(),owns=()=>(allowSaveNotice||!saveInputNoticePending())&&!window.ProcessSync?.requiresReload&&identity()===requestActor&&identity()?.id===requestActorId&&requestEpoch===window.ProcessSync?.identityGeneration?.()&&sequence===readSequence&&mount===mountSequence&&control===priorControl&&revision===priorRevision&&isCurrent()&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));
    if(readQuarantinedDraft&&!ownsQuarantinedDraft())readQuarantinedDraft=null;
    if(readAckContext&&(readAckContext.actor!==requestActor||readAckContext.id!==requestActorId||readAckContext.epoch!==requestEpoch))readAckContext=null;
    const quarantineDenied=error=>{if(!owns())return;if([401,403].includes(error?.status)){readAccessBlock={actor:requestActor,id:requestActorId,epoch:requestEpoch,status:error.status};if(!ownsQuarantinedDraft())readQuarantinedDraft={actor:requestActor,id:requestActorId,epoch:requestEpoch,revision:priorRevision,working:working?copy(working):null,modal};modal=null;viewer=null;picker=null;caseHistory=null;conflict=null;}if(readAccessBlocked())reviewDraw();};
    let body;
    try {
    const loadData=async()=>{
      const response=await fetch(API+'?caseMetadata=1',{cache:'no-store',headers:{...headers(),'X-IPQC-C-Entry-Wire':'1'}});
      const value=await response.json().catch(()=>({}));
      if(!owns())throw Error('IPQCC_READ_SUPERSEDED');
      if(!response.ok||!value.control||!Number.isInteger(value.revision))throw Object.assign(Error(value.error||t('Không tải được IPQC-C','IPQC-C 載入失敗')),{status:response.status});
      return expandEntry(value);
    };
    if(parallelAccess){
      const settled=await Promise.allSettled([loadData().catch(error=>{quarantineDenied(error);throw error;}),Promise.resolve().then(()=>sharedTransport().permissions({isCurrent:owns})).catch(error=>{quarantineDenied(error);throw error;})]);
      if(!owns())throw Error('IPQCC_READ_SUPERSEDED');
      // A current denial wins even when the other leg failed transiently.
      const denied=settled.find(result=>result.status==='rejected'&&[401,403].includes(result.reason?.status));
      if(denied)throw denied.reason;
      const failed=settled.find(result=>result.status==='rejected');if(failed)throw failed.reason;
      body=settled[0].value;
    }else{body=await loadData();await sharedTransport().permissions({isCurrent:owns});}
    if(!owns())throw Error('IPQCC_READ_SUPERSEDED');
    } catch(error) {if(!owns())throw Error('IPQCC_READ_SUPERSEDED');quarantineDenied(error);if(error&&typeof error==='object')readErrorOwners.set(error,owns);if((error?.code||error?.message)==='ACCESS_READ_SUPERSEDED')readRecoveryNeeded=true;throw error;}
    readRecoveryNeeded=false;readAccessBlock=null;readAckContext=null;saveInputNotice=null;
    control = body.control; revision = body.revision; catalog = body.catalog || catalog;
    equipmentGroups = body.equipmentGroups || [];
    equipment = body.equipment || [];
    equipmentCategories = body.equipmentCategories || [];
    equipmentSubcategories = body.equipmentSubcategories || [];
    if (!control.versions.some(v => v.id === selectedVersionId)) selectedVersionId = open()?.id || active()?.id || '';
    if ((!preserve && !localChanges.length) || !working) working = open()?.status === 'draft' ? copy(open().snapshot) : null;
    syncSelection();
  }
  function stageLocal(action,detail,closeModal){
    if(busy)throw Error(t('Đang xử lý; vui lòng chờ rồi thử hoàn tất lại.','操作處理中，請稍後再按完成。'));
    if(!editing())throw Error('FORBIDDEN');
    if(sharedClient?.hasUnknown())throw Error(t('Kết quả thao tác trước chưa xác định; hãy đóng biểu mẫu và kiểm tra kết quả trước khi hoàn tất.','前次操作結果尚未確認；請先關閉表單並查證操作結果，再按完成。'));
    if(action.startsWith('create')&&!operationAllowed('create')||action.startsWith('delete')&&!operationAllowed('delete'))throw Error('FORBIDDEN');
    if(localChanges.length>=256)throw Error('LOCAL_SAVE_LIMIT');
    if(action.startsWith('delete')&&detail.id?.startsWith('local-')){
      const ids=new Set([detail.id,...(action==='delete-error'?working.items.filter(row=>row.errorId===detail.id).map(row=>row.id):[])]);
      localChanges=localChanges.filter(change=>!ids.has(change.localId)&&!ids.has(change.input?.errorId)&&!ids.has(change.input?.id)&&!change.patches?.some(patch=>ids.has(patch.path[1]?.id)));
      working.errors=working.errors.filter(row=>!ids.has(row.id));working.items=working.items.filter(row=>!ids.has(row.id));
      draw();return {local:true};
    }
    const change=action==='apply'?copy(detail):{moduleAction:action,input:copy(detail)};
    if(action==='apply')for(const patch of change.patches){
      const row=working[patch.path[0]].find(row=>row.id===patch.path[1].id);
      if(!row||row.deleted)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
      row[patch.path[2]]=copy(patch.value);
    }
    else if(action.startsWith('create')){
      change.localId='local-'+crypto.randomUUID();
      if(action==='create-error'){
        working.errors.push({id:change.localId,...detail,reason:'',deleted:false});errorId=change.localId;
      }else{
        const parent=working.errors.find(row=>row.id===detail.errorId&&!row.deleted);if(!parent)throw Error('ERROR_CODE_REMOVED');
        working.items.push({id:change.localId,code:t('Chưa lưu','尚未存取'),errorId:parent.id,productCode:parent.productCode,stageCode:parent.stageCode,
          standard:'',description:'',note:'',reason:'',tool:'',method:'',frequency:'',standardEnabled:true,cpkEnabled:false,notApplicable:false,deleted:false,equipmentId:'',equipmentGroupId:'',equipmentSnapshot:null,mediaItems:[],...detail.item});
      }
    }else{
      const kind=action==='delete-error'?'errors':'items',row=working[kind].find(row=>row.id===detail.id&&!row.deleted);
      if(!row)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
      change.guards=[{path:[kind,{id:row.id}],value:copy(row)}];
      if(kind==='errors'){change.guards.push({path:['items'],value:copy(working.items)});for(const child of working.items)if(child.errorId===row.id)child.deleted=true;}
      row.deleted=true;
    }
    localGeneration ||= control.workflow?.generation || null;localChanges.push(change);
    if(closeModal)closeEditor(true,false);
    message='';draw();toast(t('Đã cập nhật cục bộ · bấm Lưu để chia sẻ','已更新本機輸入 · 按存取後共用'));return {local:true};
  }
  // Three-way comparison at explicit Save only. No shared state is changed by
  // comparison or by a choice; the existing atomic handler owns the commit.
  function compareLocalSave(base, local, latest, choices={}) {
    const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
    const equal=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
    const changes=[],clashes=[],live=clone(latest);
    const fields={errors:['code','name','note','reason'],items:['code','standard','description','note','reason','tool','method','frequency','cpkEnabled','standardEnabled','notApplicable','notApplicableReason','equipmentGroupId','equipmentId','mediaItems','rule']};
    const choose=(key,b,mine,theirs,label)=>{
      if(equal(mine,b))return clone(theirs);
      if(equal(theirs,b)||equal(mine,theirs))return clone(mine);
      if(!choices[key])clashes.push({key,label,base:clone(b),mine:clone(mine),theirs:clone(theirs)});
      return clone(choices[key]==='mine'?mine:theirs);
    };
    const photos=(b,m,r,key,label)=>{
      const group=rows=>{const result=new Map();for(const row of rows||[]){const id=row.id||row.url;result.set(id,[...(result.get(id)||[]),row]);}return result;};
      const bg=group(b),mg=group(m),rg=group(r),resolved=new Map();
      for(const id of new Set([...rg.keys(),...mg.keys(),...bg.keys()])){
        const before=bg.get(id)||[],mine=mg.get(id)||[],theirs=rg.get(id)||[];
        // Repeated content hashes have no stable occurrence ID. Resolve only
        // that ambiguous group, never the entire item's photo collection.
        if(Math.max(before.length,mine.length,theirs.length)>1||!before.length||!mine.length||!theirs.length)
          resolved.set(id,choose(key+':'+id,before,mine,theirs,label+' · '+id));
        else {const row={...theirs[0]};for(const field of new Set([...Object.keys(before[0]),...Object.keys(mine[0]),...Object.keys(theirs[0])]))
          row[field]=choose(key+':'+id+':'+field,before[0][field],mine[0][field],theirs[0][field],label+' · '+field);resolved.set(id,[row]);}
      }
      const ids=rows=>(rows||[]).map(row=>row.id||row.url);
      const ordering=choose(key+':order',ids(b),ids(m),ids(r),label+' · order');
      const remaining=new Map([...resolved].map(([id,rows])=>[id,[...rows]])),result=[];
      for(const id of ordering){const row=remaining.get(id)?.shift();if(row)result.push(row);}
      for(const rows of remaining.values())result.push(...rows);
      return result;
    };
    // A child edit also matters when a peer deleted its parent. Determine that
    // intent once, retaining the comparison's first matching base item.
    const firstBaseItems=new Map(),changedChildParents=new Set();
    for(const item of base.items)if(!firstBaseItems.has(item.id))firstBaseItems.set(item.id,item);
    for(const item of local.items){
      if(!changedChildParents.has(item.errorId)&&!equal(item,firstBaseItems.get(item.id)))changedChildParents.add(item.errorId);
    }
    const deletedParents=new Set(),revivedParents=new Set();
    for(const kind of ['errors','items']){
      const originals=new Map(base[kind].map(row=>[row.id,row]));
      for(const mine of local[kind]){
        if(kind==='items'&&deletedParents.has(mine.errorId))continue;
        const before=originals.get(mine.id);
        if(!before){
          if(mine.deleted)continue;
          if(!mine.id.startsWith('local-'))throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
          const input=kind==='errors'?{code:mine.code,productCode:mine.productCode,stageCode:mine.stageCode,name:mine.name,note:mine.note,reason:mine.reason}:{errorId:mine.errorId,item:Object.fromEntries(fields.items.filter(key=>mine[key]!==undefined).map(key=>[key,clone(mine[key])]))};
          changes.push({moduleAction:kind==='errors'?'create-error':'create-item',localId:mine.id,input});live[kind].push(clone(mine));continue;
        }
        const childIntent=kind==='errors'&&changedChildParents.has(mine.id);
        if(equal(before,mine)&&!childIntent&&!(kind==='items'&&revivedParents.has(mine.errorId)))continue;
        const theirs=live[kind].find(row=>row.id===mine.id);
        if(mine.deleted&&!before.deleted){
          if(kind==='errors')deletedParents.add(mine.id);
          if(!theirs||theirs.deleted)continue;
          const beforeGroup=kind==='errors'?{row:before,items:base.items.filter(row=>row.errorId===mine.id)}:before;
          const remoteGroup=kind==='errors'?{row:theirs,items:latest.items.filter(row=>row.errorId===mine.id)}:theirs;
          const selected=choose(kind+':'+mine.id+':delete',beforeGroup,null,remoteGroup,mine.code+' · delete');
          if(selected!==null)continue;
          const guards=[{path:[kind,{id:mine.id}],value:clone(theirs)}];
          if(kind==='errors')guards.push({path:['items'],value:clone(live.items)});
          changes.push({moduleAction:kind==='errors'?'delete-error':'delete-item',input:{id:mine.id,...(kind==='errors'?{cascade:true}:{})},guards});
          theirs.deleted=true;if(kind==='errors')for(const row of live.items)if(row.errorId===mine.id)row.deleted=true;
          continue;
        }
        if(!theirs)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
        if(theirs.deleted&&!mine.deleted){
          const group=kind==='errors',key=kind+':'+mine.id+':revive';
          const old=group?{row:before,items:base.items.filter(row=>row.errorId===mine.id)}:before;
          const own=group?{row:mine,items:local.items.filter(row=>row.errorId===mine.id)}:mine;
          const peer=group?{row:theirs,items:latest.items.filter(row=>row.errorId===mine.id)}:theirs;
          const inherited=kind==='items'&&revivedParents.has(mine.errorId);
          const selected=inherited?own:choose(key,old,own,peer,mine.code+' · deleted');
          if(!equal(selected,own)){if(group)deletedParents.add(mine.id);continue;}
          const guards=[{path:[kind,{id:mine.id}],value:clone(theirs)}];
          if(group){guards.push({path:['items'],value:clone(live.items)});revivedParents.add(mine.id);}
          else {const parent=live.errors.find(row=>row.id===mine.errorId&&!row.deleted);if(!parent)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');guards.push({path:['errors',{id:parent.id}],value:clone(parent)});}
          changes.push({moduleAction:group?'revive-error':'revive-item',input:{id:mine.id},guards});theirs.deleted=false;
        }
        const patches=[],guards=[],guardRow=clone(theirs);
        for(const field of fields[kind]){
          if(equal(before[field],mine[field]))continue;
          const key=kind+':'+mine.id+':'+field,label=mine.code+' · '+field;
          const value=field==='mediaItems'?photos(before[field],mine[field],theirs[field],key,label):choose(key,before[field],mine[field],theirs[field],label);
          if(equal(value,theirs[field]))continue;
          const path=[kind,{id:mine.id},field];patches.push({op:'set',path,value});guards.push(Object.hasOwn(theirs,field)?{path,value:clone(theirs[field])}:{path:[kind,{id:mine.id}],value:guardRow});theirs[field]=clone(value);
        }
        if(patches.length)changes.push({patches,guards});
      }
    }
    return {changes,clashes};
  }
  let cancelSaveChoice=null;
  function chooseSaveConflicts(rows,isCurrent){
    return new Promise(resolve=>{
      const overlay=document.createElement('div');overlay.className='ipqcc-overlay';overlay.dataset.ipqccSaveChoice='1';
      overlay.innerHTML=`<section class="ipqcc-dialog" role="dialog" aria-modal="true" aria-label="${t('Xung đột','修訂衝突')}"><header><h3>${t('Chọn tất cả nội dung xung đột','整組選擇衝突內容')}</h3></header><div class="ipqcc-dialog-body"><p>${t('Lựa chọn áp dụng cho tất cả xung đột; giữ cả hai phần không xung đột.','選擇套用至全部衝突；雙方未衝突內容均保留。')}</p>${rows.map(row=>`<article><h4>${h(row.label)}</h4><strong>${t('Của tôi','我的')}</strong><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${h(JSON.stringify(row.mine,null,2))}</pre><strong>${t('Của người khác','對方的')}</strong><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${h(JSON.stringify(row.theirs,null,2))}</pre></article>`).join('')}</div><footer><button type="button" data-cancel>${t('Hủy','取消')}</button><button type="button" data-save-choice="mine">${t('Dùng tất cả của tôi','整組用我的')}</button><button type="button" data-save-choice="theirs">${t('Dùng tất cả của người khác','整組用對方的')}</button></footer></section>`;
      const close=result=>{if(cancelSaveChoice===cancel)cancelSaveChoice=null;overlay.remove();resolve(isCurrent()?result:null);};
      const cancel=()=>close(null);cancelSaveChoice=cancel;
      overlay.querySelector('[data-cancel]').onclick=()=>close(null);
      for(const choice of ['mine','theirs'])overlay.querySelector('[data-save-choice="'+choice+'"]').onclick=()=>close(Object.fromEntries(rows.map(row=>[row.key,choice])));
      overlay.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(null);}else if(event.key==='Tab'){const nodes=[...overlay.querySelectorAll('button')].filter(node=>!node.disabled);if(document.activeElement===(event.shiftKey?nodes[0]:nodes.at(-1))){event.preventDefault();(event.shiftKey?nodes.at(-1):nodes[0]).focus();}}});
      document.body.append(overlay);overlay.querySelector('[data-cancel]').focus();
    });
  }
  async function compareBeforeSave(isCurrent){
    const base=copy(control.workflow.working),local=copy(working),generation=control.workflow.generation;
    const raw=JSON.stringify({working,localChanges,localGeneration});
    const current=()=>isCurrent()&&raw===JSON.stringify({working,localChanges,localGeneration});
    // Hash bytes locally before comparison; no upload occurs while a choice is open.
    const photoIds=new Map();
    for(const [id,photo] of localPhotos){
      if(!photo.hash)photo.hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await photo.file.arrayBuffer())),byte=>byte.toString(16).padStart(2,'0')).join('');
      if(!current())throw Error('IPQCC_READ_SUPERSEDED');photoIds.set(id,photo.hash);
    }
    for(const item of local.items)for(const photo of item.mediaItems||[])if(photoIds.has(photo.id))photo.id=photoIds.get(photo.id);
    // A conditional check can reuse only the complete snapshot already read in
    // this Save attempt. Any global revision change returns the current body.
    let previous=null;
    const readLatest=async()=>{
      const token=Number.isSafeInteger(previous?.revision)?'state:'+previous.revision:null;
      const latest=await sharedTransport().read(token,{requireAcceptedAccess:true});
      if(!current())throw Error('IPQCC_READ_SUPERSEDED');
      if(latest.permissions?.edit!==true||latest.permissions?.save!==true)throw Error('FORBIDDEN');
      if(latest.unchanged===true){
        if(!token||latest.revision!==previous.revision)throw Error('INVALID_WORKFLOW_RESPONSE');
        return previous.workflow;
      }
      const flow=latest.workflow;
      if(!flow||flow.generation!==generation)throw Error('STALE_GENERATION');
      if(flow.pendingId||flow.editable===false)throw Error('PENDING_LOCKED');
      if(flow.scope!=='ipqc-c'||flow.editable!==true||!Number.isSafeInteger(flow.revision)||flow.revision<0||
        !Number.isSafeInteger(latest.revision)||latest.revision<0||
        !Array.isArray(flow.working?.errors)||!Array.isArray(flow.working?.items))throw Error('INVALID_WORKFLOW_RESPONSE');
      previous=latest;
      return flow;
    };
    let flow=await readLatest();
    while(current()){
      let compared=compareLocalSave(base,local,flow.working);
      if(compared.clashes.length){
        const choices=await chooseSaveConflicts(compared.clashes,current);
        if(!choices)throw Error('LOCAL_SAVE_CANCELLED');
        // Consent applies only to the exact revision that was displayed.
        const fresh=await readLatest();
        if(fresh.revision!==flow.revision){flow=fresh;continue;}
        compared=compareLocalSave(base,local,flow.working,choices);
      }
      const changes=await prepareLocalSave(current,compared.changes);
      // Photo upload is also asynchronous. Compare again automatically if a peer
      // wrote before the final Save; cancellation never uploads a selected file.
      const fresh=await readLatest();
      if(fresh.revision!==flow.revision){flow=fresh;continue;}
      return {localChanges:changes,expectedRevision:flow.revision};
    }
    throw Error('IPQCC_READ_SUPERSEDED');
  }

  async function prepareLocalSave(isCurrent,selectedChanges=localChanges){
    if(localGeneration&&localGeneration!==control.workflow.generation)throw Error('STALE_GENERATION');
    const changes=copy(selectedChanges),ids=new Map();
    const referenced=new Set(),photosById=new Map(localPhotos);for(const photo of localPhotos.values())if(photo.hash)photosById.set(photo.hash,photo);
    const collect=value=>{if(Array.isArray(value))value.forEach(collect);else if(value&&typeof value==='object'){if(photosById.has(value.id))referenced.add(value.id);Object.values(value).forEach(collect);}};collect(changes);
    for(const id of referenced){const photo=photosById.get(id);if(!photo.uploaded)photo.uploaded=await upload(photo.file);if(photo.hash&&photo.uploaded!==photo.hash)throw Error('PHOTO_HASH_MISMATCH');if(!isCurrent())throw Error('IDENTITY_CHANGED');ids.set(id,photo.uploaded);}
    const replace=value=>Array.isArray(value)?value.map(replace):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,key==='id'&&ids.has(v)?ids.get(v):replace(v)])):value;
    return replace(changes);
  }
  async function write(action, detail = {}, closeModal = false) {
    if(['apply','create-item','create-error','delete-item','delete-error'].includes(action)){try{return stageLocal(action,detail,closeModal);}catch(error){message=error.message;draw();return null;}}
    if(readAccessBlocked()){message='READ_ACCESS_RECHECK_REQUIRED';draw();reviewDraw();return null;}
    // Keep existing pending cases on their verified legacy review path. All new
    // editing rounds and adopted drafts use V3 without silently saving content.
    if(control?.workflow||!['approve','reject','withdraw'].includes(action))return writeShared(action,detail,closeModal);
    if (busy) return null;
    if (conflict) { message=t('Cần xử lý xung đột trước khi lưu','請先處理修訂衝突'); draw(); return null; }
    busy = true; message = '';const restoreView=window.VersionDraftUI.preserveView(host,reviewHost),requestActor=identity();let cancelled=false;
    try {
      if(['approve','reject','withdraw'].includes(action)){
        const target=control.versions.find(v=>v.id===(detail.versionId||open()?.id)),selfReview=action!=='withdraw'&&target?.creatorId===requestActor.id;
        const answer=await window.VersionDraftUI.confirmReview({action,scope:`IPQC-C · V${target?.number}`,reason:detail.comment||'',selfReview});if(!answer){cancelled=true;return null;}
        if(identity()!==requestActor)throw Error('IDENTITY_CHANGED');detail={...detail,versionId:target?.id,versionRevision:target?.revision,comment:answer.reason,reason:answer.reason,selfReviewConfirmed:answer.selfReviewConfirmed};
      }
      let response, body;
      for (let attempt=0;attempt<2;attempt++) {
        const prior = open(), priorActive = control?.activeVersionId;
        response = await fetch(API, { method:'POST', headers:headers(), body:JSON.stringify({ action,
          baseRevision:revision, versionId:prior?.id, versionRevision:prior?.revision, ...detail }) });
        body = await response.json().catch(() => ({}));
        if (response.status !== 409 || attempt === 1) break;
        const oldSnapshot = prior?.snapshot;
        await read(true);
        const latest = open();
        if (prior?.id === latest?.id && prior?.revision === latest?.revision && priorActive === control.activeVersionId) continue;
        if (prior?.id === latest?.id && latest?.status === 'draft' && priorActive === control.activeVersionId) {
          const merged=mergeDraft(oldSnapshot,working||oldSnapshot,latest.snapshot);
          working=merged.snapshot;
          if (!merged.clashes.length) {
            if (detail.snapshot) detail.snapshot=working;
            continue;
          }
          conflict={items:merged.clashes,statusChanged:false};
          throw Error(`${t('Cùng một mục đã được sửa ở nơi khác','同一項目已在其他位置修改')}。${t('Nội dung không xung đột vẫn được giữ; hãy đối chiếu từng mục trước khi lưu','未衝突內容已保留；請逐項核對後再儲存')}。`);
        }
        conflict={items:[],statusChanged:true};
        throw Error(`${t('Trạng thái phiên bản đã thay đổi','版本狀態已改變')}。${t('Đã giữ nguyên phần nhập chưa lưu của bạn','未儲存輸入已保留')}。`);
      }
      if (!response.ok || !body.control || !Number.isInteger(body.revision))
        throw Object.assign(Error([body.error, ...(body.errors || [])].filter(Boolean).join('\n') || `HTTP ${response.status}`), {details:body.details});
      control = body.control; revision = body.revision;
      selectedVersionId = open()?.id || active()?.id || selectedVersionId;
      working = open()?.status === 'draft' ? copy(open().snapshot) : null;
      if (action === 'create-error') errorId = working?.errors.at(-1)?.id || errorId;
      if (closeModal) closeEditor(true);
      syncSelection();
      void window.ProcessSync?.refresh?.().catch(() => { /* This dedicated CAS response already confirmed the write. */ });
      window.dispatchEvent(new CustomEvent('quality-equipment-references-updated'));
      if (['approve', 'reject', 'withdraw'].includes(action))
        void window.RoutineEquipmentUI?.reconcilePendingReplacements?.();
      message = '';toast(t('Đã lưu trên máy chủ','已由伺服器保存'));
      return body;
    } catch (error) {
      if(isReadSuperseded(error)){cancelled=true;return null;}
      message = displayDraftError(error) || t('Không lưu được','儲存失敗');
      return null;
    } finally { busy = false;if(!cancelled){draw();reviewDraw();restoreView();} }
  }
  const productRows = () => {
    const query = fold(search.trim());
    const filtered = catalog.products.filter(p => !query || fold(`${p.code} ${p.name}`).includes(query));
    return `<p class="ipqcc-count">${filtered.length} / ${catalog.products.length} ${t('sản phẩm','個產品')}</p>${filtered.map(p =>
      `<button type="button" class="ipqcc-product ${p.code === productCode ? 'selected':''}" data-ipqcc-product="${h(p.code)}"><code>${h(p.code)}</code><span data-i18n-skip="true">${h(p.name)}</span></button>`).join('') || `<p>${t('Không tìm thấy sản phẩm','找不到產品')}</p>`}`;
  };
  // A local equipmentId patch deliberately does not rewrite the server snapshot.
  // Reuse a snapshot only for its own ID; otherwise preview the selected registry row.
  function equipmentForDisplay(item) {
    if(!item.equipmentId)return null;
    return item.equipmentSnapshot?.id===item.equipmentId?item.equipmentSnapshot:equipment.find(row=>row.id===item.equipmentId)||null;
  }
  function equipmentDetailHTML(item) {
    const eq=equipmentForDisplay(item);
    return `<div class="ipqcc-selected-equipment">${item.equipmentId?eq?`${eq.photoId?`<img decoding="async" loading="lazy" src="/api/routine-equipment/photo?id=${h(eq.photoId)}" alt="">`:''}<span>${h(eq.assetCode||'')} / ${h(eq.pieceMark||'')} · ${h(eq.name||'')}</span>`:`<span>${h(item.equipmentId)}</span>`:t('Kiểm tra trực quan','目視檢查')}</div>`;
  }
  function equipmentListPreview(item) {
    if (!item.equipmentId) return '';
    const eq=equipmentForDisplay(item);
    if (!eq) return '';
    return `<a class="ipqcc-equipment-preview" href="/process/?system=quality&view=data&dataTab=quality-routine-equipment&equipmentId=${encodeURIComponent(item.equipmentId)}" target="_blank" rel="noopener" title="${h(t('Xem thiết bị','查看檢具資訊'))}">${eq.photoId?`<img decoding="async" loading="lazy" src="/api/routine-equipment/photo?id=${h(eq.photoId)}" alt="${h(eq.name||'')}">`:'◇'}<span><b>${h(eq.assetCode)} / ${h(eq.pieceMark)}</b><small>${h(eq.name||'')}</small></span></a>`;
  }
  async function loadCaseHistory(before='') {
    const state=caseHistory||{cases:[],next:null,total:0,reviewCase:null,itemPage:0};
    caseHistory=state;state.loading=true;state.error='';draw();
    try {const result=await sharedTransport().history(before);if(caseHistory!==state)return;Object.assign(state,result,{reviewCase:null,itemPage:0});}
    catch(error){state.error=error.message;}
    finally{state.loading=false;if(caseHistory===state){draw();host?.querySelector('#ipqcc-case-close')?.focus({preventScroll:true});}}
  }
  async function loadCase(id) {
    const state=caseHistory;if(!state)return;state.loading=true;state.error='';draw();
    try{const result=await sharedTransport().reviewCase(id);if(caseHistory===state)Object.assign(state,result,{itemPage:0});}
    catch(error){state.error=error.message;}
    finally{state.loading=false;if(caseHistory===state)draw();}
  }
  function caseRowsById(rows){
    if(!rows.every(row=>typeof row.id==='string'))return id=>rows.find(row=>row.id===id);
    const index=new Map();for(const row of rows)if(!index.has(row.id))index.set(row.id,row);
    return id=>index.get(id);
  }
  function caseComparison(before,after){
    if(!before)return null;
    const prior=caseRowsById(before.items),changedItems=after.items.filter(item=>JSON.stringify(item)!==JSON.stringify(prior(item.id)));
    return {errorsBefore:before.errors.filter(row=>!row.deleted).length,errorsAfter:after.errors.filter(row=>!row.deleted).length,
      itemsBefore:before.items.filter(row=>!row.deleted).length,itemsAfter:after.items.filter(row=>!row.deleted).length,
      changed:changedItems.length,changedItems};
  }
  function caseHistoryHTML() {
    const state=caseHistory,c=state.reviewCase;
    const ids=c?[...new Set([...c.before.items,...c.content.items].map(i=>i.id))]:[];
    const beforeItems=caseRowsById(c?.before.items||[]),afterItems=caseRowsById(c?.content.items||[]),beforeErrors=caseRowsById(c?.before.errors||[]),afterErrors=caseRowsById(c?.content.errors||[]);
    const changes=ids.map(id=>({id,before:beforeItems(id),after:afterItems(id)})).filter(row=>state.showAll||!same(row.before,row.after));
    const errors=c?[...new Set([...c.before.errors,...c.content.errors].map(e=>e.id))].map(id=>({before:beforeErrors(id),after:afterErrors(id)})).filter(row=>state.showAll||!same(row.before,row.after)):[];
    const itemHTML=item=>!item?`<p>${t('Không tồn tại','不存在')}</p>`:`<p><code>${h(item.code)}</code> · ${item.deleted?t('Đã xóa','已刪除'):item.standardEnabled?t('Đang dùng','使用中'):t('Tạm ngưng','停用')}</p><dl><dt>${t('Tiêu chuẩn','標準')}</dt><dd>${h(item.standard)}</dd><dt>${t('Cách kiểm tra','檢查方式')}</dt><dd>${h(item.description)}</dd><dt>${t('Thiết bị','檢具')}</dt><dd>${h(item.equipmentSnapshot?.name||item.equipmentId||t('Bằng mắt','目視'))}</dd><dt>${t('Quy tắc','規則')}</dt><dd>${h(ruleSummary(item.rule,item.frequency))}</dd><dt>${t('Ghi chú','備註')}</dt><dd>${h(item.note)}</dd></dl><div class="ipqcc-case-photos">${(item.mediaItems||[]).map(photo=>`<a href="${h(photoUrl(photo))}" target="_blank" rel="noopener"><img decoding="async" loading="lazy" src="${h(photoUrl(photo))}" alt="${h(photo.note||photo.name)}"><span>${h(photo.note||photo.name)}</span></a>`).join('')}</div>`;
    return `<div class="ipqcc-overlay"><section class="ipqcc-dialog ipqcc-case-dialog" id="ipqcc-case-dialog" role="dialog" aria-modal="true" aria-labelledby="ipqcc-case-title"><header><h3 id="ipqcc-case-title">${t('Hồ sơ gửi duyệt cố định','固定送審案件')}</h3><button type="button" id="ipqcc-case-close" aria-label="${t('Đóng','關閉')}">×</button></header><div class="ipqcc-dialog-body">
      <p>${t('Chỉ đọc: nội dung và ảnh tại thời điểm gửi. Thay đổi bản nháp không sửa hồ sơ này. Giờ Việt Nam (UTC+7).','唯讀：送審當時內容與圖片；後續草稿修改不改写此案件。越南時間（UTC+7）。')}</p>
      ${state.error?`<p class="ipqcc-message" role="alert">${h(state.error)}</p>`:''}${state.loading?`<p role="status">${t('Đang tải…','載入中…')}</p>`:''}
      ${c?`<div class="ipqcc-case-meta"><div><b>${t('Mã hồ sơ','案件編號')}</b><code>${h(c.id)}</code></div><div><b>${t('Trạng thái','狀態')}</b>${h(status(c.status))}</div><div><b>${t('Người gửi / thời gian','送審人／時間')}</b>${h(c.actor.name)} · ${h(date(c.at))}</div><div><b>${t('Bản đã lưu / bản gốc','儲存版／基準版')}</b><code>${h(c.savedId)} / ${h(c.baseId||'—')}</code></div><div><b>${t('Lý do gửi','送審理由')}</b>${h(c.reason)}</div><div><b>${t('Kết quả xét duyệt','處理結果')}</b>${c.result?`${h(c.result.actor.name)} · ${h(date(c.result.at))}<br>${h(c.result.reason)}${c.result.selfReview?` · ${t('Tự xét duyệt','本人自審')}`:''}`:'—'}</div></div>
      <button type="button" class="button ghost" id="ipqcc-case-all">${state.showAll?t('Chỉ xem thay đổi','僅查看變更'):t('Xem cả nội dung không thay đổi','包含未變更內容')}</button>
      <h4>${t('Mã lỗi','錯誤代碼')} · ${errors.length}</h4>${errors.map(row=>`<p><code>${h(row.after?.code||row.before?.code)}</code> · ${h(row.before?.name||'—')} → ${h(row.after?.name||'—')}${row.after?.deleted?` · ${t('Đã xóa','已刪除')}`:''}</p>`).join('')}
      <h4>${state.showAll?t('Tất cả hạng mục','全部項目'):t('Hạng mục thay đổi','變更項目')} · ${changes.length}</h4>${changes.slice(state.itemPage*10,state.itemPage*10+10).map(row=>`<article class="ipqcc-case-diff"><section><h4>${t('Trước khi gửi','送審前正式內容')}</h4>${itemHTML(row.before)}</section><section><h4>${t('Nội dung đã gửi','送審固定內容')}</h4>${itemHTML(row.after)}</section></article>`).join('')}
      <div class="ipqcc-case-pages"><button class="button ghost" id="ipqcc-case-items-prev" ${state.itemPage===0?'disabled':''}>${t('Trang trước','上一頁')}</button><span>${state.itemPage+1} / ${Math.max(1,Math.ceil(changes.length/10))}</span><button class="button ghost" id="ipqcc-case-items-next" ${(state.itemPage+1)*10>=changes.length?'disabled':''}>${t('Trang sau','下一頁')}</button></div>`:
      `<div class="ipqcc-case-table"><table><thead><tr><th>${t('Thời gian / người gửi','時間／送審人')}</th><th>${t('Trạng thái','狀態')}</th><th>${t('Lý do','理由')}</th><th>${t('Hồ sơ','案件')}</th></tr></thead><tbody>${state.cases.map(row=>`<tr><td>${h(date(row.at))}<br>${h(row.actor.name)}</td><td>${h(status(row.status))}</td><td>${h(row.reason)}</td><td><button class="button ghost" data-ipqcc-case="${h(row.id)}">${t('Xem hồ sơ','查看案件')}</button></td></tr>`).join('')}</tbody></table></div><p>${state.total} ${t('hồ sơ','件案件')}</p><div class="ipqcc-case-pages"><button class="button ghost" id="ipqcc-case-first">${t('Mới nhất','最新案件')}</button><button class="button ghost" id="ipqcc-case-next" ${!state.next?'disabled':''}>${t('Trang sau','下一頁')}</button></div>`}
      </div><footer><button type="button" class="button ghost" id="ipqcc-case-legacy">${t('Phiên bản cũ · chỉ đọc','舊版本封存 · 唯讀')}</button>${c?`<button type="button" class="button ghost" id="ipqcc-case-back">${t('Danh sách hồ sơ','案件清單')}</button>`:''}<button type="button" class="button signal" id="ipqcc-case-current">${t('Về phạm vi hiện tại','返回目前範圍')}</button></footer></section></div>`;
  }
  function mainHTML() {
    if(readAccessBlocked())return readBlockedHTML();
    syncSelection(); const v = version(), data = snapshot(), pending = pendingItems();
    const selectedError = chosenError(), outside = retainedStages();
    return `<section class="ipqcc-page" id="ipqcc-page" data-i18n-skip="true">
      ${ownsQuarantinedDraft()?`<p class="ipqcc-message" role="status">${t('Sau khi đọc lại thành công, hiển thị dữ liệu máy chủ; nội dung chưa áp dụng không tự động được đưa trở lại.','重新讀取成功後顯示伺服器資料；未套用輸入不會自動帶回。')}</p>`:''}
      ${readRecoveryNeeded?`<div class="ipqcc-message" role="alert">${t('Trạng thái quyền đã thay đổi; cần đọc lại để tiếp tục. Không tự động gửi lại.','權限讀取狀態已改變，請重新讀取後繼續；不會自動重送。')} <button type="button" id="ipqcc-read-retry" class="button ghost">${t('Đọc lại dữ liệu và quyền','重新讀取資料與權限')}</button></div>`:''}
      <header class="ipqcc-header"><div><p class="eyebrow">IPQC-C</p><h2>${t('Tiêu chuẩn kiểm tra công đoạn C','C 線製程檢查標準')}</h2>
        <p>${t('Dữ liệu sản phẩm và công đoạn lấy từ danh mục hiện hành','產品與工段讀取現行主檔')}</p></div>
        <div class="ipqcc-header-actions"><label>${t('Phiên bản','版本')}<select id="ipqcc-version">${(control?.versions || []).filter(row=>row.id===open()?.id||row.id===active()?.id||row.approvalEvidence).slice().reverse().map(row => `<option value="${h(row.id)}" ${row.id === v?.id ? 'selected':''}>V${row.number} · ${h(status(row.status))} · ${h(lastEdit(row)?.actorName || row.creatorName)} · ${h(date(lastEdit(row)?.at || row.createdAt))}</option>`).join('')}</select></label>
          ${v ? `<span class="ipqcc-state">V${v.number} · ${h(status(v.status))}</span>`:''}
          ${!open() && operationAllowed('edit') ? `<button class="button signal" id="ipqcc-begin">${t('Bắt đầu sửa','開始修改')}</button>`:''}
          ${draftOpen() && operationAllowed('save') && (control?.workflow||operationAllowed('edit')) ? `<button class="button ghost" id="ipqcc-save" ${busy?'disabled':''}>${t('Lưu','存取')}</button>`:''}
          ${draftOpen() && operationAllowed('submit') && (control?.workflow||operationAllowed('edit')) ? `<button class="button signal" id="ipqcc-submit" ${busy?'disabled':''}>${t('Gửi duyệt','送出審核')}</button>`:''}
          ${control?.workflow&&permitted('approval.compare')?`<button class="button ghost" id="ipqcc-case-history">${t('Hồ sơ gửi duyệt','送審案件')}</button>`:''}
          ${v?.status === 'pending' && permitted('approval.withdraw') ? `<button class="button ghost" id="ipqcc-withdraw" ${busy?'disabled':''}>${t('Rút hồ sơ','撤回送審')}</button>`:''}
        </div></header>
      <section class="ipqcc-meta" id="ipqcc-shared-status" role="status"><span>${t('Phạm vi: toàn bộ IPQC-C — bộ lọc không thu hẹp phạm vi lưu/gửi','範圍：全部 IPQC-C — 篩選不縮小儲存／送審範圍')}</span>${control?.workflow?`<span>${control.workflow.pendingId?t('Chờ duyệt · khóa toàn bộ','待審 · 全部鎖定'):control.workflow.saved&&same(control.workflow.working,control.workflow.saved.content)?t('Đã lưu','已儲存'):t('Đã đồng bộ · chưa lưu','已同步 · 尚未儲存')}</span>${control.workflow.saved?`<span>${t('Người lưu','儲存者')}: ${h(control.workflow.saved.actor.name)} · ${h(date(control.workflow.saved.at))}</span>`:''}`:''}</section>
      ${sharedClient?.hasUnknown()?`<div class="ipqcc-message"><button class="button ghost" id="ipqcc-check-operation">${t('Kiểm tra kết quả thao tác','查證操作結果')}</button><button class="button ghost" id="ipqcc-retry-operation">${t('Thử lại cùng thao tác','重試同一操作')}</button></div>`:''}
      ${message ? `<div class="ipqcc-message" role="alert">${h(displayDraftError(message))}</div>`:''}
      ${v ? `<section class="ipqcc-meta"><span>${t('Người sửa cuối','最後編輯')}: ${h(lastEdit(v)?.actorName || v.creatorName)} · ${h(date(lastEdit(v)?.at || v.createdAt))}</span><span>${t('Gửi duyệt','送審')}: ${h(v.submittedBy || '—')} · ${h(date(v.submittedAt))}</span><span>${t('Xét duyệt','審核')}: ${h(v.reviewedBy || '—')} · ${h(date(v.reviewedAt))}</span>${v.reviewComment ? `<span>${t('Ý kiến','意見')}: ${h(v.reviewComment)}</span>`:''}</section>`:''}
      ${pending.length?`<details class="ipqcc-pending"><summary>${t('Mục cần bổ sung','待補項目')} · ${pending.length}</summary><div>${pending.slice(0,40).map(({item,missing})=>`<p><b>${h(item.code)}</b> · ${h(missing.join('、'))} ${editing()?`<button type="button" class="button ghost" data-ipqcc-fix-item="${h(item.id)}">${t('Đến sửa','前往修正')}</button>`:''}</p>`).join('')}${pending.length>40?`<p>${t('Còn','其餘')} ${pending.length-40} ${t('mục; lọc theo sản phẩm để sửa','項，請依產品篩選修正')}</p>`:''}</div></details>`:''}
      ${!v ? `<section class="ipqcc-empty">${t('Chưa có phiên bản IPQC-C','尚無 IPQC-C 版本')}</section>` :
      `<div class="ipqcc-layout"><aside class="ipqcc-products"><label for="ipqcc-search">${t('Tìm mã hoặc tên sản phẩm','搜尋產品代碼或名稱')}</label>
        <input id="ipqcc-search" type="search" value="${h(search)}" autocomplete="off" placeholder="${t('Tìm mã hoặc tên sản phẩm','搜尋產品代碼或名稱')}"><div id="ipqcc-product-results">${productRows()}</div></aside>
        <div class="ipqcc-work"><div class="ipqcc-product-head"><div><h3><code>${h(productCode)}</code> <span data-i18n-skip="true">${h(product()?.name || '')}</span></h3><p>${t('Tuyến công đoạn hiện hành','現行工段路線')}</p></div><div class="ipqcc-stages">${(product()?.stages || []).map(code => `<button type="button" data-ipqcc-stage="${h(code)}" class="${code===stageCode?'selected':''}">${h(code)} <small>${h(catalog.stages.find(s=>s.code===code)?.name || '')}</small></button>`).join('')}</div></div>
          ${outside.length?`<details class="ipqcc-retained-stages" ${outside.includes(stageCode)?'open':''}><summary>${t('Tiêu chuẩn ngoài tuyến hiện tại','路線外既有標準')}</summary>${outside.map(code=>`<button type="button" data-ipqcc-retained-stage="${h(code)}" aria-pressed="${code===stageCode}">${h(code)}</button>`).join('')}</details>`:''}
          <div class="ipqcc-columns"><section class="ipqcc-card"><header><h3>${t('Mã lỗi','錯誤代碼')} <small>${errorsFor().length}</small></h3>${editing() && canAssignStage() ? `<button class="button ghost" data-ipqcc-add="error">＋ ${t('Thêm mã lỗi','新增錯誤代碼')}</button>`:''}</header>
            <div class="ipqcc-error-list">${errorsFor().map(e => `<article class="ipqcc-error ${e.id===errorId?'selected':''}" data-ipqcc-error="${h(e.id)}"><div><code>${h(e.code)}</code><strong data-i18n-skip="true">${h(e.name || t('Chờ bổ sung','待補'))}</strong><small>${(data?.items || []).filter(i=>!i.deleted&&i.errorId===e.id).length} ${t('hạng mục','項目')}</small></div><div class="ipqcc-row-actions"><button type="button" data-ipqcc-view-error="${h(e.id)}">${t('Xem','查看')}</button>${editing()?`<button type="button" data-ipqcc-edit-error="${h(e.id)}">${t('Sửa','修改')}</button><button type="button" data-ipqcc-delete-error="${h(e.id)}">${t('Xóa','刪除')}</button>`:''}</div></article>`).join('') || `<p class="ipqcc-empty">${t('Chưa có mã lỗi trong công đoạn này','此工段尚無錯誤代碼')}</p>`}</div></section>
          <section class="ipqcc-card"><header><h3>${t('Hạng mục kiểm tra','檢查項目')} <small>${itemsFor().length}</small></h3>${editing()&&canAssignStage()&&selectedError?`<button class="button ghost" data-ipqcc-add="item">＋ ${t('Thêm hạng mục','新增檢查項目')}</button>`:''}</header>
            ${selectedError ? (itemsFor().map(i => `<details class="ipqcc-item"><summary><code>${h(i.code)}</code>${equipmentListPreview(i)}<span class="ipqcc-list-standard" data-i18n-skip="true">${h(i.standard || t('Chờ bổ sung','待補'))}</span>${i.mediaItems?.[0]?`<button type="button" class="ipqcc-cover" data-ipqcc-view="${h(i.id)}" data-index="0"><img decoding="async" loading="lazy" src="${h(photoUrl(i.mediaItems[0]))}" alt="${h(i.mediaItems[0].note||i.mediaItems[0].name)}"></button>`:''}<span class="ipqcc-status ${i.standardEnabled?'on':'off'}">${i.standardEnabled?t('Đang dùng','啟用'):t('Tạm ngưng','停用')}</span><span class="ipqcc-row-actions"><button type="button" data-ipqcc-view-item="${h(i.id)}">${t('Xem','查看')}</button>${editing()?`<button type="button" data-ipqcc-edit-item="${h(i.id)}">${t('Sửa','修改')}</button><button type="button" data-ipqcc-delete-item="${h(i.id)}">${t('Xóa','刪除')}</button>`:''}</span><span class="process-ipqc-frequency">${t('Tần suất kiểm tra','檢查頻率')}: ${h(ruleSummary(i.rule,i.frequency))}</span>${window.ProcessIPQC.referenceMarkup('C','C',i.id)}</summary>
              <div class="ipqcc-item-body"><p><b>${t('Tiêu chuẩn kiểm tra','檢查標準')}</b><span data-i18n-skip="true">${formatted(h(i.standard))}</span></p>${instructionHTML(i)}
              <p><b>${t('Dụng cụ / thiết bị','工具／設備')}</b><span data-i18n-skip="true">${formatted(h(i.tool))}</span></p>${equipmentDetailHTML(i)}<p><b>${t('Phương pháp','方法')}</b><span data-i18n-skip="true">${formatted(h(i.method))}</span></p><p><b>CPK</b>${i.cpkEnabled?t('Bật','啟用'):t('Không','關閉')}</p>
              </div></details>`).join('') || `<p class="ipqcc-empty">${t('Chưa có hạng mục','尚無檢查項目')}</p>`) : `<p class="ipqcc-empty">${t('Chọn mã lỗi để xem hạng mục','選擇錯誤代碼查看項目')}</p>`}
          </section></div></div></div><details class="ipqcc-history"><summary>${t('Lịch sử và nguồn dữ liệu','歷程與資料來源')}</summary><p>${t('Nguồn','來源')}: ${h(control?.source?.fileName || '—')} · SHA-256 ${h(control?.source?.sha256 || '—')}</p>${(v.history||[]).slice().reverse().map(event=>`<p>${h(event.action)} · ${h(event.actorName)} · ${h(date(event.at))} ${h(event.comment||'')}</p>`).join('')}</details>`}
      ${modal ? editorHTML():''}${picker ? equipmentPickerHTML():''}${viewer?viewerHTML():''}${caseHistory?caseHistoryHTML():''}
    </section>`;
  }
  function draw() {
    const content = document.querySelector('#data-content');
    if (host !== content || !content?.isConnected || content.dataset.activeTab !== 'quality-ipqc-c') return;
    const scroll = window.scrollY;
    const focused=host.contains(document.activeElement)?document.activeElement:null;
    const focusId=focused?.id,selectionStart=focused?.selectionStart,selectionEnd=focused?.selectionEnd;
    const selectors = ['.ipqcc-products','.ipqcc-card:nth-child(1)','.ipqcc-card:nth-child(2)','#ipqcc-editor .ipqcc-dialog-body','#ipqcc-equipment-dialog .ipqcc-dialog-body'];
    const positions = selectors.map(selector=>host.querySelector(selector)?.scrollTop || 0);
    host.innerHTML = mainHTML();
    const coverage=readAccessBlocked()?[]:coverageIssues();if(coverage.length)host.querySelector('.ipqcc-header')?.insertAdjacentHTML('afterend',`<details class="ipqcc-pending"><summary>${t('Sản phẩm chưa được bao phủ · không chặn gửi/duyệt','適用產品尚未完整涵蓋 · 不阻擋送審／核准')} · ${coverage.length}</summary>${coverage.map(row=>`<p>${h(row.product)} / ${h(row.stage)} <button type="button" data-ipqcc-coverage="${h(row.product)}" data-stage="${h(row.stage)}">${t('Đến sửa','前往修正')}</button></p>`).join('')}</details>`);
    selectors.forEach((selector,index)=>{const node=host.querySelector(selector);if(node)node.scrollTop=positions[index];});
    bind();paintErrorRecovery();
    if(readAccessBlocked())return;
    void window.ProcessIPQC.mountReferences(host);
    sharedClient?.gatePermissions?.();
    window.renderSharedDraftValidation?.({client:sharedClient,flow:control?.workflow,after:host.querySelector('#ipqcc-shared-status'),language,onLocate:issue=>{
      const id=issue.path?.[1]?.id,item=snapshot().items.find(row=>row.id===id),error=snapshot().errors.find(row=>row.id===id),row=item||error;if(!row||!editing())return;
      locateWorkingEditor(item?'item':'error',id);
    }});
    mountVersionState();
    window.mountSharedDraftRequestProgress?.(host,[sharedClient],language);
    const saveButton=host?.querySelector('#ipqcc-save');if(saveButton)saveButton.textContent=t('Lưu','存取');
    if(focusId){const field=document.getElementById(focusId);field?.focus({preventScroll:true});if(field?.setSelectionRange&&Number.isInteger(selectionStart))try{field.setSelectionRange(selectionStart,selectionEnd);}catch{/* Non-text controls have no selection range. */}}
    if (scroll) window.scrollTo(0,scroll);
  }
  function refreshProducts() {
    const results = host?.querySelector('#ipqcc-product-results');
    if (results) results.innerHTML = productRows();
  }
  async function upload(file) {
    if(!operationAllowed('edit'))throw Error('FORBIDDEN');
    if (!file || file.size > 5_000_000) throw Error(t('Ảnh tối đa 5 MB','圖片限 5 MB'));
    const response = await fetch(`${API}/photo`, { method:'PUT', headers:{...headers(),'Content-Type':file.type}, body:file });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !/^[a-f0-9]{64}$/.test(body.id || '')) throw Error(body.error || t('Tải ảnh thất bại','圖片上傳失敗'));
    return body.id;
  }
  function startEditor(kind, existing = null, readonly = false) {
    if(errorRecoveryPending){errorRecoveryMessage='RECEIPT_REQUIRED';paintErrorRecovery();return;}
    if (!editing() && !readonly || !existing && !canAssignStage()) return;
    message='';errorRecoveryRevision++;
    const fields = existing ? copy(existing) : {};
    if (kind === 'item' && !existing) {
      const codes = [...(control.reservedItemCodes || []), ...control.versions.flatMap(v=>(v.snapshot?.items || []).map(row=>row.code)), ...working.items.map(row=>row.code)];
      fields.code = window.suggestQualityItemCode(chosenError().code, codes);
    }
    if (kind === 'item') Object.assign(fields, {
      ruleCadence:existing?.rule?.cadence || (existing ? 'legacy' : 'batch'),
      batchKind:existing?.rule?.batchKind || 'aql',
      timeFrequency:existing?.rule?.timeFrequency || 'monthly',
      ...existing?.rule,
    });
    modal = { kind, existingId:existing?.id || '', generation:control?.workflow?.generation, base:existing?copy(existing):null, fields,
      photos: kind === 'item' ? copy(existing?.mediaItems || []) : [], pendingInsert:null, dirty:false, readonly, recoveryOwned:errorRecoveryOwner() };
    picker = null;
    if(errorRecoverySupported(modal))prepareErrorRecovery();
    draw();
    const body = host.querySelector('#ipqcc-editor .ipqcc-dialog-body');
    if (body) body.scrollTop = 0;
    if (!readonly) host.querySelector('.ipqcc-dialog input:not([readonly]),.ipqcc-dialog textarea')?.focus({preventScroll:true});
  }
  function closeEditor(force = false, redraw = true) {
    void force;
    if(errorRecoverySupported(modal)){try{discardCurrentErrorRecovery();}catch(error){errorRecoveryMessage=error.message;paintErrorRecovery();return;}}
    modal?.photos.forEach(photo => { if (photo.preview && ![...localPhotos.values()].some(p=>p.preview===photo.preview)) URL.revokeObjectURL(photo.preview); });
    modal = null; picker = null; errorRecoveryRevision++;if(redraw)draw();
  }
  function ruleSummary(rule, legacy = '') {
    if (!rule) return legacy || t('Chưa thiết lập','未設定');
    if (rule.cadence === 'none') return t('Chưa thiết lập','未設定');
    if (rule.cadence === 'time') {
      const names = {weekly:t('Hàng tuần','每週'),monthly:t('Hàng tháng','每月'),quarterly:t('Hàng quý','每季'),
        half_yearly:t('Nửa năm','每半年'),yearly:t('Hàng năm','每年'),custom:rule.customTimeText};
      return `${t('Theo thời gian','按時間')} · ${names[rule.timeFrequency]||''}`;
    }
    const names = {aql:`AQL ${rule.aqlValue||''}`,fixed_count:`${t('Cố định','固定件數')} ${rule.fixedCount||''}`,
      batch_quantity:`${t('Số lượng lô','批次數量')} ${rule.batchQuantity||''}`,
      custom:`${rule.customBatchText||''}: ${rule.customBatchValue||''}`};
    return `${t('Theo lô','按批次')} · ${names[rule.batchKind]||''}`;
  }
  function ruleEditorHTML(f) {
    const select = (name, values) => `<select name="${name}">${values.map(([value,label])=>`<option value="${value}" ${f[name]===value?'selected':''}>${label}</option>`).join('')}</select>`;
    const input = (name,label) => `<label>${label}<input name="${name}" value="${h(f[name]||'')}" data-i18n-skip="true"></label>`;
    return `<section class="ipqcc-rule-editor"><h4>${t('Tần suất kiểm tra','檢查頻率')}</h4>
      <label>${t('Cách áp dụng','方式')}${select('ruleCadence',[
        ...(modal.existingId&&!f.rule?[['legacy',t('Giữ tần suất cũ','保留原始頻率')]]:[]),
        ['none',t('Chưa thiết lập','未設定')],['batch',t('Theo lô','按批次')],['time',t('Theo thời gian','按時間')]])}</label>
      <div data-rule-block="legacy" ${f.ruleCadence==='legacy'?'':'hidden'}>${input('frequency',t('Tần suất gốc','原始頻率'))}</div>
      <div data-rule-block="batch" ${f.ruleCadence==='batch'?'':'hidden'}><label>${t('Cách lấy mẫu','取樣方式')}${select('batchKind',[
        ['aql','AQL'],['fixed_count',t('Số lượng cố định','固定件數')],['batch_quantity',t('Số lượng lô','批次數量')],['custom',t('Tùy chỉnh','自訂')]])}</label>
        <div data-batch-kind="aql" ${f.batchKind==='aql'?'':'hidden'}>${input('aqlValue','AQL')}</div>
        <div data-batch-kind="fixed_count" ${f.batchKind==='fixed_count'?'':'hidden'}>${input('fixedCount',t('Số lượng cố định','固定件數'))}</div>
        <div data-batch-kind="batch_quantity" ${f.batchKind==='batch_quantity'?'':'hidden'}>${input('batchQuantity',t('Số lượng lô','批次數量'))}</div>
        <div data-batch-kind="custom" ${f.batchKind==='custom'?'':'hidden'}>${input('customBatchText',t('Tên tùy chỉnh','自訂項目名稱'))}${input('customBatchValue',t('Số lượng / nội dung','對應數量或內容'))}</div></div>
      <div data-rule-block="time" ${f.ruleCadence==='time'?'':'hidden'}><label>${t('Tần suất','頻率')}${select('timeFrequency',[
        ['weekly',t('Hàng tuần','每週')],['monthly',t('Hàng tháng','每月')],['quarterly',t('Hàng quý','每季')],
        ['half_yearly',t('Nửa năm','每半年')],['yearly',t('Hàng năm','每年')],['custom',t('Tùy chỉnh','自訂')]])}</label>
        <div data-time-custom ${f.timeFrequency==='custom'?'':'hidden'}>${input('customTimeText',t('Mô tả chu kỳ','自訂週期說明'))}</div></div></section>`;
  }
  function editorHTML() {
    const isError = modal.kind === 'error', f = modal.fields;
    const parent = chosenError();
    const field = (key,label,textarea=false) => `<label class="ipqcc-field-${key}">${label}${textarea ? `<textarea name="${key}" data-i18n-skip="true" ${modal.readonly?'readonly':''}>${h(f[key]||'')}</textarea>` : `<input name="${key}" value="${h(f[key]||'')}" data-i18n-skip="true" ${modal.readonly?'readonly':''}>`}</label>`;
    return `<div class="ipqcc-overlay"><form class="ipqcc-dialog" id="ipqcc-editor" role="dialog" aria-modal="true"><header><h3>${modal.readonly?t('Xem','查看'):modal.existingId?t('Sửa','修改'):t('Thêm','新增')} ${isError?t('mã lỗi','錯誤代碼'):t('hạng mục kiểm tra','檢查項目')}</h3><button type="button" id="ipqcc-close" aria-label="Close">×</button></header><div class="ipqcc-dialog-body"><fieldset class="ipqcc-view-fields" ${modal.readonly?'disabled':''}>
      <p data-ipqcc-recovery-status role="status"></p>
      ${message?`<p class="ipqcc-message" role="alert">${h(displayDraftError(message))}</p>`:''}
      <section class="ipqcc-editor-context"><div><b>${t('Sản phẩm','產品')}</b><code>${h(productCode)}</code><span>${h(product()?.name||'')}</span></div><div><b>${t('Công đoạn','工段')}</b><code>${h(stageCode)}</code><span>${h(catalog.stages.find(s=>s.code===stageCode)?.name||'')}</span></div>${!isError?`<div><b>${t('Mã lỗi / tên','錯誤代碼／名稱')}</b><code>${h(parent?.code||'—')}</code><span>${h(parent?.name||'—')}</span></div>`:''}</section>
      ${isError?'':`<label>${t('Mã hạng mục kiểm tra','檢查項目編號')}<input name="code" data-quality-item-code value="${h(f.code)}" ${modal.readonly?'readonly':''} data-i18n-skip="true"></label>`}
      ${isError ? `${field('code',t('Mã lỗi','錯誤代碼'))}${field('name',t('Tên mã lỗi','錯誤名稱'))}${field('note',t('Ghi chú','備註'),true)}` :
        `<div class="ipqcc-checks"><label><input type="checkbox" name="standardEnabled" ${f.standardEnabled!==false?'checked':''}>${t('Bật tiêu chuẩn','啟用標準')}</label><label><input type="checkbox" name="cpkEnabled" ${f.cpkEnabled?'checked':''}>${t('Bật CPK','啟用 CPK')}</label></div>${field('standard',t('Tiêu chuẩn kiểm tra','檢查標準'),true)}
        ${field('description',t('Mô tả cách kiểm tra (bắt buộc)','檢查方式敘述（必填）'),true)}
        <section class="ipqcc-photo-editor"><h4>${t('Ảnh kiểm tra','檢查圖片')}</h4><button type="button" id="ipqcc-insert-photo" class="button ghost">＋ ${t('Chèn ảnh tại con trỏ mô tả','在敘述游標處插入圖片')}</button><input type="file" id="ipqcc-photo-input" accept="image/jpeg,image/png,image/webp,image/gif" multiple><div class="ipqcc-photo-grid">${modal.photos.map((photo,index)=>`<div class="ipqcc-photo-row"><img src="${h(photoUrl(photo))}" alt="${h(photo.name)}"><input data-photo-note="${index}" value="${h(photo.note||'')}" placeholder="${t('Ghi chú ảnh','圖片備註')}"><label>${t('Vị trí','位置')}<select data-photo-position="${index}">${Array.from({length:paragraphs(modal.fields.description).length+1},(_,place)=>`<option value="${place}" ${place===(Number.isInteger(photo.afterParagraph)?Math.min(photo.afterParagraph,paragraphs(modal.fields.description).length):paragraphs(modal.fields.description).length)?'selected':''}>${place===0?t('Trước văn bản','文字前'):place===paragraphs(modal.fields.description).length?t('Sau văn bản','文字後'):`${t('Sau đoạn','第')} ${place} ${t('','段後')}`}</option>`).join('')}</select></label><div><button type="button" data-photo-cover="${index}" ${index===0?'disabled':''}>${index===0?t('Ảnh bìa','列表圖'):t('Chọn ảnh bìa','設為列表圖')}</button><button type="button" data-photo-up="${index}" ${index===0?'disabled':''}>↑</button><button type="button" data-photo-down="${index}" ${index===modal.photos.length-1?'disabled':''}>↓</button><button type="button" data-photo-remove="${index}">×</button></div></div>`).join('')}</div></section>${equipmentEditorHTML(f)}${ruleEditorHTML(f)}${window.ProcessIPQC.referenceMarkup('C','C',modal.existingId)}${field('note',t('Ghi chú','備註'),true)}`}
      </fieldset></div><footer><button type="button" id="ipqcc-cancel" class="button ghost">${modal.readonly?t('Đóng','關閉'):t('Hủy','取消')}</button>${modal.readonly?'':`<button type="submit" class="button signal" ${busy?'disabled':''}>${t('Xong','完成')}</button>`}</footer></form></div>`;
  }
  function equipmentEditorHTML(f) {
    const eq = equipment.find(e=>e.id===f.equipmentId) || f.equipmentSnapshot;
    const mode = f.inspectionMode || (f.equipmentId ? 'equipment' : 'visual');
    return `<section class="ipqcc-equipment-picker"><h4>${t('Cách kiểm tra / thiết bị','檢查方式／檢具設備')}</h4><div class="ipqcc-tool-options"><label><input type="radio" name="inspectionMode" value="visual" ${mode==='visual'?'checked':''}>${t('Kiểm tra trực quan','目視檢查')}</label><label><input type="radio" name="inspectionMode" value="equipment" ${mode==='equipment'?'checked':''}>${t('Dụng cụ và thiết bị thử','檢具與測試設備')}</label></div><div id="ipqcc-equipment-box" ${mode==='equipment'?'':'hidden'}>${eq?`<article class="ipqcc-selected-equipment">${eq.photoId?`<img src="/api/routine-equipment/photo?id=${h(eq.photoId)}" alt="">`:''}<div><strong>${h(eq.assetCode)} / ${h(eq.pieceMark)}</strong><p>${h(eq.name)}</p><small>${h(eq.spec||'')}</small></div></article>`:`<p>${t('Chưa chọn thiết bị','尚未選擇設備')}</p>`}<button type="button" id="ipqcc-select-equipment" class="button ghost">${t('Chọn / đổi thiết bị','選擇／更換設備')}</button></div></section>`;
  }
  function equipmentPickerHTML() {
    const select = (field,label,rows) => `<label>${label}<select data-ipqcc-filter="${field}"><option value="">${t('Tất cả','全部')}</option>${rows.map(row=>`<option value="${h(row.id)}" ${picker[field]===row.id?'selected':''}>${h(row.name||row.id)}</option>`).join('')}</select></label>`;
    return `<div class="ipqcc-overlay ipqcc-picker-overlay"><section class="ipqcc-dialog" id="ipqcc-equipment-dialog" role="dialog" aria-modal="true"><header><h3>${t('Chọn dụng cụ và thiết bị thử','選擇檢具與測試設備')}</h3><button type="button" data-ipqcc-picker-close aria-label="${t('Đóng','關閉')}">×</button></header><div class="ipqcc-dialog-body"><div class="ipqcc-picker-filters">${select('category',t('Nhóm','類別'),equipmentCategories)}${select('subcategory',t('Phân nhóm','子類別'),equipmentSubcategories.filter(s=>!picker.category||s.categoryId===picker.category))}${select('group',t('Nhóm quy cách','規格群組'),equipmentGroups.filter(g=>(!picker.category||g.categoryId===picker.category)&&(!picker.subcategory||g.subcategoryId===picker.subcategory)))}</div><label>${t('Tìm thiết bị','搜尋設備')}<input id="ipqcc-equipment-search" type="search" value="${h(picker.query||'')}" placeholder="${t('Mã, tên, quy cách','編號、名稱、規格')}"></label><p id="ipqcc-equipment-count" role="status"></p><div class="ipqcc-equipment-results">${equipment.map(eq=>`<button type="button" data-ipqcc-equipment="${h(eq.id)}" ${eq.available?'':'disabled'}>${eq.photoId?`<img decoding="async" loading="lazy" src="/api/routine-equipment/photo?id=${h(eq.photoId)}" alt="">`:'◇'}<span><b>${h(eq.assetCode)} / ${h(eq.pieceMark)}</b><span>${h(eq.name)}</span><small>${h(eq.spec)} · ${h(equipmentGroups.find(g=>g.id===eq.groupId)?.name||'')}</small><small>${eq.available?t('Có thể chọn','可選取'):t('Chưa kích hoạt','設備未啟用')}</small></span></button>`).join('') || `<p>${t('Chưa có thiết bị hiệu lực','目前沒有生效設備')}</p>`}</div></div><footer><button type="button" data-ipqcc-picker-close class="button ghost">${t('Hủy','取消')}</button></footer></section></div>`;
  }
  function filterEquipment() {
    if (!picker) return;
    let count = 0;
    host.querySelectorAll('[data-ipqcc-equipment]').forEach(button=>{
      const eq = equipment.find(e=>e.id===button.dataset.ipqccEquipment);
      button.hidden=!!(picker.category&&eq.categoryId!==picker.category || picker.subcategory&&eq.subcategoryId!==picker.subcategory || picker.group&&eq.groupId!==picker.group || picker.query&&!fold(`${eq.assetCode} ${eq.pieceMark} ${eq.name} ${eq.spec}`).includes(fold(picker.query)));
      if (!button.hidden) count++;
    });
    const counter=host.querySelector('#ipqcc-equipment-count');
    if (counter) counter.textContent=`${count} / ${equipment.length} ${t('thiết bị','筆設備')}`;
  }
  function viewerHTML() {
    const photo = viewer.item.mediaItems[viewer.index];
    return `<div class="ipqcc-overlay ipqcc-viewer"><div role="dialog" aria-modal="true"><header><strong>${h(viewer.item.code)} · ${viewer.index+1}/${viewer.item.mediaItems.length}</strong><button type="button" id="ipqcc-view-close">×</button></header><div><button type="button" id="ipqcc-view-prev" ${viewer.item.mediaItems.length<2?'disabled':''}>‹</button><img src="${h(photoUrl(photo))}" alt="${h(photo.name)}"><button type="button" id="ipqcc-view-next" ${viewer.item.mediaItems.length<2?'disabled':''}>›</button></div><p>${h(photo.note || photo.name)}</p></div></div>`;
  }
  async function submitEditor(event) {
    event.preventDefault(); if (!modal || modal.readonly || busy) return;
    if(modal.creationIdentityUnknown){message=t('Đã xác nhận tạo mới; giữ nội dung nhập và mở lại mục để đối chiếu trước khi áp dụng.','新增已確認；請保留輸入並重新開啟項目核對後再套用。');draw();return;}
    const target=modal, requestActor=identity(), requestActorId=requestActor?.id, requestWorking=working,
      requestGeneration=control?.workflow?.generation,
      editorState=()=>JSON.stringify({fields:target.fields,photos:target.photos,pendingInsert:target.pendingInsert}),
      submittedState=editorState(),
      isCurrent=()=>modal===target && identity()===requestActor && identity()?.id===requestActorId &&
        working===requestWorking && control?.workflow?.generation===requestGeneration && !target.readonly &&
        editing() && sharedClient?.permission('edit')!==false && !control?.workflow?.pendingId && editorState()===submittedState;
    if(!isCurrent())return;
    const form = event.currentTarget, input = Object.fromEntries(new FormData(form).entries());
    const isError = target.kind === 'error', fields = { ...target.fields, ...input };
    fields.reason ||= '';
    if(isError){ const issue=window.manualErrorCodeIssue(fields.code,target.existingId,working.errors,active()?.snapshot?.errors);const input=form.elements.code;input.setCustomValidity(issue?displayDraftError(issue):'');if(!input.reportValidity()){input.oninput=()=>input.setCustomValidity('');return;} }
    if (!isError) {
      const code = window.readQualityItemCode(form.querySelector('[data-quality-item-code]'), target.existingId, target.base?.code, [...working.items, ...(active()?.snapshot?.items || [])]);
      if (code === null) return;
      fields.code = code;
      fields.standardEnabled = form.elements.standardEnabled.checked;
      fields.cpkEnabled = form.elements.cpkEnabled.checked;
      fields.notApplicable = target.existingId ? fields.notApplicable === true : false;
      fields.notApplicableReason ||= '';
      if (fields.inspectionMode === 'visual') { fields.equipmentId=''; fields.equipmentSnapshot=null; }
      if (fields.inspectionMode === 'equipment' && !fields.equipmentId)
        return message=t('Cần chọn thiết bị','請選擇檢具設備'), draw();
      delete fields.inspectionMode;
      const cadence = fields.ruleCadence;
      if (cadence !== 'legacy') {
        let rule;
        if (cadence === 'none') rule = { cadence:'none' };
        else if (cadence === 'time') {
          if (fields.timeFrequency === 'custom' && !String(fields.customTimeText||'').trim())
            return message=t('Cần mô tả chu kỳ tùy chỉnh','請填自訂週期說明'), draw();
          rule = { cadence:'time',timeFrequency:fields.timeFrequency,
            ...(fields.timeFrequency==='custom'?{customTimeText:String(fields.customTimeText).trim()}:{}) };
        } else if (cadence === 'batch') {
          const kind=fields.batchKind, key={aql:'aqlValue',fixed_count:'fixedCount',batch_quantity:'batchQuantity'}[kind];
          if (key && !String(fields[key]||'').trim()) return message=t('Cần giá trị lấy mẫu','請填取樣值'), draw();
          if (['fixed_count','batch_quantity'].includes(kind) && !/^[1-9]\d*$/.test(String(fields[key]||'').trim()))
            return message=t('Số lượng phải là số nguyên dương','數量必須是正整數'), draw();
          if (kind==='custom' && (!String(fields.customBatchText||'').trim() || !String(fields.customBatchValue||'').trim()))
            return message=t('Cần tên và nội dung tùy chỉnh','請填自訂名稱與內容'), draw();
          rule={cadence:'batch',batchKind:kind,
            ...(key?{[key]:String(fields[key]).trim()}:{}),
            ...(kind==='custom'?{customBatchText:String(fields.customBatchText).trim(),customBatchValue:String(fields.customBatchValue).trim()}: {})};
        }
        fields.rule=rule;
      }
      for (const key of ['ruleCadence','batchKind','aqlValue','fixedCount','batchQuantity',
        'customBatchText','customBatchValue','timeFrequency','customTimeText']) delete fields[key];
      const photos=target.photos.map(photo=>({...photo}));
      for(const photo of photos)if(photo.file){const id=photo.id||'photo-local-'+crypto.randomUUID();localPhotos.set(id,{file:photo.file,preview:photo.preview});photo.id=id;delete photo.file;}
      if(!isCurrent())return;
      const end=paragraphs(fields.description).length;
      fields.mediaItems = photos.map(photo => ({ id:photo.id, name:photo.name, note:photo.note||'',
        afterParagraph:Math.min(Number.isInteger(photo.afterParagraph)?photo.afterParagraph:end,end) }));
    }
    if (target.existingId) {
      const list = isError ? working.errors : working.items;
      const index = list.findIndex(row => row.id === target.existingId);
      if (index < 0) return message=t('Dữ liệu đã thay đổi','資料已變更'), draw();
      const allowed=isError?['code','name','note','reason']:['code','standard','description','note','reason','tool','method','frequency','cpkEnabled','standardEnabled','notApplicable','notApplicableReason','equipmentGroupId','equipmentId','mediaItems','rule'];
      const changed=allowed.filter(key=>fields[key]!==undefined&&
        !(['equipmentId','equipmentGroupId'].includes(key)?same(fields[key]||'',target.base?.[key]||''):same(fields[key],target.base?.[key])));
      const patches=changed.map(key=>({op:'set',path:[isError?'errors':'items',{id:target.existingId},key],value:fields[key]}));
      const guards=changed.map(key=>({path:[isError?'errors':'items',{id:target.existingId},key],value:target.base?.[key]}));
      await write('apply', { patches,guards }, true);
    } else if (isError) await write('create-error', { productCode, stageCode,
      code:fields.code, name:fields.name, note:fields.note||'', reason:fields.reason }, true);
    else await write('create-item', { errorId, item:fields }, true);
  }
  function approvedHistoryClient(){
    const client=sharedTransport(),owner=errorRecoveryOwner();
    const get=async parameters=>{
      await client.permissions({isCurrent:owner});if(!owner())throw Error('IPQCC_READ_SUPERSEDED');
      if(client.permission('history')!==true)throw Error('FORBIDDEN');
      const response=await fetch(API+'/workflow?'+new URLSearchParams({approvedOnly:'1',caseMetadata:'1',...parameters}),{cache:'no-store',headers:headers()});
      const result=await response.json();if(!owner())throw Error('IPQCC_READ_SUPERSEDED');
      if(!response.ok)throw Error(result.error||'HISTORY_LOAD_FAILED');
      if(result.approvedOnly!==true)throw Error('APPROVED_HISTORY_REQUIRED');return result;
    };
    return {permission:key=>client.permission(key),uiHistory:async options=>({...await get({uiHistory:'1',...(options?.versionBefore?{versionBefore:options.versionBefore}:{})}),saves:{rows:[],next:null,total:0}}),version:id=>get({versionId:id})};
  }
  async function selectPageVersion(id){
    const previousVersion=selectedVersionId;discardUnsentScope();
    const owner=errorRecoveryOwner(),client=sharedTransport(),sequence=++historySelection;
    const current=()=>owner()&&historySelection===sequence;working=null;
    try{
      if(id===open()?.id){await read(false,current);if(!current())return;selectedVersionId=open()?.id||active()?.id||'';}
      else if(id===active()?.id){await read(false,current);if(!current())return;if(active()?.id!==id)throw Error('APPROVED_HISTORY_SUPERSEDED');selectedVersionId=id;working=null;}
      else {
        await client.permissions({isCurrent:current});if(!current())return;
        if(client.permission('history')!==true)throw Error('FORBIDDEN');
        const result=await approvedHistoryClient().version(id);if(!current())return;
        if(!['approved','superseded'].includes(result.version?.status))throw Error('APPROVED_VERSION_REQUIRED');
        control={...control,versions:[...control.versions.filter(row=>row.id!==id),result.version]};
        selectedVersionId=id;working=null;
      }
      message='';syncSelection();draw();
    }catch(error){if(current()){selectedVersionId=previousVersion;working=previousVersion===open()?.id?copy(open().snapshot):null;message=error.message;draw();}}
  }
  let historySelection=0;
  function locateWorkingEditor(kind,id){
    if(modal||!editing())return;
    const rows=()=>snapshot()?.[kind==='item'?'items':'errors']||[];
    let row=rows().find(value=>value.id===id&&!value.deleted);if(!row)return;
    if(row.productCode!==productCode||row.stageCode!==stageCode){
      // A correction link can select another working context just like its tabs.
      // Resolve again after discard: an unsent-only row must not be resurrected.
      discardUnsentScope();row=rows().find(value=>value.id===id&&!value.deleted);
      if(!row){draw();return;}
    }
    search='';productCode=row.productCode;stageCode=row.stageCode;errorId=kind==='item'?row.errorId:row.id;
    startEditor(kind,row);
  }
  function retainProductDraft(nextProduct){
    // RAM-only form state belongs to its original product/stage, never to the
    // newly selected product. No apply/save/upload occurs while browsing.
    if(modal&&!modal.readonly)productForms.set(productCode,{modal,stageCode,errorId,versionId:selectedVersionId});
    cancelSaveChoice?.();modal=null;picker=null;viewer=null;conflict=null;
    productCode=nextProduct;stageCode='';errorId='';
    const saved=productForms.get(productCode);
    if(saved&&saved.versionId===selectedVersionId&&saved.modal.generation===control?.workflow?.generation&&saved.modal.recoveryOwned?.()!==false&&editing()){
      modal=saved.modal;stageCode=saved.stageCode;errorId=saved.errorId;
      productForms.delete(productCode);
    }
  }
  function discardUnsentScope(){
    // Retire presentation only. The primary transport keeps its in-flight
    // command/receipt marker and may settle it; old callbacks cannot own this view.
    clearProductForms();mountSequence++;busy=false;saveInputNotice=null;readQuarantinedDraft=null;
    cancelSaveChoice?.();modal=null;picker=null;viewer=null;conflict=null;clearLocal();
    working=open()?.status==='draft'?copy(open().snapshot):null;
  }
  function bind() {
    const root = host?.querySelector('#ipqcc-page'); if (!root) return;
    root.querySelector('#ipqcc-recovery')?.addEventListener('click',()=>openErrorRecovery().catch(error=>{message=error.message;draw();}));
    root.querySelector('#ipqcc-recovery-reconcile')?.addEventListener('click',()=>reconcileErrorRecovery(async preview=>confirm(t('Giữ phần nhập nhưng dùng bản mới làm cơ sở?','保留目前輸入並採用最新基準？')+'\n'+JSON.stringify(preview))).catch(error=>{errorRecoveryMessage=error.message;paintErrorRecovery();}));
    root.querySelector('#ipqcc-version')?.addEventListener('change', event => { void selectPageVersion(event.target.value); });
    root.querySelector('#ipqcc-begin')?.addEventListener('click',()=>write('begin'));
    root.querySelector('#ipqcc-save')?.addEventListener('click',()=>write('save',{snapshot:working}));
    root.querySelector('#ipqcc-case-history')?.addEventListener('click',()=>loadCaseHistory());
    const closeCase=()=>{caseHistory=null;draw();root.querySelector('#ipqcc-case-history')?.focus({preventScroll:true});};
    root.querySelector('#ipqcc-case-close')?.addEventListener('click',closeCase);
    root.querySelector('#ipqcc-case-current')?.addEventListener('click',()=>{selectedVersionId=open()?.id||active()?.id||selectedVersionId;closeCase();});
    root.querySelector('#ipqcc-case-legacy')?.addEventListener('click',async()=>{closeCase();try{await window.openSharedDraftHistory({client:sharedTransport(),legacyFirst:true,editable:()=>false,onApplied:()=>{}});}catch(error){if(isReadSuperseded(error))return;message=error.message;draw();}});
    root.querySelector('#ipqcc-case-first')?.addEventListener('click',()=>loadCaseHistory());
    root.querySelector('#ipqcc-case-next')?.addEventListener('click',()=>loadCaseHistory(caseHistory.next));
    root.querySelector('#ipqcc-case-back')?.addEventListener('click',()=>{caseHistory.reviewCase=null;draw();});
    root.querySelector('#ipqcc-case-all')?.addEventListener('click',()=>{caseHistory.showAll=!caseHistory.showAll;caseHistory.itemPage=0;draw();});
    root.querySelectorAll('[data-ipqcc-case]').forEach(button=>button.addEventListener('click',()=>loadCase(button.dataset.ipqccCase)));
    for(const [id,delta] of [['prev',-1],['next',1]])root.querySelector(`#ipqcc-case-items-${id}`)?.addEventListener('click',()=>{caseHistory.itemPage+=delta;draw();});
    root.querySelector('#ipqcc-submit')?.addEventListener('click',()=>void write('submit'));
    root.querySelector('#ipqcc-withdraw')?.addEventListener('click',()=>write('withdraw'));
    for(const [selector,retry] of [['#ipqcc-check-operation',false],['#ipqcc-retry-operation',true]])root.querySelector(selector)?.addEventListener('click',async()=>{
      if(busy)return;if(errorRecoveryPending){try{await resolveErrorRecovery(errorRecovery.session.key);}catch(error){message=error.message;draw();}return;}await checkPreviousOperation(retry);
    });
    bindReadRetry(root);
    const searchBox=root.querySelector('#ipqcc-search');
    searchBox?.addEventListener('input',event=>{ search=event.target.value; if(!event.isComposing) refreshProducts(); });
    searchBox?.addEventListener('compositionend',event=>{ search=event.target.value; refreshProducts(); });
    root.addEventListener('click', async event => {
      const button=event.target.closest('button');
      if(!button){const row=event.target.closest('[data-ipqcc-error]');if(row){errorId=row.dataset.ipqccError;draw();}return;}
      if(button.closest('summary')){event.preventDefault();event.stopPropagation();}
      if(button.id==='ipqcc-select-equipment'&&modal&&!modal.readonly){picker={category:'',subcategory:'',group:'',query:''};draw();return;}
      if(button.hasAttribute('data-ipqcc-picker-close')){picker=null;draw();return;}
      if(button.dataset.ipqccEquipment&&picker&&modal){
        const eq=equipment.find(e=>e.id===button.dataset.ipqccEquipment);
        if(!eq?.available)return;
        modal.fields.equipmentId=eq.id;modal.fields.equipmentSnapshot=copy(eq);modal.fields.inspectionMode='equipment';
        modal.dirty=true;picker=null;draw();return;
      }
      if(button.id==='ipqcc-insert-photo'&&modal){
        const area=root.querySelector('textarea[name="description"]'),position=area.selectionStart;
        const before=area.value.slice(0,position),after=area.value.slice(position);
        modal.pendingInsert={afterParagraph:before?paragraphs(before).length-(/\n\s*\n$/.test(before)?1:0):0,
          description:before&&!/\n\s*\n$/.test(before)&&after&&!/^\n\s*\n/.test(after)
            ?`${before}\n\n${after}`:null};
        root.querySelector('#ipqcc-photo-input')?.click();return;
      }
      if(button.dataset.ipqccCoverage){discardUnsentScope();search='';productCode=button.dataset.ipqccCoverage;stageCode=button.dataset.stage;errorId='';draw();return;}
      if(button.dataset.ipqccProduct){retainProductDraft(button.dataset.ipqccProduct);draw();return;}
      if(button.dataset.ipqccFixItem){locateWorkingEditor('item',button.dataset.ipqccFixItem);return;}
      if(button.dataset.ipqccStage || button.dataset.ipqccRetainedStage){
        const selected=button.dataset.ipqccStage||button.dataset.ipqccRetainedStage;
        if(!(button.dataset.ipqccStage?product()?.stages||[]:retainedStages()).includes(selected))return;
        discardUnsentScope();stageCode=selected;errorId='';draw();return;
      }
      if(button.dataset.ipqccError){errorId=button.dataset.ipqccError;draw();return;}
      if(button.dataset.ipqccAdd){startEditor(button.dataset.ipqccAdd);return;}
      if(button.dataset.ipqccViewError){startEditor('error',snapshot().errors.find(e=>e.id===button.dataset.ipqccViewError),true);return;}
      if(button.dataset.ipqccViewItem){startEditor('item',snapshot().items.find(i=>i.id===button.dataset.ipqccViewItem),true);return;}
      if(button.dataset.ipqccEditError){startEditor('error',snapshot().errors.find(e=>e.id===button.dataset.ipqccEditError));return;}
      if(button.dataset.ipqccEditItem){startEditor('item',snapshot().items.find(i=>i.id===button.dataset.ipqccEditItem));return;}
      if(button.dataset.ipqccDeleteItem){const item=snapshot().items.find(i=>i.id===button.dataset.ipqccDeleteItem);
        if(confirm(`${t('Xóa hạng mục','刪除檢查項目')} ${item.code}?`)&&confirm(t('Xác nhận lần nữa; lịch sử vẫn được giữ.','再次確認；歷史資料會保留。')))
          await write('delete-item',{id:item.id});return;}
      if(button.dataset.ipqccDeleteError){const error=snapshot().errors.find(e=>e.id===button.dataset.ipqccDeleteError),count=snapshot().items.filter(i=>i.errorId===error.id&&!i.deleted).length;
        if(confirm(`${t('Xóa mã lỗi','刪除錯誤代碼')} ${error.code}? ${count} ${t('hạng mục bị ảnh hưởng','個子項目受影響')}`)&&confirm(t('Xác nhận xóa toàn bộ nhóm? Lịch sử vẫn được giữ.','再次確認整組刪除？歷史資料仍保留。')))
          await write('delete-error',{id:error.id,cascade:true});return;}
      if(button.dataset.ipqccView){viewer={item:snapshot().items.find(i=>i.id===button.dataset.ipqccView),index:Number(button.dataset.index)||0};draw();return;}
      if(button.id==='ipqcc-view-close'){viewer=null;draw();return;}
      if(button.id==='ipqcc-view-prev'||button.id==='ipqcc-view-next'){viewer.index=(viewer.index+(button.id==='ipqcc-view-next'?1:-1)+viewer.item.mediaItems.length)%viewer.item.mediaItems.length;draw();return;}
      if(button.id==='ipqcc-close'||button.id==='ipqcc-cancel'){closeEditor();return;}
      const action=['cover','up','down','remove'].find(key=>button.dataset[`photo${key[0].toUpperCase()}${key.slice(1)}`]!==undefined);
      if(action&&modal){const index=Number(button.dataset[`photo${action[0].toUpperCase()}${action.slice(1)}`]);
        if(action==='remove'){if(!confirm(t('Xóa ảnh khỏi bản nháp?','從草稿移除圖片？')))return;const removed=modal.photos.splice(index,1)[0];if(removed?.preview)URL.revokeObjectURL(removed.preview);}
        else if(action==='cover')modal.photos.unshift(modal.photos.splice(index,1)[0]);
        else {const other=index+(action==='up'?-1:1);[modal.photos[index],modal.photos[other]]=[modal.photos[other],modal.photos[index]];}
        modal.dirty=true;draw();}
    });
    root.querySelector('#ipqcc-editor')?.addEventListener('submit',submitEditor);
    root.querySelector('#ipqcc-equipment-search')?.addEventListener('input',event=>{picker.query=event.target.value;filterEquipment();});
    root.querySelectorAll('[data-ipqcc-filter]').forEach(select=>select.onchange=()=>{
      const field=select.dataset.ipqccFilter;picker[field]=select.value;
      if(field==='category'){picker.subcategory='';picker.group='';}
      if(field==='subcategory')picker.group='';
      draw();
    });
    filterEquipment();
    root.querySelector('#ipqcc-editor')?.addEventListener('input',event=>{
      if(!modal)return;modal.dirty=true;
      if(event.target.dataset.photoNote!==undefined) modal.photos[Number(event.target.dataset.photoNote)].note=event.target.value;
      else if(event.target.dataset.photoPosition!==undefined) modal.photos[Number(event.target.dataset.photoPosition)].afterParagraph=Number(event.target.value);
      else if(event.target.name) modal.fields[event.target.name]=event.target.type==='checkbox'?event.target.checked:event.target.value;
      if(errorRecoverySupported(modal)){errorRecoveryRevision++;queueErrorRecovery();}
    });
    root.querySelector('#ipqcc-editor')?.addEventListener('change',event=>{
      if (modal && event.target.name==='inspectionMode') {
        modal.fields.inspectionMode=event.target.value;modal.dirty=true;
        if(event.target.value==='equipment')picker={category:'',subcategory:'',group:'',query:''};
        draw();return;
      }
      if (!modal || !['ruleCadence','batchKind','timeFrequency'].includes(event.target.name)) return;
      modal.fields[event.target.name]=event.target.value;modal.dirty=true;
      const form=event.currentTarget;
      form.querySelectorAll('[data-rule-block]').forEach(block=>{block.hidden=block.dataset.ruleBlock!==form.elements.ruleCadence.value;});
      form.querySelectorAll('[data-batch-kind]').forEach(block=>{block.hidden=block.dataset.batchKind!==form.elements.batchKind.value;});
      form.querySelector('[data-time-custom]').hidden=form.elements.timeFrequency.value!=='custom';
    });
    root.querySelector('#ipqcc-photo-input')?.addEventListener('change',event=>{
      if(!modal)return;
      if(!event.target.files.length){modal.pendingInsert=null;return;}
      if(modal.pendingInsert?.description!==null&&modal.pendingInsert?.description!==undefined)
        modal.fields.description=modal.pendingInsert.description;
      const afterParagraph=modal.pendingInsert?.afterParagraph ?? paragraphs(modal.fields.description).length;
      for(const file of event.target.files) modal.photos.push({id:'',name:file.name,note:'',afterParagraph,file,preview:URL.createObjectURL(file)});
      modal.pendingInsert=null;
      modal.dirty=true;draw();
    });
  }
  async function mount(element) {
    cancelSaveChoice?.();const sequence=++mountSequence;busy=false;saveInputNotice=null;readQuarantinedDraft=null;clearProductForms();clearLocal();
    const current=()=>sequence===mountSequence&&host===element;
    host=element;navigationError=null; message=''; conflict=null; modal=null; caseHistory=null; host.innerHTML=`<section class="ipqcc-page"><p>${t('Đang tải IPQC-C…','正在載入 IPQC-C…')}</p></section>`;
    try { await read(false,current,true);if(!current())return;draw();
      // Re-entry may render while the same transport still owns an original
      // operation. Observe its existing queue only; never read or replay here.
      const transport=sharedClient,actor=identity(),epoch=window.ProcessSync?.identityGeneration?.(),delivery=window.ProcessSync?.captureDelivery?.();
      const settled=()=>{if(current()&&host?.isConnected&&transport===sharedClient&&actor===identity()&&epoch===window.ProcessSync?.identityGeneration?.()&&!window.ProcessSync?.requiresReload&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery)))syncWriteButtons();};
      void transport.flush().then(settled,settled);
    } catch(error) {if(!current()||isReadSuperseded(error))return;navigationError=error;message=error.message; host.innerHTML=`<section class="ipqcc-page"><p role="alert">${h(displayDraftError(message))}</p><button type="button" class="button signal" id="ipqcc-load-retry">${t('Tải lại dữ liệu','重新載入資料')}</button></section>`;host.querySelector('#ipqcc-load-retry').onclick=()=>mount(element); }
  }
  function pendingCount() { return control?.versions.filter(v=>v.status==='pending').length||0; }
  function reviewHTML() { if(readAccessBlocked())return `<section class="ipqcc-review">${readBlockedHTML()}</section>`;return `<section class="ipqcc-review"><h3>IPQC-C · ${t('Chờ duyệt','待審')}</h3><div class="ipqcc-review-body">${t('Đang tải…','載入中…')}</div></section>`; }
  async function bindReview(panel) {
    reviewHost=panel?.querySelector('.ipqcc-review');if(!reviewHost)return;
    const target=reviewHost,delivery=window.ProcessSync?.captureDelivery?.(),owns=()=>reviewHost===target&&target.isConnected&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));
    try { await read(false,owns);if(owns())reviewDraw(); } catch(error) {if(owns()&&!isReadSuperseded(error)){navigationError=error;if(readAccessBlocked()){target.innerHTML=readBlockedHTML();bindReadRetry(target);}else target.querySelector('.ipqcc-review-body').textContent=displayDraftError(error);}}

  }
  function reviewDraw() {
    if(!reviewHost?.isConnected)return;
    if(readAccessBlocked()){reviewHost.innerHTML=readBlockedHTML();bindReadRetry(reviewHost);return;}
    const restoreView=window.VersionDraftUI.preserveView(reviewHost);
    const comments=new Map([...reviewHost.querySelectorAll('[data-ipqcc-review-comment]')].map(input=>[input.dataset.ipqccReviewComment,input.value]));
    const focused=document.activeElement?.dataset?.ipqccReviewComment,caret=document.activeElement?.selectionStart;
    const pending=control?.versions.filter(v=>v.status==='pending')||[];
    const history=control?.versions.filter(v=>['approved','superseded','returned','withdrawn'].includes(v.status)).slice(-3).reverse()||[];
    const cases=[...pending,...history];
    reviewHost.querySelector('.ipqcc-review-body').innerHTML=cases.length?cases.map(v=>{
      const base=control.versions.find(x=>x.id===v.baseVersionId);
      const fixed=control.workflow?.cases?.find(row=>row.id===v.id);
      const before=fixed?.before||base?.snapshot||(!v.baseVersionId?{errors:[],items:[]}:null),after=v.snapshot;
      const comparison=caseComparison(before,after);
      return `<article class="vd-review-case"><details data-case-id="${h(v.id)}"><summary><b>IPQC-C · V${v.number} · ${status(v.status)}</b> · ${t('Xem nội dung','展開內容')}</summary><p>${t('Người sửa','修改者')} ${h(v.creatorName)} · ${t('Gửi duyệt','送審')} ${h(date(v.submittedAt))}${v.reviewedBy?`<br>${t('Người duyệt','確認者')} ${h(v.reviewedBy)} · ${h(date(v.reviewedAt))}`:''}${v.reviewComment?`<br>${t('Ý kiến','意見')} ${h(v.reviewComment)}`:''}</p>
        ${comparison?`<p>${t('Mã lỗi','錯誤代碼')} ${comparison.errorsBefore} → ${comparison.errorsAfter} · ${t('Hạng mục','檢查項目')} ${comparison.itemsBefore} → ${comparison.itemsAfter} · ${t('Thay đổi','變動')} ${comparison.changed}</p>`:`<p>${t('Chưa tải bản gốc; xem hồ sơ cố định để đối chiếu.','基準版尚未載入，請查看固定案件核對。')}</p>`}
        <details><summary>${t('Xem thay đổi và lịch sử','查看差異與歷程')}</summary>${(comparison?.changedItems||[]).slice(0,100).map(item=>`<p><code>${h(item.code)}</code> · ${h(item.standard)} · ${item.mediaItems.length} ${t('ảnh','張圖')}</p>`).join('')}${v.history.map(event=>`<p>${h(event.action)} · ${h(event.actorName)} · ${h(date(event.at))}</p>`).join('')}</details>
        ${v.contentIssues?.issues.length?`<details><summary>${t('Cần bổ sung · không chặn gửi/duyệt','待補 · 不阻擋送審／核准')} · ${v.contentIssues.issues.length}</summary>${v.contentIssues.issues.map(i=>`<p>${h(i.message)} · ${h(i.path.map(p=>typeof p==='string'?p:p.id).join(' / '))}</p>`).join('')}</details>`:''}
        </details>${v.status==='pending'&&(permitted('approval.approve')||permitted('approval.reject')||permitted('approval.withdraw'))?`<label>${t('Ý kiến duyệt (không bắt buộc)','審核意見（選填）')}<textarea data-ipqcc-review-comment="${h(v.id)}"></textarea></label><div class="vd-actions">${permitted('approval.withdraw')?`<button type="button" data-ipqcc-review="withdraw" data-id="${h(v.id)}" class="button ghost">${t('Rút hồ sơ','撤回送審')}</button>`:''}${permitted('approval.reject')?`<button type="button" data-ipqcc-review="reject" data-id="${h(v.id)}" class="button ghost">${t('Trả lại','發回')}</button>`:''}${permitted('approval.approve')?`<button type="button" data-ipqcc-review="approve" data-id="${h(v.id)}" class="button signal">${t('Duyệt','確認')}</button>`:''}</div>`:''}</article>`;
    }).join(''):`<p>${t('Không có hồ sơ chờ duyệt','目前沒有待審案件')}</p>`;
    if(message)reviewHost.querySelector('.ipqcc-review-body').insertAdjacentHTML('afterbegin',`<p class="ipqcc-message" role="alert">${h(displayDraftError(message))}</p>`);
    reviewHost.querySelectorAll('[data-ipqcc-review]').forEach(button=>button.onclick=async()=>{
      const v=control.versions.find(x=>x.id===button.dataset.id);
      const comment=button.dataset.ipqccReview==='approve' ? reviewHost.querySelector(`[data-ipqcc-review-comment="${v.id}"]`)?.value?.trim() || '' : '';
      await write(button.dataset.ipqccReview,{versionId:v.id,versionRevision:v.revision,comment});
    });
    reviewHost.querySelectorAll('[data-ipqcc-review-comment]').forEach(input=>{const id=input.dataset.ipqccReviewComment;if(comments.has(id))input.value=comments.get(id);if(id===focused){input.focus({preventScroll:true});if(Number.isInteger(caret))input.setSelectionRange(caret,caret);}});
    restoreView();
  }
  window.addEventListener('process-language-change',event=>{
    language=event.detail?.language==='zh'?'zh':'vi';
    if(modal?.dirty){const form=host?.querySelector('#ipqcc-editor');if(form){for(const [key,value] of new FormData(form)) modal.fields[key]=value;}}
    draw();reviewDraw();
  });
  window.addEventListener('keydown',event=>{
    if(caseHistory&&['Escape','Tab'].includes(event.key)) {
      if(event.key==='Escape'){event.preventDefault();caseHistory=null;draw();host?.querySelector('#ipqcc-case-history')?.focus({preventScroll:true});return;}
      const dialog=host?.querySelector('#ipqcc-case-dialog'),nodes=[...(dialog?.querySelectorAll('button:not(:disabled),a[href]')||[])].filter(n=>n.getClientRects().length);
      if(nodes.length&&(document.activeElement===(event.shiftKey?nodes[0]:nodes.at(-1))||!dialog.contains(document.activeElement))){event.preventDefault();(event.shiftKey?nodes.at(-1):nodes[0]).focus({preventScroll:true});}return;
    }
    if(host?.dataset.activeTab==='quality-ipqc-c'&&modal&&!viewer){
      const dialog=host.querySelector(picker?'#ipqcc-equipment-dialog':'#ipqcc-editor');
      if(event.key==='Escape'){event.preventDefault();if(picker){picker=null;draw();host.querySelector('#ipqcc-select-equipment')?.focus({preventScroll:true});}else closeEditor();return;}
      if(event.key==='Tab'&&dialog){
        const nodes=[...dialog.querySelectorAll('button,input,select,textarea')].filter(node=>!node.disabled&&node.getClientRects().length);
        if(document.activeElement===(event.shiftKey?nodes[0]:nodes.at(-1)) || !dialog.contains(document.activeElement)){event.preventDefault();(event.shiftKey?nodes.at(-1):nodes[0])?.focus({preventScroll:true});}
      }
    }
    if(viewer&&['Escape','ArrowLeft','ArrowRight'].includes(event.key)){
      event.preventDefault();if(event.key==='Escape')viewer=null;
      else viewer.index=(viewer.index+(event.key==='ArrowRight'?1:-1)+viewer.item.mediaItems.length)%viewer.item.mediaItems.length;draw();
    }
  });
  let navigationError=null;
  let moduleDeparture;
  window.IPQCCUI={navigation:{get departure(){return moduleDeparture ||= Object.assign(window.VersionDraftUI.createDeparture({
    root:()=>host,flow:()=>control?.workflow,sharedDirty:()=>false,sharedOwned:()=>false,ownsRuntimeLocal:()=>true,
    context:()=>[mountSequence,selectedVersionId,control?.workflow?.generation,operationAllowed('save'),operationAllowed('edit')],
    // This describes permission to browse, never whether a write succeeded.
    // Original transport markers and mutation admission survive navigation.
    current:()=>!readAccessBlocked()&&sharedActor===identity()?.id,busy:()=>false,unknown:()=>false,failed:()=>false,
    unknownTransports:()=>[sharedClient],unknownReady:()=>!busy,discardUnknown:()=>{closeEditor(true,false);clearProductForms();clearLocal();working=null;},
    local:()=>false,
    canSave:()=>draftOpen()&&operationAllowed('save'),canDiscard:()=>editing(),save:()=>write('save',{snapshot:working}),
    dialogs:()=>[...document.querySelectorAll('.ipqcc-overlay')],
    discard(){closeEditor(true,false);clearProductForms();clearLocal();viewer=null;working=open()?.status==='draft'?copy(open().snapshot):null;draw();},
    closeClean(){clearProductForms();cancelSaveChoice?.();modal=null;picker=null;clearLocal();viewer=null;working=null;},
  }),{autoAbandon:true});},requiresSave:()=>false,saveForDeparture:()=>write('save',{snapshot:working}),canLeave:()=>true,error:()=>navigationError,reset(){clearProductForms();cancelSaveChoice?.();clearLocal();busy=false;modal=null;picker=null;viewer=null;errorRecovery?.session.flush();errorRecovery?.session.close();errorRecovery=null;errorRecoveryPending=null;mountSequence++;saveInputNotice=null;readRecoveryNeeded=false;host=null;reviewHost=null;control=null;revision=null;working=null;catalog={products:[],stages:[]};equipment=[];equipmentGroups=[];equipmentCategories=[];equipmentSubcategories=[];selectedVersionId='';caseHistory=null;navigationError=null;}},html:()=>`<section class="ipqcc-page">${t('Đang tải IPQC-C…','正在載入 IPQC-C…')}</section>`,mount,reviewHTML,bindReview,pendingCount};
})();
