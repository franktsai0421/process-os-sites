(function (host) {
  // FQC recovery guidance is scoped to this UI; other modules retain their
  // existing shared error-display contract and raw transport classifications.
  const fqcRecoveryMessages = {
      UNKNOWN_OPERATION_CHECK_REQUIRED:['前次操作結果尚未確認，暫時不能套用。輸入仍保留；請按「查詢前次結果」，確認後再套用。','Kết quả thao tác trước chưa được xác nhận nên chưa thể áp dụng. Nội dung nhập vẫn được giữ; hãy bấm Kiểm tra kết quả trước rồi áp dụng sau khi xác nhận.'],
      RESULT_UNKNOWN_CHECK_BEFORE_RETRY:['尚未確認伺服器是否完成前次操作。請查詢前次結果；不要重複送出，輸入仍保留。','Chưa xác nhận máy chủ đã hoàn tất thao tác trước hay chưa. Hãy kiểm tra kết quả trước, không gửi lại; nội dung nhập vẫn được giữ.'],
      OPERATION_NOT_FOUND:['目前查不到前次操作回執，結果仍未確認。請稍後再查詢；不會自動重送或清除輸入。','Hiện chưa tìm thấy biên nhận của thao tác trước; kết quả vẫn chưa được xác nhận. Hãy kiểm tra lại sau; không tự gửi lại hoặc xóa nội dung nhập.'],
      FQC_PREVIOUS_GENERATION_CONFIRMED:['前次操作已確認，但目前草稿已換代。請重新核對最新資料；不會自動套入舊輸入。','Thao tác trước đã được xác nhận, nhưng bản nháp đã chuyển sang thế hệ mới. Hãy đối chiếu dữ liệu mới nhất; nội dung cũ không được tự động áp dụng.'],
      FQC_FORM_SUPERSEDED_CONFIRMED:['已確認前次操作完成，但草稿已換代。舊輸入仍保留供複製，此表單不能再套用；請關閉後重新開啟最新資料核對。','Đã xác nhận thao tác trước hoàn tất, nhưng bản nháp đã chuyển sang thế hệ mới. Nội dung cũ vẫn được giữ để sao chép; không thể áp dụng biểu mẫu này. Hãy đóng rồi mở lại dữ liệu mới nhất để đối chiếu.'],
      FQC_FORM_CONTEXT_CHANGED:['帳號或草稿已變更，此表單暫停套用。請先複製保留輸入，再重新開啟最新資料核對。','Tài khoản hoặc bản nháp đã thay đổi nên biểu mẫu tạm dừng áp dụng. Hãy sao chép nội dung nhập rồi mở lại dữ liệu mới nhất để đối chiếu.'],
  };
  const displayDraftError = error => {
    const raw=typeof error==='string'?error:error?.message||String(error??'');
    const code=Object.hasOwn(fqcRecoveryMessages,error?.code)?error.code:raw;
    return Object.hasOwn(fqcRecoveryMessages,code)?fqcRecoveryMessages[code][isVi()?1:0]:window.sharedDraftErrorMessage?.(error)??raw;
  };
  // FormData yields native strings/Files; preserve the historical File tag conversion.
  function nativeFormValueText(value) {
    if (typeof value === 'string') return value;
    if (value === null) return '';
    return Object.prototype.toString.call(value);
  }

  let codeOwnerModule;
  function loadCodeOwner() {
    return codeOwnerModule ||= import('/process/fqc-code-owner.mjs?v=1').catch(() => { codeOwnerModule = null; return null; });
  }
  const STORAGE = 'qualityMasterControl';
  const dbKeys = ['fqc', 'iqc', 'ipqc', 'routineReports'];
  const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const clone = value => JSON.parse(JSON.stringify(value));
  const now = () => new Date().toISOString();
  let control = null, hostElement = null, mountSequence = 0;
  let historyDisplayEpoch=0,approvedHistoryView=null;
  const historyAllowsMutation=()=>!approvedHistoryView?.blocked;
  const assertCurrentDisplay=()=>{if(!historyAllowsMutation())throw Error('APPROVED_HISTORY_READ_ONLY');};
  const guardWorking=(node,callback)=>{const epoch=historyDisplayEpoch,page=hostElement;return function(...args){if(epoch!==historyDisplayEpoch||!historyAllowsMutation()||page!==hostElement||(!node?.isConnected&&args[0]?.type!=='close'))return;const result=callback.apply(this,args);if(result&&typeof result.finally==='function')return result.finally(()=>approvedHistoryView?.refreshControls?.());approvedHistoryView?.refreshControls?.();return result;};};
  let workspaceReady = () => false, sharedStateCurrent = () => false, reviewReadSequence = 0;
  let beginGenerationConflict=null;
  let sharedClient,sharedClientOwner=null,sharedActor='',syncBase=null,syncGeneration=null;let pendingCommandFeedback=null,activeSharedAction=null;
  // Matrix choices stay private until the explicit batch Apply. Recovery never
  // hydrates inputs on mount; the user must claim and confirm a historical copy.
  let matrixBatch=null,matrixActions=null,matrixChoiceRevision=0;
  let matrixDepartureDiscard=null,localRejection=null;
  let matrixRecoverySession=null,matrixRecoveryReady=false,matrixRecoveryContext='',matrixRecoveryBase='',matrixRecoveryVerified=null;
  let matrixRecoveryNote='',matrixRecoveryError='',matrixRecoveryBlocked=false,matrixRecoveryGate=null;
  const matrixQuarantine=new Map();
  const hasMatrixConflicts=batch=>!!batch?.rejectedConflicts?.length;
  const matrixBase=(flow,versionId=editable()?.id)=>JSON.stringify([flow?.generation,flow?.revision,flow?.saved?.id||null,versionId]);
  const matrixStorageMessage=()=>isVi()?'Không lưu được bản khôi phục; giữ lựa chọn trên trang này, đừng đóng hoặc tải lại.':'本機恢復存檔失敗；目前勾選仍保留，請勿關閉或重新整理。';
  const recoveryMessage=code=>(isVi()?'Khôi phục cục bộ: ':'本機恢復：')+code;
  function matrixSnapshot(batch){return{versionId:batch.versionId,completeMatrix:batch.completeMatrix,rows:[...batch.rows].map(([id,row])=>({id,baseCodes:row.base.productCodes||[],codes:[...row.codes],changed:[...row.changed]}))};}
  function recoveryContext(owned){
    const flow=library().workflow,actor=identity(),epoch=window.ProcessSync?.identityGeneration?.(),verified=matrixRecoveryVerified;
    return{actorId:actor?.id,scope:'FQC:matrix',epoch,baseVersion:verified?.owned()===true?verified.baseVersion:matrixBase(flow),
      canView:owned()&&workspaceReady()&&transport().permission('view')===true,canEdit:transport().permission('edit')===true&&canEditDraft(),
      pending:!!(verified?.owned()===true?verified.flow:flow)?.pendingId,verified:verified?.owned()===true,
      hasLocalChanges:!!(matrixOwner()&&matrixBatch.count)||!!document.querySelector('.fqc-modal-form'),localRevision:matrixChoiceRevision,
      writeState:matrixDepartureDiscard?.current()===true?'idle':matrixOwner()&&matrixBatch.pending||sharedClient?.hasUnknown()?'unknown':'idle'};
  }
  function makeMatrixRecovery(){
    const owned=currentReadOwner(workspaceReady,false);
    if(!window.LocalDraftRecoverySession)return null;
    const session=window.LocalDraftRecoverySession.create({getContext:()=>recoveryContext(owned),verifySupersededReceipt:evidence=>{const client=transport(),read=client.verifiedReadback?.(evidence.result,evidence.receipt?.operationId),flow=read?.control?.workflow;return owned()&&client.isSupersededRecovery?.(evidence.result)===true&&JSON.stringify(evidence.receipt)===JSON.stringify(evidence.result.receipt)&&evidence.workflow?.scope==='FQC:matrix'&&evidence.workflow.generation===flow?.generation&&evidence.workflow.revision===flow?.revision;},onStatus:result=>{if(session!==matrixRecoverySession||!owned()||!matrixOwner()||result.code==='SCHEDULED')return;matrixBatch.storageError=result.ok||result.code==='EMPTY'?'':matrixStorageMessage()+' '+result.code;paintMatrixActions();}});return session;
  }
  function prepareMatrixRecovery(){
    const flow=library().workflow,actor=identity()?.id,epoch=window.ProcessSync?.identityGeneration?.();
    if(!flow||!actor)return false;
    const context=JSON.stringify([actor,epoch,flow.generation]),base=matrixBase(flow);
    if(matrixRecoveryContext===context&&matrixRecoverySession&&(matrixRecoveryBase===base||matrixOwner()&&(matrixBatch.count||matrixBatch.pending||hasMatrixConflicts(matrixBatch)))){matrixRecoveryReady=matrixRecoverySession.status().ready===true;return !matrixRecoveryBlocked&&matrixRecoveryReady;}
    if(matrixBatch&&(matrixBatch.count||matrixBatch.pending||hasMatrixConflicts(matrixBatch)))matrixQuarantine.set(matrixRecoveryContext,{batch:matrixBatch,session:matrixRecoverySession});
    matrixRecoverySession?.close();matrixBatch=null;matrixRecoveryVerified=null;matrixRecoveryBlocked=false;
    matrixRecoveryContext=context;matrixRecoveryBase=base;matrixRecoveryReady=false;
    try{matrixRecoverySession=makeMatrixRecovery();if(!matrixRecoverySession)throw Error('RECOVERY_HELPER_UNAVAILABLE');}
    catch(error){matrixRecoveryError=recoveryMessage(error.message);return false;}
    const session=matrixRecoverySession;
    matrixRecoveryReady=session.status().ready===true;
    void session.ready.then(status=>{if(matrixRecoverySession!==session)return;matrixRecoveryReady=status.ready===true;matrixRecoveryError=status.ok?'':recoveryMessage(status.code);if(!status.canRecover)matrixRecoveryNote=isVi()?'Trình duyệt không hỗ trợ khóa độc quyền; giữ bản mới nhưng không khôi phục bản từ phiên khác.':'瀏覽器不支援獨占鎖；可保留本次輸入，但不能安全恢復其他執行階段的紀錄。';paintMatrixActions();});
    return matrixRecoveryReady;
  }
  async function ensureMatrixRecoveryReady(session=matrixRecoverySession){
    if(!session||session!==matrixRecoverySession)throw Error('RECOVERY_UNAVAILABLE');const owned=currentReadOwner(workspaceReady);await session.ready;if(!owned()||session!==matrixRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');const status=session.status();if(status.ready)return null;if(['OWNER_CHANGED','CLOSED','RUNTIME_SUSPENDED'].includes(status.code))throw Error(status.code);
    const read=await transport().read();if(!owned()||session!==matrixRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');const flow=checkMatrixRead(read,null,false);
    matrixRecoveryVerified={owned,flow,baseVersion:matrixBase(flow)};try{const ready=await session.resume();if(!ready.ok||!ready.ready)throw Error(ready.code);if(!owned()||session!==matrixRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');matrixRecoveryReady=true;return read;}finally{matrixRecoveryVerified=null;}
  }
  // Kept as an admission function for existing render/toggle call sites. It does
  // not read old payloads, copy choices or make requests during normal renders.
  function restoreMatrixChoices(){return prepareMatrixRecovery();}
  function persistMatrixChoices(batch=matrixBatch){
    if(!batch)return true;
    if(!matrixOwner()||!matrixRecoverySession||!matrixRecoverySession.status().ready){batch.storageError=matrixStorageMessage();return false;}
    let result;
    if(batch.pending)result=matrixRecoverySession.rememberUnknown({operationId:batch.pending.operationId,generation:batch.pending.generation});
    else{
      matrixRecoverySession.schedule(()=>matrixSnapshot(batch));result=matrixRecoverySession.flush();
      if(result.ok&&!batch.count){const preview=matrixRecoverySession.preview(matrixRecoverySession.key);result=preview.ok?matrixRecoverySession.discard(preview.token):preview;}
    }
    batch.storageError=result.ok?'':matrixStorageMessage()+' '+result.code;
    if(result.ok)matrixRecoveryError='';return result.ok;
  }
  function queueMatrixPersistence(){
    const batch=matrixBatch,session=matrixRecoverySession;
    if(!batch||!session)return;
    const result=session.schedule(()=>{if(matrixBatch!==batch||!matrixOwner())throw Error('OWNER_CHANGED');return matrixSnapshot(batch);});
    if(!result.ok)batch.storageError=matrixStorageMessage()+' '+result.code;
  }
  window.addEventListener?.('beforeunload',()=>{if(matrixOwner()&&matrixRecoverySession){const result=matrixRecoverySession.flush();if(!result.ok)matrixBatch.storageError=matrixStorageMessage()+' '+result.code;}});
  function matrixRestoreRows(payload,flow){
    if(!payload?.completeMatrix)throw Error('MATRIX_COMPLETE_SNAPSHOT_REQUIRED');
    const latest=matrixCompleteSnapshot(flow.working),old=payload.completeMatrix;
    const scope=value=>JSON.stringify({products:value.products.map(p=>JSON.stringify(p)).sort(),items:value.items.map(r=>JSON.stringify([r.id,r.category])).sort()});
    if(scope(latest)!==scope(old))throw Error('FQC_MATRIX_SCOPE_CHANGED');
    if(!payload||typeof payload.versionId!=='string'||!Array.isArray(payload.rows)||payload.rows.length>4000)throw Error('INVALID_MATRIX_RECOVERY');
    const rows=new Map();let count=0;
    for(const row of payload.rows){
      if(!row||typeof row.id!=='string'||rows.has(row.id)||!['baseCodes','codes','changed'].every(field=>Array.isArray(row[field])&&row[field].length<=4000&&row[field].every(code=>typeof code==='string')&&new Set(row[field]).size===row[field].length))throw Error('INVALID_MATRIX_RECOVERY');
      const latest=flow.working?.items?.find(item=>item.id===row.id&&!item.isDeleted);if(!latest||JSON.stringify(latest.productCodes||[])!==JSON.stringify(row.baseCodes))throw Error('MATRIX_RECOVERY_BASE_CONFLICT');
      const codes=new Set(row.codes),before=new Set(row.baseCodes),changed=new Set(row.changed),actual=new Set([...codes,...before].filter(code=>codes.has(code)!==before.has(code)));
      if(!changed.size||changed.size!==actual.size||[...changed].some(code=>!actual.has(code)))throw Error('INVALID_MATRIX_RECOVERY');
      const base={};for(const field of ['productCodes','productRefs','products'])base[field]=latest[field]===undefined?undefined:clone(latest[field]);
      rows.set(row.id,{base,codes,changed});count+=changed.size;
    }
    return{rows,count};
  }
  function checkMatrixRead(result,versionId,requireEdit=true,historicalResult=null){
    const flow=result?.control?.workflow;
    if(!flow||typeof flow.generation!=='string'||!Number.isSafeInteger(flow.revision)||result.permissions?.view!==true)throw Error('AUTHORITATIVE_READBACK_REQUIRED');
    const historical=transport().isSupersededRecovery?.(historicalResult)===true&&transport().verifiedReadback(historicalResult,historicalResult.receipt.operationId)?.control===result.control;
    const current=library().workflow;if(current&&(!historical&&current.generation!==flow.generation||Number.isSafeInteger(current.revision)&&flow.revision<current.revision))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
    if(requireEdit&&(result.permissions.edit!==true||flow.pendingId))throw Error(flow.pendingId?'PENDING_LOCKED':'FORBIDDEN');
    if(requireEdit&&!result.control.versions?.some(version=>version?.id===versionId&&version.status==='draft'))throw Error('STALE_GENERATION');
    return flow;
  }
  function checkMatrixDiscardRead(result,batch){
    const flow=checkMatrixRead(result,batch.versionId),versions=result.control.versions;
    const complete=content=>content&&typeof content==='object'&&['errors','items'].every(key=>Array.isArray(content[key])&&content[key].every(row=>row&&typeof row==='object'&&!Array.isArray(row)&&typeof row.id==='string'&&row.id)&&new Set(content[key].map(row=>row.id)).size===content[key].length);
    const drafts=versions.filter(version=>version?.id===batch.versionId&&version.status==='draft');
    if(flow.scope!=='fqc'||flow.revision<0||flow.pendingId!==null||!complete(flow.working)||!versions.every(version=>version&&typeof version.id==='string'&&typeof version.status==='string')||drafts.length!==1||!complete(drafts[0].snapshot)||JSON.stringify(drafts[0].snapshot)!==JSON.stringify(flow.working)||flow.saved!==null&&(!flow.saved||typeof flow.saved.id!=='string'||!complete(flow.saved.content)))throw Error('AUTHORITATIVE_READBACK_REQUIRED');
    return flow;
  }
  function rememberMatrixConflict(batch,client,command,error){
    if(client.hasConfirmedMatrixConflict(command,error)&&!batch.rejectedConflicts?.some(item=>item.command.operationId===command.operationId))(batch.rejectedConflicts||=[]).push({command,error,client});
  }
  function paintRecoveredMatrix(){
    const version=editable();if(!version)return;
    for(const button of hostElement?.querySelectorAll('[data-matrix-item]')||[]){const item=version.snapshot.items.find(row=>row.id===button.dataset.matrixItem);if(!item)continue;const selected=matrixSelected(item,version.id),included=selected?selected.has(button.dataset.matrixProduct):(item.productCodes||[]).includes(button.dataset.matrixProduct),local=matrixOwner()&&matrixBatch.rows.get(item.id)?.changed.has(button.dataset.matrixProduct);button.classList.toggle('included',included);button.classList.toggle('matrix-local-change',!!local);button.setAttribute('aria-pressed',String(included));button.textContent=included?'✓':'—';}
    paintMatrixActions();
  }
  async function restoreMatrixRecord(key,confirmPreview){
    prepareMatrixRecovery();if(ui.saving||matrixDirty()||document.querySelector('.fqc-modal-form'))throw Error('LOCAL_CHANGES_PRESENT');
    const session=matrixRecoverySession,owned=currentReadOwner(workspaceReady),revision=matrixChoiceRevision;
    const check=()=>{if(!owned()||session!==matrixRecoverySession||revision!==matrixChoiceRevision||matrixDirty())throw Error('RECOVERY_CONTEXT_CHANGED');};
    try{
      check();const resumedRead=await ensureMatrixRecoveryReady(session);check();const claimed=await session.claim(key);check();if(!claimed.ok)throw Error(claimed.code);
      let preview=session.preview(key);if(!preview.ok||preview.kind!=='local')throw Error(preview.code||'RECEIPT_REQUIRED');
      const result=resumedRead||await transport().read();check();const flow=checkMatrixRead(result,preview.payload.versionId),baseVersion=matrixBase(flow,preview.payload.versionId);
      matrixRecoveryVerified={owned,flow,baseVersion};preview=session.preview(key);if(!preview.ok||!preview.canRestore)throw Error(preview.reason||preview.code);
      matrixRestoreRows(preview.payload,flow);
      if(!await confirmPreview(preview))return false;check();
      const confirmed=await transport().read();check();const latest=checkMatrixRead(confirmed,preview.payload.versionId);
      if(matrixBase(latest,preview.payload.versionId)!==baseVersion)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
      matrixRecoveryVerified={owned,flow:latest,baseVersion};const restored=session.restore(preview.token);if(!restored.ok)throw Error(restored.code);check();
      const data=matrixRestoreRows(restored.payload,latest);
      adopt(confirmed);matrixBatch={actorId:identity().id,epoch:window.ProcessSync?.identityGeneration?.(),generation:latest.generation,versionId:restored.payload.versionId,rows:data.rows,count:data.count,completeMatrix:clone(restored.payload.completeMatrix),pending:null,error:'',storageError:''};
      matrixChoiceRevision++;matrixRecoveryNote=isVi()?'Đã khôi phục vào vùng cục bộ; vẫn cần bấm Áp dụng.':'已明確恢復至本機勾選；仍須另按套用才共享。';
      matrixRecoveryBase=baseVersion;matrixRecoveryReady=session.status().ready===true;
      // Keep the adopted source lineage leased by this same session. The source
      // stays intact, but another descendant cannot read or replay it.
      queueMatrixPersistence();paintRecoveredMatrix();return true;
    }finally{matrixRecoveryVerified=null;}
  }
  async function discardMatrixRecord(key,confirmPreview){
    const session=matrixRecoverySession,owned=currentReadOwner(workspaceReady);if(!session||ui.saving)throw Error('OPERATION_IN_PROGRESS');
    await ensureMatrixRecoveryReady(session);const claimed=await session.claim(key);if(!owned()||session!==matrixRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');if(!claimed.ok)throw Error(claimed.code);
    const preview=session.preview(key);if(!preview.ok||!preview.canDiscard)throw Error(preview.reason||preview.code||'RECEIPT_REQUIRED');
    if(!await confirmPreview(preview))return false;if(!owned()||session!==matrixRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');
    const removed=session.discard(preview.token);if(!removed.ok)throw Error(removed.code);return true;
  }
  async function resolveMatrixRecord(key){
    const session=matrixRecoverySession,owned=currentReadOwner(workspaceReady),batch=matrixOwner()?matrixBatch:null,choiceRevision=matrixChoiceRevision;
    if(!session||ui.saving)throw Error('OPERATION_IN_PROGRESS');
    const check=()=>{if(!owned()||session!==matrixRecoverySession||matrixChoiceRevision!==choiceRevision||matrixBatch!==batch)throw Error('RECOVERY_CONTEXT_CHANGED');};
    await ensureMatrixRecoveryReady(session);check();const claimed=await session.claim(key);check();if(!claimed.ok)throw Error(claimed.code);
    const preview=session.preview(key);if(!preview.ok||preview.kind!=='unknown'&&!(preview.kind==='resolved'&&preview.outcome==='receipt'))throw Error('RECEIPT_REQUIRED');
    const matching=key===session.key&&batch?.pending?.operationId===preview.receipt.operationId&&batch.pending.generation===preview.receipt.generation;
    try{
      const result=await transport().receipt(preview.receipt.operationId,preview.receipt.generation);check();
      const read=transport().isVerifiedReadback?.(result)===true?result:await transport().read();check();const flow=checkMatrixRead(read,null,false,result),superseded=transport().isSupersededRecovery?.(result)===true;
      const baseVersion=matrixBase(flow,superseded?(read.control.versions.find(v=>v.status==='draft')?.id||read.control.activeVersionId):editable()?.id);
      matrixRecoveryVerified={owned,flow,baseVersion};
      const settled=preview.kind==='resolved'?session.finalizeDisposition(preview.token):session.settleReceipt(preview.token,{result,receipt:result.receipt,workflow:{...flow,scope:'FQC:matrix'}});if(!settled.ok)throw Error(settled.code);
      if(matching){
        batch.rows.clear();batch.count=0;batch.pending=null;batch.error='';matrixChoiceRevision++;adopt(read);ui.lastError=null;
        matrixRecoveryVerified=null;matrixRecoveryBase=matrixBase(flow,batch.versionId);matrixRecoveryReady=session.status().ready===true;
      }
      if(superseded){adopt(read);confirmFormRecovery(result);transport().acknowledgeSupersededRecovery(result);ui.recoveryNotice='FQC_PREVIOUS_GENERATION_CONFIRMED';ui.lastError=null;matrixRecoveryNote=displayDraftError(ui.recoveryNotice);render();return true;}
      matrixRecoveryNote=isVi()?'Đã xác nhận biên nhận gốc; không gửi lại lựa chọn.':'已確認原操作回執；沒有重新送出勾選。';paintRecoveredMatrix();return true;
    }finally{matrixRecoveryVerified=null;}
  }
  function finalizeMatrixRejection(){
    const batch=matrixOwner()?matrixBatch:null,cleanup=batch?.rejectionCleanup,session=matrixRecoverySession;if(ui.saving||!cleanup||batch.pending!==cleanup.command)throw Error('CONFIRMED_REJECTION_REQUIRED');
    if(!cleanup.client.isConfirmedRejection(cleanup.error,cleanup.command))throw Error('CONFIRMED_REJECTION_REQUIRED');
    if(!session.wasRejected(cleanup.reservation,cleanup.error)){const retried=session.retryRejected(cleanup.reservation,cleanup.error);if(!retried.ok)throw Error(retried.code);}
    if(cleanup.client.hasConfirmedRejection(cleanup.command))cleanup.client.finalizeRejected(cleanup.command);
    rememberMatrixConflict(batch,cleanup.client,cleanup.command,cleanup.error);
    if(!matrixOwner()||matrixBatch!==batch||matrixRecoverySession!==session||cleanup.client.hasConfirmedRejection(cleanup.command))throw Error('REJECTION_CLEANUP_REQUIRED');
    batch.pending=null;batch.rejectionCleanup=null;batch.error=displayDraftError(cleanup.error);persistMatrixChoices(batch);paintMatrixActions();return true;
  }
  async function finalizeMatrixRecord(key,confirmPreview){
    if(matrixOwner()&&matrixBatch.rejectionCleanup&&key===matrixRecoverySession?.key)return finalizeMatrixRejection();
    const session=matrixRecoverySession,owned=currentReadOwner(workspaceReady),batch=matrixOwner()?matrixBatch:null,revision=matrixChoiceRevision;if(!session||ui.saving)throw Error('OPERATION_IN_PROGRESS');
    const check=()=>{if(!owned()||session!==matrixRecoverySession||matrixBatch!==batch||matrixChoiceRevision!==revision)throw Error('RECOVERY_CONTEXT_CHANGED');};
    await ensureMatrixRecoveryReady(session);check();const claimed=await session.claim(key);check();if(!claimed.ok)throw Error(claimed.code);const preview=session.preview(key);if(!preview.ok||preview.kind!=='resolved')throw Error(preview.code||'LOCAL_FINALIZATION_REQUIRED');
    const matching=key===session.key&&batch?.pending?.operationId===preview.receipt.operationId&&batch.pending.generation===preview.receipt.generation;
    if(batch?.pending&&!matching)throw Error('DIFFERENT_OPERATION_UNRESOLVED');if(!await confirmPreview(preview))return false;check();
    if(preview.outcome==='receipt')return resolveMatrixRecord(key);if(preview.outcome!=='aborted')throw Error('LOCAL_FINALIZATION_REQUIRED');
    const final=session.finalizeDisposition(preview.token);if(!final.ok)throw Error(final.code);if(matching){batch.pending=null;batch.error='DEPENDENCY_CHANGED_RECONFIRM';persistMatrixChoices(batch);}paintMatrixActions();return true;
  }
  async function openMatrixRecovery(){
    prepareMatrixRecovery();if(ui.saving)return;await ensureMatrixRecoveryReady();
    const session=matrixRecoverySession,owned=currentReadOwner(workspaceReady),inventory=session.discover();
    const overlay=document.createElement('div');overlay.className='fqc-modal-overlay fqc-recovery-overlay';
    const heading=isVi()?'Kiểm tra thao tác chưa hoàn tất':'檢查未完成操作';
    overlay.innerHTML=`<section class="fqc-modal" role="dialog" aria-modal="true" aria-label="${heading}"><header class="fqc-modal-header"><h3>${heading}</h3></header><div class="fqc-modal-body"><p>${isVi()?'Không tự điền, không tự gửi. Phải lấy khóa độc quyền trước khi xem; không đọc bản đang dùng ở tab khác.':'不自動填入、不自動送出。先取得獨占鎖才讀取預覽；不讀取其他分頁使用中的記錄。'}</p><p data-recovery-message role="status"></p><div data-recovery-list></div><pre data-recovery-preview style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></div><footer class="fqc-modal-actions"><button type="button" class="button ghost" data-recovery-close>${isVi()?'Đóng':'關閉'}</button></footer></section>`;
    document.body.append(overlay);
    const message=overlay.querySelector('[data-recovery-message]'),list=overlay.querySelector('[data-recovery-list]'),detail=overlay.querySelector('[data-recovery-preview]');
    message.textContent=inventory.ok?(inventory.items.length?'':(isVi()?'Không có bản khôi phục mới. Bản sessionStorage cũ được giữ nguyên, không tự nhập.':'尚無新版恢復紀錄。舊 sessionStorage 暫存保留原樣，不會自動帶入。')):recoveryMessage(inventory.code);
    for(const item of inventory.items||[]){
      const row=document.createElement('article'),choose=document.createElement('button'),actions=document.createElement('span');choose.type='button';choose.className='button ghost';choose.textContent=item.issue||(isVi()?'Xem bản cục bộ':'預覽本機記錄')+' · '+item.runtimeId;choose.disabled=item.claimable===false;
      choose.onclick=async()=>{try{
        const claimed=await session.claim(item.key);if(!owned()||session!==matrixRecoverySession||!overlay.isConnected)return;if(!claimed.ok)throw Error(claimed.code);
        const preview=session.preview(item.key);if(!preview.ok)throw Error(preview.code);actions.replaceChildren();detail.textContent=JSON.stringify(preview.kind==='local'?preview.payload:preview.receipt,null,2);
        const choices=preview.kind==='unknown'?[['receipt',isVi()?'Kiểm tra biên nhận':'查原回執']]:preview.kind==='resolved'?[['finalize',isVi()?'Hoàn tất dọn bản đã xác nhận':'完成已確認記錄清理']]:[['restore',isVi()?'Khôi phục cục bộ':'恢復至本機'],['discard',isVi()?'Bỏ bản này':'放棄此紀錄']];
        for(const [action,label]of choices){const button=document.createElement('button');button.type='button';button.className='button ghost';button.textContent=label;button.onclick=async()=>{if(!owned()||session!==matrixRecoverySession){overlay.remove();return;}try{
          const confirmPreview=value=>{detail.textContent=JSON.stringify(value.payload||value.receipt,null,2);return window.confirm(isVi()?'Xác nhận thao tác chỉ cho bản cục bộ đã xem? Không tự gửi.':'確認只處理預覽中的本機紀錄？不會自動共享。');};
          if(action==='restore')await restoreMatrixRecord(item.key,confirmPreview);else if(action==='discard')await discardMatrixRecord(item.key,confirmPreview);else if(action==='receipt')await resolveMatrixRecord(item.key);else await finalizeMatrixRecord(item.key,confirmPreview);
          if(owned()){overlay.remove();paintRecoveredMatrix();}
        }catch(error){if(owned())message.textContent=recoveryMessage(error.message);else overlay.remove();}};actions.append(button);}
        message.textContent=preview.canRestore?'':recoveryMessage(preview.reason||'READ_ONLY');
      }catch(error){if(owned()&&overlay.isConnected)message.textContent=recoveryMessage(error.message);else overlay.remove();}};row.append(choose,actions);list.append(row);
    }
    if(matrixOwner()&&matrixBatch.rejectionCleanup){const cleanup=document.createElement('button');cleanup.type='button';cleanup.className='button ghost';cleanup.textContent=isVi()?'Hoàn tất dọn thao tác bị từ chối':'完成已拒絕操作清理';cleanup.onclick=()=>{try{if(finalizeMatrixRejection())overlay.remove();}catch(error){if(owned())message.textContent=recoveryMessage(error.message);}};list.append(cleanup);}
    overlay.querySelector('[data-recovery-close]').onclick=()=>overlay.remove();overlay.querySelector('[data-recovery-close]').focus();
  }
  const matrixOwner=()=>matrixBatch&&matrixBatch.actorId===identity()?.id&&matrixBatch.epoch===window.ProcessSync?.identityGeneration?.();
  const matrixDirty=()=>matrixRecoveryBlocked||!!matrixOwner()&&(matrixBatch.count>0||!!matrixBatch.pending||hasMatrixConflicts(matrixBatch));
  const unappliedMessage=()=>isVi()?'Hãy lưu thay đổi trước khi gửi duyệt.':'請先按存取保存本次修改，再送審。';
  function assertNoUnapplied(){if(localDirty()||document.querySelector('.fqc-modal-overlay'))throw Error(unappliedMessage());}
  function matrixSelected(item,versionId){const row=matrixOwner()&&matrixBatch.versionId===versionId?matrixBatch.rows.get(item.id):null;return row?.codes||(Array.isArray(item.productCodes)?new Set(item.productCodes):null);}
  function matrixToolbarHTML(){return `<section class="fqc-matrix-actions fqc-operation-status" hidden data-i18n-skip="true" aria-label="${isVi()?'Thay đổi ma trận cục bộ, dùng chung sau khi lưu':'本機矩陣變更，按存取後共用'}"><strong id="fqc-matrix-count" role="status"></strong><span id="fqc-matrix-message" role="alert"></span><div><button type="button" class="button signal" id="fqc-matrix-apply"></button><details id="fqc-matrix-more"><summary>${isVi()?'Tùy chọn chỉnh sửa / khôi phục':'編輯／復原選項'}</summary><div><button type="button" class="button ghost" id="fqc-matrix-discard"></button><button type="button" class="button ghost" id="fqc-matrix-reconcile" hidden></button><button type="button" class="button ghost" id="fqc-matrix-recovery">${isVi()?'Xem bản khôi phục':'查看本機恢復'}</button></div></details></div></section>`;}
  const matrixCanEdit=()=>!!editable()&&!library().workflow?.pendingId&&canEditDraft()&&sharedClient?.permission('edit')!==false;
  function paintMatrixActions(){
    window.VersionDraftUI?.updateSaved?.(hostElement,library().workflow,localDirty());
    window.VersionDraftUI?.updateSync?.(hostElement,ui.saving,!!ui.lastError,localDirty());
    const batch=matrixOwner()?matrixBatch:null,count=batch?.count||0,unknown=!!batch?.pending;
    const gate=matrixRecoveryReady&&!ui.saving&&matrixCanEdit()&&!matrixRecoveryBlocked;if(!matrixRecoveryGate||matrixRecoveryGate.root!==hostElement||matrixRecoveryGate.open!==gate){matrixRecoveryGate={root:hostElement,open:gate};for(const button of hostElement?.querySelectorAll('[data-matrix-item]')||[])button.disabled=!gate;}
    if(matrixActions?.root!==hostElement||!matrixActions?.status?.isConnected)matrixActions={root:hostElement,status:hostElement?.querySelector('#fqc-matrix-count'),message:hostElement?.querySelector('#fqc-matrix-message'),apply:hostElement?.querySelector('#fqc-matrix-apply'),discard:hostElement?.querySelector('#fqc-matrix-discard'),reconcile:hostElement?.querySelector('#fqc-matrix-reconcile')};
    const {status,message,apply,discard,reconcile}=matrixActions;if(!status)return;
    status.textContent=isVi()?`Chưa lưu: ${count} lựa chọn`:`未存取 ${count} 筆`;
    const recoveryStatus=matrixRecoverySession?.status();
    const persistFailure=recoveryStatus&&!['OK','EMPTY','SCHEDULED'].includes(recoveryStatus.code)&&recoveryStatus.code!=='RUNTIME_ACQUIRING'?recoveryMessage(recoveryStatus.code):'';
    const rejectedCleanup=batch?.rejectionCleanup?(isVi()?'Thao tác đã bị từ chối; hoàn tất dọn trong khôi phục cục bộ, không gửi lại.':'原操作已確認拒絕；請在本機恢復完成清理，不會重送。'):'';
    const flow=library().workflow,savedCurrent=matrixRecoveryNote==='MATRIX_SHARED_APPLIED'&&flow?.saved&&JSON.stringify(flow.saved.content)===JSON.stringify(flow.working);
    const note=matrixRecoveryNote==='MATRIX_SHARED_APPLIED'?(savedCurrent?(isVi()?'Đã cập nhật bản nháp chung; đã lưu bản chụp.':'已更新共用草稿；快照已儲存。'):(isVi()?'Đã cập nhật bản nháp chung; chưa lưu bản chụp.':'已更新共用草稿；尚未儲存快照。')):matrixRecoveryNote;
    message.textContent=[matrixRecoveryError,batch?.storageError,batch?.error,persistFailure,note,rejectedCleanup].filter(Boolean).join(' ');
    apply.hidden=!unknown;apply.textContent=unknown?(isVi()?'Kiểm tra kết quả áp dụng':'查詢套用結果'):(isVi()?'Áp dụng thiết lập ma trận mới':'套用新矩陣設定');
    discard.textContent=isVi()?'Bỏ lựa chọn lần này':'放棄本次勾選';
    discard.hidden=!count&&!hasMatrixConflicts(batch)||unknown;
    const recovery=hostElement?.querySelector('#fqc-matrix-recovery');
    const inventory=matrixRecoveryReady&&!ui.saving&&!count&&!unknown?matrixRecoverySession?.discover():null;
    const needsRecovery=matrixRecoveryBlocked||!!batch?.rejectionCleanup||!!persistFailure||!!inventory?.items?.length;
    if(recovery)recovery.hidden=!needsRecovery;
    const panel=hostElement?.querySelector('.fqc-operation-status');
    if(panel)panel.hidden=!(count||unknown||hasMatrixConflicts(batch)||needsRecovery||message.textContent);
    const more=hostElement?.querySelector('#fqc-matrix-more');if(more&&(unknown||batch?.error||batch?.storageError||matrixRecoveryError))more.open=true;
    if(reconcile){reconcile.textContent=isVi()?'Đối chiếu lựa chọn mới nhất':'核對最新勾選';reconcile.hidden=!!batch?.completeMatrix||!count||unknown||!batch?.error;reconcile.disabled=ui.saving||matrixRecoveryBlocked;}
    apply.disabled=ui.saving||!count||matrixRecoveryBlocked||!matrixRecoveryReady||!unknown&&!matrixCanEdit();discard.disabled=ui.saving||!count&&!hasMatrixConflicts(batch)||unknown;
  }
  function toggleMatrixChoice(button){
    if(!restoreMatrixChoices()){paintMatrixActions();return;}
    const version=editable();if(!version||ui.saving||!matrixCanEdit())return;
    if(transport().hasUnknown()||matrixOwner()&&matrixBatch.pending){ui.lastError='UNKNOWN_OPERATION_CHECK_REQUIRED';paintMatrixActions();return;}
    const item=version.snapshot.items.find(row=>row.id===button.dataset.matrixItem);if(!item||item.isDeleted)return;
    // Historical non-array values keep their read-only display semantics; never
    // infer a replacement array from characters or silently migrate stored data.
    if(!Array.isArray(item.productCodes)){toast('PRODUCT_CODES_FORMAT_UNSUPPORTED');return;}
    const flow=library().workflow;if(!flow){toast(isVi()?'Hãy bắt đầu bản nháp chung trước.':'請先開始共用草稿。');return;}
    if(!matrixOwner()||!matrixBatch.count&&!matrixBatch.pending&&!hasMatrixConflicts(matrixBatch)){
      let completeMatrix;try{completeMatrix=matrixCompleteSnapshot(version.snapshot);}catch{toast(isVi()?'Không thể đọc toàn bộ ma trận; hãy tải lại trước khi áp dụng.':'無法讀取完整矩陣，請重新載入後再套用。');return;}
      matrixBatch={actorId:identity().id,epoch:window.ProcessSync?.identityGeneration?.(),generation:flow.generation,versionId:version.id,completeMatrix,rows:new Map(),count:0,pending:null,error:'',storageError:''};
    }
    const batch=matrixBatch;if(batch.generation!==flow.generation||batch.versionId!==version.id){batch.error=isVi()?'Bản nháp đã đổi; giữ lựa chọn, hãy đối chiếu hoặc bỏ thay đổi.':'草稿已變更；勾選仍保留，請核對或放棄未套用變更。';paintMatrixActions();return;}
    let row=batch.rows.get(item.id);if(!row){const base={};for(const key of ['productCodes','productRefs','products'])base[key]=item[key]===undefined?undefined:clone(item[key]);row={base,codes:new Set(item.productCodes||[]),changed:new Set()};batch.rows.set(item.id,row);}
    const code=button.dataset.matrixProduct,included=!row.codes.has(code);if(included)row.codes.add(code);else row.codes.delete(code);
    if(row.changed.has(code)){row.changed.delete(code);batch.count--;}else{row.changed.add(code);batch.count++;}
    if(!row.changed.size)batch.rows.delete(item.id);batch.error='';matrixRecoveryNote='';
    button.classList.toggle('included',included);button.classList.toggle('matrix-local-change',row.changed.has(code));button.setAttribute('aria-pressed',String(included));button.textContent=included?'✓':'—';
    const label=`${item.checkNo} ${code} · ${included?(isVi()?'Đã chọn cho sản phẩm':'已納入產品標準'):(isVi()?'Chưa chọn cho sản phẩm':'未納入產品標準')} · ${item.isEnabled!==false?(isVi()?'Đang dùng':'啟用中'):(isVi()?'Đã tắt':'停用')}`;button.setAttribute('aria-label',label);button.title=label;
    matrixChoiceRevision++;paintMatrixActions();
  }
  function matrixCompleteSnapshot(snapshot){
    const cat=catalog();if(!cat.comparisonReady)throw Error('MATRIX_COMPLETE_SNAPSHOT_REQUIRED');
    if(!Array.isArray(snapshot?.items)||snapshot.items.some(row=>!row.isDeleted&&!Array.isArray(row.productCodes)))throw Error('MATRIX_COMPLETE_SNAPSHOT_REQUIRED');
    return {products:cat.products.map(p=>({code:p.code,category:p.category||''})),items:snapshot.items.filter(row=>!row.isDeleted).map(row=>({id:row.id,category:row.category,productCodes:clone(row.productCodes)}))};
  }
  function matrixCommand(batch){
    if(!batch.completeMatrix)throw Error('MATRIX_COMPLETE_SNAPSHOT_REQUIRED');
    const input=clone(batch.completeMatrix);
    for(const row of input.items){const changed=batch.rows.get(row.id);if(changed)row.productCodes=[...changed.codes];}
    if(new TextEncoder().encode(JSON.stringify(input)).length>1_800_000)throw Error('FQC_MATRIX_TOO_LARGE');
    return {moduleAction:'replace-matrix-v1',input};
  }
  function confirmMatrixReconcile(rows){
    const overlay=document.createElement('div');overlay.className='fqc-modal-overlay';
    const label=()=>isVi()?'Đối chiếu lựa chọn mới nhất':'核對最新勾選',values=codes=>codes.length?codes.join(', '):(isVi()?'Không có':'無');
    overlay.innerHTML=`<section class="fqc-modal" role="dialog" aria-modal="true" aria-label="${label()}"><header class="fqc-modal-header"><h3>${label()}</h3></header><div class="fqc-modal-body"><p>${isVi()?'Xác nhận chỉ cập nhật giá trị đối chiếu, giữ thay đổi của bạn và lựa chọn khác của người khác. Sau đó hãy bấm Áp dụng.':'確認只更新比對基準，保留你的變更與他人其他勾選；之後仍需按「套用勾選變更」。'}</p>${rows.map(row=>`<article><strong>${h(row.label)}</strong><dl><dt>${isVi()?'Giá trị gốc':'原值'}</dt><dd>${h(values(row.base))}</dd><dt>${isVi()?'Bản chung mới nhất':'共享最新'}</dt><dd>${h(values(row.latest))}</dd><dt>${isVi()?'Lựa chọn của tôi':'我的選擇'}</dt><dd>${h(values(row.mine))}</dd></dl></article>`).join('')}</div><footer class="fqc-modal-actions"><button class="button ghost" data-matrix-review-cancel>${isVi()?'Giữ nguyên, quay lại':'保留原狀，返回'}</button><button class="button signal" data-matrix-review-confirm>${isVi()?'Xác nhận đối chiếu, chưa áp dụng':'確認核對，尚不套用'}</button></footer></section>`;
    document.body.append(overlay);return new Promise(resolve=>{const close=value=>{overlay.remove();resolve(value);};overlay.querySelector('[data-matrix-review-confirm]').onclick=()=>close(true);overlay.querySelector('[data-matrix-review-cancel]').onclick=()=>close(false);overlay.querySelector('[data-matrix-review-cancel]').focus();});
  }
  async function reconcileMatrixChoices(){
    if(!matrixDirty()||matrixRecoveryBlocked||!matrixBatch||ui.saving)return;
    if(matrixBatch.completeMatrix)return;
    const batch=matrixBatch,owned=currentReadOwner(),client=transport(),choiceRevision=matrixChoiceRevision,localRevision=library().workflow?.revision,operation={owned};let refreshed=false;activeSharedAction=operation;ui.saving=true;paintMatrixActions();
    const checkCurrent=()=>{if(!owned()||matrixBatch!==batch)throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');if(matrixChoiceRevision!==choiceRevision||library().workflow?.revision!==localRevision||library().workflow?.generation!==batch.generation)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');if(batch.pending||client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');};
    const checkFlow=result=>{const flow=result?.control?.workflow;if(!flow||flow.generation!==batch.generation)throw Error('STALE_GENERATION');if(flow.pendingId)throw Error('PENDING_LOCKED');if(!result.control.versions?.some(version=>version.id===batch.versionId&&version.status==='draft'))throw Error('STALE_GENERATION');for(const id of batch.rows.keys())if(!flow.working?.items?.some(item=>item.id===id&&!item.isDeleted))throw Error(isVi()?'Hạng mục đã bị xóa; giữ lựa chọn, không thể đối chiếu tự động.':'檢查項目已刪除；勾選仍保留，無法自動核對。');return flow;};
    try{
      checkCurrent();if(document.querySelector('.fqc-modal-overlay'))throw Error(unappliedMessage());
      const read=await client.read();checkCurrent();const flow=checkFlow(read),comparisons=[];
      for(const [id,row]of batch.rows){const latest=flow.working.items.find(item=>item.id===id);comparisons.push({label:latest.checkNo||latest.name||id,base:row.base.productCodes||[],latest:latest.productCodes||[],mine:[...row.codes]});}
      if(!await confirmMatrixReconcile(comparisons))return;checkCurrent();
      const confirmed=await client.read();checkCurrent();const current=checkFlow(confirmed);if(current.revision!==flow.revision)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
      const rows=new Map();let count=0;
      for(const [id,row]of batch.rows){const latest=current.working.items.find(item=>item.id===id),codes=new Set(latest.productCodes||[]),changed=new Set();for(const code of row.changed){if(row.codes.has(code))codes.add(code);else codes.delete(code);if(codes.has(code)!==(latest.productCodes||[]).includes(code))changed.add(code);}if(!changed.size)continue;const base={};for(const key of ['productCodes','productRefs','products'])base[key]=latest[key]===undefined?undefined:clone(latest[key]);rows.set(id,{base,codes,changed});count+=changed.size;}
      const session=matrixRecoverySession,nextBase=matrixBase(current,batch.versionId);matrixRecoveryVerified={owned,flow:current,baseVersion:nextBase};
      const rebased=await session.rebaseLocal({baseVersion:nextBase,workflow:{...current,scope:'FQC:matrix'},localRevision:matrixChoiceRevision,payload:matrixSnapshot({...batch,rows,count})});if(!rebased.ok||!rebased.durable)throw Error(rebased.code||'RECOVERY_NOT_DURABLE');
      checkCurrent();if(session!==matrixRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');
      batch.rows=rows;batch.count=count;batch.error='';ui.lastError=null;matrixChoiceRevision++;matrixRecoveryNote=isVi()?'Đã đối chiếu; lựa chọn vẫn chưa gửi. Hãy bấm Áp dụng.':'已核對，勾選仍未送出；請再按「套用勾選變更」。';
      adopt(confirmed);matrixRecoveryBase=nextBase;matrixRecoveryReady=session.status().ready===true;batch.storageError='';refreshed=true;
    }catch(error){if(owned()&&matrixBatch===batch){batch.error=displayDraftError(error);ui.lastError=error.message;}}
    finally{matrixRecoveryVerified=null;if(activeSharedAction===operation){activeSharedAction=null;ui.saving=false;if(owned()&&matrixBatch===batch){paintMatrixActions();if(refreshed)render();}}}
  }
  async function applyMatrixChoices(){
    if(!matrixDirty()||matrixRecoveryBlocked||!matrixBatch||ui.saving)return;
    if(!matrixBatch.pending)return sharedAction('save');
    const batch=matrixBatch,owned=currentReadOwner(),client=transport(),session=matrixRecoverySession,operation={owned},querying=!!batch.pending;
    let feedback=null,reservation=null,dispatched=false;activeSharedAction=operation;ui.saving=true;paintMatrixActions();
    const check=()=>{if(!owned()||matrixBatch!==batch||matrixRecoverySession!==session)throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');if(library().workflow?.generation!==batch.generation)throw Error('STALE_GENERATION');};
    try{
      if(!querying&&document.querySelector('.fqc-modal-overlay'))throw Error(unappliedMessage());
      if(!batch.pending&&(!canEditDraft()||client.permission('edit')!==true))throw Error('FORBIDDEN');
      let result;
      if(batch.pending){result=await client.receipt(batch.pending.operationId,batch.pending.generation);}
      else{
        if(client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
        if(library().workflow?.generation!==batch.generation)throw Error('STALE_GENERATION');
        if(!persistMatrixChoices(batch))throw Error('RECOVERY_STORAGE_UNAVAILABLE');
        const command=client.prepareRecovery(batch.generation,matrixCommand(batch)),rejectionProof=client.rejectionCapability(command);
        const prepared=session.prepareWrite({operationId:command.operationId,generation:command.generation});reservation=prepared.reservation;
        if(!prepared.ok||!prepared.durable){if(reservation)session.cancelPrepared(reservation);throw Error('RECOVERY_STORAGE_UNAVAILABLE');}
        check();batch.pending=command;
        dispatched=true;
        feedback={owned,action:'apply'};pendingCommandFeedback=feedback;
        result=await session.dispatchPrepared(reservation,command,sent=>client.sendPrepared(sent,{assertDispatch:command=>session.assertDispatch(command)}),{rejectionProof});
      }
      check();
      const read=client.isVerifiedReadback?.(result)===true?result:await client.read();check();const flow=checkMatrixRead(read,null,false,result),superseded=transport().isSupersededRecovery?.(result)===true;
      const baseVersion=matrixBase(flow,superseded?(read.control.versions.find(v=>v.status==='draft')?.id||read.control.activeVersionId):editable()?.id);
      matrixRecoveryVerified={owned,flow,baseVersion};
      const preview=session.preview(session.key);if(!preview.ok||preview.kind!=='unknown'&&!(preview.kind==='resolved'&&preview.outcome==='receipt'))throw Error(preview.code||'RECEIPT_REQUIRED');
      const settled=preview.kind==='resolved'?session.finalizeDisposition(preview.token):session.settleReceipt(preview.token,{result,receipt:result?.receipt,workflow:{...flow,scope:'FQC:matrix'}});if(!settled.ok)throw Error(settled.code);
      batch.rows.clear();batch.count=0;batch.pending=null;batch.rejectedConflicts=(batch.rejectedConflicts||[]).filter(item=>item.client.hasConfirmedMatrixConflict(item.command,item.error));batch.error='';matrixRecoveryNote=superseded?displayDraftError('FQC_PREVIOUS_GENERATION_CONFIRMED'):'MATRIX_SHARED_APPLIED';adopt(read);ui.lastError=null;
      matrixRecoveryVerified=null;matrixRecoveryBase=matrixBase(flow,batch.versionId);matrixRecoveryReady=session.status().ready===true;
      if(querying||superseded)confirmFormRecovery(result);
      if(superseded){client.acknowledgeSupersededRecovery(result);ui.recoveryNotice='FQC_PREVIOUS_GENERATION_CONFIRMED';}
      window.dispatchEvent(new CustomEvent('fqc-equipment-references-updated'));
    }catch(error){
      if(!owned()||matrixBatch!==batch)return;
      if(!querying&&!dispatched&&reservation){const cancelled=session.cancelPrepared(reservation);if(cancelled.ok)batch.pending=null;}
      if(!querying&&reservation&&batch.pending&&client.isConfirmedRejection(error,batch.pending)){if(session.wasRejected(reservation,error)&&!client.hasConfirmedRejection(batch.pending)){rememberMatrixConflict(batch,client,batch.pending,error);batch.pending=null;batch.rejectionCleanup=null;}else batch.rejectionCleanup={command:batch.pending,reservation,error,client};}else if(!querying&&reservation&&session.wasRejected(reservation,error))batch.pending=null;
      batch.error=error.message==='FQC_MATRIX_SCOPE_CHANGED'?(isVi()?'Danh sách sản phẩm hoặc hạng mục đã đổi; giữ lựa chọn, hãy bỏ bản cục bộ và tải lại trước khi áp dụng.':'產品或檢查項目清單已變更；勾選保留，請放棄本次勾選並重新載入後再套用。'):displayDraftError(error);ui.lastError=error.message;
      // After dispatch, even an uncorrelated 4xx is not proof of no mutation.
      // Keep the original reference; neither this catch nor a 404 re-POSTs it.
      if(!batch.pending)persistMatrixChoices(batch);
    }finally{
      matrixRecoveryVerified=null;if(pendingCommandFeedback===feedback)pendingCommandFeedback=null;
      if(activeSharedAction===operation){activeSharedAction=null;ui.saving=false;if(owned()&&matrixBatch===batch){paintMatrixActions();if(!matrixDirty())render();}}
    }
  }
  async function discardMatrixChoices(){
    if(!matrixDirty()||matrixRecoveryBlocked||!matrixBatch||ui.saving)return;
    const batch=matrixBatch,session=matrixRecoverySession,client=transport();
    if(batch.pending||client.hasUnknown()){batch.error=isVi()?'Kết quả chưa xác nhận; hãy kiểm tra kết quả trước.':'結果尚未確認，請先查詢套用結果。';paintMatrixActions();return;}
    const conflicts=batch.rejectedConflicts||[],owned=currentReadOwner(),choiceRevision=matrixChoiceRevision,operation={owned};
    const check=()=>{if(!owned()||!matrixOwner()||matrixBatch!==batch||matrixRecoverySession!==session||matrixChoiceRevision!==choiceRevision)throw Error('RECOVERY_CONTEXT_CHANGED');if(batch.pending||client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');};
    let read=null;activeSharedAction=operation;ui.saving=true;paintMatrixActions();
    try{
      check();
      if(conflicts.length){
        if(conflicts.some(item=>item.client!==client)||!client.canDiscardMatrixConflicts(conflicts))throw Error('CONFIRMED_MATRIX_CONFLICT_REQUIRED');
        read=await client.read();check();checkMatrixDiscardRead(read,batch);
        if(!client.canDiscardMatrixConflicts(conflicts))throw Error('CONFIRMED_MATRIX_CONFLICT_REQUIRED');
      }
      const cancelled=session?.cancelScheduled();if(!cancelled?.ok)throw Error(cancelled?.code||'RECOVERY_UNAVAILABLE');
      for(const source of ['memory','storage']){const preview=session.preview(session.key,source);if(preview.code==='NOT_FOUND')continue;if(!preview.ok||preview.kind!=='local')throw Error(preview.code||'RECEIPT_REQUIRED');const discarded=session.discard(preview.token);if(!discarded.ok)throw Error(discarded.code);}
      check();if(conflicts.length)client.discardMatrixConflicts(conflicts);
      batch.rows.clear();batch.count=0;batch.rejectedConflicts=[];batch.error='';matrixChoiceRevision++;matrixRecoveryNote='';ui.lastError=null;
      if(read)adopt(read);
    }catch(error){if(owned()&&matrixBatch===batch){batch.error=displayDraftError(error);ui.lastError=error.message;}}
    finally{if(activeSharedAction===operation){activeSharedAction=null;ui.saving=false;if(owned()&&matrixBatch===batch){paintMatrixActions();render();}}}
  }
  const commandFeedbackPending=()=>!!pendingCommandFeedback?.owned();
  const sharedFields={errors:['code','name','isDeleted'],items:['checkNo','name','description','errorId','tool','equipmentId','equipmentSnapshot','mediaItems','isEnabled','rule','isMonthly','isQuarterly','isYearly','isCustomPeriod','customPeriodText','productCodes','productRefs','products','reason','note','isDeleted']};
  function transport(){const actor=identity(),id=actor?.id,epoch=window.ProcessSync?.identityGeneration?.();if(!id)throw Error('LOGIN_REQUIRED');if(sharedActor!==id||sharedClient?.isRuntimeCurrent?.()===false||sharedClientOwner?.actor!==actor||sharedClientOwner.epoch!==epoch||sharedClientOwner.delivery&&window.ProcessSync?.isCurrentDelivery?.(sharedClientOwner.delivery)===false){sharedActor=id;sharedClientOwner={actor,epoch,delivery:window.ProcessSync?.captureDelivery?.()};sharedClient=window.createSharedDraftClient({durableBegin:true,guardAccessResults:true,fqcComparedSave:true,endpoint:'/api/fqc/workflow?caseMetadata=1',externalDurableBounded:{scope:'FQC'},legacyArchive:true,conditionalState:true,actorId:id,headers:()=>window.ProcessSync?.platformHeaders?.()||{'Content-Type':'application/json'},permissionGates:{edit:'#fqc-page .matrix-cell,#fqc-add-item,#fqc-add-error,#fqc-page [data-edit-item],#fqc-page [data-edit-error],.fqc-modal-form button[type=submit]',save:'#fqc-save',submit:'#fqc-submit',withdraw:'#fqc-withdraw,#quality-withdraw',history:'#fqc-cases',approve:'#quality-approve',return:'#quality-reject',delete:'#fqc-page [data-delete-item],#fqc-page [data-delete-error]'}});}return sharedClient;}
  function adopt(result,selectOpen=false,confirmedBegin=false){if(beginGenerationConflict&&!confirmedBegin)throw Error('STALE_GENERATION');if(!result.control)return;const wasOpen=!selected()||['draft','pending'].includes(selected()?.status);ensureControl().libraries.fqc=result.control;if(wasOpen||selectOpen)ui.selectedVersionId=result.control.versions.find(v=>['draft','pending'].includes(v.status))?.id||result.control.activeVersionId||'';syncBase=clone(result.control.workflow?.working||selected()?.snapshot||{errors:[],items:[]});syncGeneration=result.control.workflow?.generation||null;sharedStateCurrent=currentReadOwner(()=>true,false);}
  async function loadShared(isCurrent=()=>true){const owned=currentReadOwner(isCurrent),r=await transport().read();if(!owned())throw Error('FQC_READ_SUPERSEDED');adopt(r);return r;}
  function changes(base,next){const patches=[],guards=[];for(const collection of ['errors','items']){
    // JSON snapshot rows use stable IDs. Keep find()'s first duplicate match.
    const firstById=new Map();if(next[collection].length)for(const row of base[collection])if(!firstById.has(row.id))firstById.set(row.id,row);
    for(const row of next[collection]){const old=Number.isNaN(row.id)?undefined:firstById.get(row.id);if(!old){patches.push({op:'insert',path:[collection],value:row});continue;}
    for(const field of sharedFields[collection])if(row[field]!==undefined&&JSON.stringify(row[field])!==JSON.stringify(old[field])&&!(row[field]===''&&old[field]==null)){const path=[collection,{id:row.id},field];patches.push({op:'set',path,value:row[field]});guards.push({path,value:old[field]});}
  }}return{patches,guards};}
  function localDirty(){return matrixDirty()||!!syncBase&&!!editable()&&changes(syncBase,editable().snapshot).patches.length>0;}
  function localSnapshot(){
    const local=clone(editable()?.snapshot);if(!local)throw Error('AUTHORITATIVE_READBACK_REQUIRED');
    if(matrixOwner())for(const [id,row]of matrixBatch.rows){const item=local.items.find(item=>item.id===id);if(!item)throw Error('FQC_MATRIX_SCOPE_CHANGED');if(item.isDeleted)continue;for(const code of row.changed){const codes=new Set(item.productCodes);if(row.codes.has(code))codes.add(code);else codes.delete(code);item.productCodes=[...codes];}}
    return local;
  }
  function localSaveDetail(){
    const base=syncBase,local=localSnapshot();if(!base)throw Error('AUTHORITATIVE_READBACK_REQUIRED');
    const detail=changes(base,local),matrixCells=[];
    for(const item of local.items){const old=base.items.find(row=>row.id===item.id);if(!old||item.isDeleted||!Array.isArray(old.productCodes)||!Array.isArray(item.productCodes))continue;for(const code of new Set([...old.productCodes,...item.productCodes])){const before=old.productCodes.includes(code),value=item.productCodes.includes(code);if(before!==value)matrixCells.push({itemId:item.id,productCode:code,base:before,value});}}
    const relation=patch=>patch.path?.[0]==='items'&&['productCodes','productRefs','products'].includes(patch.path?.[2]);
    return {moduleAction:'save-local-v1',patches:detail.patches.filter(p=>!relation(p)),guards:detail.guards.filter(p=>!relation(p)),input:{matrixCells}};
  }
  function discardLocalEdits(){
    if(localRejection){if(!transport().discardRejectedLocalSave(localRejection.command))throw Error('CONFIRMED_REJECTION_REQUIRED');localRejection=null;}
    const version=editable();if(version&&syncBase)version.snapshot=clone(syncBase);
    ui.lastError=null;
  }
  async function reconcileLocalConflict(){try{return await sharedAction('save');}catch(error){toast(displayDraftError(error));return false;}}
  let localSaveAttempt=null,activeSaveComparison=null;
  const comparisonCancellable=()=>activeSaveComparison?.phase==='comparing'||activeSaveComparison?.phase==='preparing'&&activeSaveComparison.dispatched?.()===false;
  function cancelSaveComparison(){
    if(!comparisonCancellable())return;
    const attempt=activeSaveComparison;if(attempt.retireBegin&&attempt.retireBegin()!==true)return;attempt.cancelled=true;attempt.close?.();attempt.resolveCancel(false);activeSaveComparison=null;
    if(activeSharedAction===attempt.operation){activeSharedAction=null;ui.saving=false;}
  }
  const saveJSON=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const saveEqual=(a,b)=>saveJSON(a)===saveJSON(b);
  const saveFieldGroups=[['equipmentId','tool','equipmentSnapshot'],['rule','isMonthly','isQuarterly','isYearly','isCustomPeriod','customPeriodText']];
  function saveReadSnapshot(read){
    const model=read?.control,flow=model?.workflow;
    if(read?.permissions?.view!==true||read.permissions.edit!==true||!model||!Array.isArray(model.versions))throw Error('FQC_SAVE_AUTHORITY_REQUIRED');
    if(flow?.pendingId||model.versions.some(v=>['pending','pending-test'].includes(v.status)))throw Error('PENDING_LOCKED');
    const drafts=model.versions.filter(v=>v.status==='draft');
    if(drafts.length!==1)throw Error('FQC_SAVE_AUTHORITY_REQUIRED');
    const snapshot=flow?.working||drafts[0].snapshot;
    if(flow&&(flow.scope!=='fqc'||!saveEqual(snapshot,drafts[0].snapshot)))throw Error('FQC_SAVE_AUTHORITY_REQUIRED');
    for(const kind of ['errors','items'])if(!Array.isArray(snapshot?.[kind])||snapshot[kind].some(row=>!row||typeof row.id!=='string'||!row.id)||new Set(snapshot[kind].map(row=>row.id)).size!==snapshot[kind].length)throw Error('FQC_SAVE_AUTHORITY_REQUIRED');
    return snapshot;
  }
  // Compare only captured local intent. Peer-only rows and fields stay in latest.
  // Coupled equipment/rule values are one decision unit, never a mixed record.
  // Only unique stable photo identities and preserved order prove independence.
  // Peer additions precede independent local additions; moved lists stay atomic.
  function photoChanges(before,local,peer){
    const valid=rows=>Array.isArray(rows)&&rows.every(row=>row&&typeof row.id==='string'&&row.id)&&new Set(rows.map(row=>row.id)).size===rows.length;
    if(![before,local,peer].every(valid))return null;
    const originals=before.map(row=>row.id),rank=new Map(originals.map((id,index)=>[id,index]));
    const ordered=rows=>{let last=-1,appended=false;for(const row of rows){if(!rank.has(row.id)){appended=true;continue;}if(appended||rank.get(row.id)<=last)return false;last=rank.get(row.id);}return true;};
    if(!ordered(local)||!ordered(peer))return null;
    const common=new Set(local.filter(row=>!rank.has(row.id)&&peer.some(value=>value.id===row.id)).map(row=>row.id));
    if(!saveEqual(local.filter(row=>common.has(row.id)).map(row=>row.id),peer.filter(row=>common.has(row.id)).map(row=>row.id)))return null;
    const changes=[];
    for(const old of before)if(!local.some(row=>row.id===old.id)){const current=peer.find(row=>row.id===old.id);if(current)changes.push({id:old.id,value:null,conflict:!saveEqual(current,old),originals});}
    for(const row of local){const old=before.find(value=>value.id===row.id),current=peer.find(value=>value.id===row.id);if(old&&saveEqual(old,row)||current&&saveEqual(current,row))continue;
      // Only name/note metadata may split. Image identity (id/src), MIME and
      // unknown fields remain a whole record whenever either side changes them.
      const keys=new Set([...Object.keys(old||{}),...Object.keys(row),...Object.keys(current||{})]);
      if(old&&current&&typeof old.src==='string'&&old.src===row.src&&old.src===current.src&&![...keys].some(key=>!['id','src','name','note'].includes(key)&&(!saveEqual(old[key],row[key])||!saveEqual(old[key],current[key])))){
        for(const field of ['name','note'])if(!saveEqual(old[field],row[field])&&!saveEqual(current[field],row[field]))changes.push({id:row.id,value:row,fields:[field],conflict:!saveEqual(old[field],current[field]),originals});
      }else changes.push({id:row.id,value:row,conflict:!!old&&!current||!!current&&(!old||!saveEqual(current,old)),originals});
    }
    return changes;
  }
  function applyPhotoChange(rows,change){
    const index=rows.findIndex(row=>row.id===change.id);if(change.value===null){if(index>=0)rows.splice(index,1);return;}
    if(index>=0){if(change.fields){for(const field of change.fields){if(Object.hasOwn(change.value,field))rows[index][field]=clone(change.value[field]);else delete rows[index][field];}}else rows[index]=clone(change.value);return;}
    const originalIndex=change.originals.indexOf(change.id);if(originalIndex<0){rows.push(clone(change.value));return;}
    const later=new Set(change.originals.slice(originalIndex+1)),originals=new Set(change.originals),position=rows.findIndex(row=>later.has(row.id)||!originals.has(row.id));rows.splice(position<0?rows.length:position,0,clone(change.value));
  }
  function compareLocalSave(base,local,latest){
    const units=[],conflicts=new Map(),revivals=new Map(),retained=new Map();
    const conflict=(unit,key,label,unsupported=false)=>{unit.conflict=key;const old=conflicts.get(key);conflicts.set(key,{label,unsupported:unsupported||old?.unsupported});};
    const add=(kind,row,fields,insert=false)=>{const unit={kind,id:row.id,fields,insert,row};units.push(unit);return unit;};
    for(const kind of ['errors','items'])for(const row of local[kind]){
      const before=base[kind].find(r=>r.id===row.id),peer=latest[kind].find(r=>r.id===row.id),label=row.name||row.id;
      if(!before){const unit=add(kind,row,[],true);if(peer){if(saveEqual(peer,row)){unit.same=true;continue;}conflict(unit,kind+':'+row.id+':identity',label+' · '+(isVi()?'Mã đã tồn tại':'同識別項目已存在'),true);}continue;}
      if(row.isDeleted&&!peer){
        const payload=sharedFields[kind].filter(field=>field!=='isDeleted'&&row[field]!==undefined&&!saveEqual(row[field],before[field])&&!(row[field]===''&&before[field]==null));
        if(payload.some(field=>!peer||!saveEqual(row[field],peer[field]))){const unit=add(kind,row,payload);conflict(unit,kind+':'+row.id+':removed',label+' · '+(isVi()?'Đã xóa; thay đổi nội dung cần kiểm tra':'已刪除；內容修改需重新核對'),true);}
        continue;
      }
      const touched=sharedFields[kind].filter(field=>!['productCodes','productRefs','products'].includes(field)&&row[field]!==undefined&&!saveEqual(row[field],before[field])&&!(row[field]===''&&before[field]==null));
      const groups=[];for(const field of touched){const group=saveFieldGroups.find(g=>g.includes(field))||[field];if(!groups.includes(group)&&!groups.some(g=>g.length===1&&g[0]===field))groups.push(group);}
      for(const fields of groups){
        if(row.isDeleted&&peer?.isDeleted&&fields.every(field=>saveEqual(row[field],peer[field])))continue;
        const photos=fields.length===1&&fields[0]==='mediaItems'&&peer?photoChanges(before.mediaItems,row.mediaItems,peer.mediaItems):null;
        if(photos){if(peer.isDeleted&&!row.isDeleted&&!photos.length)photos.push({id:null,value:null,originals:[],noop:true});for(const photo of photos){const unit=add(kind,row,fields);unit.photo=photo;
          if(peer.isDeleted){if(row.isDeleted){retained.set(kind+':'+row.id,{collection:kind,id:row.id,tombstone:clone(peer)});unit.keepDeleted=true;}else revivals.set(kind+':'+row.id,{collection:kind,id:row.id,tombstone:clone(peer)});conflict(unit,kind+':'+row.id+':removed',label+' · '+(isVi()?'Đã xóa ở bản chung':'對方已刪除'));}
          else if(photo.conflict)conflict(unit,kind+':'+row.id+':mediaItems:'+photo.id+':'+(photo.fields?.join('/')||'record'),label+' · '+(photo.value?.name||photo.id)+(photo.fields?' · '+photo.fields.join(' / '):''));
        }continue;}
        const unit=add(kind,row,fields),value=r=>Object.fromEntries(fields.map(f=>[f,r?.[f]]));
        if(!peer||peer.isDeleted){
          if(peer?.isDeleted&&fields.length===1&&fields[0]==='isDeleted'&&row.isDeleted===true){unit.same=true;continue;}
          if(peer?.isDeleted){if(row.isDeleted){retained.set(kind+':'+row.id,{collection:kind,id:row.id,tombstone:clone(peer)});unit.keepDeleted=true;}else revivals.set(kind+':'+row.id,{collection:kind,id:row.id,tombstone:clone(peer)});}
          conflict(unit,kind+':'+row.id+':removed',label+' · '+(isVi()?'Đã xóa ở bản chung':'對方已刪除'),!peer);continue;
        }
        if(saveEqual(value(peer),value(row))){unit.same=true;continue;}
        if(fields[0]==='isDeleted'&&row.isDeleted===true?!saveEqual(peer,before):!saveEqual(value(peer),value(before)))conflict(unit,kind+':'+row.id+':'+fields[0],label+' · '+fields.join(' / '));
      }
      if(kind==='items'&&!row.isDeleted){
        for(const code of new Set([...(before.productCodes||[]),...(row.productCodes||[])])){
          const old=(before.productCodes||[]).includes(code),value=(row.productCodes||[]).includes(code);if(old===value)continue;
          const unit={kind,id:row.id,cell:{itemId:row.id,productCode:code,base:old,value},row};units.push(unit);
          if(!peer||peer.isDeleted){if(peer?.isDeleted)revivals.set(kind+':'+row.id,{collection:kind,id:row.id,tombstone:clone(peer)});conflict(unit,kind+':'+row.id+':removed',label+' · '+(isVi()?'Đã xóa ở bản chung':'對方已刪除'),!peer);}
          else if((peer.productCodes||[]).includes(code)===value)unit.same=true;
        }
      }
    }
    // A selected current-draft child may require its existing soft-deleted
    // parent. Revive exact current tombstones together; never invent a row.
    for(const unit of units){if(unit.kind!=='items'||unit.insert||unit.row.isDeleted)continue;const peer=latest.items.find(row=>row.id===unit.id),parent=latest.errors.find(row=>row.id===unit.row.errorId);if(!peer||!parent||parent.isDeleted!==true||parent.category!==unit.row.category||peer.errorId!==parent.id||peer.category!==parent.category)continue;
      revivals.set('errors:'+parent.id,{collection:'errors',id:parent.id,tombstone:clone(parent)});unit.same=false;conflict(unit,'items:'+unit.id+':removed',(unit.row.name||unit.id)+' · '+(isVi()?'Mục lỗi cha đã bị xóa':'所屬錯誤代碼已刪除'));
    }
    function materialize(choice,check=true){
      const next=clone(latest),patches=[],guards=[],matrixCells=[],reviveRows=[],retainDeletedRows=[],photoTouched=new Set();
      if(choice==='mine')for(const keep of retained.values())retainDeletedRows.push(clone(keep));
      if(choice==='mine')for(const revive of revivals.values()){next[revive.collection].find(row=>row.id===revive.id).isDeleted=false;reviveRows.push(clone(revive));}
      for(const unit of units){if(unit.same||choice==='theirs'&&unit.conflict)continue;
        if(check&&unit.conflict&&conflicts.get(unit.conflict).unsupported)throw Error('FQC_STRUCTURE_RECHECK_REQUIRED');
        if(unit.cell){const row=next.items.find(r=>r.id===unit.id&&!r.isDeleted);if(!row){if(check)throw Error('FQC_STRUCTURE_RECHECK_REQUIRED');continue;}const codes=new Set(row.productCodes||[]);if(unit.cell.value)codes.add(unit.cell.productCode);else codes.delete(unit.cell.productCode);matrixCells.push({...unit.cell,base:(latest.items.find(r=>r.id===unit.id)?.productCodes||[]).includes(unit.cell.productCode)});row.productCodes=[...codes];continue;}
        if(unit.insert){if(next[unit.kind].some(r=>r.id===unit.id)){if(check)throw Error('FQC_STRUCTURE_RECHECK_REQUIRED');continue;}next[unit.kind].push(clone(unit.row));patches.push({op:'insert',path:[unit.kind],value:clone(unit.row)});continue;}
        const row=next[unit.kind].find(r=>r.id===unit.id&&(!r.isDeleted||unit.keepDeleted));if(!row){if(check)throw Error('FQC_STRUCTURE_RECHECK_REQUIRED');continue;}
        if(unit.photo){if(!unit.photo.noop){applyPhotoChange(row.mediaItems,unit.photo);photoTouched.add(unit.id);}continue;}
        for(const field of unit.fields)if(unit.row[field]!==undefined&&!saveEqual(row[field],unit.row[field])){const path=[unit.kind,{id:unit.id},field];guards.push({path,value:row[field]});patches.push({op:'set',path,value:clone(unit.row[field])});row[field]=clone(unit.row[field]);}
      }
      for(const id of photoTouched){const row=next.items.find(value=>value.id===id),before=latest.items.find(value=>value.id===id);if(!saveEqual(row.mediaItems,before.mediaItems)){const path=['items',{id},'mediaItems'];guards.push({path,value:clone(before.mediaItems)});patches.push({op:'set',path,value:clone(row.mediaItems)});}}
      for(const keep of retainDeletedRows){const path=[keep.collection,{id:keep.id},'isDeleted'];patches.push({op:'set',path,value:true});guards.push({path,value:true},{path:[keep.collection,{id:keep.id}],value:clone(keep.tombstone)});}
      if(check)for(const item of next.items.filter(r=>!r.isDeleted)){const parent=next.errors.find(r=>r.id===item.errorId&&!r.isDeleted);if(!parent||parent.category!==item.category)throw Error('FQC_STRUCTURE_RECHECK_REQUIRED');}
      return {snapshot:next,detail:{moduleAction:'save-local-v1',patches,guards,input:{matrixCells,...(reviveRows.length?{reviveRows}:{}),...(retainDeletedRows.length?{retainDeletedRows}:{})}}};
    }
    // A local parent removal must not silently remove a peer's new child. A
    // child referencing a removed parent cannot invent restoration of that row.
    const mine=materialize('mine',false).snapshot;
    for(const item of mine.items.filter(r=>!r.isDeleted)){
      const parent=mine.errors.find(r=>r.id===item.errorId&&!r.isDeleted);
      if(parent&&parent.category===item.category)continue;
      for(const unit of units)if(unit.kind==='errors'&&unit.id===item.errorId||unit.kind==='items'&&unit.id===item.id)conflict(unit,'dependency:'+item.errorId,(item.name||item.id)+' · '+(isVi()?'Liên kết mục lỗi đã đổi':'錯誤項目關聯已變更'),true);
    }
    return {conflicts:[...conflicts.values()],materialize};
  }
  function chooseSaveConflicts(conflicts,attempt,omittedMatrix=[]){
    return new Promise(resolve=>{
      const overlay=modal(`<h2 id="fqc-save-choice-title">${isVi()?'Chọn cách xử lý xung đột':'選擇衝突處理方式'}</h2><p>${isVi()?'Áp dụng một lựa chọn cho tất cả xung đột. Các thay đổi không xung đột vẫn được giữ.':'一次處理所有衝突，沒有衝突的雙方修改都會保留。'}</p>${omittedMatrix.length?`<p data-fqc-deleted-matrix-warning role="note">${isVi()?'Không áp dụng thay đổi ma trận sản phẩm cục bộ của mục đã xóa trong lần lưu này. “Dùng của tôi” giữ trạng thái xóa cuối và nội dung, không lưu các lựa chọn ma trận này:':'本次不套用已刪除項目的本機產品矩陣變更。「用我的」會保留最終刪除與內容，不會保存這些矩陣選取：'} ${h(omittedMatrix.join('、'))}</p>`:''}<ul>${conflicts.map(c=>`<li>${h(c.label)}${c.unsupported?' · '+h(isVi()?'Cần kiểm tra cấu trúc; không tự khôi phục':'結構需重新核對，不會自動復原'):''}</li>`).join('')}</ul><div class="fqc-modal-actions"><button type="button" class="button" data-fqc-save-choice="mine">${isVi()?'Dùng của tôi':'用我的'}</button><button type="button" class="button" data-fqc-save-choice="theirs">${isVi()?'Dùng của người khác':'用對方的'}</button><button type="button" class="button ghost" data-fqc-save-choice="cancel">${isVi()?'Hủy':'取消'}</button></div>`);
      overlay.querySelector('[role="dialog"]')?.setAttribute('aria-labelledby','fqc-save-choice-title');
      const opener=document.activeElement;let done=false;
      const finish=choice=>{if(done)return;done=true;document.removeEventListener('keydown',key,true);overlay.remove();if(!document.querySelector('.fqc-modal-overlay'))document.body.classList.remove('fqc-modal-open');if(attempt.close===close)attempt.close=null;if(opener?.isConnected)opener.focus();resolve(choice);};
      const close=()=>finish('cancel');attempt.close=close;
      const key=event=>{if(event.key==='Escape'){event.preventDefault();finish('cancel');}if(event.key==='Tab'){const buttons=[...overlay.querySelectorAll('[data-fqc-save-choice]')],index=buttons.indexOf(document.activeElement);if(event.shiftKey&&index<=0||!event.shiftKey&&index===buttons.length-1){event.preventDefault();buttons[event.shiftKey?buttons.length-1:0].focus();}}};
      document.addEventListener('keydown',key,true);overlay.querySelectorAll('[data-fqc-save-choice]').forEach(button=>{button.onclick=()=>finish(button.dataset.fqcSaveChoice);});overlay.querySelector('[data-fqc-save-choice="cancel"]').focus();
    });
  }
  function saveLocalLease(operation,client){
    const actor=identity(),model=control,version=selected(),generation=syncGeneration,base=syncBase,matrixRevision=matrixChoiceRevision,local=saveJSON(localSnapshot());
    return ()=>operation.owned()&&identity()===actor&&control===model&&selected()===version&&syncGeneration===generation&&syncBase===base&&matrixChoiceRevision===matrixRevision&&saveJSON(localSnapshot())===local&&sharedClient===client&&client.isRuntimeCurrent?.()!==false&&workspaceReady();
  }
  function retainLaterSaveInput(attempt,read){
    const current=localSnapshot(),latest=saveReadSnapshot(read),later=compareLocalSave(attempt.snapshot,current,attempt.snapshot).materialize('mine').detail;
    const merged=clone(latest),basis=clone(latest);
    for(const patch of later.patches){const [kind,entity,field]=patch.path;
      if(patch.op==='insert'){if(merged[kind].some(row=>row.id===patch.value.id))throw Error('FQC_LATER_INPUT_RECHECK_REQUIRED');merged[kind].push(clone(patch.value));continue;}
      const row=merged[kind].find(value=>value.id===entity.id&&!value.isDeleted),before=basis[kind].find(value=>value.id===entity.id),sent=attempt.chosen?.[kind].find(value=>value.id===entity.id);if(!row||!before||!sent)throw Error('FQC_LATER_INPUT_RECHECK_REQUIRED');
      if(field==='mediaItems'){
        const original=attempt.snapshot[kind].find(value=>value.id===entity.id)?.mediaItems,photos=photoChanges(original,patch.value,original);
        if(!photos||!photoChanges(sent.mediaItems,row.mediaItems,sent.mediaItems))throw Error('FQC_LATER_INPUT_RECHECK_REQUIRED');
        for(const change of photos){applyPhotoChange(row.mediaItems,change);applyPhotoChange(before.mediaItems,{...change,value:sent.mediaItems.find(photo=>photo.id===change.id)||null,originals:sent.mediaItems.map(photo=>photo.id)});}
      }else{row[field]=clone(patch.value);if(sent[field]===undefined)delete before[field];else before[field]=clone(sent[field]);}
    }
    for(const cell of later.input.matrixCells){const row=merged.items.find(value=>value.id===cell.itemId&&!value.isDeleted),before=basis.items.find(value=>value.id===cell.itemId),sent=attempt.chosen?.items.find(value=>value.id===cell.itemId);if(!row||!before||!sent)throw Error('FQC_LATER_INPUT_RECHECK_REQUIRED');const codes=new Set(row.productCodes),oldCodes=new Set(before.productCodes);if(cell.value)codes.add(cell.productCode);else codes.delete(cell.productCode);if(sent.productCodes.includes(cell.productCode))oldCodes.add(cell.productCode);else oldCodes.delete(cell.productCode);row.productCodes=[...codes];before.productCodes=[...oldCodes];}
    adopt(read);syncBase=basis;editable().snapshot=merged;matrixBatch=null;matrixChoiceRevision++;matrixRecoveryNote='';localSaveAttempt=null;
  }

  async function saveCompared(operation,client,onPrepared){
    const snapshot=localSnapshot(),base=clone(syncBase),versionId=selected()?.id,generation=syncGeneration;let lease=saveLocalLease(operation,client),rejection=localRejection;
    const attempt={operation,phase:'comparing',cancelled:false,close:null};
    const cancelled=new Promise(resolve=>{attempt.resolveCancel=resolve;});activeSaveComparison=attempt;
    const current=()=>!attempt.cancelled&&lease()&&localRejection===rejection;
    try{
    let evidence=await Promise.race([client.compareForSave({isCurrent:current}),cancelled]);
    if(attempt.cancelled)return false;attempt.dispatched=()=>client.comparisonDispatched?.(evidence);
    if(!current())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
    let flow,latest,chosen;
    // A choice belongs to exactly the remote content shown. Refresh after the
    // decision; if it changed, recompute the complete conflict set before POST.
    while(true){
      flow=evidence.result.control.workflow;latest=saveReadSnapshot(evidence.result);
      if((flow?.generation??null)!==(generation??null)||!evidence.result.control.versions.some(v=>v.id===versionId&&v.status==='draft'))throw Error('STALE_GENERATION');
      const omittedMatrix=snapshot.items.filter(row=>row.isDeleted&&(matrixBatch?.rows.get(row.id)?.changed.size||base.items.some(before=>before.id===row.id&&['productCodes','productRefs','products'].some(field=>!saveEqual(before[field],row[field]))))).map(row=>row.name||row.checkNo||row.id);
      const compared=compareLocalSave(base,snapshot,latest),choice=compared.conflicts.length?await chooseSaveConflicts(compared.conflicts,attempt,omittedMatrix):'mine';
      if(choice==='cancel')return false;
      if(!current())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
      if(compared.conflicts.length){
        const shown=evidence;evidence=await Promise.race([client.compareForSave({isCurrent:current}),cancelled]);
        if(attempt.cancelled)return false;if(!current())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
        if(!saveEqual(shown.result.control,evidence.result.control)||!saveEqual(shown.result.permissions,evidence.result.permissions))continue;
      }
      chosen=compared.materialize(choice);break;
    }
    if(!flow){
      attempt.phase='preparing';
      attempt.retireBegin=()=>client.retireComparedBegin?.(evidence);let begun;try{begun=await Promise.race([client.beginCompared(evidence,{isCurrent:current}),cancelled]);if(attempt.cancelled)return false;}finally{attempt.retireBegin=null;}
      if(!current())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
      if(begun.receipt?.generation!==begun.control?.workflow?.generation){beginGenerationConflict={receipt:clone(begun.receipt)};syncGeneration=begun.receipt?.generation;throw Error('STALE_GENERATION');}
      const originalBase=syncBase;adopt(begun);editable().snapshot=clone(snapshot);syncBase=originalBase;lease=saveLocalLease(operation,client);
      attempt.phase='comparing';evidence=await Promise.race([client.compareForSave({isCurrent:current}),cancelled]);if(attempt.cancelled)return false;
      if(evidence.result.control.workflow?.generation!==begun.receipt.generation||!saveEqual(saveReadSnapshot(evidence.result),latest))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
    }
    if(!current())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
    if(chosen.detail.input.retainDeletedRows&&evidence.result.permissions?.delete!==true)throw Error('FORBIDDEN');
    if(chosen.detail.input.reviveRows||chosen.detail.input.retainDeletedRows)chosen.detail.input.draftVersionId=evidence.result.control.versions.find(version=>version.status==='draft').id;
    if(rejection){if(!client.discardRejectedLocalSave(rejection.command))throw Error('CONFIRMED_REJECTION_REQUIRED');localRejection=null;rejection=null;}
    // Clearing a proven rejection is not a new comparison. The original local
    // base and intent stay in RAM until this exact Save is acknowledged.
    attempt.phase='preparing';
    const command=client.prepareComparedSave(evidence,chosen.detail,{isCurrent:current});
    onPrepared(command);localSaveAttempt={command,snapshot:clone(snapshot),chosen:clone(chosen.snapshot),generation:command.generation};
    const feedback={owned:operation.owned,action:'save'};pendingCommandFeedback=feedback;window.VersionDraftUI?.updateSync(hostElement,true,!!ui.lastError);
    let result;try{result=await client.sendPrepared(command);}finally{if(pendingCommandFeedback===feedback)pendingCommandFeedback=null;}
    if(!operation.owned())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
    if(result.control?.workflow?.generation!==command.generation)throw Error('STALE_GENERATION');
    retainLaterSaveInput(localSaveAttempt,result);localRejection=null;ui.lastError=null;ui.recoveryNotice=null;
    window.dispatchEvent(new CustomEvent('fqc-equipment-references-updated'));return result;
    }finally{attempt.close?.();if(activeSaveComparison===attempt)activeSaveComparison=null;}
  }
  async function sharedAction(action,detail={},onPrepared=null){assertCurrentDisplay();if(action==='submit')assertNoUnapplied();if(action==='save'&&document.querySelector('.fqc-modal-form'))throw Error(isVi()?'Hoàn tất biểu mẫu trước khi lưu.':'請先完成表單，再按存取。');if(ui.saving)throw Error('OPERATION_IN_PROGRESS');const operation={owned:currentReadOwner()};activeSharedAction=operation;ui.saving=true;let sentCommand=null;
    // A request must become visibly busy before its first await. Do not rebuild
    // the open item form just to acknowledge Save (its input is still unsaved).
    hostElement?.querySelectorAll('#fqc-save,#fqc-submit,[data-matrix-item]').forEach(button=>{button.disabled=true;});
    const saveButton=hostElement?.querySelector('#fqc-save');if(saveButton&&action==='save')saveButton.textContent=isVi()?'Đang lưu…':'儲存中…';
    try{
    const client=transport();if(beginGenerationConflict)throw Error('STALE_GENERATION');if(client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');if(action==='save'&&client.permission('edit')!==true)throw Error('FORBIDDEN');
    if(action==='save')return await saveCompared(operation,client,command=>{onPrepared?.(command);sentCommand=command;});
    const generation=syncGeneration,staged=action==='save'?{detail:localSaveDetail(),snapshot:localSnapshot(),base:clone(syncBase)}:null;
    if(!library().workflow||action==='begin'){const begun=await client.begin();if(!operation.owned())throw Error('FQC_OPERATION_CONTEXT_CHANGED');if(begun.recoveryKind==='begin-v1'&&begun.receipt.generation!==begun.control?.workflow?.generation){beginGenerationConflict={receipt:clone(begun.receipt)};syncGeneration=begun.receipt.generation;throw Error('STALE_GENERATION');}adopt(begun,action==='begin');if(staged){const draft=editable();if(!draft)throw Error('BEGIN_REQUIRED');draft.snapshot=staged.snapshot;syncBase=staged.base;}if(action==='begin')return true;}
    if(action==='apply'){if(client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');render();return true;}
    if(action==='save'){detail=staged.detail;}
    const feedback=['apply','save'].includes(action)?{owned:currentReadOwner(),action}:null;
    if(feedback){pendingCommandFeedback=feedback;window.VersionDraftUI?.updateSync(hostElement,true,!!ui.lastError);}
    let result;try{const command=client.prepare(action==='apply'?generation||library().workflow.generation:detail.generation||library().workflow.generation,action,detail);onPrepared?.(command);sentCommand=command;result=await client.sendPrepared(command);}finally{if(pendingCommandFeedback===feedback)pendingCommandFeedback=null;}if(!operation.owned())throw Error('FQC_OPERATION_CONTEXT_CHANGED');adopt(result);
    if(action==='save'){localRejection=null;matrixBatch=null;matrixChoiceRevision++;matrixRecoveryNote='';}
    ui.lastError=null;ui.recoveryNotice=null;
    if(client.isSupersededRecovery?.(result)===true){confirmFormRecovery(result);client.acknowledgeSupersededRecovery(result);ui.recoveryNotice='FQC_PREVIOUS_GENERATION_CONFIRMED';}
    window.dispatchEvent(new CustomEvent('fqc-equipment-references-updated'));return result;
  }catch(error){if(operation.owned()){ui.lastError=displayDraftError(error);if(sentCommand?.moduleAction==='save-local-v1'&&transport().isConfirmedRejection(error,sentCommand))localRejection={command:sentCommand,error};}throw error;}finally{if(activeSharedAction===operation){activeSharedAction=null;ui.saving=false;if(operation.owned())render();}}}
  const ui = { line: '', category: '', search: '', selectedErrorId: '', matrixOpen: true, problemsOpen: false, selectedVersionId: '', saving: false, lastError: null, recoveryNotice: null };

  function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } }
  function identity() { return window.ProcessSync?.identity || (typeof currentUser !== 'undefined' ? currentUser : null); }
  function actor() { const user = identity(); return { id: user?.id || 'unknown', name: user?.name || user?.id || '未記錄' }; }
  function canonicalRecords() { return read('canonicalQuality', { fqc: [] })?.fqc || []; }
  let equipmentCache = null, equipmentLoadError = null, equipmentSequence = 0;
  let equipmentCacheCurrent = () => false;
  // Reads are owned by this exact identity epoch and mount, not just an id
  // which can reappear after logout/login. Abort alone is not an adoption fence.
  function currentReadOwner(isCurrent = () => true, displayScoped = true) {
    const actorId = identity()?.id;
    const epoch = window.ProcessSync?.identityGeneration?.(), mount = mountSequence,delivery=window.ProcessSync?.captureDelivery?.(),displayEpoch=historyDisplayEpoch;
    if (!actorId) throw Error('LOGIN_REQUIRED');
    return () => (!displayScoped||historyAllowsMutation()&&displayEpoch===historyDisplayEpoch) && isCurrent() && (!delivery||window.ProcessSync.isCurrentDelivery(delivery)) && identity()?.id === actorId &&
      window.ProcessSync?.identityGeneration?.() === epoch && mountSequence === mount &&
      !window.ProcessSync?.requiresReload;
  }
  async function loadEquipmentCatalog({ force = false, isCurrent = () => true } = {}) {
    const owned = currentReadOwner(isCurrent),cacheOwner=currentReadOwner(()=>true,false);
    if (equipmentCache && !force && equipmentCacheCurrent() && owned()) return equipmentCache;
    const sequence = ++equipmentSequence;
    const assertCurrent = () => { if (!owned() || sequence !== equipmentSequence) throw Error('EQUIPMENT_READ_SUPERSEDED'); };
    try {
      const res = await fetch('/api/routine-equipment?catalog=effective', {
        cache: 'no-store', headers: window.ProcessSync?.platformHeaders?.() || {}, signal: AbortSignal.timeout(45000)
      });
      const json = await res.json().catch(() => ({}));
      assertCurrent();
      if (!res.ok) throw Error(json.error || `HTTP ${res.status}`);
      const activeVersionId = json.control?.activeVersionId;
      const emptyControl = json.control;
      let catalog;
      if (res.status === 200 && emptyControl?.schemaVersion === 1 && activeVersionId === null &&
          Array.isArray(emptyControl.versions) && emptyControl.versions.length === 0 &&
          Array.isArray(emptyControl.issues) && emptyControl.reservedMarks &&
          typeof emptyControl.reservedMarks === 'object' && !Array.isArray(emptyControl.reservedMarks)) {
        catalog = { activeVersionId: null, equipment: [], categories: [], subcategories: [], groups: [], issues: emptyControl.issues };
      } else {
        const active = Array.isArray(json.control?.versions) ? json.control.versions.filter(v => v?.id === activeVersionId && v.status === 'approved') : [];
        const ver = active.length === 1 ? active[0] : null;
        if (res.status !== 200 || json.control?.schemaVersion !== 1 || !ver || !Array.isArray(ver.equipment) || !Array.isArray(ver.groups))
          throw Error(isVi() ? 'Không tìm thấy phiên bản thiết bị đang có hiệu lực' : '找不到目前生效的檢具版本');
        catalog = {
          activeVersionId,
          equipment: ver.equipment,
          categories: ver.categories || [],
          subcategories: ver.subcategories || [],
          groups: ver.groups,
          issues: ver.issues || json.control?.issues || []
        };
        if (!['categories', 'subcategories', 'issues'].every(key => Array.isArray(catalog[key]))) throw Error('EQUIPMENT_CATALOG_INVALID');
      }
      const byId = new Map();
      for (const row of catalog.equipment) if (!byId.has(row.id)) byId.set(row.id, row);
      const commit = () => { assertCurrent(); catalog.byId = byId; equipmentCache = catalog; equipmentCacheCurrent = cacheOwner; equipmentLoadError = null; return catalog; };
      return commit();
    } catch (e) {
      // A previous request must not erase a newer verified result or its error.
      if (owned() && sequence === equipmentSequence) {
        equipmentCache = null; equipmentCacheCurrent = () => false;
        equipmentLoadError = e instanceof Error ? e : Error(String(e));
      }
      throw e;
    }
  }
  function getCachedEquipment(id) {
    return equipmentCacheCurrent() ? equipmentCache?.byId?.get(id) || null : null;
  }
  function eqPhotoUrl(item) {
    if (!item) return '';
    if (item.photoId) return `/api/routine-equipment/photo?id=${encodeURIComponent(item.photoId)}`;
    if (item.photoPath) return item.photoPath;
    if (item.photoSource?.webPath) return item.photoSource.webPath;
    return '';
  }
  function equipmentUnavailableReason(item) {
    const vi = isVi();
    if (item.enabled === false) return vi ? 'Thiết bị chưa kích hoạt' : '設備未啟用';
    // FQC's existing selectable rule is the active approved equipment version plus enabled state.
    // Verification/source/calibration fields remain visible in equipment details, but do not add a
    // new exclusion rule here: all imported Local equipment currently retains pending verification.
    return '';
  }
  let masterCatalogCache = null, masterCatalogActor = '', masterCatalogSequence = 0;
  let masterCatalogCurrent = () => false;
  async function loadMasterCatalog(isCurrent = () => true) {
    const owner = identity()?.id, sequence = ++masterCatalogSequence;
    masterCatalogCache = null; masterCatalogActor = ''; masterCatalogCurrent = () => false;
    const owned = currentReadOwner(isCurrent),cacheOwner=currentReadOwner(()=>true,false);
    const assertCurrent = () => {
      if (!owned()) throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
      if (sequence !== masterCatalogSequence) throw Error('MASTER_CATALOG_READ_SUPERSEDED');
    };
    const client = window.createSharedDraftClient({ endpoint: '/api/master/workflow?scope=AB&catalog=effective', legacyArchive: true, actorId: owner, headers: () => window.ProcessSync?.platformHeaders?.() || { 'Content-Type': 'application/json' } });
    const result = await client.read();
    if (!isCurrent()) return null;
    assertCurrent();
    const current = result.control, active = Array.isArray(current?.versions) ? current.versions.filter(version => version && version.id === current.activeVersionId && version.status === 'approved') : [];
    const snapshot = active.length === 1 ? active[0].snapshot : null;
    if (result.permissions?.view !== true || typeof current?.activeVersionId !== 'string' || !current.activeVersionId || !snapshot ||
        !Array.isArray(snapshot.products) || !Array.isArray(snapshot.lines) || !Array.isArray(snapshot.categoryGroups))
      throw Error(isVi() ? 'Không thể đọc danh mục AB đang có hiệu lực' : '無法讀取目前生效的 AB 主檔');
    const value = clone(snapshot);
    const commit = () => { assertCurrent(); masterCatalogCache = value; masterCatalogActor = owner; masterCatalogCurrent = cacheOwner; return value; };
    return commit();
  }
  function catalog() {
    const active = masterCatalogActor === identity()?.id && masterCatalogCache && masterCatalogCurrent() ? { AB: masterCatalogCache } : {};
    const comparisonReady = Array.isArray(active.AB?.products);
    const baseProducts = comparisonReady ? active.AB.products : [];
    const productMap = new Map(baseProducts.map(item => [item.code, {
      code: item.code,
      name: item.name || '',
      specification: item.specification || '',
      category: item.category || '',
      line: item.line || (window.routing?.productRoutes?.[item.code]?.line || ''),
      kind: 'product'
    }]));

    const categoryGroups = active.AB?.categoryGroups || [];
    const catMap = new Map();
    categoryGroups.forEach(g => {
      if (g.name) catMap.set(g.name, { name: g.name, line: g.line || '' });
    });
    baseProducts.forEach(p => {
      if (p.category && !catMap.has(p.category)) {
        catMap.set(p.category, { name: p.category, line: p.line || '' });
      }
    });
    const categories = [...catMap.values()].sort((a, b) => a.name.localeCompare(b.name));
    return { products: [...productMap.values()], categories, productMap, comparisonReady };
  }
  // Rebuild once per synchronous form submission; never cache across owners.
  function productReferences(codes) {
    if(!codes.length)return [];
    const products=catalog().productMap;
    return codes.map(code=>{const product=Number.isNaN(code)?undefined:products.get(code);return{code,kind:product?.kind||'unresolved',name:product?.name||'',specification:product?.specification||''};});
  }
  function snapshotFromCanonical() {
    const records = canonicalRecords().filter(record => !record.deletedAt);
    return {
      errors: records.filter(record => record.type === 'error-code').map(record => clone(record.data || record)),
      items: records.filter(record => record.type === 'check-item').map(record => clone(record.data || record)),
    };
  }
  function blankControl() {
    const libraries = Object.fromEntries(dbKeys.map(key => [key, { activeVersionId: null, versions: [] }]));
    const base = snapshotFromCanonical(), timestamp = now();
    if (base.items.length || base.errors.length) {
      const version = { id: 'fqc-v1-approved', number: 'V1', status: 'approved', snapshot: base, source: { sha256: window.FQCExcel?.SOURCE_SHA256 || '', fileName: 'FQC標準 FQC-C TRIL 1.xlsx' }, createdAt: timestamp, updatedAt: timestamp, creatorId: 'canonical-import', creatorName: 'Canonical FQC 匯入', revision: 1, history: [{ action: 'imported', label: '由核對後的 Excel 標準資料建立', actor: 'Canonical FQC 匯入', at: timestamp }] };
      libraries.fqc.versions.push(version); libraries.fqc.activeVersionId = version.id;
    }
    return { schemaVersion: 1, libraries };
  }
  function ensureControl() {
    if (control) return control;
    control = read(STORAGE, null);
    if (!control) control = blankControl();
    control.libraries ||= {};
    dbKeys.forEach(key => { control.libraries[key] ||= { activeVersionId: null, versions: [] }; });
    return control;
  }
  function library() { return ensureControl().libraries.fqc; }
  function versions() { return [...library().versions].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')); }
  function selected() {
    const list = versions();
    return list.find(version => version.id === ui.selectedVersionId) || list.find(version => version.status === 'draft') || list.find(version => version.status === 'pending') || list.find(version => version.id === library().activeVersionId) || list[0] || null;
  }
  function editable() { if(!historyAllowsMutation())return null;const version = selected(); return version?.status === 'draft' ? version : null; }
  function approved() { return library().versions.find(version => version.id === library().activeVersionId) || null; }
  function statusLabel(status) { return (isVi() ? { draft:'Bản nháp', pending:'Đang chờ quản lý duyệt', approved:'Đã duyệt', superseded:'Lịch sử đã duyệt' } : { draft:'草稿', pending:'主管審核中', approved:'已核准', superseded:'歷史核准' })[status] || status; }
  function displayScalar(...values) {
    for(const value of values){if(typeof value==='string'&&value.trim())return value;if(typeof value==='number'&&Number.isFinite(value))return String(value);}
    return '';
  }
  function reviewActor(version) { return displayScalar(version?.reviewedBy,version?.reviewerName,version?.reviewerId); }
  function historyDisplay(event) {
    const labels=isVi()?{submit:'Gửi duyệt',approved:'Đã duyệt',returned:'Đã trả lại',withdrawn:'Đã rút'}:{submit:'送出審核',approved:'已核准',returned:'已發回',withdrawn:'已撤回'};
    return {label:displayScalar(event?.label,labels[event?.action],event?.action),actor:displayScalar(event?.actorName,event?.actor),note:typeof event?.comment==='string'?event.comment:displayScalar(event?.note)};
  }
  function lastEdit(version) { return [...(version?.history||[])].reverse().find(event=>!['submit','submitted','approved','returned','revision-requested','withdrawn'].includes(event.action)); }
  function record(version, action, label, note = '') { const who = actor(); version.history ||= []; version.history.push({ action, label, note, actor: who.name, actorId: who.id, at: now() }); version.updatedAt = now(); version.updatedBy = who.id; version.revision = (version.revision || 0) + 1; }
  async function persist(message = '草稿已儲存') {
    if(library().workflow||selected()?.status==='draft')return sharedAction('apply');
    if (window.ProcessSync?.loadError) throw Error('後端資料載入失敗，已停止寫入以保護既有草稿');
    ui.saving = true; render();
    localStorage.setItem(STORAGE, JSON.stringify(control));
    try {
      const ok = await window.ProcessSync?.flush?.();
      ui.saving = false;
      if (ok !== true) {
        const err = window.ProcessSync?.status === 'conflict' ? '資料已由其他分頁更新；舊草稿未覆蓋新資料' : '伺服器尚未完成儲存，輸入仍保留在目前頁面';
        ui.lastError = err;
        render();
        throw Error(err);
      }
      ui.lastError = null;
      window.dispatchEvent(new CustomEvent('fqc-equipment-references-updated', {
        detail: { versionId: selected()?.id || '', revision: window.ProcessSync?.revision || null }
      }));
      render();
      toast(message);
      return true;
    } catch (error) {
      ui.saving = false;
      ui.lastError = error.message || '儲存失敗';
      render();
      throw error;
    }
  }
  const canEditDraft=()=>historyAllowsMutation()&&!!identity()&&(window.sharedDraftPermissionAllowed?.(sharedClient,'edit')??(typeof window.hasPermission==='function'?window.hasPermission('view:data'):identity()?.role==='admin'));
  const canDraftAction=op=>!!identity()&&sharedClient?.permission(op==='save'?'edit':op)===true&&(library()?.workflow||canEditDraft());
  const canWithdrawDraft=()=>!!identity()&&(window.sharedDraftPermissionAllowed?.(sharedClient,'withdraw')??(typeof window.hasPermission==='function'?window.hasPermission('view:data')||window.hasPermission('approval.withdraw'):identity()?.role==='admin'));
  async function beginDraft() {
    if (!canEditDraft()) return toast('沒有編輯 FQC 草稿權限');
    try{return await sharedAction('begin');}catch(error){toast(displayDraftError(error));return;}
  }
  async function submitDraft() {
    const version = editable(); if (!version) return;
    try{assertNoUnapplied();const owned=currentReadOwner();if(!library().workflow)await sharedAction('begin');if(!owned())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
      const flow=library().workflow,generation=flow.generation,captured=window.captureSharedDraftSubmission(flow);
      const reason=await window.VersionDraftUI.confirmSubmit(window.VersionDraftUI.reasonFor(version,flow), 'FQC',{savedVersion:{id:captured.savedId,revision:captured.expectedRevision,at:flow.saved.at,actor:flow.saved.actor?.name}});if(!reason)return;
      if(!owned()||library().workflow?.generation!==generation)throw Error('FQC_OPERATION_CONTEXT_CHANGED');if(library().workflow.revision!==captured.expectedRevision||library().workflow.saved?.id!==captured.savedId)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');assertNoUnapplied();
      await sharedAction('submit',{...captured,generation,reason});
    }catch(error){toast(displayDraftError(error));}
  }
  async function withdrawDraft() {
    const version = selected();
    if (!version || version.status !== 'pending') return;
    if(library().workflow){try{const answer=await window.VersionDraftUI.confirmReview({action:'withdraw',scope:'FQC · '+version.id});if(answer)await sharedAction('withdraw',{caseId:version.id,...answer});}catch(error){toast(displayDraftError(error));}return;}
    const user = identity();
    if (!user || (user.role !== 'admin' && user.id !== version.submittedBy && user.id !== version.creatorId)) {
      return toast(isVi() ? 'Không có quyền rút hồ sơ' : '沒有解除送審權限');
    }
    if (!confirm(isVi() ? `Xác nhận rút hồ sơ FQC ${version.number} và khôi phục bản nháp để tiếp tục sửa?` : `確定解除送審 FQC ${version.number} 並恢復原草稿編輯？`)) return;
    version.status = 'draft';
    version.submittedAt = '';
    record(version, 'withdrawn', '解除送審，恢復草稿', '');
    try {
      await persist(isVi() ? 'FQC đã rút hồ sơ, tiếp tục sửa' : 'FQC 已解除送審，恢復草稿可編輯');
    } catch (err) {
      toast(displayDraftError(err));
    }
  }
  function effectiveProducts(category) { return catalog().products.filter(product => product.category === category); }
  function filteredCategories(_version) {
    const cats = catalog().categories;
    return cats.filter(item => !ui.line || item.line === ui.line).sort((a, b) => a.name.localeCompare(b.name));
  }
  function categoryName(version) {
    const options = filteredCategories(version);
    if (!options.some(item => item.name === ui.category)) {
      ui.category = options.find(item => (version?.snapshot.errors || []).some(error => !error.isDeleted && error.category === item.name))?.name || options[0]?.name || '';
    }
    return ui.category;
  }
  function errorRows(version, category) { return (version?.snapshot.errors || []).filter(error => !error.isDeleted && error.category === category); }
  function itemRows(version, category, errorId = '') { return (version?.snapshot.items || []).filter(item => !item.isDeleted && item.category === category && (!errorId || item.errorId === errorId)); }
  function uncovered(version, category) {
    const enabled = itemRows(version, category).filter(item => item.isEnabled);
    return effectiveProducts(category).filter(product => !enabled.some(item => (item.productCodes || []).includes(product.code)));
  }
  function formatDate(value) { return window.VersionDraftUI?.date(value) || '—'; }
  function getItemRule(item) {
    if (item.rule) {
      return item.rule;
    }
    const periods = [];
    if (item.isMonthly) periods.push('monthly');
    if (item.isQuarterly) periods.push('quarterly');
    if (item.isYearly) periods.push('yearly');
    if (item.isCustomPeriod && (item.customPeriodText || '').trim()) periods.push('custom');

    if (periods.length === 0) {
      return { cadence: 'none' };
    }
    if (periods.length === 1) {
      const p = periods[0];
      return {
        cadence: 'time',
        timeFrequency: p,
        customTimeText: p === 'custom' ? (item.customPeriodText || '') : ''
      };
    }
    return {
      cadence: 'pending_confirmation',
      legacyPeriods: periods,
      customPeriodText: item.customPeriodText || ''
    };
  }

  function ruleSummaryHTML(item) {
    const rule = getItemRule(item);
    const vi = isVi();
    if (rule.cadence === 'pending_confirmation') {
      return `<span class="fqc-rule-badge pending" title="${vi ? 'Nhiều chu kỳ cũ, cần chọn một quy tắc đơn' : '包含多個舊週期，請確認並選定單一檢查規則'}">⚠️ ${vi ? 'Chờ xác nhận quy tắc' : '待確認單一檢查規則'}</span>`;
    }
    if (rule.cadence === 'none' || !rule.cadence) {
      return `<span class="fqc-rule-badge none">${vi ? 'Chưa thiết lập' : '未設定'}</span>`;
    }
    if (rule.cadence === 'batch') {
      let desc = '';
      if (rule.batchKind === 'aql') desc = `AQL ${rule.aqlValue || ''}`;
      else if (rule.batchKind === 'fixed_count') desc = vi ? `Cố định ${rule.fixedCount} cái` : `固定件數 ${rule.fixedCount} 件`;
      else if (rule.batchKind === 'batch_quantity') desc = vi ? `Số lượng lô ${rule.batchQuantity}` : `批次數量 ${rule.batchQuantity}`;
      else if (rule.batchKind === 'custom') desc = `${vi ? 'Tùy chỉnh' : '自訂'} (${rule.customBatchText || ''}：${rule.customBatchValue || ''})`;
      else desc = vi ? 'Theo lô' : '按批次';
      return `<span class="fqc-rule-badge batch" title="${h(desc)}">${vi ? 'Theo lô' : '按批次'} · ${h(desc)}</span>`;
    }
    if (rule.cadence === 'time') {
      const freqLabels = {
        weekly: vi ? 'Hàng tuần' : '每週',
        monthly: vi ? 'Hàng tháng' : '每月',
        quarterly: vi ? 'Hàng quý' : '每季',
        half_yearly: vi ? 'Nửa năm' : '每半年',
        yearly: vi ? 'Hàng năm' : '每年',
        custom: (vi ? 'Tùy chỉnh: ' : '自訂: ') + (rule.customTimeText || '')
      };
      const desc = freqLabels[rule.timeFrequency] || (vi ? 'Theo thời gian' : '按時間');
      return `<span class="fqc-rule-badge time" title="${h(desc)}">${vi ? 'Theo thời gian' : '按時間'} · ${h(desc)}</span>`;
    }
    return `<span class="fqc-rule-badge none">${vi ? 'Chưa thiết lập' : '未設定'}</span>`;
  }

  function getVersionProblems(version) {
    const list = [];
    if (ui.lastError) {
      list.push({
        id: 'runtime-error',
        type: 'error',
        target: isVi() ? 'Lỗi hệ thống / lưu trữ' : '系統／儲存錯誤',
        message: ui.lastError,
        action: 'retry',
        actionText: isVi() ? 'Thử lại' : '重試'
      });
    }
    const cat = catalog();
    const abProductMap = cat.productMap;
    const vi = isVi();
    const items = version?.snapshot?.items || [];
    if (!cat.comparisonReady) {
      list.push({
        id: 'ab-catalog-unavailable',
        type: 'warning',
        target: vi ? 'Danh mục sản phẩm AB' : 'AB 產品主檔',
        message: vi ? 'Không tải được phiên bản AB đang có hiệu lực; đã tạm dừng đối chiếu liên kết sản phẩm.' : '目前生效的 AB 產品主檔尚未載入，產品關聯比對已暫停。',
        advice: vi ? 'Tải lại trang sau khi danh mục AB hoạt động bình thường. Hệ thống sẽ không tự xóa liên kết.' : '請在 AB 主檔恢復後重新整理；系統不會自動移除任何產品關聯。'
      });
    }
    items.forEach(item => {
      if (item.isDeleted) return;
      const rule = getItemRule(item);
      if (rule.cadence === 'pending_confirmation') {
        const periodNames = (rule.legacyPeriods || []).map(p => ({
          monthly: vi ? 'Tháng' : '月',
          quarterly: vi ? 'Quý' : '季',
          yearly: vi ? 'Năm' : '年',
          custom: vi ? 'Tùy chỉnh' : '自訂'
        })[p] || p).join('、');
        list.push({
          id: `pending-rule-${item.id}`,
          type: 'pending',
          itemId: item.id,
          category: item.category,
          errorId: item.errorId,
          checkNo: item.checkNo,
          name: item.name,
          target: `${item.category} / ${item.checkNo} · ${item.name}`,
          message: vi ? `Thiết lập nhiều chu kỳ cũ (${periodNames}), cần chọn một quy tắc đơn.` : `歷史資料包含多個週期（${periodNames}），請確認並選定單一有效檢查規則。`,
          advice: vi ? 'Nhấn "Đến sửa" để chọn một nhóm quy tắc Theo lô hoặc Theo thời gian rồi lưu lại.' : '請點擊「前往修正」，選擇「按批次」或「按時間」之單一檢查規則後儲存草稿。',
          action: 'fix',
          actionText: vi ? 'Đến sửa' : '前往修正'
        });
      }

      // Check product code associations against approved AB master data
      if (cat.comparisonReady) (item.productCodes || []).forEach(code => {
        const abProd = abProductMap.get(code);
        if (!abProd) {
          list.push({
            id: `prod-not-in-ab-${item.id}-${code}`,
            type: 'warning',
            itemId: item.id,
            category: item.category,
            errorId: item.errorId,
            checkNo: item.checkNo,
            target: `${item.category} / ${item.checkNo} · 產品 ${code}`,
            message: vi ? `Mã SP ${code} không tồn tại trong danh mục AB đã duyệt (có thể là bán thành phẩm hoặc mã cũ).` : `產品編號【${code}】未存在於目前已核准之 AB 產品主檔中（可能為半成品或歷史編號）。`,
            advice: vi ? 'Nhấn "Đến sửa" để xem lại và điều chỉnh danh sách sản phẩm áp dụng.' : '請點擊「前往修正」，檢視此項目並視需要從包含產品中移除。',
            action: 'fix',
            actionText: vi ? 'Đến sửa' : '前往修正'
          });
        } else if (abProd.category && abProd.category !== item.category) {
          list.push({
            id: `prod-cat-mismatch-${item.id}-${code}`,
            type: 'warning',
            itemId: item.id,
            category: item.category,
            errorId: item.errorId,
            checkNo: item.checkNo,
            target: `${item.category} / ${item.checkNo} · 產品 ${code}`,
            message: vi ? `Sản phẩm ${code} trong nguồn AB thuộc nhóm 【${abProd.category}】, không khớp với tiêu chuẩn nhóm 【${item.category}】.` : `產品【${code}】在 AB 主檔中屬於類別【${abProd.category}】，與此標準類別【${item.category}】不符。`,
            advice: vi ? 'Nhấn "Đến sửa" để điều chỉnh liên kết sản phẩm này.' : '請點擊「前往修正」調整產品關聯。',
            action: 'fix',
            actionText: vi ? 'Đến sửa' : '前往修正'
          });
        }
      });

      // Check equipment association
      if (item.equipmentId && equipmentCache && equipmentCacheCurrent()) {
        const eq = getCachedEquipment(item.equipmentId);
        if (!eq) {
          list.push({
            id: `eq-missing-${item.id}`,
            type: 'warning',
            itemId: item.id,
            category: item.category,
            errorId: item.errorId,
            checkNo: item.checkNo,
            target: `${item.category} / ${item.checkNo}`,
            message: vi ? `Thiết bị liên kết (ID: ${item.equipmentId}) không tồn tại trong danh mục thiết bị.` : `關聯之檢具 (ID: ${item.equipmentId}) 不存在於設備清單中。`,
            advice: vi ? 'Nhấn "Đến sửa" để chọn lại thiết bị kiểm tra hoặc chuyển sang kiểm tra bằng mắt.' : '請點擊「前往修正」重新選擇有效檢具或切換為目視檢查。',
            action: 'fix',
            actionText: vi ? 'Đến sửa' : '前往修正'
          });
        } else if (eq.enabled === false) {
          list.push({
            id: `eq-disabled-${item.id}`,
            type: 'warning',
            itemId: item.id,
            category: item.category,
            errorId: item.errorId,
            checkNo: item.checkNo,
            target: `${item.category} / ${item.checkNo} · ${eq.assetCode}/${eq.pieceMark}`,
            message: vi ? `Thiết bị 【${eq.assetCode}/${eq.pieceMark}】 đã ngưng kích hoạt.` : `關聯檢具【${eq.assetCode}／${eq.pieceMark}】已被設為未啟用。`,
            advice: vi ? 'Nhấn "Đến sửa" để thay thế bằng thiết bị còn hiệu lực.' : '請點擊「前往修正」替換為有效檢具。',
            action: 'fix',
            actionText: vi ? 'Đến sửa' : '前往修正'
          });
        }
      }
    });
    return list;
  }

  function problemsCardHTML(version, kind = 'missing', allProblems = getVersionProblems(version)) {
    const problems = allProblems.filter(problem => (problem.type === 'error') === (kind === 'error'));
    const vi = isVi();
    const isOpen = ui.problemsOpen;
    if (!problems.length) return '';
    return `
      <details class="master-history fqc-problems-card has-issues" data-fqc-issue-kind="${kind}" ${isOpen ? 'open' : ''} id="${kind === 'error' ? 'fqc-errors-details' : 'fqc-problems-details'}">
        <summary>⚠️ <b>${kind === 'error' ? (vi ? 'Lỗi' : '報錯') : (vi ? 'Cần bổ sung / xác nhận' : '待補／待確認')} · ${problems.length} ${vi ? 'mục cần xử lý' : '項待處理'}</b></summary>
        <div class="fqc-problems-banner">
          <p>${vi ? 'Các mục dưới đây cần xác nhận hoặc xử lý theo hướng dẫn:' : '以下項目需要確認或依說明修正，完成後請儲存草稿：'}</p>
        </div>
        <div class="fqc-problems-list">
          ${problems.map(p => `
            <div class="fqc-problem-item">
              <div class="fqc-problem-item-info">
                <b>${h(p.target)}</b>
                <p>${h(p.id === 'runtime-error' ? displayDraftError(p.message) : p.message)}</p>
                ${p.advice ? `<small style="color:#03543f">💡 ${h(p.advice)}</small>` : ''}
              </div>
              ${p.action === 'fix' ? `
                <button type="button" class="fqc-action-fix" data-fix-item="${h(p.itemId)}" data-fix-cat="${h(p.category)}" data-fix-err="${h(p.errorId)}">
                  ${h(p.actionText)}
                </button>
              ` : p.action === 'retry' ? `
                <button type="button" class="fqc-action-fix" id="fqc-retry-save">
                  ${h(p.actionText)}
                </button>
              ` : ''}
            </div>
          `).join('')}
        </div>
      </details>
    `;
  }

  function displayName(item) {
    return item?.name || item?.nameVi || item?.nameZh || '';
  }
  function toolCellHTML(item, snapshotOnly = false) {
    const vi = isVi();
    if (item.equipmentId) {
      const eq = snapshotOnly ? item.equipmentSnapshot : getCachedEquipment(item.equipmentId) || item.equipmentSnapshot;
      const photoSrc = eqPhotoUrl(eq);
      const code = eq ? `${eq.assetCode}／${eq.pieceMark}` : (item.tool || '檢具');
      const name = eq ? (displayName(eq) || eq.name || '') : '';
      return `<div class="fqc-tool-cell">
        ${photoSrc ? `<img decoding="async" loading="lazy" src="${h(photoSrc)}" alt="" class="fqc-tool-thumb">` : '<span class="fqc-tool-thumb placeholder">◇</span>'}
        <div class="fqc-tool-meta">
          <a href="javascript:void(0)" class="fqc-eq-link" data-view-eq-id="${h(item.equipmentId)}" title="${vi ? 'Xem chi tiết thiết bị' : '查看檢具詳細資訊'}"><b>${h(code)}</b></a>
          ${name ? `<small class="fqc-tool-name" data-i18n-skip="true">${h(name)}</small>` : ''}
        </div>
      </div>`;
    }
    if (item.tool && !/^(Mắt|目視檢查|Kiểm tra bằng mắt)/i.test(item.tool)) {
      return `<span class="fqc-tool-text" data-i18n-skip="true">${h(item.tool)}</span>`;
    }
    return `<span class="fqc-tool-visual">👁 ${vi ? 'Kiểm tra bằng mắt' : '目視檢查'}</span>`;
  }
  function html() { return '<section class="fqc-page" id="fqc-page" data-i18n-skip="true"><div class="fqc-loading">'+(isVi()?'Đang tải dữ liệu FQC…':'正在載入 FQC 標準資料…')+'</div></section>'; }
  const approvedFields={errors:['不良項目','Hạng mục lỗi'],items:['檢查項目','Hạng mục kiểm tra'],id:['識別碼','Mã'],code:['編號','Mã'],checkNo:['檢查編號','Mã kiểm tra'],name:['名稱','Tên'],nameVi:['越文名稱','Tên tiếng Việt'],nameZh:['中文名稱','Tên tiếng Hoa'],category:['類別','Loại'],line:['線別','Chuyền'],errorId:['不良項目','Hạng mục lỗi'],description:['檢查方法','Phương pháp kiểm tra'],note:['備註','Ghi chú'],reason:['原因','Lý do'],productCodes:['適用產品','Sản phẩm áp dụng'],rule:['檢查規則','Quy tắc kiểm tra'],tool:['檢具','Dụng cụ'],equipmentId:['設備識別碼','Mã thiết bị'],equipmentSnapshot:['此版本設備','Thiết bị trong phiên bản'],mediaItems:['照片','Ảnh'],photos:['照片','Ảnh'],isDeleted:['已刪除','Đã xóa'],isMonthly:['每月','Hàng tháng'],isQuarterly:['每季','Hàng quý'],isYearly:['每年','Hàng năm'],isCustomPeriod:['自訂週期','Chu kỳ riêng'],customPeriodText:['週期說明','Mô tả chu kỳ'],inspectionMode:['檢查模式','Chế độ kiểm tra'],inspectionSpec:['檢查規格','Quy cách kiểm tra'],inspectionSpecVi:['越文檢查規格','Quy cách tiếng Việt'],inspectionSpecZh:['中文檢查規格','Quy cách tiếng Hoa'],unit:['單位','Đơn vị'],specification:['規格','Quy cách'],assetNumber:['資產編號','Mã tài sản'],photoId:['照片識別碼','Mã ảnh']};
  function mountApprovedHistory(shell,log,empty){
    const client=transport(),page=hostElement,mount=mountSequence;approvedHistoryView?.retire();
    approvedHistoryView=window.VersionDraftUI.createApprovedHistory({root:hostElement.querySelector('#fqc-page'),shell,client,empty,selectId:'fqc-approved-version',cacheKey:library().activeVersionId||null,
      emptyHistoryLabel:()=>isVi()?'Chưa có hồ sơ phê duyệt; nguồn lịch hiện hành: '+(approved()?'V'+approved().number:'—'):'尚無審核紀錄；現行排程來源：'+(approved()?'V'+approved().number:'—'),
      isCurrent:()=>page===hostElement&&mount===mountSequence&&sharedClient===client&&fqcTabIsActive(),
      canChoose:()=>!ui.saving&&!activeSharedAction&&!activeSaveComparison&&!document.querySelector('.fqc-modal-overlay'),
      onBoundary(){historyDisplayEpoch++;},
      onDenied(){cancelSaveComparison();for(const overlay of document.querySelectorAll('.fqc-modal-overlay'))closeModal(overlay);},
      renderCurrent(){approvedHistoryView=null;workspaceReady=currentReadOwner(fqcTabIsActive,false);sharedStateCurrent=currentReadOwner(()=>true,false);render();},
      validateSnapshot:snapshot=>snapshot&&['errors','items'].every(key=>Array.isArray(snapshot[key])&&snapshot[key].every(row=>row&&typeof row==='object'&&!Array.isArray(row)))&&snapshot.items.every(row=>Array.isArray(row.productCodes)&&(!row.mediaItems||Array.isArray(row.mediaItems))),
      renderSnapshot:(target,snapshot,current)=>window.VersionDraftUI.renderApprovedCollections(target,snapshot,{collections:['errors','items'],fields:approvedFields,mediaURL:photo=>client.mediaURL(photo)},current)
    });
  }
  function render() {
    if(approvedHistoryView?.blocked){approvedHistoryView.relabel();return;}approvedHistoryView?.retire();approvedHistoryView=null;
    if (!workspaceReady()) return;
    const focused=hostElement?.contains(document.activeElement)?document.activeElement:null,focusId=focused?.id,selectionStart=focused?.selectionStart,selectionEnd=focused?.selectionEnd;
    if (!fqcTabIsActive()) return;
    const matrixScroll = hostElement.querySelector('.fqc-matrix-scroll');
    const scroll = { x:matrixScroll?.scrollLeft || 0, y:matrixScroll?.scrollTop || 0, page:window.scrollY };
    ensureControl(); restoreMatrixChoices(); const version = selected();
    if (!version) { hostElement.innerHTML = emptyHTML(); bindEvents(); if(sharedClient?.hasUnknownBegin?.()){const button=document.createElement('button');button.id='fqc-check-result';button.textContent=isVi()?'Kiểm tra kết quả':'查詢前次結果';button.onclick=guardWorking(button,()=>checkPreviousResult());hostElement.prepend(button);} return; }
    const category = categoryName(version), errors = errorRows(version, category);
    if (!errors.some(error => error.id === ui.selectedErrorId)) ui.selectedErrorId = errors[0]?.id || '';
    const selectedError = errors.find(error => error.id === ui.selectedErrorId), items = itemRows(version, category, ui.selectedErrorId);
    const products = effectiveProducts(category), uncoveredProducts = uncovered(version, category), canEdit = version.status === 'draft' && canEditDraft() && (window.sharedDraftPermissionAllowed?.(sharedClient,'edit')??true);
    const versionProblems=getVersionProblems(version);
    hostElement.innerHTML = `<section class="fqc-page" id="fqc-page">
      <section class="master-version-bar fqc-version-bar">
        <div>
          <small>FQC MASTER CONTROL</small>
          <h2>FQC - ${h(version.number)} <span class="master-status fqc-status ${h(version.status)}">${h(statusLabel(version.status))}</span></h2>
          <p>${isVi()?'Người sửa cuối':'最後編輯'}：${h(displayScalar(historyDisplay(lastEdit(version)).actor,version.creatorName)||'—')} · ${formatDate(lastEdit(version)?.at || version.createdAt)}<br>${isVi()?'Đang có hiệu lực':'目前生效'}：${h(approved()?.number || (isVi()?'Chưa có':'尚無'))}${version.submittedBy?`<br>${isVi()?'Người gửi':'送審者'}：${h(version.submittedBy)} · ${formatDate(version.submittedAt)}`:''}${reviewActor(version)?`<br>${isVi()?'Người duyệt':'確認／發回者'}：${h(reviewActor(version))} · ${formatDate(version.reviewedAt)}`:''}</p>
        </div>
        <div class="master-version-actions fqc-version-actions">
          <div class="fqc-version-select-wrap">
            <label>選擇版本／草稿</label>
            <select id="fqc-version">${versions().map(item => `<option value="${h(item.id)}" ${item.id === version.id ? 'selected' : ''}>${h(item.number)} · ${h(statusLabel(item.status))}${item.id===library().activeVersionId&&item.status==='approved'?' · '+(isVi()?'Nguồn lịch hiện hành':'現行排程來源'):''} · ${h(displayScalar(historyDisplay(lastEdit(item)).actor,item.creatorName))} · ${formatDate(lastEdit(item)?.at || item.createdAt)}</option>`).join('')}</select>
          </div>
          ${(version.status === 'approved'||version.status === 'draft'&&!library().workflow) && canEditDraft() ? '<button class="button signal" id="fqc-begin">開始修改／刪除資料</button>' : ''}
          ${version.status === 'draft' && canDraftAction('save') ? `<button class="button ghost" id="fqc-save" ${ui.saving ? 'disabled' : ''}>${ui.saving ? '儲存中…' : '存取'}</button>` : ''}${version.status === 'draft' && canDraftAction('submit') ? `<button class="button signal" id="fqc-submit">送出主管審核</button>` : ''}
          ${version.status === 'pending' && canWithdrawDraft() ? '<button class="button ghost" id="fqc-withdraw">解除送審</button>' : ''}
        </div>
      </section>
      <p class="fqc-source-version-note" role="note">${isVi()?'Nguồn lịch hiện hành':'現行排程來源'}：${h(approved()?'V'+approved().number:'—')}。${isVi()?'Danh sách lịch sử chỉ chứa phiên bản có hồ sơ phê duyệt.':'歷史選單列有審核紀錄的版本。'}${version.id!==approved()?.id?(isVi()?'Nội dung này chưa phải nguồn lịch hiện hành.':'目前內容不是現行排程來源。'):''}</p>
      ${problemsCardHTML(version, 'error', versionProblems)}${problemsCardHTML(version, 'missing', versionProblems)}
      <details class="master-history fqc-activity"><summary>${isVi()?'Lịch sử thao tác':'歷史操作'} · ${(version.history||[]).length}</summary>${(version.history||[]).slice().reverse().map(event=>{const entry=historyDisplay(event);return `<p>${h(entry.label)} · ${h(entry.actor)} · ${formatDate(event.at)} ${entry.note?h(entry.note):''}</p>`;}).join('') || `<p>${isVi()?'Chưa có thao tác':'尚無操作紀錄'}</p>`}</details>
      <section class="master-toolbar fqc-toolbar">
        <div class="field">
          <label>線別</label>
          <select id="fqc-line"><option value="">全部線別</option>${['A','B','C'].map(line => `<option ${ui.line === line ? 'selected' : ''}>${line}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label>產品類別</label>
          <select id="fqc-category">${filteredCategories(version).map(item => `<option value="${h(item.name)}" ${item.name === category ? 'selected' : ''}>${h(item.name)}${item.line ? ` · ${h(item.line)}線` : ''}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label>搜尋產品</label>
          <input id="fqc-search" value="${h(ui.search)}" placeholder="編號或名稱" data-i18n-skip="true">
        </div>
        <div class="actions">
          ${canEdit ? '<button class="button signal" id="fqc-add-error">＋ 新增錯誤代碼</button>' : ''}
        </div>
      </section>
      <div class="master-summary fqc-summary">
        <span>${errors.length} 個錯誤代碼</span>
        <span>${itemRows(version, category).length} 個檢查項目</span>
        <span>${products.length} 個類別產品</span>
        <span>${uncoveredProducts.length} 個未涵蓋</span>
      </div>
      <section class="panel">
        <div class="panel-head">
          <h3>錯誤代碼</h3>
        </div>
        <div class="fqc-table-wrap">
          <table class="fqc-table fqc-error-table">
            <thead><tr><th class="col-error-code">錯誤代碼</th><th class="col-error-name">名稱</th><th class="col-error-count">檢查項目</th><th class="col-error-actions">操作</th></tr></thead>
            <tbody>
              ${errors.map(error => `<tr data-error-id="${h(error.id)}" class="${error.id === ui.selectedErrorId ? 'selected' : ''}"><td class="col-error-code"><code>${h(error.code)}</code></td><td class="col-error-name"><span data-i18n-skip="true">${h(error.name)}</span></td><td class="col-error-count">${itemRows(version, category, error.id).length}</td><td class="col-error-actions"><div class="master-row-actions">${canEdit ? `<button class="master-small" data-edit-error="${h(error.id)}">修改</button><button class="master-small danger" data-delete-error="${h(error.id)}">刪除</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="4">此類別尚無錯誤代碼</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
      <section class="panel">
        <div class="panel-head">
          <h3><span data-i18n-skip="true">${h(selectedError?.name || '未選擇錯誤代碼')}</span> · 檢查項目 ${selectedError ? `(<code>${h(selectedError.code)}</code>)` : ''}</h3>
          ${canEdit && selectedError ? '<button class="button signal" id="fqc-add-item">＋ 新增檢查項目</button>' : ''}
        </div>
        <div class="fqc-table-wrap">
          <table class="fqc-table fqc-item-table">
            <thead><tr><th class="col-item-no">檢查編號／項目</th><th class="col-item-photo">圖片</th><th class="col-item-tool">檢查工具</th><th class="col-item-rule">${isVi() ? 'Quy tắc kiểm tra' : '檢查規則'}</th><th class="col-item-products">包含產品</th><th class="col-item-status">${isVi() ? 'Trạng thái' : '標準狀態'}</th><th class="col-item-actions">操作</th></tr></thead>
            <tbody>
              ${items.map(item => {
                const photo = (item.mediaItems || [])[0];
                const photoCount = (item.mediaItems || []).length;
                const isEnabled = item.isEnabled !== false;
                return `<tr>
                  <td class="col-item-no">
                    <div class="fqc-item-title-group">
                      <code>${h(item.checkNo)}</code>
                      <b data-i18n-skip="true">${h(item.name)}</b>
                    </div>
                    ${item.description ? `<p class="fqc-item-desc" data-i18n-skip="true">${h(item.description)}</p>` : ''}
                  </td>
                  <td class="col-item-photo">
                    ${photo ? `
                      <button type="button" class="fqc-thumb-trigger" data-view-item="${h(item.id)}" aria-label="${h(photo.name || (isVi() ? 'Xem ảnh' : '查看圖片'))}">
                        <img decoding="async" loading="lazy" src="${h(photo.src)}" alt="" class="fqc-thumb-img">
                        ${photoCount > 1 ? `<span class="fqc-thumb-count">${photoCount}</span>` : ''}
                      </button>
                    ` : '<span class="fqc-no-photo-text">無</span>'}
                  </td>
                  <td class="col-item-tool">
                    ${toolCellHTML(item)}
                  </td>
                  <td class="col-item-rule">
                    ${ruleSummaryHTML(item)}
                  </td>
                  <td class="col-item-products">
                    <div class="fqc-item-products-tags">
                      ${(item.productCodes || []).map(code => `<code>${h(code)}</code>`).join(' ')}
                    </div>
                  </td>
                  <td class="col-item-status">
                    <span class="fqc-status-tag ${isEnabled ? 'enabled' : 'disabled'}">
                      ${isEnabled ? (isVi() ? 'Đang dùng' : '啟用中') : (isVi() ? 'Đã tắt' : '已停用')}
                    </span>
                  </td>
                  <td class="col-item-actions">
                    <div class="master-row-actions">
                      <button class="master-small" data-inspect-item="${h(item.id)}">${isVi()?'Xem':'查看'}</button>
                      ${canEdit ? `
                        <button class="master-small" data-edit-item="${h(item.id)}">修改</button>
                        <button class="master-small danger" data-delete-item="${h(item.id)}">刪除</button>
                      ` : ''}
                    </div>
                  </td>
                </tr>`;
              }).join('') || '<tr><td colspan="7">此錯誤代碼尚無檢查項目</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
      ${matrixToolbarHTML()}
      <details class="master-history fqc-matrix" ${ui.matrixOpen ? 'open' : ''}>
        <summary data-i18n-skip="true">${isVi()?'Ma trận sản phẩm và hạng mục kiểm tra':'產品與檢查項目矩陣'} · ${h(category)}</summary>
        ${matrixHTML(version, category, products, canEdit)}
      </details>
      <section class="panel fqc-uncovered-panel">
        <div class="panel-head">
          <h3>未涵蓋產品 · ${uncoveredProducts.length} 個</h3>
        </div>
        <div class="fqc-table-wrap">
          <table class="fqc-table fqc-uncovered-table">
            <thead>
              <tr>
                <th style="width: 140px;">產品編號</th>
                <th style="min-width: 180px;">產品名稱</th>
                <th>規格</th>
              </tr>
            </thead>
            <tbody>
              ${uncoveredProducts.map(p => `
                <tr>
                  <td><code>${h(p.code)}</code></td>
                  <td><span data-i18n-skip="true">${h(p.name)}</span></td>
                  <td><span data-i18n-skip="true">${h(p.specification || '—')}</span></td>
                </tr>
              `).join('') || '<tr><td colspan="3">目前所有產品皆已涵蓋於有效標準</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
    </section>`;
    matrixRecoveryGate=null;bindEvents();paintMatrixActions();
    if(library().workflow||sharedClient?.hasUnknownBegin?.()){const flow=library().workflow||{},bar=document.createElement('section');bar.className='master-version-bar';bar.innerHTML=`<p id="fqc-shared-status" role="status">${h(ui.lastError ? displayDraftError(ui.lastError) : `${isVi()?'Bản nháp chung toàn bộ FQC':'FQC 全庫共用草稿'} · ${flow.saved&&JSON.stringify(flow.saved.content)===JSON.stringify(flow.working)?(isVi()?'Đã lưu':'已儲存'):(isVi()?'Chưa lưu':'尚未儲存')} · ${isVi()?'Người lưu':'儲存者'}: ${flow.saved?.actor.name||'—'}`)}</p><button id="fqc-cases" class="button ghost">${isVi()?'Hồ sơ gửi duyệt':'送審案件'}</button>${transport().hasUnknown()?'<button id="fqc-check-result">'+(isVi()?'Kiểm tra kết quả':'查詢前次結果')+'</button>':''}`;hostElement.querySelector('#fqc-page').prepend(bar);
      bar.querySelector('#fqc-cases').onclick=guardWorking(bar.querySelector('#fqc-cases'),()=>window.openSharedDraftHistory({client:transport(),editable:()=>!!editable()&&identity()?.role==='admin',onApplied:async r=>{adopt(r);render();}}).catch(e=>toast(displayDraftError(e))));
      bar.querySelector('#fqc-check-result')?.addEventListener('click',guardWorking(bar.querySelector('#fqc-check-result'),()=>checkPreviousResult()));
    }
    const matrix = hostElement.querySelector('.fqc-matrix-scroll');
    if (matrix) { matrix.scrollLeft = scroll.x; matrix.scrollTop = scroll.y; }
    sharedClient?.gatePermissions?.();
    window.renderSharedDraftValidation?.({client:sharedClient,flow:library().workflow,after:hostElement.querySelector('#fqc-shared-status')?.parentElement,language:isVi()?'vi':'zh',onLocate:issue=>{
      const id=issue.path?.[1]?.id,version=editable();if(!version)return;
      const item=version.snapshot.items.find(row=>row.id===id),error=version.snapshot.errors.find(row=>row.id===(item?.errorId||id));
      ui.search='';if(error){ui.category=error.category;ui.selectedErrorId=error.id;}render();if(item)openItemModal(item.id,'',true);else if(error)openErrorModal(error.id);
    }});
    window.VersionDraftUI?.mount(hostElement,{header:'.fqc-version-bar',historyClient:transport,mountApprovedHistory,module:'FQC',scope:isVi()?'Toàn bộ FQC':'FQC 全庫',version,versions:versions(),active:approved(),flow:library().workflow,localUnsaved:localDirty(),busy:ui.saving,failed:!!ui.lastError||sharedClient?.hasUnknown()&&!commandFeedbackPending(),actions:{begin:'#fqc-begin',save:'#fqc-save',submit:'#fqc-submit',withdraw:'#fqc-withdraw'},review:()=>{state.view='approval';state.approvalTab='quality';window.render();},errors:'[data-fqc-issue-kind="error"],[data-shared-issue-kind="error"]',missing:'[data-fqc-issue-kind="missing"],[data-shared-issue-kind="missing"]',checked:{errors:true,missing:true},remove:['#fqc-cases'],history:['.fqc-activity','[data-shared-issue-kind="warning"]'],status:['#fqc-shared-status']});
    const saveLabel=hostElement.querySelector('#fqc-save');if(saveLabel&&!ui.saving)saveLabel.textContent=isVi()?'Lưu':'存取';
    if(localRejection&&['DEPENDENCY_CHANGED_RECONFIRM','DRAFT_REVISION_CHANGED_RECONFIRM','FQC_REVIVE_CHANGED_RECONFIRM'].includes(localRejection.error.message)){const button=document.createElement('button');button.id='fqc-resolve-conflict';button.className='button ghost';button.textContent=isVi()?'So sánh lại và lưu':'重新比較並存取';button.onclick=reconcileLocalConflict;hostElement.querySelector('#fqc-page').prepend(button);}
    if(ui.recoveryNotice){const notice=document.createElement('p');notice.id='fqc-recovery-notice';notice.className='master-edit-note';notice.setAttribute('role','status');notice.setAttribute('data-i18n-skip','true');notice.textContent=displayDraftError(ui.recoveryNotice);hostElement.querySelector('#fqc-page').prepend(notice);}
    if(focusId){const field=hostElement.querySelector('#'+CSS.escape(focusId));field?.focus({preventScroll:true});if(field?.setSelectionRange&&Number.isInteger(selectionStart))try{field.setSelectionRange(selectionStart,selectionEnd);}catch{/* Select controls do not support text selection. */}}
    window.scrollTo(0, scroll.page);
  }
  function emptyHTML() { return `<section class="fqc-page"><section class="panel fqc-empty"><h2>FQC 標準資料尚未同步</h2><p>請先執行 data:sync 匯入經核對的 Canonical FQC 標準資料。</p>${canEditDraft() ? '<button id="fqc-begin-empty" class="button signal">建立空白 FQC 草稿</button>' : ''}</section></section>`; }
  function matrixHTML(version, category, products, canEdit) {
    const visibleProducts = products.filter(product => !ui.search || `${product.code} ${product.name}`.toLowerCase().includes(ui.search.toLowerCase()));
    const items = itemRows(version, category);
    const vi = isVi();
    const selectedLabel = vi ? 'Đã chọn cho sản phẩm' : '已納入產品標準';
    const excludedLabel = vi ? 'Chưa chọn cho sản phẩm' : '未納入產品標準';
    const disabledLabel = vi ? 'Đã tắt' : '停用';
    const enabledLabel = vi ? 'Đang dùng' : '啟用中';
    const legend = `<div class="fqc-matrix-legend" data-i18n-skip="true"><span>✓ ${selectedLabel}</span><span>— ${excludedLabel}</span><span>${vi ? 'Đã tắt: chưa chọn “Kích hoạt tiêu chuẩn này”; lựa chọn sản phẩm được giữ nguyên.' : '停用：未勾選「啟用此標準」，不改變產品選擇。'}</span></div>`;
    return `${legend}<div class="fqc-matrix-scroll"><table class="fqc-matrix-table"><thead><tr><th class="fqc-matrix-corner"><span class="fqc-matrix-corner-label">${vi ? 'FQC Mã / tên kiểm tra' : 'FQC 檢查編號／名稱'}</span></th>${visibleProducts.map(product => `<th class="fqc-matrix-prod-th" title="${h(`${product.code} ${product.name} ${product.specification || ''}`)}"><div class="matrix-prod-code"><code>${h(product.code)}</code></div><div class="matrix-prod-name" data-i18n-skip="true">${h(product.name)}</div>${product.specification ? `<div class="matrix-prod-spec" data-i18n-skip="true">${h(product.specification)}</div>` : ''}${product.kind === 'semi-finished' ? `<div class="matrix-prod-tag"><span class="semi-tag">${vi ? 'Bán thành phẩm' : '半成品'}</span></div>` : ''}</th>`).join('')}</tr></thead><tbody>${items.map(item => {
      // Inclusion and item activation are independent; match the edit checkbox's legacy default.
      const enabled = item.isEnabled !== false;
      const selectedCodes=matrixSelected(item,version.id);
      return `<tr><th class="fqc-matrix-item-th"><code class="fqc-matrix-item-code">${h(item.checkNo)}</code><span class="fqc-matrix-item-name" data-i18n-skip="true">${h(item.name)}</span>${enabled ? '' : `<span class="fqc-matrix-item-status" data-i18n-skip="true">${disabledLabel}</span>`}</th>${visibleProducts.map(product => {
        const included = selectedCodes?selectedCodes.has(product.code):(item.productCodes || []).includes(product.code);
        const symbol = included ? '✓' : '—';
        const local=matrixOwner()&&matrixBatch.versionId===version.id&&matrixBatch.rows.get(item.id)?.changed.has(product.code);
        const label = `${item.checkNo} ${product.code} · ${included ? selectedLabel : excludedLabel} · ${enabled ? enabledLabel : disabledLabel}`;
        return `<td><button type="button" class="matrix-cell ${included ? 'included' : ''} ${enabled ? '' : 'disabled-item'} ${local?'matrix-local-change':''}" data-matrix-item="${h(item.id)}" data-matrix-product="${h(product.code)}" ${canEdit&&!ui.saving ? '' : 'disabled'} aria-pressed="${included}" aria-label="${h(label)}" title="${h(label)}">${symbol}</button></td>`;
      }).join('')}</tr>`;
    }).join('') || `<tr><td colspan="${visibleProducts.length + 1}">${vi ? 'Chưa có hạng mục kiểm tra' : '尚無檢查項目'}</td></tr>`}</tbody></table></div>`;
  }
  function bindEvents() {
    const root = hostElement.querySelector('#fqc-page') || hostElement;
    root.querySelectorAll('[data-matrix-item]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.classList.contains('included')));
      if (ui.saving) button.disabled = true;
    });
    root.querySelector('#fqc-begin')?.addEventListener('click', guardWorking(root.querySelector('#fqc-begin'),beginDraft));
    root.querySelector('#fqc-begin-empty')?.addEventListener('click', guardWorking(root.querySelector('#fqc-begin-empty'),beginDraft));
    root.querySelector('#fqc-save')?.addEventListener('click', guardWorking(root.querySelector('#fqc-save'),async () => { try { await sharedAction('save'); } catch (error) { toast(displayDraftError(error)); } }));
    root.querySelector('#fqc-submit')?.addEventListener('click', guardWorking(root.querySelector('#fqc-submit'),submitDraft));
    root.querySelector('#fqc-withdraw')?.addEventListener('click', guardWorking(root.querySelector('#fqc-withdraw'),withdrawDraft));
    root.querySelector('#fqc-approval')?.addEventListener('click', guardWorking(root.querySelector('#fqc-approval'),() => { state.approvalTab = 'quality'; navigate('approval'); }));
    root.querySelector('#fqc-version')?.addEventListener('change', guardWorking(root.querySelector('#fqc-version'),event => { ui.selectedVersionId = event.target.value; render(); }));
    root.querySelector('#fqc-line')?.addEventListener('change', guardWorking(root.querySelector('#fqc-line'),event => { ui.line = event.target.value; ui.category = ''; ui.selectedErrorId = ''; render(); }));
    root.querySelector('#fqc-category')?.addEventListener('change', guardWorking(root.querySelector('#fqc-category'),event => { ui.category = event.target.value; ui.selectedErrorId = ''; render(); }));
    root.querySelector('#fqc-search')?.addEventListener('input', guardWorking(root.querySelector('#fqc-search'),event => { ui.search = event.target.value; render(); }));
    root.querySelector('.fqc-matrix')?.addEventListener('toggle', guardWorking(root.querySelector('.fqc-matrix'),event => { ui.matrixOpen = event.target.open; }));
    root.querySelector('#fqc-problems-details')?.addEventListener('toggle', guardWorking(root.querySelector('#fqc-problems-details'),event => { ui.problemsOpen = event.target.open; }));
    root.querySelector('#fqc-retry-save')?.addEventListener('click', guardWorking(root.querySelector('#fqc-retry-save'),async () => {
      try {
        ui.lastError = null;
        await persist('草稿重新儲存成功');
      } catch (err) {
        ui.lastError = err.message;
        render();
      }
    }));
    root.querySelectorAll('[data-fix-item]').forEach(button => {
      button.onclick = guardWorking(button,() => {
        const itemId = button.dataset.fixItem;
        const cat = button.dataset.fixCat;
        const err = button.dataset.fixErr;
        const version = editable();
        if (!version) {
          return toast(isVi() ? 'Phiên bản đang khóa hoặc chưa mở bản nháp để sửa' : '目前為主管審核中或已核准版本，請先在頂部建立或恢復草稿再修改');
        }
        if (cat && ui.category !== cat) ui.category = cat;
        ui.search = '';
        if (err) ui.selectedErrorId = err;
        render();
        setTimeout(() => {
          openItemModal(itemId, '', true);
        }, 60);
      });
    });
    root.querySelectorAll('[data-error-id]').forEach(row => row.addEventListener('click', guardWorking(row,event => { if (event.target.closest('button')) return; ui.selectedErrorId = row.dataset.errorId; render(); })));
    root.querySelector('#fqc-add-error')?.addEventListener('click', guardWorking(root.querySelector('#fqc-add-error'),() => openErrorModal()));
    root.querySelectorAll('[data-edit-error]').forEach(button => button.onclick = guardWorking(button,() => openErrorModal(button.dataset.editError)));
    root.querySelectorAll('[data-delete-error]').forEach(button => button.onclick = guardWorking(button,() => deleteError(button.dataset.deleteError)));
    root.querySelector('#fqc-add-item')?.addEventListener('click', guardWorking(root.querySelector('#fqc-add-item'),() => openItemModal()));
    root.querySelectorAll('[data-edit-item]').forEach(button => button.onclick = guardWorking(button,() => openItemModal(button.dataset.editItem)));
    root.querySelectorAll('[data-inspect-item]').forEach(button => button.onclick = guardWorking(button,() => openItemModal(button.dataset.inspectItem, '', false, true)));
    root.querySelectorAll('[data-delete-item]').forEach(button => button.onclick = guardWorking(button,() => deleteItem(button.dataset.deleteItem)));
    root.querySelectorAll('[data-matrix-item]').forEach(button => button.onclick = guardWorking(button,() => toggleMatrixChoice(button)));
    root.querySelector('#fqc-matrix-apply')?.addEventListener('click',guardWorking(root.querySelector('#fqc-matrix-apply'),applyMatrixChoices));
    root.querySelector('#fqc-matrix-discard')?.addEventListener('click',guardWorking(root.querySelector('#fqc-matrix-discard'),discardMatrixChoices));
    root.querySelector('#fqc-matrix-reconcile')?.addEventListener('click',guardWorking(root.querySelector('#fqc-matrix-reconcile'),reconcileMatrixChoices));
    root.querySelector('#fqc-matrix-recovery')?.addEventListener('click',guardWorking(root.querySelector('#fqc-matrix-recovery'),openMatrixRecovery));
    root.querySelectorAll('[data-add-existing]').forEach(button => button.onclick = guardWorking(button,() => openExistingModal(button.dataset.addExisting)));
    root.querySelectorAll('[data-add-new-product]').forEach(button => button.onclick = guardWorking(button,() => openItemModal('', button.dataset.addNewProduct)));
    root.querySelectorAll('[data-view-item]').forEach(button => {
      button.onclick = guardWorking(button,() => {
        const item = selected()?.snapshot.items.find(it => it.id === button.dataset.viewItem);
        if (item && item.mediaItems?.length) openPhotoViewer(item, 0);
      });
    });
    root.querySelectorAll('[data-view-eq-id]').forEach(link => {
      link.onclick = guardWorking(link,(e) => {
        e.preventDefault();
        void openEquipmentViewModal(link.dataset.viewEqId);
      });
    });
  }
  function nextCheckNo(error, items) {
    const match = error.code.match(/^(.*-FQC-L)0?(\d+)$/i), prefix = match ? `${match[1]}${Number(match[2])}-` : `${error.code}-`;
    const same = items.filter(item=>item.errorId===error.id || item.checkNo.startsWith(prefix) && /^\d+$/.test(item.checkNo.slice(prefix.length)));
    const max = Math.max(0, ...same.map(item => Number(item.checkNo.match(/-(\d+)$/)?.[1]) || 0)); return `${prefix}${String(max + 1).padStart(2, '0')}`;
  }
  function isVi() {
    const tabLanguage = String(document.documentElement.lang || '').toLowerCase();
    if (tabLanguage === 'vi') return true;
    if (tabLanguage === 'zh' || tabLanguage.startsWith('zh-')) return false;
    return localStorage.getItem('processUILanguage') === 'vi';
  }
  function clearModalErrors(overlay) {
    overlay.querySelectorAll('.fqc-field.has-error').forEach(f => f.classList.remove('has-error'));
    overlay.querySelectorAll('.fqc-field-error').forEach(e => { e.textContent = ''; e.classList.remove('show'); });
    const alertEl = overlay.querySelector('.fqc-modal-alert');
    if (alertEl) { alertEl.textContent = ''; alertEl.className = 'fqc-modal-alert'; }
  }
  function showModalFieldError(overlay, fieldName, message) {
    const field = overlay.querySelector(`[data-field-wrap="${fieldName}"]`);
    if (!field) return;
    field.classList.add('has-error');
    let errorEl = field.querySelector(`[data-field-error="${fieldName}"]`);
    if (!errorEl) {
      errorEl = document.createElement('div');
      errorEl.className = 'fqc-field-error';
      errorEl.setAttribute('data-field-error', fieldName);
      field.append(errorEl);
    }
    errorEl.textContent = message;
    errorEl.classList.add('show');
    field.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const input = field.querySelector('input, textarea, select');
    if (input) input.focus();
  }
  function showModalAlert(overlay, type, message) {
    const displayMessage = type === 'error' ? displayDraftError(message) : message; const alertEl = overlay.querySelector('.fqc-modal-alert');
    if (alertEl) {
      alertEl.textContent = displayMessage;
      alertEl.className = `fqc-modal-alert ${type}`;
    }
    if(type==='error'&&sharedClient?.hasUnknown()&&!overlay.querySelector('[data-fqc-check-result]')){
      const button=document.createElement('button');button.type='button';button.className='button ghost';button.setAttribute('data-fqc-check-result','');button.textContent=isVi()?'Kiểm tra kết quả trước':'查詢前次結果';button.onclick=()=>checkPreviousResult(overlay);alertEl?.after(button);
    }
    toast(displayMessage);
  }
  function modal(inner) { const overlay = document.createElement('div'); overlay.className = 'fqc-modal-overlay'; overlay.innerHTML = `<div class="fqc-modal" role="dialog" aria-modal="true">${inner}</div>`; document.body.append(overlay); document.body.classList.add('fqc-modal-open'); sharedClient?.gatePermissions?.(); return overlay; }
  const formOwners = new WeakMap();
  const departureNotice=()=>isVi()?'Bỏ nội dung chưa gửi và rời trang. Thao tác đã gửi có thể vẫn hoàn tất; khóa ghi và mã thao tác được giữ để kiểm tra khi quay lại. Không hủy yêu cầu, tự gửi lại hoặc hoàn tác dữ liệu chung.':'放棄未送出的輸入並離開。已送出的操作仍可能完成；會保留寫入鎖與原操作識別，返回後可查詢結果。不會取消請求、自動重送或撤回共享資料。';
  function unknownDepartureEligible(){
    try{return workspaceReady()&&sharedStateCurrent()&&!ui.saving&&!matrixRecoveryBlocked&&!matrixQuarantine.size&&!window.ProcessNavigationForms?.composing?.()&&!!sharedClient?.departureUnknown()&&[...document.querySelectorAll('.fqc-modal-overlay')].every(node=>{const owner=formOwners.get(node);return owner?.current()&&!owner.pending;})&&(!matrixBatch||matrixOwner());}catch{return false;}
  }
  function discardLocalMatrixForDeparture(current){
    if(!matrixBatch||matrixBatch.pending)return;
    const batch=matrixBatch,session=matrixRecoverySession,revision=matrixChoiceRevision,owned=currentReadOwner(workspaceReady);
    if(!session)throw Error('RECOVERY_UNAVAILABLE');
    const check=()=>current()&&owned()&&matrixOwner()&&matrixBatch===batch&&matrixRecoverySession===session&&matrixChoiceRevision===revision&&!batch.pending;
    if(!check())throw Error('RECOVERY_CONTEXT_CHANGED');
    // This synchronous capability covers only unsent, owned matrix records.
    // The unrelated form's unknown marker and transport admission stay locked.
    matrixDepartureDiscard={current:check};
    try{
      const cancelled=session.cancelScheduled();if(!cancelled.ok)throw Error(cancelled.code);
      for(const source of ['memory','storage']){if(!check())throw Error('RECOVERY_CONTEXT_CHANGED');const preview=session.preview(session.key,source);if(preview.code==='NOT_FOUND')continue;if(!preview.ok||preview.kind!=='local')throw Error(preview.code||'RECEIPT_REQUIRED');const discarded=session.discard(preview.token);if(!discarded.ok)throw Error(discarded.code);}
      if(!check())throw Error('RECOVERY_CONTEXT_CHANGED');batch.rows.clear();batch.count=0;matrixChoiceRevision++;matrixRecoveryNote='';
    }finally{matrixDepartureDiscard=null;}
    if(owned())paintRecoveredMatrix();
  }
  function unknownDeparture(base){
    let held=null;
    const roots=()=>[hostElement,...document.querySelectorAll('.fqc-modal-overlay')];
    const verified=()=>!!held&&held.coverage.current();
    return {...base,autoAbandon:true,
      otherDraftsPending:()=>localRejection&&!sharedClient?.hasUnknown()?sharedClient.otherDeparturePending():base.inspect().state==='dirty'?window.sharedDraftDepartureBlocked():!unknownDepartureEligible()||sharedClient.otherDeparturePending(),
      inspect(){if(verified())return {state:'departing',departureId:held.id,canSave:false,canDiscard:false,reason:departureNotice()};const status=base.inspect();return status.state==='unknown'&&unknownDepartureEligible()?{...status,canAbandon:true,reason:departureNotice()}:status;},
      async abandon(){
        if(base.inspect().state==='dirty')return base.abandon();
        if(held||!unknownDepartureEligible())throw Error('DEPARTURE_CONTEXT_CHANGED');
        const actor=identity(),epoch=window.ProcessSync?.identityGeneration?.(),anchor=sharedClient.departureUnknown(),locked=roots().map(node=>({node,inert:node.inert}));
        const record={id:crypto.randomUUID(),committed:false};
        const current=()=>record.committed||held===record&&identity()===actor&&epoch===window.ProcessSync?.identityGeneration?.()&&unknownDepartureEligible()&&roots().length===locked.length&&roots().every((node,index)=>node===locked[index].node&&node.inert);
        for(const {node}of locked)node.inert=true;
        held=record;
        try{
          discardLocalMatrixForDeparture(current);
          record.coverage=sharedClient.coverDeparture(anchor,current);
          if(!verified())throw Error('DEPARTURE_CONTEXT_CHANGED');
          return {departureId:record.id,release(){for(const {node,inert}of locked)node.inert=inert;locked.length=0;if(!record.committed)record.coverage.release();if(held===record)held=null;}};
        }catch(error){record.coverage?.release();held=null;for(const {node,inert}of locked)node.inert=inert;throw error;}
      },
      closeClean(){
        if(!held)return base.closeClean();
        if(!verified())throw Error('DEPARTURE_CONTEXT_CHANGED');
        held.committed=true;
        for(const overlay of document.querySelectorAll('.fqc-modal-overlay'))closeModal(overlay);
        // Unsent matrix records were checked and discarded before handoff.
        // Sent matrix/transport unknown evidence remains; neither grants replay.
        matrixRecoverySession?.close();matrixRecoverySession=null;matrixBatch=null;
      },
    };
  }
  function ownFormWrite(overlay,version) { const generation=library().workflow?.generation,owned=currentReadOwner(()=>overlay.isConnected);formOwners.set(overlay,{owned,base:clone(version.snapshot),attempt:null,pending:false,current:()=>owned()&&editable()?.id===version?.id&&library().workflow?.generation===generation}); }
  // Each form owns its input baseline. A readback replaces the displayed model,
  // so closures must never depend on mutating that model to produce an Apply.
  async function persistForm(overlay,version) {
    const owner=formOwners.get(overlay);
    if(!owner?.current())throw Error(owner?.superseded?'FQC_FORM_SUPERSEDED_CONFIRMED':'FQC_FORM_CONTEXT_CHANGED');
    if(transport().hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
    const detail=changes(owner.base,version.snapshot),merged=localSnapshot();
    // Apply only fields changed in this form. A receipt read may have installed
    // peer values while the form remained open; retain the form's old guards
    // for touched fields without replacing unrelated peer fields.
    for(const patch of detail.patches){
      const [kind,entity,field]=patch.path;
      if(patch.op==='insert'){if(merged[kind].some(row=>row.id===patch.value.id))throw Error('FQC_MATRIX_SCOPE_CHANGED');merged[kind].push(clone(patch.value));continue;}
      const row=merged[kind].find(row=>row.id===entity.id),baseRow=syncBase?.[kind]?.find(row=>row.id===entity.id),guard=detail.guards.find(guard=>JSON.stringify(guard.path)===JSON.stringify(patch.path));
      if(!row||!baseRow&&!owner.base[kind].some(value=>value.id===entity.id))throw Error('FQC_MATRIX_SCOPE_CHANGED');
      if(baseRow&&JSON.stringify(row[field])===JSON.stringify(baseRow[field])){if(guard?.value===undefined)delete baseRow[field];else baseRow[field]=clone(guard.value);}
      row[field]=clone(patch.value);
    }
    editable().snapshot=merged;if(matrixOwner()&&!matrixBatch.pending){matrixBatch.rows.clear();matrixBatch.count=0;matrixChoiceRevision++;}ui.lastError=null;render();return true;
  }
  function confirmFormRecovery(result) {
      for(const form of document.querySelectorAll('.fqc-modal-overlay')){
        const owner=formOwners.get(form);if(!owner?.owned())continue;
        if(transport().isSupersededRecovery?.(result)===true&&!owner.current()){owner.superseded=true;form.querySelectorAll('button[type=submit]').forEach(button=>{button.disabled=true;});showModalAlert(form,'success',displayDraftError('FQC_FORM_SUPERSEDED_CONFIRMED'));form.querySelector('[data-fqc-check-result]')?.remove();continue;}
        if(!owner.current())continue;
        // Only the original confirmed receipt advances this form's guards.
        // A later collaborator's values must never become implicit write consent.
        if(owner.attempt?.operationId===result?.receipt?.operationId){owner.base=clone(owner.attempt.snapshot);owner.attempt=null;}
        showModalAlert(form,'success',isVi()?'Đã xác nhận kết quả trước và đọc lại bản nháp. Nội dung nhập vẫn được giữ; hãy kiểm tra rồi bấm Áp dụng vào bản nháp.':'已確認前次結果並讀回草稿。輸入仍保留，請核對後再按「套用至草稿」。');
        form.querySelector('[data-fqc-check-result]')?.remove();
      }
  }
  async function checkPreviousResult(overlay=null) {
    if(ui.saving)return;
    if(matrixDirty()&&matrixBatch.pending){await applyMatrixChoices();return;}
    const owned=currentReadOwner(),client=transport(),operation={owned},recoveringBegin=client.hasUnknownBegin?.()===true;activeSharedAction=operation;ui.saving=true;
    const buttons=[...document.querySelectorAll('#fqc-check-result,[data-fqc-check-result]')];buttons.forEach(button=>{button.disabled=true;});
    try {
      const result=await client.resolveUnknown();
      const superseded=client.isSupersededRecovery?.(result)===true;
      if(!result?.receipt||client.hasUnknown()&&!superseded)throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
      if(!owned())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
      if(recoveringBegin){beginGenerationConflict={receipt:clone(result.receipt)};syncGeneration=result.receipt.generation;}
      const read=recoveringBegin&&result.recoveryKind==='begin-v1'||client.isVerifiedReadback?.(result)===true?result:await client.read();
      if(!owned())throw Error('FQC_OPERATION_CONTEXT_CHANGED');
      if(recoveringBegin){
        // Keep the original local baseline and matrix ownership. A newer generation
        // requires the existing reconfirm flow; recovering Begin is never a Save.
        if(read.control?.workflow?.generation!==result.receipt.generation)throw Error('STALE_GENERATION');
        const snapshot=editable()?clone(editable().snapshot):null,base=syncBase;
        adopt(read,false,true);if(snapshot&&editable())editable().snapshot=snapshot;syncBase=base;syncGeneration=result.receipt.generation;beginGenerationConflict=null;
        ui.lastError=null;return;
      }
      if(localSaveAttempt&&result.receipt.operationId===localSaveAttempt.command.operationId){if(read.control?.workflow?.generation!==localSaveAttempt.generation){if(!superseded)throw Error('STALE_GENERATION');adopt(read);localSaveAttempt=null;localRejection=null;}else retainLaterSaveInput(localSaveAttempt,read);}else{adopt(read);if(matrixOwner()&&!matrixBatch.pending){matrixBatch.rows.clear();matrixBatch.count=0;matrixChoiceRevision++;}}ui.lastError=null;
      confirmFormRecovery(result);
      if(superseded){client.acknowledgeSupersededRecovery(result);ui.recoveryNotice='FQC_PREVIOUS_GENERATION_CONFIRMED';}
    }catch(error){if(owned()){ui.lastError=error.message;if(overlay?.isConnected)showModalAlert(overlay,'error',error);else toast(displayDraftError(error));}}
    finally{if(activeSharedAction===operation){activeSharedAction=null;ui.saving=false;if(owned())render();}buttons.forEach(button=>{if(button.isConnected)button.disabled=false;});}
  }
  function formWriteCurrent(overlay) { return !!formOwners.get(overlay)?.current(); }
  function admitFormWrite(overlay) {
    const owner=formOwners.get(overlay);
    if (!owner?.current()) { if(overlay.isConnected)showModalAlert(overlay,'error',owner?.superseded?'FQC_FORM_SUPERSEDED_CONFIRMED':'FQC_FORM_CONTEXT_CHANGED'); return false; }
    if (owner.pending || ui.saving) return false;
    if (!canEditDraft()) { showModalAlert(overlay,'error','FQC_EDIT_NOT_ALLOWED'); return false; }
    if (transport().hasUnknown()) { showModalAlert(overlay,'error','UNKNOWN_OPERATION_CHECK_REQUIRED'); return false; }
    return true;
  }
  // Collect and validate FormData before locking: disabled controls are omitted
  // by native FormData. Freeze the exact submitted values until its ACK settles.
  function lockFormWrite(overlay) {
    const owner=formOwners.get(overlay),controls=[...overlay.querySelectorAll('input,textarea,select,button')].map(node=>({node,disabled:node.disabled,text:node.textContent}));
    owner.pending=true;
    controls.forEach(({node})=>{node.disabled=true;if(node.matches('button[type=submit]'))node.textContent=isVi()?'Đang xử lý…':'處理中…';});
    overlay.setAttribute('aria-busy','true');
    return () => {
      owner.pending=false;
      if(!owner.current()){
        if(overlay.isConnected){
          controls.filter(({node})=>node.matches('[data-close]')||owner.superseded&&node.matches('input,textarea,select')).forEach(({node,disabled})=>{node.disabled=disabled;});
          overlay.removeAttribute('aria-busy');
          const alert=overlay.querySelector('.fqc-modal-alert');if(alert){alert.textContent=displayDraftError(owner.superseded?'FQC_FORM_SUPERSEDED_CONFIRMED':'FQC_FORM_CONTEXT_CHANGED');alert.className='fqc-modal-alert error';}
        }
        return;
      }
      controls.forEach(({node,disabled,text})=>{node.disabled=disabled;if(node.matches('button[type=submit]'))node.textContent=text;});
      overlay.removeAttribute('aria-busy');
      sharedClient?.gatePermissions?.();
    };
  }
  function closeModal(overlay) { overlay.remove(); document.body.classList.remove('fqc-modal-open'); approvedHistoryView?.refreshControls?.(); }
  function openErrorModal(id = '') {
    const version = {...clone(editable()),snapshot:localSnapshot()}, errors = version.snapshot.errors, existing = errors.find(error => error.id === id), category = categoryName(version), initialCode = existing?.code || '';
    const vi = isVi(),newId = `fqc-error:${crypto.randomUUID()}`;
    const overlay = modal(`<form class="fqc-modal-form"><header><h2>${existing ? (vi ? 'Sửa mã lỗi' : '修改錯誤代碼') : (vi ? 'Thêm mã lỗi mới' : '新增錯誤代碼')}</h2><button type="button" class="button ghost" data-close>${vi ? 'Quay lại' : '返回'}</button></header><div class="fqc-modal-body">
      <div class="fqc-field"><label class="fqc-label">${vi ? 'Nhóm sản phẩm' : '產品類別'}</label><input value="${h(existing?.category || category)}" readonly data-i18n-skip="true" class="fqc-input fqc-readonly"></div>
      <div class="fqc-field" data-field-wrap="code"><label class="fqc-label">${vi ? 'Mã lỗi' : '錯誤代碼'}<input name="code" value="${h(initialCode)}" required data-i18n-skip="true" class="fqc-input"></label><div class="fqc-field-error" data-field-error="code"></div></div>
      <div class="fqc-field" data-field-wrap="name"><label class="fqc-label">${vi ? 'Tên lỗi' : '錯誤名稱'}</label><input name="name" value="${h(existing?.name || '')}" required data-i18n-skip="true" class="fqc-input"><div class="fqc-field-error" data-field-error="name"></div></div>
    </div><footer><div class="fqc-modal-alert" role="alert"></div><button class="button signal" type="submit">${isVi()?'Hoàn tất chỉnh sửa':'完成編輯'}</button><button type="button" class="button ghost" data-close>${vi ? 'Hủy' : '取消'}</button></footer></form>`);

    overlay.querySelectorAll('[data-close]').forEach(button => button.onclick = guardWorking(button,() => closeModal(overlay)));
    overlay.querySelectorAll('input, textarea').forEach(input => {
      input.addEventListener('input', guardWorking(input,() => {
        const wrap = input.closest('.fqc-field');
        if (wrap) {
          wrap.classList.remove('has-error');
          const err = wrap.querySelector('.fqc-field-error');
          if (err) { err.textContent = ''; err.classList.remove('show'); }
        }
      }));
    });

    ownFormWrite(overlay,version);
    overlay.querySelector('form').onsubmit = guardWorking(overlay.querySelector('form'),async event => {
      event.preventDefault();
      if(!admitFormWrite(overlay))return;
      clearModalErrors(overlay);
      const form = new FormData(event.target), name = nativeFormValueText(form.get('name') || '').trim();
      if (!name) {
        showModalFieldError(overlay, 'name', vi ? 'Vui lòng nhập tên lỗi' : '請輸入錯誤名稱');
        return;
      }
      const code = nativeFormValueText(form.get('code') || '');
      const issue = window.manualErrorCodeIssue(code, existing?.id || newId, errors, approved()?.snapshot?.errors);
      if (issue) {
        const module = issue === 'ERROR_CODE_DUPLICATE' && await loadCodeOwner();
        if (!formWriteCurrent(overlay) || event.target.elements.code.value !== code) return;
        const details = module && module.fqcCodeOwner('code',code,existing?.id || newId,errors,approved()?.snapshot?.errors || []);
        showModalFieldError(overlay,'code',displayDraftError({message:issue,details}));
        return;
      }
      const release=lockFormWrite(overlay);
      const value = existing || errors.find(row=>row.id===newId) || { id: newId, category, line: filteredCategories(version).find(item => item.name === category)?.line || '', code, isDeleted: false };
      Object.assign(value, { code, name });
      if (!errors.includes(value)) errors.push(value);
      record(version, existing ? 'error-updated' : 'error-created', `${existing ? '修改' : '新增'}錯誤代碼 ${code}`, '');
      try {
        await persistForm(overlay,version);
        if(formWriteCurrent(overlay))closeModal(overlay);
      } catch (error) {
        if(!formWriteCurrent(overlay))return;
        showModalAlert(overlay, 'error', error);
      } finally { release(); }
    });
  }
  function selectedEqCardHTML(eq) {
    const vi = isVi();
    if (!eq) {
      return `
        <div class="fqc-eq-picker-empty">
          <button type="button" class="button ghost fqc-pick-eq-btn" id="fqc-pick-eq-trigger">
            🔍 ${vi ? 'Chọn dụng cụ / thiết bị đo' : '選擇檢具與測試設備'}
          </button>
        </div>
      `;
    }
    const photoSrc = eqPhotoUrl(eq);
    const code = `${eq.assetCode}／${eq.pieceMark}`;
    const name = displayName(eq) || eq.name || '';
    return `
      <div class="fqc-eq-selected-card">
        <div class="fqc-eq-card-thumb">
          ${photoSrc ? `<img src="${h(photoSrc)}" alt="">` : '<span class="placeholder">◇</span>'}
        </div>
        <div class="fqc-eq-card-meta">
          <b>${h(code)}</b>
          <span data-i18n-skip="true">${h(name)}</span>
          ${eq.spec ? `<small data-i18n-skip="true">${h(eq.spec)}</small>` : ''}
        </div>
        <div class="fqc-eq-card-actions">
          <button type="button" class="master-small" id="fqc-change-eq-trigger">${vi ? 'Thay đổi' : '更換'}</button>
          <button type="button" class="master-small danger" id="fqc-clear-eq-trigger">${vi ? 'Xóa' : '清除'}</button>
        </div>
      </div>
    `;
  }

  function openEquipmentPickerLoadError(currentSelectedId, onSelect, error) {
    const vi = isVi();
    const overlay = modal(`
      <div class="fqc-modal-form fqc-eq-picker-modal">
        <header>
          <h2>${vi ? 'Không thể tải danh mục thiết bị' : '檢具清單載入失敗'}</h2>
          <button type="button" class="button ghost" data-close>${vi ? 'Đóng' : '關閉'}</button>
        </header>
        <div class="fqc-modal-body">
          <div class="fqc-modal-alert error show" role="alert">${h(error?.message || equipmentLoadError?.message || (vi ? 'Không thể tải dữ liệu thiết bị' : '無法讀取目前生效的檢具資料'))}</div>
          <p class="fqc-empty-hint">${vi ? 'Danh sách trống không được dùng thay cho lỗi tải dữ liệu.' : '系統不會以空清單取代載入失敗；請重新載入。'}</p>
        </div>
        <footer>
          <button type="button" class="button signal" id="fqc-picker-retry">${vi ? 'Tải lại' : '重新載入'}</button>
          <button type="button" class="button ghost" data-close>${vi ? 'Hủy' : '取消'}</button>
        </footer>
      </div>
    `);
    overlay.querySelectorAll('[data-close]').forEach(button => button.onclick = guardWorking(button,() => closeModal(overlay)));
    overlay.querySelector('#fqc-picker-retry').onclick = guardWorking(overlay.querySelector('#fqc-picker-retry'),() => {
      closeModal(overlay);
      openEquipmentPickerModal(currentSelectedId, onSelect).catch(error => toast(displayDraftError(error)));
    });
  }

  async function openEquipmentPickerModal(currentSelectedId, onSelect) {
    const vi = isVi();
    let catalog;
    try {
      catalog = await loadEquipmentCatalog({ force: true });
    } catch (error) {
      openEquipmentPickerLoadError(currentSelectedId, onSelect, error);
      return;
    }
    let pickerCat = '';
    let pickerSub = '';
    let pickerGrp = '';
    let pickerSearch = '';

    const initialEq = catalog.byId.get(currentSelectedId);
    if (initialEq) {
      pickerCat = initialEq.categoryId || '';
      pickerSub = initialEq.subcategoryId || '';
      pickerGrp = initialEq.groupId || '';
    }

    const overlay = modal(`
      <div class="fqc-modal-form fqc-eq-picker-modal">
        <header>
          <h2>${vi ? 'Chọn thiết bị đo & Dưỡng kiểm' : '選擇檢具與測試設備'}</h2>
          <button type="button" class="button ghost" data-close>${vi ? 'Quay lại' : '返回'}</button>
        </header>
        <div class="fqc-modal-body">
          <div class="fqc-picker-filters">
            <div class="fqc-field">
              <label class="fqc-label">${vi ? 'Nhóm (Category)' : '類別'}</label>
              <select id="fqc-picker-cat" class="fqc-select">
                <option value="">${vi ? 'Tất cả nhóm' : '全部類別'}</option>
                ${catalog.categories.map(c => `<option value="${h(c.id)}" ${c.id === pickerCat ? 'selected' : ''}>${h(c.code)} · ${h(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="fqc-field">
              <label class="fqc-label">${vi ? 'Phân nhóm (Subcategory)' : '子類別'}</label>
              <select id="fqc-picker-sub" class="fqc-select">
                <option value="">${vi ? 'Tất cả phân nhóm' : '全部子類別'}</option>
              </select>
            </div>
            <div class="fqc-field">
              <label class="fqc-label">${vi ? 'Nhóm quy cách (Group)' : '規格群組'}</label>
              <select id="fqc-picker-grp" class="fqc-select">
                <option value="">${vi ? 'Tất cả quy cách' : '全部規格群組'}</option>
              </select>
            </div>
            <div class="fqc-field">
              <label class="fqc-label">${vi ? 'Tìm kiếm' : '搜尋設備'}</label>
              <input type="search" id="fqc-picker-search" class="fqc-input" placeholder="${vi ? 'Mã, tên, quy cách...' : '編號、名稱、規格...'}">
            </div>
          </div>
          <div class="fqc-picker-list-wrap">
            <div id="fqc-picker-list" class="fqc-picker-list"></div>
          </div>
        </div>
        <footer>
          <button type="button" class="button ghost" data-close>${vi ? 'Hủy' : '取消'}</button>
        </footer>
      </div>
    `);

    overlay.querySelectorAll('[data-close]').forEach(b => b.onclick = guardWorking(b,() => closeModal(overlay)));

    const catSelect = overlay.querySelector('#fqc-picker-cat');
    const subSelect = overlay.querySelector('#fqc-picker-sub');
    const grpSelect = overlay.querySelector('#fqc-picker-grp');
    const searchInput = overlay.querySelector('#fqc-picker-search');
    const listEl = overlay.querySelector('#fqc-picker-list');

    function updateSubOptions() {
      const subs = catalog.subcategories.filter(s => !pickerCat || s.categoryId === pickerCat);
      subSelect.innerHTML = `<option value="">${vi ? 'Tất cả phân nhóm' : '全部子類別'}</option>` +
        subs.map(s => `<option value="${h(s.id)}" ${s.id === pickerSub ? 'selected' : ''}>${h(s.name)}</option>`).join('');
    }

    function updateGrpOptions() {
      const grps = catalog.groups.filter(g => {
        if (pickerSub && g.subcategoryId !== pickerSub) return false;
        if (pickerCat && g.categoryId !== pickerCat) return false;
        return true;
      });
      grpSelect.innerHTML = `<option value="">${vi ? 'Tất cả quy cách' : '全部規格群組'}</option>` +
        grps.map(g => `<option value="${h(g.id)}" ${g.id === pickerGrp ? 'selected' : ''}>${h(g.name || g.id)}</option>`).join('');
    }

    function renderList() {
      const q = pickerSearch.trim().toLowerCase();
      const filtered = catalog.equipment.filter(eq => {
        if (pickerCat && eq.categoryId !== pickerCat && eq.categoryCode !== pickerCat) return false;
        if (pickerSub && eq.subcategoryId !== pickerSub) return false;
        if (pickerGrp && eq.groupId !== pickerGrp) return false;
        if (q) {
          const str = `${eq.assetCode} ${eq.pieceMark} ${displayName(eq)} ${eq.spec || ''}`.toLowerCase();
          if (!str.includes(q)) return false;
        }
        return true;
      });

      if (!filtered.length) {
        listEl.innerHTML = `<p class="fqc-empty-hint">${vi ? 'Không tìm thấy thiết bị phù hợp' : '無符合條件之檢具與設備'}</p>`;
        return;
      }

      listEl.innerHTML = filtered.map(eq => {
        const photoSrc = eqPhotoUrl(eq);
        const isSelected = eq.id === currentSelectedId;
        const unavailableReason = equipmentUnavailableReason(eq, catalog);
        const isAvailable = !unavailableReason;
        return `
          <div class="fqc-picker-item ${isSelected ? 'selected' : ''} ${isAvailable ? '' : 'unavailable'}">
            <div class="fqc-picker-thumb">
              ${photoSrc ? `<img decoding="async" loading="lazy" src="${h(photoSrc)}" alt="">` : '<span class="placeholder">◇</span>'}
            </div>
            <div class="fqc-picker-info">
              <div class="fqc-picker-code">
                <b>${h(eq.assetCode)}／${h(eq.pieceMark)}</b>
                <span class="fqc-picker-status ${isAvailable ? 'active' : 'inactive'}">
                  ${isAvailable ? (vi ? 'Có thể chọn' : '可選') : (vi ? 'Không thể chọn' : '不可選')}
                </span>
              </div>
              <div class="fqc-picker-name" data-i18n-skip="true">${h(displayName(eq))}</div>
              ${eq.spec ? `<div class="fqc-picker-spec" data-i18n-skip="true">${h(eq.spec)}</div>` : ''}
              ${unavailableReason ? `<div class="fqc-picker-unavailable-reason">${h(unavailableReason)}</div>` : ''}
            </div>
            <div class="fqc-picker-action">
              <button type="button" class="button ${isSelected ? 'ghost' : 'signal'} master-small" data-select-eq="${h(eq.id)}" ${isAvailable ? '' : 'disabled'}>
                ${isSelected ? (vi ? 'Đã chọn' : '目前所選') : isAvailable ? (vi ? 'Chọn' : '選擇此設備') : (vi ? 'Không thể chọn' : '不可選')}
              </button>
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('[data-select-eq]').forEach(btn => {
        btn.onclick = guardWorking(btn,() => {
          const id = btn.dataset.selectEq;
          const eq = catalog.byId.get(id);
          if (eq && !equipmentUnavailableReason(eq, catalog)) {
            onSelect(eq);
            closeModal(overlay);
          }
        });
      });
    }

    catSelect.onchange = guardWorking(catSelect,() => {
      pickerCat = catSelect.value;
      pickerSub = '';
      pickerGrp = '';
      updateSubOptions();
      updateGrpOptions();
      renderList();
    });

    subSelect.onchange = guardWorking(subSelect,() => {
      pickerSub = subSelect.value;
      pickerGrp = '';
      updateGrpOptions();
      renderList();
    });

    grpSelect.onchange = guardWorking(grpSelect,() => {
      pickerGrp = grpSelect.value;
      renderList();
    });

    searchInput.oninput = guardWorking(searchInput,() => {
      pickerSearch = searchInput.value;
      renderList();
    });

    updateSubOptions();
    updateGrpOptions();
    renderList();
  }

  async function refreshEquipmentReferencePanel(overlay, eqId) {
    const panel = overlay?.querySelector?.('[data-fqc-equipment-refs]');
    if (!panel) return;
    const vi = isVi();
    panel.innerHTML = `<div class="routine-ref-loading"><small>${vi ? 'Đang tải tham chiếu tiêu chuẩn...' : '載入各品質系統標準引用中…'}</small></div>`;
    try {
      const api = window.RoutineEquipmentUI;
      if (!api?.getEquipmentReferences || !api?.referencesHTML) throw Error(vi ? 'Chức năng tham chiếu chưa sẵn sàng' : '反向引用查詢尚未就緒');
      const refs = await api.getEquipmentReferences(eqId, { refresh: true });
      if (!panel.isConnected) return;
      panel.innerHTML = api.referencesHTML(eqId, refs, 'view');
      api.bindReferenceActions?.(panel);
    } catch (error) {
      if (!panel.isConnected) return;
      panel.innerHTML = `<div class="fqc-modal-alert error show" role="alert">${h(error?.message || (vi ? 'Không thể tải tham chiếu' : '反向引用載入失敗'))}</div><button type="button" class="button ghost master-small" data-fqc-refs-retry>${vi ? 'Tải lại' : '重新載入'}</button>`;
      panel.querySelector('[data-fqc-refs-retry]')?.addEventListener('click', () => refreshEquipmentReferencePanel(overlay, eqId));
    }
  }

  async function openEquipmentViewModal(eqId) {
    try { await loadEquipmentCatalog({ force: true }); } catch { /* Never show a failed or previous actor's catalog as current. */ }
    const eq = getCachedEquipment(eqId);
    const vi = isVi();
    if (!eq) {
      toast(vi ? 'Không tìm thấy thông tin thiết bị' : '查無此檢具詳細資料');
      return;
    }
    const photoSrc = eqPhotoUrl(eq);
    const overlay = modal(`
      <div class="fqc-modal-form fqc-eq-view-dialog">
        <header>
          <h2>${vi ? 'Chi tiết thiết bị đo' : '檢具與測試設備詳細資訊'} · ${h(eq.assetCode)}／${h(eq.pieceMark)}</h2>
          <button type="button" class="button ghost" data-close>${vi ? 'Đóng' : '關閉'}</button>
        </header>
        <div class="fqc-modal-body">
          <div class="fqc-eq-view-body">
            <div class="fqc-eq-view-photo">
              ${photoSrc ? `<img src="${h(photoSrc)}" alt="">` : `<span class="fqc-photo-empty">${vi ? 'Chưa có ảnh' : '尚無照片'}</span>`}
            </div>
            <div class="fqc-eq-view-grid">
              <div class="routine-view-row"><b>${vi ? 'Mã TSCĐ' : '固定資產編號'}</b><span>${h(eq.assetCode)}</span></div>
              <div class="routine-view-row"><b>${vi ? 'Ký hiệu' : '個別設備標記'}</b><span>${h(eq.pieceMark)}</span></div>
              <div class="routine-view-row"><b>${vi ? 'Tên thiết bị' : '檢具名稱'}</b><span data-i18n-skip="true">${h(displayName(eq) || '—')}</span></div>
              <div class="routine-view-row"><b>${vi ? 'Trạng thái' : '設備狀態'}</b><span>${eq.enabled !== false ? (vi ? 'Đang dùng' : '啟用') : (vi ? 'Chưa kích hoạt' : '未啟用')}</span></div>
              <div class="routine-view-row"><b>${vi ? 'Nhóm quy cách' : '所屬規格群組'}</b><span>${h(eq.groupId || '—')}</span></div>
              <div class="routine-view-row"><b>${vi ? 'Phương thức hiệu chuẩn' : '校正方式'}</b><span>${h(eq.calibrationMethod || '—')}</span></div>
              <div class="routine-view-row full"><b>${vi ? 'Quy cách' : '規格／常用檢測用途'}</b><span data-i18n-skip="true">${h(eq.spec || '—')}</span></div>
              <div class="routine-view-row full"><b>${vi ? 'Ghi chú' : '備註'}</b><span data-i18n-skip="true">${h(eq.notes || '—')}</span></div>
            </div>
            <div class="fqc-eq-view-references" data-fqc-equipment-refs="${h(eqId)}"></div>
          </div>
        </div>
        <footer>
          <button type="button" class="button signal" data-close>${vi ? 'Đóng' : '關閉'}</button>
        </footer>
      </div>
    `);
    overlay.querySelectorAll('[data-close]').forEach(b => b.onclick = guardWorking(b,() => closeModal(overlay)));
    void refreshEquipmentReferencePanel(overlay, eqId);
  }

  function openItemReadOnlyView(versionId, itemId, authorizedView = null) {
    if(authorizedView&&!authorizedView.current())return;
    const vi = isVi();
    const lib = authorizedView ? null : ensureControl().libraries?.fqc;
    const ver = authorizedView ? (authorizedView.version.id===versionId?authorizedView.version:null) : lib?.versions.find(v => v.id === versionId) || lib?.versions.find(v => v.id === lib.activeVersionId);
    const item = ver?.snapshot?.items.find(it => it.id === itemId);
    if (!item) {
      toast(vi ? 'Không tìm thấy hạng mục tiêu chuẩn' : '查無此標準項目');
      return;
    }
    const error = ver?.snapshot?.errors.find(e => e.id === item.errorId);
    const photos = item.mediaItems || [];
    const overlay = modal(`
      <div class="fqc-modal-form fqc-readonly-item-modal">
        <header>
          <h2>${vi ? 'Xem tiêu chuẩn FQC' : '查閱 FQC 檢驗標準'} · ${h(item.checkNo)} <span class="master-status fqc-status ${h(ver.status)}">${h(statusLabel(ver.status))} (V${ver.number})</span></h2>
          <button type="button" class="button ghost" data-close>${vi ? 'Đóng' : '關閉'}</button>
        </header>
        <div class="fqc-modal-body">
          <div class="fqc-readonly-grid">
            <div><b>${vi ? 'Nhóm sản phẩm' : '產品類別'}：</b><span>${h(item.category || error?.category || '—')}</span></div>
            <div><b>${vi ? 'Mã lỗi' : '錯誤代碼'}：</b><span><code>${h(error?.code || '—')}</code> · ${h(error?.name || '—')}</span></div>
            <div><b>${vi ? 'Hạng mục' : '檢查項目'}：</b><b data-i18n-skip="true">${h(item.name)}</b></div>
            <div><b>${vi ? 'Trạng thái' : '標準狀態'}：</b><span>${item.isEnabled !== false ? (vi ? 'Đang dùng' : '啟用中') : (vi ? 'Đã tắt' : '已停用')}</span></div>
            <div><b>${vi ? 'Quy tắc' : '檢查規則'}：</b>${ruleSummaryHTML(item)}</div>
            <div><b>${vi ? 'Dụng cụ' : '檢查工具'}：</b>${toolCellHTML(item, !!authorizedView)}</div>
          </div>
          ${item.description ? `
            <div class="fqc-readonly-desc">
              <b>${vi ? 'Mô tả phương pháp kiểm' : '檢查方式敘述'}：</b>
              <p data-i18n-skip="true">${h(item.description)}</p>
            </div>
          ` : ''}
          ${photos.length ? `
            <div class="fqc-readonly-photos">
              <b>${vi ? 'Ảnh phương pháp kiểm' : '檢查方式圖片'} (${photos.length} 張)：</b>
              <div class="fqc-photo-list">
                ${photos.map((p, idx) => `
                  <div class="fqc-photo-card" style="cursor:pointer;" data-view-idx="${idx}">
                    <div class="fqc-photo-preview"><img src="${h(p.src)}" alt=""></div>
                    ${p.note ? `<div class="fqc-photo-meta"><small data-i18n-skip="true">${h(p.note)}</small></div>` : ''}
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
          <div class="fqc-readonly-products">
            <b>${vi ? 'Sản phẩm áp dụng' : '包含產品'} (${(item.productCodes || []).length} 項)：</b>
            <div class="fqc-item-products-tags">
              ${(item.productCodes || []).map(code => `<code>${h(code)}</code>`).join(' ')}
            </div>
          </div>
        </div>
        <footer>
          <button type="button" class="button signal" data-close>${vi ? 'Đóng' : '關閉'}</button>
        </footer>
      </div>
    `);
    let closePhoto;
    const closeView=()=>{closePhoto?.();closeModal(overlay);};
    overlay.querySelectorAll('[data-close]').forEach(b => b.onclick = closeView);
    overlay.querySelectorAll('[data-view-idx]').forEach(card => {
      card.onclick = guardWorking(card,() => {if(!authorizedView||authorizedView.current()){closePhoto?.();closePhoto=openPhotoViewer(item, Number(card.dataset.viewIdx));}});
    });
    return closeView;
  }

  function openItemModal(id = '', preselectCode = '', focusRule = false, readOnly = false) {
    if(readOnly&&document.querySelector('.fqc-modal-overlay'))return;
    const formActor=identity(),formActorId=formActor?.id,formGeneration=library().workflow?.generation,formVersionId=editable()?.id;
    const formCurrent=()=>overlay.isConnected&&identity()===formActor&&formActor?.id===formActorId&&library().workflow?.generation===formGeneration&&editable()?.id===formVersionId;
    const assertFormCurrent=()=>{if(!formCurrent())throw Error('DEPENDENCY_CHANGED_RECONFIRM');if(library().workflow?.pendingId||transport().permission('edit')===false)throw Error('PENDING_OR_PERMISSION_LOCKED');};
    const baseVersion=readOnly?selected():editable();if(!baseVersion)return;
    const version = {...clone(baseVersion),snapshot:editable()?.id===baseVersion.id?localSnapshot():clone(baseVersion.snapshot)}, errors = errorRows(version, categoryName(version)), items = version.snapshot.items, existing = items.find(item => item.id === id), error = errors.find(item => item.id === (existing?.errorId || ui.selectedErrorId)) || errors[0]; if (!error) return;
    const newId = `fqc-item:${crypto.randomUUID()}`;
    const productCodes = new Set(existing?.productCodes || []); if (preselectCode) productCodes.add(preselectCode);
    const products = effectiveProducts(error.category), checkNo = existing ? existing.checkNo : nextCheckNo(error, items);
    const currentMedia = clone(existing?.mediaItems || []).map(m => ({ ...m, id: m.id || (`fqc-media:${crypto.randomUUID()}`), note: m.note || '' }));
    const initialMediaJSON=JSON.stringify(currentMedia),initialEquipmentId=existing?.equipmentId||'';
    const vi = isVi();
    const currentRule = existing ? getItemRule(existing) : { cadence: 'none' };

    let selectedEqId = existing?.equipmentId || '';
    let selectedEq = getCachedEquipment(selectedEqId) || existing?.equipmentSnapshot || null;
    const legacyTool = !selectedEqId && existing?.tool && !/^(Mắt|目視|Kiểm tra bằng mắt)/i.test(existing.tool) ? existing.tool : '';
    let initialToolType = legacyTool ? '' : 'visual';
    if (selectedEqId) {
      initialToolType = 'equipment';
    }
    let toolType = initialToolType;

    const overlay = modal(`<form class="fqc-modal-form fqc-item-form"><header><h2>${readOnly ? (vi ? 'Xem hạng mục kiểm tra (chỉ đọc)' : '查看檢查項目（唯讀）') : existing ? (vi ? 'Sửa hạng mục kiểm tra' : '修改檢查項目') : (vi ? 'Thêm hạng mục kiểm tra mới' : '新增檢查項目')}${readOnly ? ' · '+h(checkNo) : ''}</h2><button type="button" class="button ghost" data-close>${vi ? 'Quay lại' : '返回'}</button></header><div class="fqc-modal-body">
      <div class="fqc-form-grid">
        <div class="fqc-field"><label class="fqc-label">${vi ? 'Mã lỗi' : '錯誤代碼'}</label><select name="errorId" class="fqc-select">${errors.map(item => `<option value="${h(item.id)}" ${item.id === error.id ? 'selected' : ''}>${h(item.code)} · ${h(item.name)}</option>`).join('')}</select></div>
        <div class="fqc-field"><label class="fqc-label" for="fqc-item-code">${vi ? 'Mã kiểm tra FQC' : 'FQC 檢查編號'}</label><input id="fqc-item-code" data-quality-item-code name="checkNo" value="${h(checkNo)}" ${readOnly?'readonly':''} data-i18n-skip="true" class="fqc-input"></div>
      </div>
      <div class="fqc-field" data-field-wrap="name"><label class="fqc-label">${vi ? 'Hạng mục kiểm tra' : '檢查項目'}</label><input name="name" value="${h(existing?.name || '')}" required data-i18n-skip="true" class="fqc-input"><div class="fqc-field-error" data-field-error="name"></div></div>
      <div class="fqc-field"><label class="fqc-label">${vi ? 'Mô tả phương pháp kiểm' : '檢查方式敘述'}</label><textarea name="description" data-i18n-skip="true" class="fqc-textarea">${h(existing?.description || '')}</textarea></div>

      <!-- 檢查工具與檢具選擇 -->
      <div class="fqc-field fqc-tool-picker-field">
        <label class="fqc-label">${vi ? 'Công cụ / Dụng cụ kiểm tra' : '檢查工具／設備'}</label>
        <div class="fqc-tool-radios">
          <label class="fqc-radio-item">
            <input type="radio" name="toolType" value="visual" ${toolType === 'visual' ? 'checked' : ''}>
            <span>👁 ${vi ? 'Kiểm tra bằng mắt' : '目視檢查（無工具）'}</span>
          </label>
          <label class="fqc-radio-item">
            <input type="radio" name="toolType" value="equipment" ${toolType === 'equipment' ? 'checked' : ''}>
            <span>🔧 ${vi ? 'Dụng cụ & Thiết bị đo' : '檢具與測試設備'}</span>
          </label>
        </div>
        ${legacyTool ? `<p class="fqc-legacy-tool-note">${vi ? 'Nội dung dụng cụ cũ' : '舊工具文字'}：<b>${h(legacyTool)}</b><br>${vi ? 'Vui lòng chọn Kiểm tra bằng mắt hoặc một thiết bị hợp lệ. Nếu chưa chọn, nội dung cũ sẽ được giữ lại khi lưu.' : '請改選「目視」或有效檢具；尚未選擇時儲存，會保留舊文字等待後續對應。'}</p>` : ''}
        <div id="fqc-tool-eq-block" style="${toolType === 'equipment' ? '' : 'display:none;'}">
          <div id="fqc-selected-eq-container">
            ${selectedEqCardHTML(selectedEq)}
          </div>
        </div>
      </div>
      <div class="fqc-photo-section">
        <div class="fqc-photo-head">
          <label class="fqc-label">${vi ? 'Ảnh phương pháp kiểm (nhiều ảnh, thêm mới không ghi đè)' : '檢查方式圖片（可多選，追加不覆蓋）'}</label>
          <input name="photos" id="fqc-file-input" type="file" accept="image/*" multiple>
        </div>
        <div id="fqc-modal-photo-list" class="fqc-photo-list"></div>
      </div>

      <!-- 一、標準狀態（獨立區塊） -->
      <div class="fqc-status-section">
        <label class="fqc-label">${vi ? 'Trạng thái tiêu chuẩn' : '標準狀態'}</label>
        <label class="fqc-check-card"><input type="checkbox" name="enabled" ${existing?.isEnabled !== false ? 'checked' : ''}><span class="fqc-check-text">${vi ? 'Kích hoạt tiêu chuẩn này (chỉ tiêu chuẩn được kích hoạt mới tính vào độ phủ sản phẩm)' : '啟用此標準（啟用之標準才計入產品有效覆蓋）'}</span></label>
      </div>

      <!-- 二、檢查規則卡片（單一有效規則） -->
      <div class="fqc-rule-card" id="fqc-rule-card-section">
        <div class="fqc-rule-card-head">
          <span class="fqc-label">${vi ? 'Quy tắc kiểm tra (chỉ 1 nhóm quy tắc)' : '檢查規則（每項限一組）'}</span>
          <small class="fqc-muted-hint">${vi ? 'Chọn 未設定, Theo lô hoặc Theo thời gian; mỗi hạng mục chỉ có 1 nhóm quy tắc' : '同一項目最多只能有一組有效規則，不能同時按批次及按時間'}</small>
        </div>
        <div class="fqc-rule-card-body">
          <div class="fqc-field" data-field-wrap="ruleCadence">
            <label class="fqc-label">${vi ? 'Cách kiểm tra' : '方式'}</label>
            <select name="ruleCadence" id="fqc-rule-cadence" class="fqc-select">
              <option value="none" ${currentRule.cadence === 'none' || currentRule.cadence === 'pending_confirmation' ? 'selected' : ''}>${vi ? 'Chưa thiết lập' : '未設定'}</option>
              <option value="batch" ${currentRule.cadence === 'batch' ? 'selected' : ''}>${vi ? 'Theo lô' : '按批次'}</option>
              <option value="time" ${currentRule.cadence === 'time' ? 'selected' : ''}>${vi ? 'Theo thời gian' : '按時間'}</option>
            </select>
          </div>

          <!-- 按批次區塊 -->
          <div id="fqc-batch-subwrap" class="fqc-rule-subwrap" style="${currentRule.cadence === 'batch' ? '' : 'display:none;'}">
            <div class="fqc-field" data-field-wrap="batchKind">
              <label class="fqc-label">${vi ? 'Cách lấy mẫu' : '取樣方式'}</label>
              <select name="batchKind" id="fqc-batch-kind" class="fqc-select">
                <option value="aql" ${currentRule.batchKind === 'aql' || !currentRule.batchKind ? 'selected' : ''}>AQL</option>
                <option value="fixed_count" ${currentRule.batchKind === 'fixed_count' ? 'selected' : ''}>${vi ? 'Số lượng cố định' : '固定件數'}</option>
                <option value="batch_quantity" ${currentRule.batchKind === 'batch_quantity' ? 'selected' : ''}>${vi ? 'Số lượng lô' : '批次數量'}</option>
                <option value="custom" ${currentRule.batchKind === 'custom' ? 'selected' : ''}>${vi ? 'Tùy chỉnh' : '自訂'}</option>
              </select>
            </div>

            <div id="fqc-batch-aql-wrap" class="fqc-field" data-field-wrap="aqlValue" style="${currentRule.cadence === 'batch' && (currentRule.batchKind === 'aql' || !currentRule.batchKind) ? '' : 'display:none;'}">
              <label class="fqc-label">${vi ? 'Giá trị AQL (ví dụ: 0.25, 0.4, 1.0)' : 'AQL 值（如 0.25, 0.4, 1.0）'}</label>
              <input type="text" name="aqlValue" id="fqc-batch-aql" class="fqc-input" value="${h(currentRule.aqlValue || '')}" placeholder="${vi ? 'Nhập giá trị AQL' : '請輸入 AQL 值'}" data-i18n-skip="true">
              <div class="fqc-field-error" data-field-error="aqlValue"></div>
            </div>

            <div id="fqc-batch-fixed-wrap" class="fqc-field" data-field-wrap="fixedCount" style="${currentRule.cadence === 'batch' && currentRule.batchKind === 'fixed_count' ? '' : 'display:none;'}">
              <label class="fqc-label">${vi ? 'Số mẫu mỗi lô (cái, số nguyên dương)' : '每批取樣件數（單位：件，須為正整數）'}</label>
              <div class="fqc-input-unit-wrap">
                <input type="number" min="1" step="1" name="fixedCount" id="fqc-batch-fixed" class="fqc-input" value="${h(currentRule.fixedCount || '')}" placeholder="5" data-i18n-skip="true">
                <span class="fqc-unit-tag">${vi ? 'cái' : '件'}</span>
              </div>
              <div class="fqc-field-error" data-field-error="fixedCount"></div>
            </div>

            <div id="fqc-batch-qty-wrap" class="fqc-field" data-field-wrap="batchQuantity" style="${currentRule.cadence === 'batch' && currentRule.batchKind === 'batch_quantity' ? '' : 'display:none;'}">
              <label class="fqc-label">${vi ? 'Mức số lượng lô (cái/lô)' : '批次數量基準（單位：件/批）'}</label>
              <div class="fqc-input-unit-wrap">
                <input type="number" min="1" step="1" name="batchQuantity" id="fqc-batch-qty" class="fqc-input" value="${h(currentRule.batchQuantity || '')}" placeholder="100" data-i18n-skip="true">
                <span class="fqc-unit-tag">${vi ? 'cái' : '件'}</span>
              </div>
              <div class="fqc-field-error" data-field-error="batchQuantity"></div>
            </div>

            <div id="fqc-batch-custom-wrap" class="fqc-field" data-field-wrap="customBatchText" style="${currentRule.cadence === 'batch' && currentRule.batchKind === 'custom' ? '' : 'display:none;'}">
              <label class="fqc-label">${vi ? 'Tên mục tùy chỉnh (bắt buộc)' : '自訂項目名稱（必填）'}</label>
              <input type="text" name="customBatchText" id="fqc-batch-custom" class="fqc-input" value="${h(currentRule.customBatchText || '')}" placeholder="${vi ? 'Nhập tên mục' : '請輸入自訂項目名稱'}" data-i18n-skip="true">
              <div class="fqc-field-error" data-field-error="customBatchText"></div>
              <label class="fqc-label">${vi ? 'Số lượng hoặc nội dung (bắt buộc)' : '對應數量或文字內容（必填）'}</label>
              <input type="text" name="customBatchValue" id="fqc-batch-custom-value" class="fqc-input" value="${h(currentRule.customBatchValue || '')}" placeholder="${vi ? 'Nhập số lượng hoặc nội dung' : '請輸入數量或文字內容'}" data-i18n-skip="true">
              <div class="fqc-field-error" data-field-error="customBatchValue"></div>
            </div>
          </div>

          <!-- 按時間區塊 -->
          <div id="fqc-time-subwrap" class="fqc-rule-subwrap" style="${currentRule.cadence === 'time' ? '' : 'display:none;'}">
            <div class="fqc-field" data-field-wrap="timeFrequency">
              <label class="fqc-label">${vi ? 'Tần suất' : '頻率'}</label>
              <select name="timeFrequency" id="fqc-time-frequency" class="fqc-select">
                <option value="weekly" ${currentRule.timeFrequency === 'weekly' ? 'selected' : ''}>${vi ? 'Hàng tuần' : '每週'}</option>
                <option value="monthly" ${currentRule.timeFrequency === 'monthly' || !currentRule.timeFrequency ? 'selected' : ''}>${vi ? 'Hàng tháng' : '每月'}</option>
                <option value="quarterly" ${currentRule.timeFrequency === 'quarterly' ? 'selected' : ''}>${vi ? 'Hàng quý' : '每季'}</option>
                <option value="half_yearly" ${currentRule.timeFrequency === 'half_yearly' ? 'selected' : ''}>${vi ? 'Nửa năm' : '每半年'}</option>
                <option value="yearly" ${currentRule.timeFrequency === 'yearly' ? 'selected' : ''}>${vi ? 'Hàng năm' : '每年'}</option>
                ${currentRule.timeFrequency === 'custom' ? `<option value="custom" selected disabled>${vi ? 'Giá trị cũ (chỉ đọc)' : '既有自訂（唯讀）'}</option>` : ''}
              </select>
            </div>

            <div id="fqc-time-custom-wrap" class="fqc-field" data-field-wrap="customTimeText" style="${currentRule.cadence === 'time' && currentRule.timeFrequency === 'custom' ? '' : 'display:none;'}">
              <label class="fqc-label">${vi ? 'Giữ nguyên giá trị cũ; chọn tần suất chuẩn để thay đổi' : '既有值保留；如需變更請選標準頻率'}</label>
              <input type="text" name="customTimeText" readonly id="fqc-time-custom" class="fqc-input" value="${h(currentRule.customTimeText || '')}" placeholder="${vi ? 'Nhập mô tả chu kỳ' : '請輸入自訂時間週期說明'}" data-i18n-skip="true">
              <div class="fqc-field-error" data-field-error="customTimeText"></div>
            </div>
          </div>
        </div>
      </div>

      <fieldset class="fqc-products-fieldset">
        <legend class="fqc-label">${vi ? 'Sản phẩm áp dụng' : '包含產品'}</legend>
        <div class="fqc-products">${products.map(product => `<label class="fqc-product-card"><input type="checkbox" name="product" value="${h(product.code)}" ${productCodes.has(product.code) ? 'checked' : ''}><div class="fqc-product-body"><div class="fqc-prod-head"><code class="fqc-prod-code">${h(product.code)}</code>${product.kind === 'semi-finished' ? `<span class="semi-tag">${vi ? 'Bán TP' : '半成品'}</span>` : ''}</div><div class="fqc-prod-name" data-i18n-skip="true">${h(product.name)}</div>${product.specification ? `<div class="fqc-prod-spec" data-i18n-skip="true">${h(product.specification)}</div>` : ''}</div></label>`).join('') || `<p class="fqc-empty-hint">${vi ? 'Nhóm này chưa có dữ liệu sản phẩm' : '此類別尚無產品主資料'}</p>`}</div>
      </fieldset>
      <div class="fqc-field"><label class="fqc-label">${vi ? 'Ghi chú' : '備註'}</label><textarea name="note" data-i18n-skip="true" class="fqc-textarea">${h(existing?.note || '')}</textarea></div>
      <p class="fqc-system-note">${vi ? 'Phiên bản' : '版本'} ${h(version.number)} · ${vi ? 'Tài khoản sửa' : '修改帳號'} ${h(actor().id)} · ${vi ? 'Thời gian lưu do máy chủ ghi nhận' : '儲存時間由伺服器完成後記錄'}</p>
    </div><footer><div class="fqc-modal-alert" role="alert"></div><button class="button signal" type="submit">${vi ? 'Hoàn tất chỉnh sửa' : '完成編輯'}</button><button type="button" class="button ghost" data-close>${vi ? 'Hủy' : '取消'}</button></footer></form>`);

    // Same field template and snapshot as Edit, but no edit handlers, form
    // ownership, upload or Save path is installed for a read-only view.
    if(readOnly){
      renderPhotoList();
      const form=overlay.querySelector('form');form.classList.add('fqc-item-readonly');
      form.onsubmit=event=>{event.preventDefault();return false;};
      for(const button of form.querySelectorAll('button'))if(!button.hasAttribute('data-close'))button.remove();
      for(const input of form.querySelectorAll('input,textarea,select')){input.disabled=true;input.setAttribute('aria-readonly','true');}
      overlay.querySelectorAll('[data-close]').forEach(button=>{button.textContent=vi?'Đóng':'關閉';button.onclick=()=>closeModal(overlay);});
      overlay.querySelector('[data-close]')?.focus();
      return overlay;
    }

    overlay.querySelectorAll('[data-close]').forEach(button => button.onclick = guardWorking(button,() => closeModal(overlay)));

    // 規則卡片切換處理
    const ruleCadenceSelect = overlay.querySelector('#fqc-rule-cadence');
    const batchSubwrap = overlay.querySelector('#fqc-batch-subwrap');
    const timeSubwrap = overlay.querySelector('#fqc-time-subwrap');
    const batchKindSelect = overlay.querySelector('#fqc-batch-kind');
    const batchAqlWrap = overlay.querySelector('#fqc-batch-aql-wrap');
    const batchFixedWrap = overlay.querySelector('#fqc-batch-fixed-wrap');
    const batchQtyWrap = overlay.querySelector('#fqc-batch-qty-wrap');
    const batchCustomWrap = overlay.querySelector('#fqc-batch-custom-wrap');
    const timeFreqSelect = overlay.querySelector('#fqc-time-frequency');
    const timeCustomWrap = overlay.querySelector('#fqc-time-custom-wrap');

    ruleCadenceSelect.onchange = guardWorking(ruleCadenceSelect,() => {
      const val = ruleCadenceSelect.value;
      batchSubwrap.style.display = val === 'batch' ? '' : 'none';
      timeSubwrap.style.display = val === 'time' ? '' : 'none';
      // The selected defaults may never have emitted a change event.
      batchKindSelect.onchange();
      timeFreqSelect.onchange();
      clearModalErrors(overlay);
    });

    batchKindSelect.onchange = guardWorking(batchKindSelect,() => {
      const kind = batchKindSelect.value;
      batchAqlWrap.style.display = kind === 'aql' ? '' : 'none';
      batchFixedWrap.style.display = kind === 'fixed_count' ? '' : 'none';
      batchQtyWrap.style.display = kind === 'batch_quantity' ? '' : 'none';
      batchCustomWrap.style.display = kind === 'custom' ? '' : 'none';
      clearModalErrors(overlay);
    });

    timeFreqSelect.onchange = guardWorking(timeFreqSelect,() => {
      timeCustomWrap.style.display = timeFreqSelect.value === 'custom' ? '' : 'none';
      clearModalErrors(overlay);
    });

    if (focusRule) {
      setTimeout(() => {
        const ruleCard = overlay.querySelector('#fqc-rule-card-section');
        if (ruleCard) {
          ruleCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          ruleCard.classList.add('highlight-rule');
          ruleCadenceSelect?.focus();
          setTimeout(() => ruleCard.classList.remove('highlight-rule'), 3000);
        }
      }, 100);
    }

    function renderPhotoList() {
      const container = overlay.querySelector('#fqc-modal-photo-list');
      if (!container) return;
      if (!currentMedia.length) {
        container.innerHTML = `<p class="fqc-no-photos">${vi ? 'Chưa tải lên ảnh phương pháp kiểm' : '尚未上傳檢查方式照片'}</p>`;
        return;
      }
      container.innerHTML = currentMedia.map((media, idx) => `
        <div class="fqc-photo-card" data-photo-index="${idx}">
          <div class="fqc-photo-preview">
            <img src="${h(media.src)}" alt="${h(media.name || `照片 ${idx + 1}`)}">
            <span class="fqc-photo-tag ${idx === 0 ? 'primary-tag' : ''}">${idx === 0 ? (vi ? 'Ảnh đầu' : '首圖') : `#${idx + 1}`}</span>
          </div>
          <div class="fqc-photo-meta">
            <input type="text" class="fqc-photo-note" data-photo-note="${idx}" value="${h(media.note || '')}" placeholder="${vi ? 'Ghi chú ảnh' : '照片備註'}" data-i18n-skip="true">
            <div class="fqc-photo-actions">
              ${idx > 0 ? `<button type="button" class="master-small" data-photo-primary="${idx}">${vi ? 'Đặt làm ảnh đầu' : '設為首圖'}</button><button type="button" class="master-small" data-photo-up="${idx}">▲ ${vi ? 'Lên' : '上移'}</button>` : ''}
              ${idx < currentMedia.length - 1 ? `<button type="button" class="master-small" data-photo-down="${idx}">▼ ${vi ? 'Xuống' : '下移'}</button>` : ''}
              <button type="button" class="master-small danger" data-photo-remove="${idx}">${vi ? 'Xóa ảnh' : '刪除照片'}</button>
            </div>
          </div>
        </div>
      `).join('');

      if(readOnly)return;
      container.querySelectorAll('[data-photo-note]').forEach(input => {
        input.oninput = guardWorking(input,e => {
          const i = Number(e.target.dataset.photoNote);
          if (currentMedia[i]) currentMedia[i].note = e.target.value;
        });
      });
      container.querySelectorAll('[data-photo-primary]').forEach(btn => {
        btn.onclick = guardWorking(btn,() => {
          const i = Number(btn.dataset.photoPrimary);
          const [moved] = currentMedia.splice(i, 1);
          currentMedia.unshift(moved);
          renderPhotoList();
        });
      });
      container.querySelectorAll('[data-photo-up]').forEach(btn => {
        btn.onclick = guardWorking(btn,() => {
          const i = Number(btn.dataset.photoUp);
          if (i > 0) {
            const temp = currentMedia[i - 1];
            currentMedia[i - 1] = currentMedia[i];
            currentMedia[i] = temp;
            renderPhotoList();
          }
        });
      });
      container.querySelectorAll('[data-photo-down]').forEach(btn => {
        btn.onclick = guardWorking(btn,() => {
          const i = Number(btn.dataset.photoDown);
          if (i < currentMedia.length - 1) {
            const temp = currentMedia[i + 1];
            currentMedia[i + 1] = currentMedia[i];
            currentMedia[i] = temp;
            renderPhotoList();
          }
        });
      });
      container.querySelectorAll('[data-photo-remove]').forEach(btn => {
        btn.onclick = guardWorking(btn,() => {
          const i = Number(btn.dataset.photoRemove);
          currentMedia.splice(i, 1);
          renderPhotoList();
        });
      });
    }

    renderPhotoList();

    overlay.querySelector('#fqc-file-input').onchange = guardWorking(overlay.querySelector('#fqc-file-input'),async e => {
      const files = [...(e.target.files || [])];
      try {
        for (const file of files) {
          assertFormCurrent();
          const src = await fileData(file);
          assertFormCurrent();
          currentMedia.push({ id: `fqc-media:${crypto.randomUUID()}`, name: file.name, type: file.type, src, note: '' });
          renderPhotoList();
        }
      } catch(error) { showModalAlert(overlay,'error',error.message||String(error)); }
      finally { e.target.value=''; }
    });

    overlay.querySelectorAll('input[name="toolType"]').forEach(r => {
      r.addEventListener('change', guardWorking(r,() => {
        toolType = r.value;
        const eqBlock = overlay.querySelector('#fqc-tool-eq-block');
        if (eqBlock) eqBlock.style.display = toolType === 'equipment' ? '' : 'none';
      }));
    });

    function bindEqCardActions() {
      const container = overlay.querySelector('#fqc-selected-eq-container');
      if (!container) return;
      container.querySelector('#fqc-pick-eq-trigger')?.addEventListener('click', guardWorking(container.querySelector('#fqc-pick-eq-trigger'),() => {
        openEquipmentPickerModal(selectedEqId, (chosenEq) => {
          selectedEq = chosenEq;
          selectedEqId = chosenEq.id;
          container.innerHTML = selectedEqCardHTML(selectedEq);
          bindEqCardActions();
        }).catch(error => toast(displayDraftError(error)));
      }));
      container.querySelector('#fqc-change-eq-trigger')?.addEventListener('click', guardWorking(container.querySelector('#fqc-change-eq-trigger'),() => {
        openEquipmentPickerModal(selectedEqId, (chosenEq) => {
          selectedEq = chosenEq;
          selectedEqId = chosenEq.id;
          container.innerHTML = selectedEqCardHTML(selectedEq);
          bindEqCardActions();
        }).catch(error => toast(displayDraftError(error)));
      }));
      container.querySelector('#fqc-clear-eq-trigger')?.addEventListener('click', guardWorking(container.querySelector('#fqc-clear-eq-trigger'),() => {
        selectedEq = null;
        selectedEqId = '';
        container.innerHTML = selectedEqCardHTML(null);
        bindEqCardActions();
      }));
    }
    bindEqCardActions();

    overlay.querySelectorAll('input, textarea, select').forEach(input => {
      input.addEventListener('input', guardWorking(input,() => {
        const wrap = input.closest('.fqc-field');
        if (wrap) {
          wrap.classList.remove('has-error');
          const err = wrap.querySelector('.fqc-field-error');
          if (err) { err.textContent = ''; err.classList.remove('show'); }
        }
      }));
    });

    ownFormWrite(overlay,version);
    overlay.querySelector('form').onsubmit = guardWorking(overlay.querySelector('form'),async event => {
      event.preventDefault();
      const module = await loadCodeOwner();
      if (!overlay.isConnected) return;
      if(!admitFormWrite(overlay))return;
      clearModalErrors(overlay);
      try { assertFormCurrent(); } catch(error) { showModalAlert(overlay,'error',error.message); return; }
      const form = new FormData(event.target);
      const approvedItems = approved()?.snapshot?.items || [];
      const code = window.readQualityItemCode(event.target.querySelector('[data-quality-item-code]'), existing?.id, existing?.checkNo, [...items, ...approvedItems].filter(row => !row.isDeleted && !row.deleted),
        value => module?.fqcCodeOwner('checkNo',value,existing?.id,items,approvedItems));
      if (code === null) return;
      const name = nativeFormValueText(form.get('name') || '').trim();
      if (!name) {
        showModalFieldError(overlay, 'name', vi ? 'Vui lòng nhập tên hạng mục kiểm tra' : '請輸入檢查項目名稱');
        return;
      }

      // 工具與設備驗證
      let finalTool = '';
      let finalEqId = null;
      let finalEqSnapshot = null;
      if (toolType === 'visual') {
        finalTool = vi ? 'Kiểm tra bằng mắt' : '目視檢查';
      } else if (toolType === 'equipment') {
        if (!selectedEqId || !selectedEq) {
          showModalAlert(overlay, 'error', vi ? 'Vui lòng chọn thiết bị đo hoặc chuyển sang kiểm tra bằng mắt' : '請選擇檢具設備，或切換為目視檢查');
          return;
        }
        finalEqId = selectedEqId;
        finalEqSnapshot = {
          id: selectedEq.id,
          assetCode: selectedEq.assetCode,
          pieceMark: selectedEq.pieceMark,
          name: displayName(selectedEq) || selectedEq.name || '',
          spec: selectedEq.spec || '',
          photoUrl: eqPhotoUrl(selectedEq),
          enabled: selectedEq.enabled !== false
        };
        finalTool = `${selectedEq.pieceMark || selectedEq.assetCode}`;
      } else if (legacyTool) {
        finalTool = legacyTool;
      } else {
        showModalAlert(overlay, 'error', vi ? 'Vui lòng chọn Kiểm tra bằng mắt hoặc một thiết bị hợp lệ' : '請選擇目視檢查或有效檢具設備');
        return;
      }

      // 檢查規則驗證
      const ruleCadence = nativeFormValueText(form.get('ruleCadence') || 'none');
      const batchKind = nativeFormValueText(form.get('batchKind') || 'aql');
      const aqlValue = nativeFormValueText(form.get('aqlValue') || '').trim();
      const fixedCount = nativeFormValueText(form.get('fixedCount') || '').trim();
      const batchQuantity = nativeFormValueText(form.get('batchQuantity') || '').trim();
      const customBatchText = typeof form.get('customBatchText') === 'string' ? form.get('customBatchText').trim() : '';
      const customBatchValue = typeof form.get('customBatchValue') === 'string' ? form.get('customBatchValue').trim() : '';
      const timeFrequency = nativeFormValueText(form.get('timeFrequency') || (currentRule.timeFrequency === 'custom' ? 'custom' : 'monthly'));
      const customTimeText = currentRule.timeFrequency === 'custom' ? (currentRule.customTimeText || '') : nativeFormValueText(form.get('customTimeText') || '').trim();

      let finalRule = { cadence: ruleCadence };

      if (ruleCadence === 'batch') {
        if (batchKind === 'aql') {
          if (!aqlValue) {
            showModalFieldError(overlay, 'aqlValue', vi ? 'Vui lòng nhập giá trị AQL' : '請輸入 AQL 值');
            return;
          }
          finalRule = { cadence: 'batch', batchKind: 'aql', aqlValue };
        } else if (batchKind === 'fixed_count') {
          const num = Number(fixedCount);
          if (!fixedCount || !Number.isInteger(num) || num <= 0) {
            showModalFieldError(overlay, 'fixedCount', vi ? 'Vui lòng nhập số mẫu là số nguyên dương' : '每批取樣件數須為正整數');
            return;
          }
          finalRule = { cadence: 'batch', batchKind: 'fixed_count', fixedCount: num };
        } else if (batchKind === 'batch_quantity') {
          const num = Number(batchQuantity);
          if (!batchQuantity || isNaN(num) || num <= 0) {
            showModalFieldError(overlay, 'batchQuantity', vi ? 'Vui lòng nhập số lượng lô hợp lệ' : '請輸入有效的批次數量基準');
            return;
          }
          finalRule = { cadence: 'batch', batchKind: 'batch_quantity', batchQuantity: num };
        } else if (batchKind === 'custom') {
          if (!customBatchText) {
            showModalFieldError(overlay, 'customBatchText', vi ? 'Vui lòng nhập tên mục tùy chỉnh' : '自訂項目名稱不可空白');
            return;
          }
          if (!customBatchValue) {
            showModalFieldError(overlay, 'customBatchValue', vi ? 'Vui lòng nhập số lượng hoặc nội dung' : '對應數量或文字內容不可空白');
            return;
          }
          finalRule = { cadence: 'batch', batchKind: 'custom', customBatchText, customBatchValue };
        }
      } else if (ruleCadence === 'time') {
        if (timeFrequency === 'custom') {
          if (currentRule.cadence !== 'time' || currentRule.timeFrequency !== 'custom' || customTimeText !== (currentRule.customTimeText || '')) {
            showModalFieldError(overlay, 'customTimeText', vi ? 'Chọn tần suất chuẩn; không sửa giá trị tùy chỉnh cũ' : '請選標準頻率；既有自訂值不可修改');
            return;
          }
          finalRule = clone(currentRule);
        } else {
          finalRule = { cadence: 'time', timeFrequency };
        }
      }

      const selectedProducts = form.getAll('product').map(String);
      const isEnabled = Boolean(form.get('enabled'));
      const note = nativeFormValueText(form.get('note') || '');
      const reason = existing?.reason || '';

      const release=lockFormWrite(overlay);
      const beforeSave = clone(version);
      const selectedError = errors.find(item => item.id === form.get('errorId')) || error;
      const value = version.snapshot.items.find(row=>row.id===existing?.id) || { id: newId, isDeleted: false };
      Object.assign(value, {
        checkNo: code, errorId: selectedError.id, category: selectedError.category, line: selectedError.line, name,
        description: nativeFormValueText(form.get('description') || ''),
        tool: finalTool,
        equipmentId: finalEqId,
        equipmentSnapshot: finalEqSnapshot,
        mediaItems: currentMedia, isEnabled,
        rule: finalRule,
        isMonthly: ruleCadence === 'time' && timeFrequency === 'monthly',
        isQuarterly: ruleCadence === 'time' && timeFrequency === 'quarterly',
        isYearly: ruleCadence === 'time' && timeFrequency === 'yearly',
        isCustomPeriod: ruleCadence === 'time' && timeFrequency === 'custom',
        customPeriodText: ruleCadence === 'time' && timeFrequency === 'custom' ? customTimeText : '',
        productCodes: selectedProducts, productRefs: productReferences(selectedProducts),
        reason, note
      });
      if(existing){
        const original=beforeSave.snapshot.items.find(row=>row.id===existing.id),keep=fields=>{for(const field of fields){if(Object.hasOwn(original,field))value[field]=clone(original[field]);else delete value[field];}};
        if(toolType===initialToolType&&selectedEqId===initialEquipmentId)keep(['tool','equipmentId','equipmentSnapshot']);
        if(JSON.stringify(finalRule)===JSON.stringify(currentRule))keep(['rule','isMonthly','isQuarterly','isYearly','isCustomPeriod','customPeriodText']);
        if(JSON.stringify(selectedProducts)===JSON.stringify(original.productCodes||[]))keep(['productCodes','productRefs','products']);
        if(JSON.stringify(currentMedia)===initialMediaJSON)keep(['mediaItems']);
      }
      if (!existing) version.snapshot.items.push(value);
      record(version, existing ? 'item-updated' : 'item-created', `${existing ? '修改' : '新增'}檢查項目 ${code}`, note);
      try {
        await persistForm(overlay,version);
        if(formCurrent()&&formWriteCurrent(overlay))closeModal(overlay);
      } catch (error) {
        if(!formWriteCurrent(overlay))return;
        Object.keys(version).forEach(key => delete version[key]);
        Object.assign(version, beforeSave);
        if(!library().workflow)localStorage.setItem(STORAGE, JSON.stringify(control));
        render();
        showModalAlert(overlay, 'error', error);
      } finally { release(); }
    });
  }
  function openPhotoViewer(item, initialIndex = 0) {
    const photos = item.mediaItems || [];
    if (!photos.length) return;
    let currentIndex = Math.max(0, Math.min(initialIndex, photos.length - 1));

    const overlay = document.createElement('div');
    overlay.className = 'fqc-modal-overlay fqc-viewer-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    function renderViewer() {
      const photo = photos[currentIndex];
      overlay.innerHTML = `<div class="fqc-modal fqc-viewer-modal">
        <header>
          <h2>圖片檢視 · ${h(item.checkNo)} <small>(${currentIndex + 1} / ${photos.length})</small></h2>
          <button type="button" class="button ghost" data-close>關閉 (Esc)</button>
        </header>
        <div class="fqc-viewer-stage">
          ${photos.length > 1 ? '<button type="button" class="fqc-viewer-nav prev" id="fqc-viewer-prev" title="上一張 (←)" aria-label="上一張">‹</button>' : ''}
          <div class="fqc-viewer-frame">
            <img src="${h(photo.src)}" alt="${h(photo.name || `照片 ${currentIndex + 1}`)}" class="fqc-viewer-img">
          </div>
          ${photos.length > 1 ? '<button type="button" class="fqc-viewer-nav next" id="fqc-viewer-next" title="下一張 (→)" aria-label="下一張">›</button>' : ''}
        </div>
        <footer class="fqc-viewer-footer">
          <div class="fqc-viewer-info" data-i18n-skip="true">
            <b>${h(photo.name || `照片 ${currentIndex + 1}`)}</b>
            ${photo.note ? `<p class="fqc-viewer-note">${h(photo.note)}</p>` : '<p class="fqc-viewer-note muted">無備註</p>'}
          </div>
          <div class="fqc-viewer-actions">
            ${photos.length > 1 ? '<button type="button" class="button ghost" id="fqc-viewer-btn-prev">上一張</button><button type="button" class="button ghost" id="fqc-viewer-btn-next">下一張</button>' : ''}
            <button type="button" class="button signal" data-close>關閉</button>
          </div>
        </footer>
      </div>`;

      overlay.querySelectorAll('[data-close]').forEach(btn => btn.onclick = closeViewer);
      overlay.querySelector('#fqc-viewer-prev')?.addEventListener('click', guardWorking(overlay.querySelector('#fqc-viewer-prev'),() => {
        currentIndex = (currentIndex - 1 + photos.length) % photos.length;
        renderViewer();
      }));
      overlay.querySelector('#fqc-viewer-next')?.addEventListener('click', guardWorking(overlay.querySelector('#fqc-viewer-next'),() => {
        currentIndex = (currentIndex + 1) % photos.length;
        renderViewer();
      }));
      overlay.querySelector('#fqc-viewer-btn-prev')?.addEventListener('click', guardWorking(overlay.querySelector('#fqc-viewer-btn-prev'),() => {
        currentIndex = (currentIndex - 1 + photos.length) % photos.length;
        renderViewer();
      }));
      overlay.querySelector('#fqc-viewer-btn-next')?.addEventListener('click', guardWorking(overlay.querySelector('#fqc-viewer-btn-next'),() => {
        currentIndex = (currentIndex + 1) % photos.length;
        renderViewer();
      }));
    }

    function keyHandler(e) {
      if (e.key === 'Escape') {
        closeViewer();
      } else if (e.key === 'ArrowLeft' && photos.length > 1) {
        currentIndex = (currentIndex - 1 + photos.length) % photos.length;
        renderViewer();
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        currentIndex = (currentIndex + 1) % photos.length;
        renderViewer();
      }
    }

    function closeViewer() {
      window.removeEventListener('keydown', keyHandler);
      overlay.remove();
      document.body.classList.remove('fqc-modal-open');
    }

    window.addEventListener('keydown', keyHandler);
    document.body.append(overlay);
    document.body.classList.add('fqc-modal-open');
    renderViewer();
    return closeViewer;
  }
  async function fileData(file) {
    const {prepareBrowserPhoto}=await import('./photo-policy.mjs?v=20261023-lossless1');
    const {blob}=await prepareBrowserPhoto(file);
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
  }
  function openExistingModal(productCode) {
    const version = {...clone(editable()),snapshot:localSnapshot()};
    const cat = categoryName(version);
    const allItems = itemRows(version, cat);
    const product = catalog().products.find(p => p.code === productCode) || {
      code: productCode,
      kind: 'product',
      name: productCode,
      specification: ''
    };

    const overlay = modal(`<form class="fqc-modal-form" id="fqc-batch-existing-form">
      <header>
        <h2>${isVi() ? 'Thêm vào hạng mục kiểm tra hiện có' : '加入既有檢查項目'}</h2>
        <button type="button" class="button ghost" data-close>${isVi() ? 'Quay lại' : '返回'}</button>
      </header>
      <div class="fqc-modal-body">
        <div class="fqc-modal-product-summary">
          <span class="prod-code"><code>${h(product.code)}</code></span>
          <span class="prod-name" data-i18n-skip="true">${h(product.name)}</span>
          ${product.specification ? `<span class="prod-spec" data-i18n-skip="true">${h(product.specification)}</span>` : ''}
          ${product.kind === 'semi-finished' ? '<span class="semi-tag">半成品</span>' : '<span class="kind-tag">成品</span>'}
        </div>
        <div class="fqc-modal-toolbar">
          <div class="fqc-selection-controls">
            <button type="button" class="button ghost master-small" id="fqc-select-all">${isVi() ? 'Chọn tất cả' : '全選'}</button>
            <button type="button" class="button ghost master-small" id="fqc-deselect-all">${isVi() ? 'Bỏ chọn tất cả' : '取消全選'}</button>
          </div>
          <div class="fqc-selection-count">
            ${isVi() ? 'Đã chọn' : '已選取'} <b id="fqc-selected-count">0</b> / ${allItems.length} ${isVi() ? 'mục' : '項'}
          </div>
        </div>
        <div class="fqc-batch-table-wrap">
          <table class="fqc-batch-table">
            <thead>
              <tr>
                <th class="fqc-batch-col-check"><input type="checkbox" id="fqc-batch-toggle-all" title="${isVi() ? 'Chọn tất cả' : '全選'}"></th>
                <th class="fqc-batch-col-no">${isVi() ? 'Mã kiểm tra FQC' : '完整檢查編號'}</th>
                <th class="fqc-batch-col-name">${isVi() ? 'Hạng mục kiểm tra' : '檢查名稱'}</th>
                <th class="fqc-batch-col-status">${isVi() ? 'Trạng thái' : '啟用狀態'}</th>
              </tr>
            </thead>
            <tbody>
              ${allItems.map(item => {
                const isAlreadyIncluded = (item.productCodes || []).includes(product.code);
                return `<tr class="fqc-batch-row ${isAlreadyIncluded ? 'selected-row' : ''}" data-item-id="${h(item.id)}">
                  <td class="fqc-batch-col-check">
                    <input type="checkbox" name="itemCheck" value="${h(item.id)}" ${isAlreadyIncluded ? 'checked' : ''}>
                  </td>
                  <td class="fqc-batch-col-no">
                    <code>${h(item.checkNo)}</code>
                  </td>
                  <td class="fqc-batch-col-name">
                    <span data-i18n-skip="true">${h(item.name)}</span>
                  </td>
                  <td class="fqc-batch-col-status">
                    <span class="fqc-status-badge ${item.isEnabled ? 'enabled' : 'disabled'}">
                      ${item.isEnabled ? (isVi() ? 'Kích hoạt' : '啟用') : (isVi() ? 'Vô hiệu hóa' : '停用')}
                    </span>
                  </td>
                </tr>`;
              }).join('') || `<tr><td colspan="4" class="fqc-empty-hint">${isVi() ? 'Nhóm sản phẩm này chưa có hạng mục kiểm tra nào' : '此類別尚無任何檢查項目'}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
      <footer>
        <div class="fqc-modal-alert" role="alert"></div>
        <button class="button signal" type="submit" id="btn-batch-add">${isVi()?'Hoàn tất chỉnh sửa':'完成編輯'}</button>
        <button type="button" class="button ghost" data-close>${isVi() ? 'Hủy' : '取消'}</button>
      </footer>
    </form>`);

    overlay.querySelectorAll('[data-close]').forEach(button => button.onclick = guardWorking(button,() => closeModal(overlay)));

    const checkInputs = Array.from(overlay.querySelectorAll('input[name="itemCheck"]'));
    const countEl = overlay.querySelector('#fqc-selected-count');
    const toggleAllMaster = overlay.querySelector('#fqc-batch-toggle-all');

    function updateCount() {
      const checkedCount = checkInputs.filter(cb => cb.checked).length;
      if (countEl) countEl.textContent = String(checkedCount);
      if (toggleAllMaster) {
        toggleAllMaster.checked = checkedCount > 0 && checkedCount === checkInputs.length;
        toggleAllMaster.indeterminate = checkedCount > 0 && checkedCount < checkInputs.length;
      }
      checkInputs.forEach(cb => {
        const row = cb.closest('tr');
        if (row) row.classList.toggle('selected-row', cb.checked);
      });
    }

    updateCount();

    overlay.querySelectorAll('.fqc-batch-row').forEach(row => {
      row.addEventListener('click', guardWorking(row,event => {
        if (event.target.tagName.toLowerCase() === 'input') return;
        const cb = row.querySelector('input[name="itemCheck"]');
        if (cb) {
          cb.checked = !cb.checked;
          updateCount();
        }
      }));
    });

    checkInputs.forEach(cb => {
      cb.addEventListener('change', guardWorking(cb,updateCount));
    });

    overlay.querySelector('#fqc-select-all')?.addEventListener('click', guardWorking(overlay.querySelector('#fqc-select-all'),() => {
      checkInputs.forEach(cb => cb.checked = true);
      updateCount();
    }));

    overlay.querySelector('#fqc-deselect-all')?.addEventListener('click', guardWorking(overlay.querySelector('#fqc-deselect-all'),() => {
      checkInputs.forEach(cb => cb.checked = false);
      updateCount();
    }));

    if (toggleAllMaster) {
      toggleAllMaster.addEventListener('change', guardWorking(toggleAllMaster,() => {
        const checked = toggleAllMaster.checked;
        checkInputs.forEach(cb => cb.checked = checked);
        updateCount();
      }));
    }

    ownFormWrite(overlay,version);
    overlay.querySelector('form').onsubmit = guardWorking(overlay.querySelector('form'),async event => {
      event.preventDefault();
      if(!admitFormWrite(overlay))return;
      clearModalErrors(overlay);
      const checkedIds = checkInputs.filter(cb => cb.checked).map(cb => cb.value);
      if (!checkedIds.length) {
        showModalAlert(overlay, 'error', isVi() ? 'Vui lòng chọn ít nhất một hạng mục kiểm tra' : '請至少勾選一個檢查項目');
        return;
      }

      const release=lockFormWrite(overlay);
      let _addedCount = 0;
      checkedIds.forEach(itemId => {
        const item = version.snapshot.items.find(it => it.id === itemId);
        if (!item) return;
        item.productCodes = item.productCodes || [];
        item.products = item.products || [];
        if (!item.productCodes.includes(product.code)) {
          item.productCodes.push(product.code);
          item.products.push({
            code: product.code,
            kind: product.kind || 'unresolved',
            name: product.name || '',
            specification: product.specification || ''
          });
          _addedCount++;
        }
      });

      record(version, 'items-batch-assigned', `將產品 ${product.code} 加入 ${checkedIds.length} 個既有檢查項目`, '');
      try {
        await persistForm(overlay,version);
        if(formWriteCurrent(overlay))closeModal(overlay);
      } catch (error) {
        if(!formWriteCurrent(overlay))return;
        showModalAlert(overlay, 'error', error.message || (isVi() ? 'Lưu thất bại' : '儲存失敗'));
      } finally { release(); }
    });
  }
  async function deleteError(id) {
    const version = editable(), error = version?.snapshot?.errors.find(item => item.id === id);
    if (!error) return;
    if (itemRows(version, error.category, id).length) return toast(isVi() ? 'Vui lòng xóa hoặc chuyển các hạng mục con trước' : '請先刪除或移轉所屬子項目');
    if (!confirm(isVi() ? `Xác nhận xóa mã lỗi ${error.code} - ${error.name}?` : `確定從草稿刪除錯誤代碼 ${error.code} · ${error.name}？`)) return;
    const beforeSave = clone(version);
    error.isDeleted = true;
    record(version, 'error-deleted', `刪除錯誤代碼 ${error.code}`, '');
    try {
      await persist(isVi() ? 'Mã lỗi đã xóa trong bản nháp' : '錯誤代碼已於草稿刪除');
    } catch (err) {
      Object.keys(version).forEach(key => delete version[key]);
      Object.assign(version, beforeSave);
      if(!library().workflow)localStorage.setItem(STORAGE, JSON.stringify(control));
      render();
      toast(displayDraftError(err));
    }
  }
  async function deleteItem(id) {
    const version = editable(), item = version?.snapshot?.items.find(value => value.id === id);
    if (!item) return;
    if (!confirm(isVi() ? `Xác nhận xóa hạng mục kiểm tra ${item.checkNo} - ${item.name}?` : `確定從草稿刪除檢查項目 ${item.checkNo} · ${item.name}？`)) return;
    const beforeSave = clone(version);
    item.isDeleted = true;
    record(version, 'item-deleted', `刪除檢查項目 ${item.checkNo}`, '');
    try {
      await persist(isVi() ? 'Hạng mục kiểm tra đã xóa trong bản nháp' : '檢查項目已於草稿刪除');
    } catch (err) {
      Object.keys(version).forEach(key => delete version[key]);
      Object.assign(version, beforeSave);
      if(!library().workflow)localStorage.setItem(STORAGE, JSON.stringify(control));
      render();
      toast(displayDraftError(err));
    }
  }
  function bind(element) {
    historyDisplayEpoch++;approvedHistoryView?.retire();approvedHistoryView=null;
    const sequence = ++mountSequence;navigationError=null;
    workspaceReady = () => false;
    hostElement = element;
    ensureControl();
    hostElement.innerHTML = html();
    const mounted = () => sequence === mountSequence && hostElement === element && fqcTabIsActive();
    return (async () => {
      const owned = currentReadOwner(mounted), client = transport();
      equipmentCache = null; equipmentCacheCurrent = () => false;
      masterCatalogCache = null; masterCatalogActor = ''; masterCatalogCurrent = () => false;
      const shared = await client.read();
      if (!owned()) return;
      if(typeof host.hasPermission==='function'&&(!host.hasPermission('ab.view')||!host.hasPermission('equipment.view')))throw Error(isVi()?'FQC cần quyền Xem AB và thiết bị để tải danh mục. Nhờ quản trị viên kiểm tra; hệ thống không tự cấp quyền.':'FQC 載入目錄需要 AB 與檢具查看權限。請管理者核對設定；系統不會自動授權。');
      // Both dependent routes authorize their own catalog. Retire the sibling
      // on failure so a late response cannot repopulate a failed mount.
      let loadingCatalogs = true;
      const catalogsCurrent = () => loadingCatalogs && owned();
      try {
        await Promise.all([loadMasterCatalog(catalogsCurrent),
          loadEquipmentCatalog({ force: true, isCurrent: catalogsCurrent })]);
      } finally {
        loadingCatalogs = false;
      }
      if (!owned()) return;
      adopt(shared);
      workspaceReady = currentReadOwner(mounted,false);
      render();
    })().catch(error => {
      if (!mounted()) return;
      navigationError=error;workspaceReady = () => false;
      equipmentCache = null; equipmentCacheCurrent = () => false;
      masterCatalogCache = null; masterCatalogActor = ''; masterCatalogCurrent = () => false;
      hostElement.innerHTML = `<section class="fqc-page"><p role="alert">${h(error.message)}</p><button id="fqc-load-retry">${isVi() ? 'Tải lại' : '重新載入'}</button></section>`;
      hostElement.querySelector('#fqc-load-retry').onclick = () => bind(hostElement);
    });
  }
  function fqcTabIsActive() {
    const content = document.querySelector('#data-content');
    // The tab is marked before SPA navigation pushes its URL. Its live host and
    // active data-tab marker are the source of truth during that transition.
    return hostElement === content && content?.isConnected && content.dataset.activeTab === 'quality-fqc';
  }
  function reviewHTML() {
    if(!sharedStateCurrent())return `<section class="quality-review" data-quality-review-state="loading"><p role="status">${isVi()?'Đang tải hồ sơ FQC…':'正在載入 FQC 案件…'}</p></section>`;
    const all = library().versions.filter(version => ['pending','approved','superseded'].includes(version.status)).slice().reverse();
    const pending = all.filter(version => version.status === 'pending');
    const current = all.find(version => version.status === 'approved');
    const history = all.filter(version => version !== current && version.status !== 'pending');
    const caseButton = version => `<button data-quality-review="${h(version.id)}"><b>FQC ${h(version.number)} · ${h(statusLabel(version.status))}</b><span>${h(version.creatorName)} · ${formatDate(version.submittedAt || version.updatedAt)}</span></button>`;
    return `<section class="quality-review" data-quality-review-state="ready"><div class="review-list"><h3>FQC · ${isVi()?'Chờ duyệt':'待確認'} ${pending.length}</h3>${[...pending,...(current?[current]:[])].map(caseButton).join('') || `<p>${isVi()?'Chưa có hồ sơ FQC':'目前沒有 FQC 審核紀錄'}</p>`}${history.length?`<details><summary>${isVi()?'Lịch sử':'歷史版本'} · ${history.length}</summary>${history.map(caseButton).join('')}</details>`:''}</div><div id="quality-review-detail" class="review-detail"></div></section>`;
  }
  function bindReview(panel) {
    if(!sharedStateCurrent()){
      const sequence=++reviewReadSequence,owned=currentReadOwner(()=>panel.isConnected&&sequence===reviewReadSequence);
      const loadingBody=panel.querySelector('#review-fqc')||panel;loadingBody.innerHTML=reviewHTML();
      return loadShared(owned).then(()=>{if(!owned())return;if(!sharedStateCurrent())throw Error('FQC_REVIEW_UNAVAILABLE');navigationError=null;refreshReviewUI(panel);}).catch(error=>{
        if(!owned())return;navigationError=error;
        const body=panel.querySelector('#review-fqc')||panel;
        body.innerHTML=`<section class="quality-review" data-quality-review-state="error"><p role="alert">${h(displayDraftError(error))}</p><button id="fqc-review-retry">${isVi()?'Tải lại hồ sơ FQC':'重新讀取 FQC 案件'}</button></section>`;
        body.querySelector('#fqc-review-retry').onclick=()=>{if(owned())return bindReview(panel);};
      });
    }
    panel.querySelectorAll('[data-quality-review]').forEach(button => button.onclick = () => {
      const version = library().versions.find(item => item.id === button.dataset.qualityReview);
      if (!version) return;
      const base = library().versions.find(item => item.id === version.baseVersionId);
      const detail = panel.querySelector('#quality-review-detail');
      const before = base?.snapshot;
      const baseLoaded = Array.isArray(before?.errors) && Array.isArray(before?.items);
      const after = version.snapshot;
      const canReview = version.status === 'pending' && (identity()?.role === 'admin'||typeof window.hasPermission==='function'&&(window.hasPermission('approval.approve')||window.hasPermission('approval.reject')));
      const canWithdraw = version.status === 'pending' && canWithdrawDraft();

      detail.innerHTML = `
        <h3>FQC ${h(version.number)} · ${h(statusLabel(version.status))}</h3>
        <p data-quality-base-state="${baseLoaded?'loaded':'unavailable'}">${isVi()?'Mã lỗi':'錯誤代碼'}：${baseLoaded?before.errors.filter(item => !item.isDeleted).length:'—'} → ${after.errors.filter(item => !item.isDeleted).length}<br>${isVi()?'Hạng mục kiểm tra':'檢查項目'}：${baseLoaded?before.items.filter(item => !item.isDeleted).length:'—'} → ${after.items.filter(item => !item.isDeleted).length}</p>
        ${baseLoaded?'':`<p role="status">${isVi()?'Chưa tải phiên bản cơ sở; chưa thể so sánh số lượng trước thay đổi.':'基準版本尚未載入，無法比較修改前數量。'}</p>`}
        <div class="quality-diff">
          ${[...(version.history || [])].reverse().map(item => {const entry=historyDisplay(item);return `<p><b>${h(entry.label)}</b><span>${entry.note ? h(entry.note) + ' · ' : ''}${h(entry.actor)} · ${formatDate(item.at)}</span></p>`;}).join('')}
        </div>
        ${version.reviewedAt?`<p>${isVi()?'Người duyệt':'確認者'}：${h(reviewActor(version)||'—')} · ${formatDate(version.reviewedAt)}${version.reviewComment?`<br>${isVi()?'Ý kiến':'審核意見'}：${h(version.reviewComment)}`:''}</p>`:''}
        ${canReview?`<label>${isVi()?'Ý kiến duyệt (không bắt buộc)':'審核意見（選填）'}<textarea id="quality-review-comment" rows="3"></textarea></label>`:''}
        <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;">
          ${canReview ? `
            <button id="quality-reject" class="button ghost">${isVi()?'Trả lại':'發回'}</button>
            <button id="quality-approve" class="button signal">${isVi()?'Duyệt':'確認'}</button>
          ` : ''}
          ${canWithdraw ? `
            <button id="quality-withdraw" class="button ghost">解除送審（恢復草稿）</button>
          ` : ''}
        </div>
      `;

      sharedClient?.gatePermissions?.();
      detail.querySelector('#quality-reject')?.addEventListener('click', async () => {
        if(library().workflow){await reviewShared('return',version,panel);return;}
        if (!confirm(`確定將 FQC ${version.number} 發回修改？將恢復同一草稿可繼續編輯。`)) return;
        version.status = 'draft';
        version.reviewedAt = now();
        version.reviewerId = actor().id;
        record(version, 'revision-requested', '主管發回修改', '');
        try {
          await persist('FQC 版本已發回修改');
          void window.RoutineEquipmentUI?.reconcilePendingReplacements?.();
          refreshReviewUI(panel);
        } catch (err) { toast(displayDraftError(err)); }
      });

      detail.querySelector('#quality-approve')?.addEventListener('click', async () => {
        if(library().workflow){await reviewShared('approve',version,panel);return;}
        if (!confirm(`確定核准並生效 FQC ${version.number}？`)) return;
        const old = approved();
        if (old && old.id !== version.id) old.status = 'superseded';
        version.status = 'approved';
        version.reviewerId = actor().id;
        version.reviewerName = actor().name;
        version.reviewedAt = now();
        version.reviewComment = detail.querySelector('#quality-review-comment')?.value?.trim() || '';
        library().activeVersionId = version.id;
        record(version, 'approved', '主管確認版本', version.reviewComment);
        try {
          await persist('FQC 版本已核准生效');
          void window.RoutineEquipmentUI?.reconcilePendingReplacements?.();
          refreshReviewUI(panel);
        } catch (err) { toast(displayDraftError(err)); }
      });

      detail.querySelector('#quality-withdraw')?.addEventListener('click', async () => {
        if(library().workflow){await reviewShared('withdraw',version,panel);return;}
        if (!confirm(`確定解除送審 FQC ${version.number}？將恢復同一草稿可繼續編輯。`)) return;
        version.status = 'draft';
        version.submittedAt = '';
        record(version, 'withdrawn', '解除送審，恢復草稿', '');
        try {
          await persist('FQC 已解除送審，恢復草稿可編輯');
          void window.RoutineEquipmentUI?.reconcilePendingReplacements?.();
          refreshReviewUI(panel);
        } catch (err) { toast(displayDraftError(err)); }
      });
    });
    panel.querySelector('[data-quality-review]')?.click();
  }

  function refreshReviewUI(panel) {
    const reviewRoot = panel.querySelector('.quality-review');
    if (reviewRoot) {
      reviewRoot.outerHTML = reviewHTML();
      // bindReview owns its read and error UI; retain its existing fire-and-forget completion.
      void bindReview(panel);
    }
    if (typeof render === 'function') render();
  }
  async function reviewShared(action,version,panel){try{
    const c=library().workflow.cases.find(c=>c.id===version.id);
    const answer=await window.VersionDraftUI.confirmReview({action:action==='return'?'reject':action,scope:'FQC · '+version.id,reason:panel.querySelector('#quality-review-comment')?.value||'',selfReview:action!=='withdraw'&&c?.actor.id===identity()?.id});
    if(!answer)return;
    await sharedAction(action,{caseId:version.id,...answer});refreshReviewUI(panel);
  }catch(error){toast(displayDraftError(error));}}

  function pendingCount() { return sharedStateCurrent()?ensureControl().libraries.fqc.versions.filter(version => version.status === 'pending').length:null; }
  let navigationError=null;
  let moduleDeparture;
  host.FQCMasterUI = { navigation:{get departure(){return moduleDeparture ||= unknownDeparture(window.VersionDraftUI.createDeparture({
    root:()=>hostElement,flow:()=>control?.libraries?.fqc?.workflow,
    context:()=>[sharedActor,mountSequence,library().workflow?.generation,ui.selectedVersionId,sharedClient?.permission('save'),sharedClient?.permission('edit')],
    current:()=>sharedActor===identity()?.id&&sharedStateCurrent(),
    busy:()=>ui.saving&&!comparisonCancellable()||[...document.querySelectorAll('.fqc-modal-overlay')].some(node=>formOwners.get(node)?.pending),
    unknown:()=>sharedClient?.hasUnknown()||!!matrixBatch?.pending,failed:()=>matrixRecoveryBlocked||!localRejection&&sharedClient?.hasSyncFailures(),
    local:()=>comparisonCancellable()||localDirty()||!!document.querySelector('.fqc-modal-overlay'),sharedOwned:()=>false,sharedDirty:()=>false,
    localReason:()=>isVi()?'Ở lại và chọn “Áp dụng thay đổi ma trận” hoặc Áp dụng trong biểu mẫu; Lưu không tự áp dụng.':'請留頁按矩陣「套用變更」或原表單「套用修改」；儲存不會代為套用。',
    canSave:()=>!!editable()&&!!canDraftAction('save'),canDiscard:()=>!!editable()&&sharedClient?.permission('edit')===true,
    save:()=>sharedAction('save'),dialogs:()=>[...document.querySelectorAll('.fqc-modal-overlay')],
    async discard(){if(approvedHistoryView?.blocked){historyDisplayEpoch++;approvedHistoryView.retire();approvedHistoryView=null;workspaceReady=currentReadOwner(fqcTabIsActive,false);sharedStateCurrent=currentReadOwner(()=>true,false);}cancelSaveComparison();for(const overlay of document.querySelectorAll('.fqc-modal-overlay'))closeModal(overlay);if(matrixDirty())await discardMatrixChoices();discardLocalEdits();},
  }));},requiresSave:()=>false,saveForDeparture:()=>sharedAction('save'),hasLocalChanges:localDirty,canLeave:()=>!ui.saving&&!localDirty()&&!document.querySelector('.fqc-modal-overlay'),error:()=>navigationError,reset(){historyDisplayEpoch++;approvedHistoryView?.retire();approvedHistoryView=null;cancelSaveComparison();beginGenerationConflict=null;localRejection=null;localSaveAttempt=null;matrixRecoverySession?.close();matrixRecoverySession=null;matrixBatch=null;matrixRecoveryContext='';matrixRecoveryBase='';matrixRecoveryReady=false;mountSequence++;reviewReadSequence++;sharedStateCurrent=()=>false;activeSharedAction=null;pendingCommandFeedback=null;ui.saving=false;workspaceReady=()=>false;hostElement=null;control=null;syncBase=null;syncGeneration=null;equipmentCache=null;equipmentCacheCurrent=()=>false;masterCatalogCache=null;masterCatalogCurrent=()=>false;ui.selectedVersionId='';ui.recoveryNotice=null;navigationError=null;}}, html, bind, reviewHTML, bindReview, pendingCount, get control() { return ensureControl(); } };
  host.FQCQualityAPI = {
    openAuthorizedItemView(version,itemId,current) {
      if(typeof current!=='function'||!current()||typeof version?.id!=='string'||!Array.isArray(version.snapshot?.items)||!Array.isArray(version.snapshot?.errors))throw Error('FQC_REFERENCE_VIEW_UNAVAILABLE');
      if(!version.snapshot.items.some(item=>item.id===itemId))throw Error('FQC_REFERENCE_ITEM_UNAVAILABLE');
      return openItemReadOnlyView(version.id,itemId,{version,current});
    },
    getEquipmentReferences(eqId) {
      const refs = [];
      const seen = new Set();
      if (!eqId) return refs;
      const ctrl = ensureControl();
      const lib = ctrl.libraries?.fqc;
      if (!Array.isArray(lib?.versions)) throw Error('EQUIPMENT_REFERENCE_CHECK_FAILED');
      const activeVerId = lib.activeVersionId;
      lib.versions.forEach(v => {
        if (!Array.isArray(v?.snapshot?.items)) throw Error('EQUIPMENT_REFERENCE_CHECK_FAILED');
        const items = v.snapshot.items;
        const errors = v.snapshot?.errors || [];
        const errorMap = new Map(errors.map(e => [e.id, e]));
        items.forEach(it => {
          if (!it.isDeleted && it.equipmentId === eqId) {
            const relationKey = `${v.id}:${it.id}`;
            if (seen.has(relationKey)) return;
            seen.add(relationKey);
            const err = errorMap.get(it.errorId);
            refs.push({
              moduleId: 'fqc',
              moduleName: 'FQC',
              versionId: v.id,
              versionNumber: v.number,
              status: v.status,
              isActive: v.id === activeVerId && v.status === 'approved',
              category: it.category,
              errorId: it.errorId,
              errorCode: err?.code || '',
              errorName: err?.name || '',
              itemId: it.id,
              checkNo: it.checkNo,
              itemName: it.name,
              isEnabled: it.isEnabled !== false
            });
          }
        });
      });
      return refs;
    },
    openItemView(versionId, itemId) {
      openItemReadOnlyView(versionId, itemId);
    },
    async transferEquipment({ sourceEquipmentId, targetEquipment, itemIds, targetDraftId }) {
      const owned=currentReadOwner();if(localDirty()||ui.saving)throw Error('LOCAL_CHANGES_PRESENT');const client=transport();let current=await client.read();if(!owned()||localDirty()||ui.saving)throw Error('FQC_OPERATION_CONTEXT_CHANGED');
      if(current.control?.workflow){
        if(document.querySelector('.fqc-modal-overlay'))throw Error('FORM_OPEN_APPLY_OR_CANCEL_FIRST');
        if(current.control.workflow.pendingId)throw Error('PENDING_LOCKED');
        if(!current.control.versions.some(v=>v.status==='draft'))current=await client.begin();
        if(targetDraftId&&!current.control.versions.some(v=>v.id===targetDraftId&&v.status==='draft'))throw Error('DRAFT_CHANGED_RECONFIRM');
        const patches=[],guards=[];
        for(const id of itemIds){const item=current.control.workflow.working.items.find(row=>row.id===id&&!row.isDeleted);if(!item||item.equipmentId!==sourceEquipmentId)throw Error('DEPENDENCY_CHANGED');
          const path=['items',{id},'equipmentId'];patches.push({op:'set',path,value:targetEquipment.id});guards.push({path,value:sourceEquipmentId});}
        const result=await client.command(current.control.workflow.generation,'apply',{patches,guards});if(!owned()||localDirty())throw Error('FQC_OPERATION_CONTEXT_CHANGED');adopt(result);
        window.dispatchEvent(new CustomEvent('fqc-equipment-references-updated'));
        return{success:true,results:itemIds.map(itemId=>({itemId,status:'applied'})),saved:false};
      }
      if (targetDraftId) throw Error('請先重新預覽草稿版本，避免覆蓋既有修改');
      if (await window.ProcessSync?.flush?.() !== true) throw Error('FQC 尚有未完成的同步');
      const endpoint = `/api/quality-equipment-replacement?sourceId=${encodeURIComponent(sourceEquipmentId)}`;
      const previewResponse = await fetch(endpoint, { cache: 'no-store' });
      const preview = await previewResponse.json();
      if (!previewResponse.ok) throw Error(preview.error || '檢具替換預覽失敗');
      const response = await fetch('/api/quality-equipment-replacement', {
        method: 'POST', headers: { ...window.ProcessSync?.platformHeaders?.(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'apply', baseRevision: preview.revision, moduleId: 'fqc',
          sourceEquipmentId, targetEquipmentId: targetEquipment.id, itemIds })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'FQC 替換失敗');
      await window.ProcessSync?.refresh?.();
      return { success: !result.results.some(row => row.status === 'conflict'), results: result.results };
    }
  };

  window.addEventListener('process-language-change',()=>{if(approvedHistoryView?.blocked){approvedHistoryView.relabel();return;}if(workspaceReady()&&!document.querySelector('.fqc-modal-overlay'))render();});
  window.addEventListener('process-shared-state-updated', () => {
    // No background path may install or render a partial mounting workspace.
    if (fqcTabIsActive() && !workspaceReady()) return;
    if (!identity()?.id || window.ProcessSync?.requiresReload) return;
    const owned = currentReadOwner(() => !fqcTabIsActive() || workspaceReady());
    if (library().workflow) {
      if (!localDirty()&&!ui.saving&&!sharedClient?.hasUnknown()&&!document.querySelector('.fqc-modal-overlay')) loadShared(()=>owned()&&!localDirty()&&!ui.saving&&!sharedClient?.hasUnknown()&&!document.querySelector('.fqc-modal-overlay')).then(() => {
        if (owned() && workspaceReady()) render();
      }).catch(error => { if (owned()) ui.lastError = error.message; });
      return;
    }
    control = read(STORAGE, null);
    equipmentCache = null; equipmentCacheCurrent = () => false;
    equipmentLoadError = null;
    if (workspaceReady()) {
      render();
      loadEquipmentCatalog({ force: true, isCurrent: owned }).then(() => {
        if (owned() && workspaceReady()) render();
      }).catch(() => { if (owned() && workspaceReady()) render(); });
    }
  });
  window.addEventListener('routine-equipment-updated', () => {
    if (fqcTabIsActive() && !workspaceReady()) return;
    equipmentCache = null; equipmentCacheCurrent = () => false;
    equipmentLoadError = null;
    if (workspaceReady()) {
      const owned = currentReadOwner(workspaceReady);
      loadEquipmentCatalog({ force: true, isCurrent: owned }).then(() => {
        if (owned()) render();
      }).catch(() => { if (owned()) render(); });
    }
  });
  window.addEventListener('fqc-equipment-references-updated', () => {
    document.querySelectorAll('[data-fqc-equipment-refs]').forEach(panel => {
      const overlay = panel.closest('.fqc-modal-overlay');
      if (overlay) void refreshEquipmentReferencePanel(overlay, panel.dataset.fqcEquipmentRefs);
    });
  });
})(window);
