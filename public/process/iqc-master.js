(function (host) {
  const displayDraftError = error => {
    const code=typeof error==='string'?error:error?.message;
    if(['RESULT_UNKNOWN_CHECK_BEFORE_RETRY','PREVIOUS_OPERATION_UNKNOWN','WORKFLOW_MUTATION_TIMEOUT_UNKNOWN'].includes(code))return t('尚未確認前次操作是否完成。請查詢結果，不要重複送出；目前輸入仍保留。','Chưa xác nhận thao tác trước đã hoàn tất. Hãy kiểm tra kết quả, không gửi lại; giữ nguyên đầu vào.');
    if(code==='PHOTO_UPLOAD_RESULT_UNKNOWN')return t('尚未確認照片上傳結果，已停止重送。工作稿尚未送出，輸入仍保留。','Chưa xác nhận kết quả tải ảnh; đã dừng gửi lại. Chưa gửi bản nháp; đầu vào được giữ lại.');
    if(code==='IQC_PHOTO_IDENTITY_RECHECK_REQUIRED')return t('照片識別在上傳後重疊，尚未送出工作稿。請再次儲存，以已確認的照片識別重新比較。','Mã ảnh trùng sau khi tải; chưa gửi bản nháp. Hãy lưu lại để so sánh bằng mã ảnh đã xác nhận.');
    if(code==='IQC_LOCAL_PHOTO_UNAVAILABLE')return t('本機照片已無法取得，尚未送出儲存。請重新開啟編輯器核對照片。','Không còn ảnh cục bộ; chưa gửi thao tác lưu. Hãy mở lại trình chỉnh sửa để kiểm tra ảnh.');
    if(code==='IQC_REVIVE_CREATE_REQUIRED')return t('恢復此項目需要新增權限，尚未送出任何儲存。輸入仍保留；可再次儲存並選擇對方的版本。','Khôi phục mục này cần quyền tạo; chưa gửi thao tác lưu. Đầu vào được giữ lại; bạn có thể lưu lại và chọn phiên bản của người khác.');
    return window.sharedDraftErrorMessage?.(error) ?? (typeof error === 'string' ? error : error?.message || String(error ?? ''));
  };
  const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const copy = value => JSON.parse(JSON.stringify(value));
  const formText = (form, key) => { const value = new FormData(form).get(key); return typeof value === 'string' ? value : ''; };
  const apiUrl = '/api/iqc';
  const photoUrl = '/api/iqc/photo';
  const ui = { search: '', supplier: '', category: '', partCode: '', errorId: '', versionId: '', openItems: new Set(), busy: false, preview: null, previewError: '' };
  let localBase=null,localSnapshot=null,localGeneration=null,localBeginReceipt=null,pendingLocalSave=false;
  // Files stay in document RAM; reset clears active previews and map entries.
  const localPhotos=new Map(),unknownPhotoFingerprints=new Set();
  function photoReferences(snapshot){return [...(snapshot?.parts||[]).flatMap(row=>row.photos||[]),...(snapshot?.items||[]).flatMap(row=>row.mediaItems||[])];}
  function clearLocalPhotos(){for(const entry of localPhotos.values())URL.revokeObjectURL(entry.preview);localPhotos.clear();}
  function pruneLocalPhotos(){const retained=new Set(photoReferences(localSnapshot).map(photo=>photo.id));for(const owner of editorOwners)if(!owner.terminal)for(const id of owner.photoIds||[])retained.add(id);for(const [id,entry]of localPhotos)if(!retained.has(id)){URL.revokeObjectURL(entry.preview);localPhotos.delete(id);}}
  function stagePhoto(file,owner){owner.assert();const actor=identity(),epoch=host.ProcessSync?.identityGeneration?.(),id='iqc-local-photo-'+crypto.randomUUID(),preview=URL.createObjectURL(file);try{owner.assert();if(identity()!==actor||host.ProcessSync?.identityGeneration?.()!==epoch)throw Error('DELIVERY_SUPERSEDED');localPhotos.set(id,{file,preview,actor,epoch,uploaded:null,uploadUnknown:false});(owner.photoIds ||=new Set()).add(id);return{id,src:preview,name:file.name};}catch(error){URL.revokeObjectURL(preview);throw error;}}
  function resolveLocalPhotos(snapshot){const next=copy(snapshot);for(const photo of photoReferences(next)){const entry=localPhotos.get(photo.id);if(entry?.uploaded){photo.id=entry.uploaded.id;photo.src=entry.uploaded.src;}}return next;}
  function localPhotoPins(snapshot){return new Map(photoReferences(snapshot).filter(photo=>localPhotos.has(photo.id)).map(photo=>{const entry=localPhotos.get(photo.id);return[photo.id,{entry,file:entry.file,preview:entry.preview}];}));}
  function photosCurrent(pins){return [...pins].every(([id,pin])=>localPhotos.get(id)===pin.entry&&pin.entry.file===pin.file&&pin.entry.preview===pin.preview&&pin.entry.actor===identity()&&pin.entry.epoch===host.ProcessSync?.identityGeneration?.());}
  async function prepareLocalPhotos(snapshot,isCurrent){
    const references=photoReferences(snapshot),pins=localPhotoPins(snapshot),current=()=>isCurrent()&&photosCurrent(pins);
    for(const photo of references){if(photo.id?.startsWith('iqc-local-photo-')&&!pins.has(photo.id))throw Error('IQC_LOCAL_PHOTO_UNAVAILABLE');}
    for(const [id,pin]of pins){const entry=pin.entry;if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');if(entry.uploadUnknown)throw Error('PHOTO_UPLOAD_RESULT_UNKNOWN');if(entry.uploaded)continue;
      const bytes=await pin.file.arrayBuffer();if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');const digest=await crypto.subtle.digest('SHA-256',bytes);if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');
      const fingerprint=JSON.stringify([identity()?.id,pin.file.type,pin.file.size,Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('')]);if(unknownPhotoFingerprints.has(fingerprint))throw Error('PHOTO_UPLOAD_RESULT_UNKNOWN');
      const headers={...host.ProcessSync?.platformHeaders?.(),'Content-Type':pin.file.type};if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');let dispatched=false,accepted=false;
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
      try{dispatched=true;const response=await fetch(photoUrl,{method:'PUT',headers,body:pin.file,signal:controller.signal}),data=await response.json();if(!response.ok||!/^[a-f0-9]{64}$/.test(data?.id||'')||data.url!==photoUrl+'?id='+data.id)throw Error(data?.error||'PHOTO_UPLOAD_FAILED');if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');entry.uploaded={id:data.id,src:data.url};accepted=true;
      }catch(error){if(dispatched&&!accepted){entry.uploadUnknown=true;unknownPhotoFingerprints.add(fingerprint);}throw error;}finally{clearTimeout(timer);}
      if(localPhotos.get(id)!==entry)throw Error('IQC_SAVE_COMPARISON_RETIRED');
    }
    if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');const resolved=resolveLocalPhotos(snapshot);for(const row of [...resolved.parts,...resolved.items]){const photos=row.photos||row.mediaItems||[];if(new Set(photos.map(photo=>photo.id)).size!==photos.length)throw Error('IQC_PHOTO_IDENTITY_RECHECK_REQUIRED');}return resolved;
  }
  let control = null, revision = null, root = null, reviewRoot = null;
  let sharedClient=null,sharedActor='',sharedClientOwner=null;let dialogBase=null,dialogGeneration=null,dialogBeginReceipt=null;
  let loadSequence=0,mountSequence=0,reviewBindSequence=0,readDenied=null,reviewContainer=null;
  let versionReadSequence=0,versionReadError=null,activeDeferredId='';
  // Private document-lifetime containment only: no reopen, serialize, discard or auto-apply.
  let historyDisplayEpoch=0,approvedHistoryView=null,approvedHistoryCache=null,uploadsInFlight=0;
  const historyAllowsMutation=()=>!approvedHistoryView?.blocked;
  const assertCurrentDisplay=()=>{if(!historyAllowsMutation())throw Error('APPROVED_HISTORY_READ_ONLY');};
  const guardWorking=(node,callback)=>{const displayEpoch=historyDisplayEpoch,page=root;return function(...args){if(displayEpoch!==historyDisplayEpoch||!historyAllowsMutation()||root!==page||!node.isConnected)return;return callback.apply(this,args);};};
  function retireApprovedHistory(){historyDisplayEpoch++;approvedHistoryView?.retire();approvedHistoryCache=null;}
  const editorOwners = new Set();
  function quarantineEditors() {
    for (const owner of editorOwners) owner.terminal = true;
    for (const owner of editorOwners) owner.detach();
  }
  host.addEventListener('process-delivery-invalidated', quarantineEditors);
  const photoViewerDisposers = new Set();
  function disposePhotoViewers() { const closing = Array.from(photoViewerDisposers); for (const close of closing) close(); }
  host.addEventListener('process-delivery-invalidated', disposePhotoViewers);
  function transport(){const actor=identity()?.id;if(!actor)throw Error('LOGIN_REQUIRED');
    const person=identity(),epoch=host.ProcessSync?.identityGeneration?.(),delivery=host.ProcessSync?.captureDelivery?.();
    if(sharedActor!==actor||sharedClientOwner?.person!==person||sharedClientOwner?.epoch!==epoch||sharedClient?.isRuntimeCurrent?.()===false||sharedClientOwner?.delivery&&host.ProcessSync?.isCurrentDelivery?.(sharedClientOwner.delivery)===false){sharedActor=actor;sharedClientOwner={person,epoch,delivery};sharedClient=window.createSharedDraftClient({iqcComparedSave:true,durableBegin:true,endpoint:apiUrl+'/workflow?caseMetadata=1',externalDurableBounded:{scope:'IQC'},allowUnknownDeparture:true,responseProjection:'iqc-edit-v1',legacyArchive:true,conditionalState:true,guardAccessResults:true,actorId:actor,headers:()=>({...window.ProcessSync?.platformHeaders?.(),'Content-Type':'application/json'}),permissionGates:{create:'#iqc-add-part,#iqc-add-error,[data-add-item],#iqc-list-add',edit:'#iqc-page [data-edit-item],#iqc-page [data-edit-error],#iqc-page [data-edit-part],#iqc-manage-suppliers,#iqc-manage-categories,#iqc-item-form button[type=submit],#iqc-error-form button[type=submit],#iqc-part-form button[type=submit],#iqc-list-save,#iqc-managed-rows [data-row-edit]',save:'#iqc-save',submit:'#iqc-submit',withdraw:'#iqc-withdraw,#iqc-review-withdraw',approve:'#iqc-review-approve',return:'#iqc-review-reject',history:'#iqc-case-history',delete:'#iqc-managed-rows [data-row-remove],#iqc-page [data-delete-item],#iqc-page [data-delete-error],#iqc-page [data-delete-part]'}});}
    return sharedClient;
  }
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function snapshotChanges(base,next,{localDisplay=false}={}){const patches=[],guards=[];
    for(const collection of ['categories','suppliers','parts','errors','items']){
      // Preserve first-match semantics and source order while avoiding quadratic ID scans.
      const indexed=base[collection].every(row=>typeof row.id==='string')&&next[collection].every(row=>typeof row.id==='string');
      const nextIds=indexed?new Set(next[collection].map(row=>row.id)):null,baseById=new Map();
      for(const old of indexed?base[collection]:[])if(!baseById.has(old.id))baseById.set(old.id,old);
      for(const old of base[collection])if(indexed?!nextIds.has(old.id):!next[collection].some(row=>row.id===old.id)){const path=[collection,{id:old.id}];patches.push({op:'remove',path});guards.push({path,value:old});}
      for(const row of next[collection]){const old=indexed?baseById.get(row.id):base[collection].find(value=>value.id===row.id);
        if(!old){patches.push({op:'insert',path:[collection],value:row});continue;}
        // Keep the selected card with its ID in page-local edits. The server derives the saved snapshot.
        const changedEquipment=localDisplay&&collection==='items'&&row.equipmentId!==old.equipmentId;
        for(const [field,value]of Object.entries(row))if((field!=='equipmentSnapshot'||changedEquipment)&&value!==undefined&&!equal(value,old[field])){
          const path=[collection,{id:row.id},field];patches.push({op:'set',path,value});
          guards.push({path,value:old[field]});
        }
      }
    }return{patches,guards};
  }
  const identity = () => window.ProcessSync?.identity || (typeof currentUser !== 'undefined' ? currentUser : null);
  const mayEdit = () => historyAllowsMutation() && !readDenied && !!identity() && (window.sharedDraftPermissionAllowed?.(sharedClient,'approval.submit')??true) && (typeof window.hasPermission !== 'function' || window.hasPermission('view:data'));
  const mayCreate=()=>mayEdit()&&sharedClient?.permission('create')===true;
  const mayDraftAction = action => historyAllowsMutation() && !readDenied && !!identity() && sharedClient?.permission(action)===true && (control?.workflow||mayEdit());
  const mayWithdraw = () => historyAllowsMutation() && !readDenied && !!identity() && (window.sharedDraftPermissionAllowed?.(sharedClient,'withdraw')??true) && (typeof window.hasPermission !== 'function' || window.hasPermission('view:data') || window.hasPermission('approval.withdraw'));
  const mayReview = (permission='approval.approve') => !readDenied && !!identity() && (window.sharedDraftPermissionAllowed?.(sharedClient,permission)??true) && (typeof window.hasPermission !== 'function' || window.hasPermission(permission));
  const lastEdit = version => [...(version?.history||[])].reverse().find(event=>!['submit','approve','reject','withdraw'].includes(event.action));
  const translations = new Map();
  const t = (zh, vi) => { translations.set(zh, vi); return document.documentElement.lang === 'vi' ? vi : zh; };
  const ruleKindLabel = rule => ({ all: t('每批檢查（舊格式）','Kiểm tra từng lô (định dạng cũ)'), aql: 'AQL', fixed_count: t('固定件數','Số mẫu cố định'), batch_quantity: t('批次數量','Số lượng lô'), week: t('週','Tuần'), month: t('月','Tháng'), quarter: t('季','Quý'), half_year: t('半年','Nửa năm'), year: t('年','Năm'), custom: rule.nameVi || t('自訂','Tùy chỉnh') })[rule.kind] || rule.kind;
  function switchLabels() {
    const toVi = document.documentElement.lang === 'vi';
    const pairs = [...translations].sort((a,b) => Math.max(b[0].length,b[1].length)-Math.max(a[0].length,a[1].length));
    for (const area of [root, ...document.querySelectorAll('.iqc-dialog-overlay,.iqc-lightbox')]) {
      if (!area?.isConnected) continue;
      for(const element of area.querySelectorAll('[placeholder],[title],[aria-label]'))for(const attr of ['placeholder','title','aria-label']){const value=element.getAttribute(attr);if(value===null)continue;const pair=pairs.find(([zh,vi])=>value===(toVi?zh:vi));if(pair)element.setAttribute(attr,toVi?pair[1]:pair[0]);}
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const skipped = node.parentElement?.closest('[data-i18n-skip]');
        if (skipped && skipped !== area) continue;
        let value = node.nodeValue;
        for (const [zh,vi] of pairs) value = value.split(toVi ? zh : vi).join(toVi ? vi : zh);
        if (node.nodeValue !== value) node.nodeValue = value;
      }
    }
    // Only refresh the new issue copy; keep open details and unsaved form nodes.
    root?.querySelectorAll('[data-iqc-pending-label]').forEach(node=>{node.textContent=pendingLabel(node.dataset.iqcPendingLabel);});
    root?.querySelectorAll('[data-iqc-pending-message]').forEach(node=>{node.textContent=pendingIssueMessage(node.dataset.iqcPendingMessage);});
  }
  window.addEventListener('process-language-change',()=>{switchLabels();approvedHistoryView?.relabel();});
  const status = value => ({ draft: t('草稿 · 未送審', 'Bản nháp · Chưa gửi'), pending: t('主管審核中', 'Đang chờ quản lý duyệt'), approved: t('已核准', 'Đã phê duyệt'), superseded: t('歷史核准', 'Bản đã duyệt trước') })[value] || value;
  const notice = message => { const toast = document.querySelector('#toast'); if (toast) { toast.textContent = message; toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 5000); } };
  const date = value => window.VersionDraftUI?.date(value) || '—';
  const selected = () => control?.versions.find(v => v.id === ui.versionId) || control?.versions.find(v => v.status === 'draft') || control?.versions.find(v => v.status === 'pending') || control?.versions.find(v => v.id === control.activeVersionId) || control?.versions[0] || null;
  const active = () => control?.versions.find(v => v.id === control.activeVersionId) || null;
  const draft = () => selected()?.status === 'draft' ? selected() : null;
  const snap = () => (selected()?.status==='draft'&&localSnapshot)||selected()?.snapshot || { categories: [], suppliers: [], parts: [], errors: [], items: [] };
  const name = (rows, id) => rows.find(item => item.id === id)?.nameVi || '';
  function nameIndex(rows) {
    if(!rows.every(row=>typeof row.id==='string'))return id=>name(rows,id);
    const first=new Map();for(const row of rows)if(!first.has(row.id))first.set(row.id,row.nameVi);
    return id=>first.get(id)||'';
  }
  function sharedStatus(){const flow=control?.workflow;if(!flow)return '';
    const saved=flow.saved,unsaved=!!localSnapshot,sharedUnsaved=!saved||!equal(flow.working,saved.content);
    return `<section class="iqc-panel" id="iqc-shared-status" role="status"><b>${t('共用範圍：IQC 全庫','Phạm vi chung: toàn bộ IQC')}</b> · ${flow.pendingId?t('待審鎖定','Khóa chờ duyệt'):unsaved?t('本機修改 · 尚未保存','Thay đổi cục bộ · chưa lưu'):sharedUnsaved?t('已同步 · 尚未手動儲存','Đã đồng bộ · chưa lưu thủ công'):t('已儲存','Đã lưu')}<br>${saved?`${t('儲存者','Người lưu')}: ${h(saved.actor.name)} · ${h(date(saved.at))} · ${h(saved.id)}`:t('尚無成功儲存快照','Chưa có bản chụp lưu thành công')}</section>`;
  }

  function unknownMessage(error) {
    return error?.status===404?t('尚未找到原操作收據，仍無法確認是否寫入；請稍後再查詢，不要重送。','Chưa tìm thấy biên nhận gốc; chưa thể xác nhận đã ghi. Kiểm tra lại sau, không gửi lại.'):displayDraftError(error);
  }
  function operationStatus(){
    return sharedClient?.hasUnknown()&&!ui.busy?`<section class="iqc-panel iqc-alert" role="alert" id="iqc-operation-status"><p>${sharedClient?.confirmedOperation?.()?t('原操作收據已確認；草稿／權限讀回尚未完成。請查原結果，不要重送。','Đã xác nhận biên nhận gốc; chưa đọc xong bản nháp / quyền. Kiểm tra kết quả gốc, không gửi lại.'):t('上次操作結果不明，請查詢原操作結果；不會重新送出。','Kết quả thao tác trước chưa rõ; kiểm tra thao tác gốc, không gửi lại.')}</p><button type="button" class="button ghost" id="iqc-operation-check">${t('查詢結果','Kiểm tra kết quả')}</button><p data-iqc-operation-message></p></section>`:'';
  }
  let operationCheck=null;
  async function checkOperation(owner){
    assertCurrentDisplay();
    owner?.assert();if(ui.busy||operationCheck)throw Error('OPERATION_IN_PROGRESS');
    const client=transport(),actor=identity(),epoch=host.ProcessSync?.identityGeneration?.(),mount=mountSequence,delivery=host.ProcessSync?.captureDelivery?.(),displayEpoch=historyDisplayEpoch;
    const assert=()=>{owner?.assert();if(displayEpoch!==historyDisplayEpoch||!historyAllowsMutation()||client!==sharedClient||actor!==identity()||epoch!==host.ProcessSync?.identityGeneration?.()||mount!==mountSequence||host.ProcessSync?.requiresReload||delivery&&host.ProcessSync?.isCurrentDelivery?.(delivery)===false)throw Error('DELIVERY_SUPERSEDED');};
    const recoveringBegin=client.hasUnknownBegin?.()===true;
    const queryLoad=loadSequence,queryDenied=readDenied,pauses=new Map(['receipt','state'].map(kind=>[kind,client.readDenialVersion?.(kind)]));
    const flight=(async()=>{
      let recovered;try{recovered=await client.resolveUnknown();}
      catch(error){
        let owned=false;try{assert();owned=loadSequence===queryLoad&&readDenied===queryDenied;}catch{/* A stale query cannot quarantine a newer owner/load. */}
        if(owned&&client.permission('view')===false&&['receipt','state'].some(kind=>client.readDenialVersion?.(kind)!==pauses.get(kind)&&[401,403].includes(client.readPauseState?.(kind)?.status)))denyRead(error);
        throw error;
      }
      assert();if(recoveringBegin){if(localSnapshot){localBeginReceipt ||= copy(recovered.receipt);localGeneration ??= localBeginReceipt.generation;}if(dialogBase){dialogBeginReceipt ||= copy(recovered.receipt);dialogGeneration ??= dialogBeginReceipt.generation;}if(owner){owner.beginReceipt ||= copy(recovered.receipt);owner.generation ??= owner.beginReceipt.generation;}}const reread=await load({assert});assert();if(pendingLocalSave&&!recoveringBegin){if(typeof pendingLocalSave==='object')settleLocalSave(pendingLocalSave,reread);else{localBase=null;localSnapshot=null;localGeneration=null;localBeginReceipt=null;pendingLocalSave=false;}}pruneLocalPhotos();render();
    })();
    operationCheck=flight;try{return await flight;}finally{if(operationCheck===flight)operationCheck=null;}
  }

  function renderReadDenied() {
    if(!readDenied)return false;
    const message=displayDraftError(readDenied)+(readDenied.operationAcknowledged?' · '+t('操作已確認；重新讀取遭拒，沒有重送。','Thao tác đã xác nhận; đọc lại bị từ chối, không gửi lại.'):'');
    for(const node of new Set([root,reviewRoot]))if(node?.isConnected){
      node.innerHTML=`<section class="iqc-panel iqc-alert" role="alert">${h(message)} <button id="iqc-read-retry">${t('重新載入','Tải lại')}</button></section>`;
      const button=node.querySelector('#iqc-read-retry');if(button)button.onclick=async()=>{try{if(node===reviewRoot&&reviewContainer)await bindReview(reviewContainer);else {await load();render();}}catch(error){notice(displayDraftError(error));renderReadDenied();}};
    }
    return true;
  }
  function denyRead(error){
    readDenied=error;navigationError=error;quarantineEditors();disposePhotoViewers();renderReadDenied();
  }
  const completeSnapshot=value=>value&&['categories','suppliers','parts','errors','items'].every(key=>Array.isArray(value[key]));
  function validateIqcPayload(data,permissionsRequired){
    const value=data.control,flow=value?.workflow,projection=data.iqcProjection;
    const deferred=projection?.version===1&&projection.activeVersionId===value?.activeVersionId&&flow?.active?.id===value?.activeVersionId;
    const deferredVersion=version=>deferred&&version?.id===value.activeVersionId&&version.snapshotDeferred==='iqc-active-v1'&&!Object.hasOwn(version,'snapshot');
    if(projection&&(!deferred||!Array.isArray(value?.versions)||value.versions.filter(version=>version?.id===value.activeVersionId).length!==1||!deferredVersion(value.versions.find(version=>version?.id===value.activeVersionId))||flow.active.contentDeferred!=='iqc-active-v1'||Object.hasOwn(flow.active,'content'))||!Number.isInteger(data.revision)||value?.schemaVersion!==1||!['versions','issues','reservedErrorCodes','reservedCheckNos'].every(key=>Array.isArray(value[key]))||!value.versions.every(version=>completeSnapshot(version?.snapshot)||deferredVersion(version))||flow&&(typeof flow.generation!=='string'||!flow.generation||!Number.isInteger(flow.revision)||!Object.hasOwn(flow,'saved')||!completeSnapshot(flow.working)||!(completeSnapshot(flow.active?.content)||deferred&&flow.active.contentDeferred==='iqc-active-v1'&&!Object.hasOwn(flow.active,'content'))||flow.saved&&!completeSnapshot(flow.saved.content)||!Array.isArray(flow.cases))){const error=Error('IQC 載入失敗');denyRead(error);throw error;}
    if(permissionsRequired){if(!['view','edit','save','submit','withdraw','approve','return','history','delete'].every(key=>typeof data.permissions?.[key]==='boolean')){const error=Object.assign(Error('IQC_PERMISSION_PAYLOAD_INVALID'),{status:403});denyRead(error);throw error;}if(data.permissions.view!==true){const error=Object.assign(Error('FORBIDDEN'),{status:403});denyRead(error);throw error;}}
  }
  async function hydrateVersion(id,selectionCurrent=()=>true){
    const version=control?.versions.find(v=>v.id===id);if(!version||!version.snapshotDeferred&&id!==activeDeferredId)return;
    const displayEpoch=historyDisplayEpoch,sequence=++versionReadSequence,ownedControl=control,ownedRevision=revision,actor=identity(),epoch=window.ProcessSync?.identityGeneration?.(),delivery=window.ProcessSync?.captureDelivery?.(),generation=loadSequence;
    const current=()=>historyAllowsMutation()&&displayEpoch===historyDisplayEpoch&&sequence===versionReadSequence&&control===ownedControl&&revision===ownedRevision&&loadSequence===generation&&identity()===actor&&(typeof epoch!=='number'||window.ProcessSync?.identityGeneration?.()===epoch)&&!window.ProcessSync?.requiresReload&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery)!==false)&&selectionCurrent();
    versionReadError=null;
    try{
      const data=await transport().version(id,{isCurrent:current,requireAcceptedAccess:true});if(!current())return;
      if(data.revision!==ownedRevision||data.activeVersionId!==id||data.generation!==ownedControl.workflow?.generation||data.version?.id!==id)throw Error('IQC_VERSION_CHANGED_RELOAD');
      if(!['view','edit','save','submit','withdraw','approve','return','history','delete'].every(key=>typeof data.permissions?.[key]==='boolean')||data.permissions.view!==true)throw Object.assign(Error('IQC_PERMISSION_PAYLOAD_INVALID'),{status:403});
      if(!completeSnapshot(data.version.snapshot))throw Object.assign(Error('IQC_VERSION_PAYLOAD_INVALID'),{status:403});
      const {contentDeferred:_deferred,...activeMetadata}=ownedControl.workflow.active;
      control={...ownedControl,versions:ownedControl.versions.map(v=>v.id===id?data.version:v),workflow:{...ownedControl.workflow,active:{...activeMetadata,content:copy(data.version.snapshot)}}};
      versionReadError=null;navigationError=null;
    }catch(error){if(!current())return;if(error.status===401||error.status===403)denyRead(error);else {versionReadError=error;navigationError=error;}throw error;}
  }
  async function selectVersion(id){
    assertCurrentDisplay();
    if(ui.busy||document.querySelector('.iqc-dialog-overlay,.iqc-lightbox')){notice(t('請先完成或關閉目前編輯，再切換版本。','Hoàn tất hoặc đóng cửa sổ sửa trước khi đổi phiên bản.'));render();return;}
    versionReadSequence++;versionReadError=null;ui.versionId=id;ui.partCode='';ui.errorId='';
    if(id===activeDeferredId){control={...control,versions:control.versions.map(v=>{if(v.id!==id)return v;const {snapshot:_snapshot,...metadata}=v;return{...metadata,snapshotDeferred:'iqc-active-v1'};})};}
    render();
    try{await hydrateVersion(id,()=>ui.versionId===id);if(ui.versionId===id)render();}catch(error){if(ui.versionId===id){render();notice(displayDraftError(error));}}
  }
  async function retrySelectedVersion(){
    assertCurrentDisplay();
    if(ui.busy||document.querySelector('.iqc-dialog-overlay,.iqc-lightbox'))return;
    if(versionReadError?.message!=='IQC_VERSION_CHANGED_RELOAD'){await selectVersion(selected().id);return;}
    const id=ui.versionId,sequence=++versionReadSequence;
    const owner={assert(){if(sequence!==versionReadSequence||ui.versionId!==id||document.querySelector('.iqc-dialog-overlay,.iqc-lightbox'))throw Error('DELIVERY_SUPERSEDED');}};
    versionReadError=null;
    try{await load(owner);if(ui.versionId===id)render();}catch(error){if(ui.versionId===id&&error.message!=='DELIVERY_SUPERSEDED'){versionReadError=error;render();notice(displayDraftError(error));}}
  }
  let activePost=null,activeSaveComparison=null;
  const comparisonCancellable=()=>activeSaveComparison?.phase==='comparing'||activeSaveComparison?.phase==='preparing'&&activeSaveComparison.dispatched?.()===false;
  function cancelSaveComparison(){
    if(!comparisonCancellable())return;
    const attempt=activeSaveComparison;if(attempt.retireBegin&&attempt.retireBegin()!==true)return;attempt.cancelled=true;attempt.close?.();attempt.cancel(false);activeSaveComparison=null;
    if(activePost===attempt.operation){activePost=null;ui.busy=false;}
  }
  host.addEventListener('process-delivery-invalidated',cancelSaveComparison);
  const saveJSON=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  const saveEqual=(a,b)=>saveJSON(a)===saveJSON(b);
  // Draft inputs are JSON snapshots. Most comparisons keep the same property order.
  // Still compare the contents on every check, including in-place edits while awaiting I/O.
  function captureSaveInput(value) {
    const original = JSON.stringify(value);
    return current => JSON.stringify(current) === original || saveEqual(current, JSON.parse(original));
  }
  const saveCollections=['categories','suppliers','parts','errors','items'];
  const saveFields={categories:['nameVi'],suppliers:['nameVi'],parts:['nameVi','specificationVi','categoryId','supplierIds','photos','isEnabled','isDeleted'],errors:['code','nameVi','isDeleted'],items:['checkNo','nameVi','toolVi','methodVi','rules','isEnabled','inspectionSpecVi','inspectionMode','equipmentId','mediaItems','isDeleted']};
  function saveReadSnapshot(data){
    validateIqcPayload(data,true);
    const flow=data.control.workflow,drafts=data.control.versions.filter(v=>v.status==='draft');
    if(flow?.pendingId||data.control.versions.some(v=>v.status==='pending'))throw Error('PENDING_LOCKED');
    if(drafts.length!==1)throw Error('IQC_SAVE_AUTHORITY_REQUIRED');
    const snapshot=flow?.working||drafts[0].snapshot;
    if(flow&&(flow.scope!=='iqc'||!saveEqual(snapshot,drafts[0].snapshot)))throw Error('IQC_SAVE_AUTHORITY_REQUIRED');
    for(const key of saveCollections)if(!Array.isArray(snapshot?.[key])||snapshot[key].some(row=>!row||typeof row.id!=='string'||!row.id)||new Set(snapshot[key].map(row=>row.id)).size!==snapshot[key].length)throw Error('IQC_SAVE_AUTHORITY_REQUIRED');
    return snapshot;
  }
  // Stable rule IDs prove record independence; frequency fields on one rule
  // remain atomic. Supplier IDs are membership cells with an explicit primary.
  function orderedListPlan(before,local,peer,suppliers=false){
    const wrap=rows=>suppliers?rows.map(id=>({id})):rows,valid=rows=>Array.isArray(rows)&&rows.every(row=>suppliers?typeof row==='string'&&row:row&&typeof row.id==='string'&&row.id)&&new Set(rows.map(row=>suppliers?row:row.id)).size===rows.length;
    if(![before,local,peer].every(valid))return null;
    const a=wrap(before),b=wrap(local),c=wrap(peer),ids=rows=>rows.map(row=>row.id),originals=ids(a),localIds=ids(b),peerIds=ids(c),old=new Map(a.map(row=>[row.id,row])),mine=new Map(b.map(row=>[row.id,row])),remote=new Map(c.map(row=>[row.id,row]));
    const moved=rows=>!saveEqual(ids(rows).filter(id=>old.has(id)),originals.filter(id=>rows.some(row=>row.id===id))),localMoved=moved(b),peerMoved=moved(c),common=new Set(localIds.filter(id=>remote.has(id))),sharedOrder=rows=>ids(rows).filter(id=>common.has(id));
    const inside=rows=>rows.some((row,index)=>!old.has(row.id)&&rows.slice(index+1).some(value=>old.has(value.id))),sharedNew=localIds.some(id=>!old.has(id)&&remote.has(id));
    const localPrimary=suppliers&&localIds[0]!==originals[0],peerPrimary=suppliers&&peerIds[0]!==originals[0],primaryConflict=localPrimary&&peerPrimary&&localIds[0]!==peerIds[0],wholeOrderConflict=(((localMoved||inside(b))&&(peerMoved||inside(c))||sharedNew)&&!saveEqual(sharedOrder(b),sharedOrder(c)))||(suppliers&&localPrimary&&peerPrimary&&localIds[0]!==peerIds[0]);
    const principals=new Set([localIds[0],peerIds[0]]),tailBase=originals.filter(id=>!principals.has(id)&&mine.has(id)&&remote.has(id)),tailSet=new Set(tailBase),tailOrders=[localIds,peerIds].map(list=>list.filter(id=>tailSet.has(id))),tailMoved=tailOrders.map(list=>!saveEqual(list,tailBase)),sharedTail=new Set([...tailBase,...localIds.filter(id=>!old.has(id)&&remote.has(id)&&!principals.has(id))]),sharedTailOrders=[localIds,peerIds].map(list=>list.filter(id=>sharedTail.has(id)));
    const tailConflict=tailMoved.every(Boolean)&&!saveEqual(...tailOrders)||sharedTail.size>tailBase.length&&!saveEqual(...sharedTailOrders),orderConflict=suppliers?primaryConflict||tailConflict:wholeOrderConflict;
    // Deletion depends on this ID's relative position, not every peer reorder.
    // The separate primary check still guards a newly selected supplier.
    const peerMovedId=id=>originals.some((other,index)=>remote.has(other)&&(index<originals.indexOf(id))!==(peerIds.indexOf(other)<peerIds.indexOf(id))),changes=[];
    for(const row of a)if(!mine.has(row.id)&&remote.has(row.id))changes.push({id:row.id,value:null,conflict:!saveEqual(row,remote.get(row.id))||peerMovedId(row.id)});
    for(const row of b){const prior=old.get(row.id),current=remote.get(row.id);if(prior&&saveEqual(prior,row)&&((!localMoved&&!(localPrimary&&row.id===localIds[0]))||current))continue;if(current&&saveEqual(current,row))continue;changes.push({id:row.id,value:row,conflict:!!prior&&!current||!!current&&(!prior||!saveEqual(prior,current))});}
    const reorder=(rows,choice,accepted)=>{
      if(suppliers&&accepted===undefined){
        const byId=new Map(rows.map(row=>[row.id,row])),primarySide=localPrimary&&(!primaryConflict||choice==='mine')?0:1,tailSide=tailConflict?(choice==='mine'?0:1):tailMoved[0]?0:1,lists=[localIds,peerIds],primary=lists[primarySide],secondary=lists[1-primarySide],newTail=id=>!old.has(id)&&!principals.has(id),order=primary.filter(id=>byId.has(id)&&!newTail(id));let index=0;
        // A primary choice controls its dependent positions only. Stable tail
        // order is compared separately and keeps the other side's sole change.
        for(let at=0;at<order.length;at++)if(tailSet.has(order[at]))order[at]=tailOrders[tailSide][index++];
        const insert=(sequence,include)=>{for(let at=0;at<sequence.length;at++){const id=sequence[at];if(!include(id)||!byId.has(id)||order.includes(id))continue;const next=sequence.slice(at+1).find(value=>order.includes(value));if(next===undefined)order.push(id);else order.splice(order.indexOf(next),0,id);}};
        insert(secondary,id=>!newTail(id));insert(lists[tailSide],newTail);insert(lists[1-tailSide],newTail);
        for(const id of byId.keys())if(!order.includes(id))order.push(id);
        if(byId.has(primary[0])){order.splice(order.indexOf(primary[0]),1);order.unshift(primary[0]);}return order.map(id=>byId.get(id));
      }
      const preferLocal=accepted!==undefined||localMoved&&(!orderConflict||choice==='mine')||localPrimary&&(!orderConflict||choice==='mine'),primary=accepted|| (preferLocal?localIds:peerIds),secondary=accepted?peerIds:preferLocal?peerIds:localIds;
      return orderListRows(rows,primary,secondary,suppliers,originals);
    };
    const restoreOrder=(rows,reference)=>{const current=ids(rows);if(!suppliers)return orderListRows(rows,reference,current,false,originals);const result=orderListRows(rows,current,current,true,originals),wanted=reference.filter(id=>tailSet.has(id)&&result.some(row=>row.id===id));if(localPrimary){const index=result.findIndex(row=>row.id===reference[0]);if(index<0){if(reference[0]!==undefined||result.length)throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');}else result.unshift(...result.splice(index,1));}let at=0;if(tailMoved[0])for(let index=0;index<result.length;index++)if(tailSet.has(result[index].id)){const id=wanted[at++],row=rows.find(value=>value.id===id);if(!row)throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');result[index]=row;}return result;};
    return{changes,orderConflict,localMoved,localPrimary,localIds,originals,wrap,unwrap:rows=>suppliers?rows.map(row=>row.id):rows,reorder,restoreOrder};
  }
  function orderListRows(rows,primary,secondary,primaryMatters=false,originals=[]){
    const byId=new Map(rows.map(row=>[row.id,row])),ordered=primary.filter(id=>byId.has(id));
    for(let n=0;n<secondary.length;n++){const id=secondary[n];if(!byId.has(id)||ordered.includes(id))continue;const next=secondary.slice(n+1).find(value=>ordered.includes(value));if(next!==undefined)ordered.splice(ordered.indexOf(next),0,id);else{const previous=secondary.slice(0,n).reverse().find(value=>ordered.includes(value));if(originals.includes(id)&&previous!==undefined)ordered.splice(ordered.indexOf(previous)+1,0,id);else ordered.push(id);}}
    for(const id of byId.keys())if(!ordered.includes(id))ordered.push(id);
    if(primaryMatters&&byId.has(primary[0])){const at=ordered.indexOf(primary[0]);ordered.splice(at,1);ordered.unshift(primary[0]);}
    return ordered.map(id=>byId.get(id));
  }
  function applyListChange(rows,change){const at=rows.findIndex(row=>row.id===change.id);if(change.value===null){if(at>=0)rows.splice(at,1);}else if(at>=0)rows[at]=copy(change.value);else rows.push(copy(change.value));}
  // Pin touched late IDs to the accepted prefix, while untouched peer order
  // and membership stay at the newest readback. No write is retried here.
  function settleOrderedList(original,local,sent,latest,suppliers=false){
    const delta=orderedListPlan(original,local,original,suppliers),intent=orderedListPlan(original,local,latest,suppliers),authority=orderedListPlan(sent,latest,sent,suppliers);if(!delta||!intent||!authority)throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');
    const next=copy(delta.wrap(latest)),basis=copy(delta.wrap(latest)),accepted=delta.wrap(sent);
    for(const change of delta.changes){if(!delta.originals.includes(change.id)&&next.some(row=>row.id===change.id)&&!accepted.some(row=>row.id===change.id))throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');applyListChange(next,change);applyListChange(basis,{...change,value:accepted.find(row=>row.id===change.id)||null});}
    if(delta.localMoved||delta.localPrimary){if(delta.localIds.some(id=>accepted.some(row=>row.id===id)&&!next.some(row=>row.id===id)))throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');return{next:delta.unwrap(intent.reorder(next,'mine')),base:delta.unwrap(delta.restoreOrder(basis,accepted.map(row=>row.id)))};}
    return{next:delta.unwrap(intent.reorder(next,'mine')),base:delta.unwrap(basis)};
  }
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
      if(old&&current){if(old.src!==row.src||old.src!==current.src)return null;for(const field of new Set([...Object.keys(old),...Object.keys(row),...Object.keys(current)])){if(['id','src'].includes(field)||saveEqual(old[field],row[field]))continue;changes.push({id:row.id,value:row,fields:[field],conflict:!saveEqual(current[field],old[field])&&!saveEqual(current[field],row[field]),originals});}}
      else changes.push({id:row.id,value:row,conflict:!!old&&!current||!!current&&(!old||!saveEqual(current,old)),originals});
    }
    return changes;
  }
  function applyPhotoChange(rows,change){
    const index=rows.findIndex(row=>row.id===change.id);if(change.value===null){if(index>=0)rows.splice(index,1);return;}
    if(index>=0){if(change.fields){for(const field of change.fields){if(Object.hasOwn(change.value,field))rows[index][field]=copy(change.value[field]);else delete rows[index][field];}}else rows[index]=copy(change.value);return;}
    const originalIndex=change.originals.indexOf(change.id);if(originalIndex<0){rows.push(copy(change.value));return;}
    const later=new Set(change.originals.slice(originalIndex+1)),originals=new Set(change.originals),position=rows.findIndex(row=>later.has(row.id)||!originals.has(row.id));rows.splice(position<0?rows.length:position,0,copy(change.value));
  }
  function compareLocalSave(base,local,latest){
    const units=[],conflicts=new Map(),reviveRoots=new Map(),latestById=Object.fromEntries(saveCollections.map(kind=>[kind,new Map(latest[kind].map(row=>[row.id,row]))]));
    const partsByCode=new Map();for(const part of latest.parts){const values=partsByCode.get(part.code)||[];values.push(part);partsByCode.set(part.code,values);}
    const conflict=(unit,key,label,unsupported=false)=>{unit.conflict=key;const previous=conflicts.get(key);conflicts.set(key,{label,unsupported:unsupported||previous?.unsupported});};
    for(const kind of saveCollections){
      if(!Array.isArray(base[kind])||!Array.isArray(local[kind])||new Set(base[kind].map(row=>row.id)).size!==base[kind].length||new Set(local[kind].map(row=>row.id)).size!==local[kind].length)throw Error('IQC_SAVE_AUTHORITY_REQUIRED');
      const localIds=new Set(local[kind].map(row=>row.id)),baseById=new Map(base[kind].map(row=>[row.id,row]));
      for(const before of base[kind])if(!localIds.has(before.id)){
        const peer=latestById[kind].get(before.id),unit={kind,id:before.id,remove:true};units.push(unit);
        if(!peer){unit.same=true;continue;}
        if(!['categories','suppliers'].includes(kind))conflict(unit,kind+':'+before.id, before.nameVi||before.id,true);
        else if(!saveEqual(before,peer))conflict(unit,kind+':'+before.id,before.nameVi||before.id);
      }
      for(const row of local[kind]){
        const before=baseById.get(row.id),peer=latestById[kind].get(row.id),label=row.nameVi||row.id;
        if(!before){const unit={kind,id:row.id,row,insert:true};units.push(unit);if(peer){if(saveEqual(row,peer))unit.same=true;else conflict(unit,kind+':'+row.id,label,true);}continue;}
        const fields=saveFields[kind].filter(field=>row[field]!==undefined&&!saveEqual(row[field],before[field]));
        const groups=[];for(const field of fields){const group=kind==='items'&&['inspectionMode','equipmentId'].includes(field)?['inspectionMode','equipmentId']:[field];if(!groups.some(value=>value[0]===group[0]))groups.push(group);}
        for(const group of groups){
          const photoField=kind==='parts'&&group[0]==='photos'?'photos':kind==='items'&&group[0]==='mediaItems'?'mediaItems':null,photos=photoField&&peer?photoChanges(before[photoField],row[photoField],peer[photoField]):null;
          if(photos){if(peer.isDeleted&&!photos.length)photos.push({id:null,value:null,originals:[],noop:true});for(const photo of photos){const unit={kind,id:row.id,row,fields:group,photo};units.push(unit);if(photo.conflict)conflict(unit,kind+':'+row.id+':'+photoField+':'+photo.id,label+' · '+(photo.value?.name||photo.id));}continue;}
          const listField=kind==='items'&&group[0]==='rules'?'rules':kind==='parts'&&group[0]==='supplierIds'?'supplierIds':null,plan=listField&&peer?orderedListPlan(before[listField],row[listField],peer[listField],listField==='supplierIds'):null;
          if(plan){for(const change of plan.changes){const unit={kind,id:row.id,row,fields:group,listChange:change,listPlan:plan};units.push(unit);if(change.conflict)conflict(unit,kind+':'+row.id+':'+listField+':'+change.id,label+' · '+change.id);}
            const unit={kind,id:row.id,row,fields:group,listOrder:plan,orderKey:kind+':'+row.id+':'+listField+':order'};units.push(unit);if(plan.orderConflict)conflict(unit,unit.orderKey,label+' · '+t('順序／第一供應商','Thứ tự / nhà cung cấp chính'));continue;
          }
          const unit={kind,id:row.id,row,fields:group};units.push(unit);const values=value=>Object.fromEntries(group.map(field=>[field,value?.[field]]));
          if(!peer||peer.isDeleted){if(group[0]==='isDeleted'&&row.isDeleted===true){unit.same=true;continue;}conflict(unit,kind+':'+row.id+':removed',label+' · '+t('對方已刪除','Đã xóa ở bản chung'),true);continue;}
          if(saveEqual(values(row),values(peer))){unit.same=true;continue;}
          if(group[0]==='isDeleted'&&row.isDeleted===true?!saveEqual(peer,before):!saveEqual(values(peer),values(before)))conflict(unit,kind+':'+row.id+':'+group[0],label+' · '+group.join(' / '));
        }
      }
    }
    function revivalChain(kind,row){
      const chain=[];
      const parentPart=code=>{const rows=partsByCode.get(code)||[];if(rows.length!==1)throw Error('IQC_STRUCTURE_RECHECK_REQUIRED');return rows[0];};
      if(!row||!['parts','errors','items'].includes(kind))throw Error('IQC_STRUCTURE_RECHECK_REQUIRED');
      const add=(key,value)=>{if(value.isDeleted===true)chain.push({collection:key,id:value.id,tombstone:copy(value)});};add(kind,row);
      if(kind==='items'){const error=latestById.errors.get(row.errorId);if(!error||error.partCode!==row.partCode)throw Error('IQC_STRUCTURE_RECHECK_REQUIRED');add('errors',error);add('parts',parentPart(row.partCode));}
      else if(kind==='errors')add('parts',parentPart(row.partCode));
      return chain;
    }
    for(const unit of units){if(unit.remove||unit.insert||unit.row.isDeleted===true)continue;const row=latestById[unit.kind].get(unit.id);
      if(!row||!['parts','errors','items'].includes(unit.kind))continue;
      try{const chain=revivalChain(unit.kind,row);if(!chain.length)continue;
        const id=unit.kind+':'+unit.id+':removed';unit.same=false;unit.conflict=id;conflicts.set(id,{label:(unit.row.nameVi||unit.id)+' · '+t('對方已刪除項目或所屬資料','Mục hoặc dữ liệu cha đã bị xóa'),unsupported:false});
        reviveRoots.set(unit.kind+':'+unit.id,{collection:unit.kind,id:unit.id,row:copy(row),chain});
      }catch{conflict(unit,unit.kind+':'+unit.id+':removed',unit.row.nameVi||unit.id,true);}
    }
    const validReferences=next=>{const categories=new Set(next.categories.map(row=>row.id)),suppliers=new Set(next.suppliers.map(row=>row.id)),parts=new Set(next.parts.map(row=>row.code)),errors=new Map(next.errors.map(row=>[row.id,row.partCode]));return next.parts.every(part=>(!part.categoryId||categories.has(part.categoryId))&&part.supplierIds.every(id=>suppliers.has(id)))&&next.errors.every(error=>parts.has(error.partCode))&&next.items.every(item=>errors.get(item.errorId)===item.partCode&&parts.has(item.partCode));};
    function materialize(choice,check=true){
      const next=copy(latest),nextById=Object.fromEntries(saveCollections.map(kind=>[kind,new Map(next[kind].map(row=>[row.id,row]))])),reviveRows=new Map(),roots=[];
      if(choice==='mine')for(const root of reviveRoots.values()){roots.push({collection:root.collection,id:root.id,row:copy(root.row)});for(const entry of root.chain){reviveRows.set(entry.collection+':'+entry.id,entry);nextById[entry.collection].get(entry.id).isDeleted=false;}}
      for(const unit of units){if(unit.listOrder)continue;if(unit.same||unit.conflict&&choice==='theirs')continue;
        if(unit.conflict&&conflicts.get(unit.conflict).unsupported){if(check)throw Error('IQC_STRUCTURE_RECHECK_REQUIRED');continue;}
        if(unit.remove){next[unit.kind]=next[unit.kind].filter(row=>row.id!==unit.id);continue;}
        if(unit.insert){next[unit.kind].push(copy(unit.row));continue;}
        const row=nextById[unit.kind].get(unit.id);if(!row||row.isDeleted){if(check)throw Error('IQC_STRUCTURE_RECHECK_REQUIRED');continue;}
        if(unit.photo){if(!unit.photo.noop)applyPhotoChange(row[unit.fields[0]],unit.photo);continue;}
        if(unit.listChange){const field=unit.fields[0],list=copy(unit.listPlan.wrap(row[field]));applyListChange(list,unit.listChange);row[field]=unit.listPlan.unwrap(list);continue;}
        for(const field of unit.fields)if(unit.row[field]!==undefined)row[field]=copy(unit.row[field]);
      }
      for(const unit of units.filter(value=>value.listOrder)){if(unit.conflict&&choice==='theirs'&&unit.conflict!==unit.orderKey)continue;const row=nextById[unit.kind].get(unit.id);if(!row||row.isDeleted)continue;const field=unit.fields[0];row[field]=unit.listOrder.unwrap(unit.listOrder.reorder(unit.listOrder.wrap(row[field]),choice));}
      if(check&&!validReferences(next))throw Error('IQC_STRUCTURE_RECHECK_REQUIRED');
      const changes=snapshotChanges(latest,next),revival=path=>path[2]==='isDeleted'&&reviveRows.has(path[0]+':'+path[1]?.id);
      return {snapshot:next,detail:{moduleAction:reviveRows.size?'save-local-revive-v1':'save-local-v1',patches:changes.patches.filter(patch=>!revival(patch.path)),guards:changes.guards.filter(guard=>!revival(guard.path)),...(reviveRows.size?{input:{reviveRows:[...reviveRows.values()],reviveRoots:roots}}:{})}};
    }
    // A peer's new reference must not disappear with a local catalog removal.
    const mine=materialize('mine',false).snapshot;
    for(const part of mine.parts){
      const missing=[...(!part.categoryId||mine.categories.some(row=>row.id===part.categoryId)?[]:[['categories',part.categoryId]]),...part.supplierIds.filter(id=>!mine.suppliers.some(row=>row.id===id)).map(id=>['suppliers',id])];
      for(const [kind,id]of missing)for(const unit of units)if(unit.kind===kind&&unit.id===id&&unit.remove||unit.kind==='parts'&&unit.id===part.id&&(unit.insert||unit.fields?.includes(kind==='categories'?'categoryId':'supplierIds')))conflict(unit,'reference:'+kind+':'+id,(part.nameVi||part.code)+' · '+t('關聯已變更','Liên kết đã đổi'),true);
    }
    return {conflicts:[...conflicts.values()],materialize};
  }
  function chooseSaveConflicts(conflicts,attempt){
    return new Promise(resolve=>{
      const overlay=document.createElement('div');overlay.className='iqc-dialog-overlay';
      overlay.innerHTML=`<section class="iqc-dialog" role="dialog" aria-modal="true" aria-labelledby="iqc-save-choice-title"><h2 id="iqc-save-choice-title">${t('選擇衝突處理方式','Chọn cách xử lý xung đột')}</h2><p>${t('一次處理所有衝突，沒有衝突的雙方修改都會保留。','Áp dụng một lựa chọn cho tất cả xung đột. Giữ các thay đổi không xung đột.')}</p><ul>${conflicts.map(value=>`<li>${h(value.label)}${value.unsupported?' · '+h(t('結構需重新核對，不會自動復原','Cần kiểm tra cấu trúc; không tự khôi phục')):''}</li>`).join('')}</ul><div class="iqc-actions"><button type="button" class="button" data-iqc-save-choice="mine">${t('用我的','Dùng của tôi')}</button><button type="button" class="button" data-iqc-save-choice="theirs">${t('用對方的','Dùng của người khác')}</button><button type="button" class="button ghost" data-iqc-save-choice="cancel">${t('取消','Hủy')}</button></div></section>`;
      const opener=document.activeElement;let done=false;
      const finish=choice=>{if(done)return;done=true;document.removeEventListener('keydown',key,true);overlay.remove();if(attempt.close===close)attempt.close=null;if(opener?.isConnected)opener.focus({preventScroll:true});resolve(choice);};
      const close=()=>finish('cancel');attempt.close=close;
      const key=event=>{if(event.key==='Escape'){event.preventDefault();close();}if(event.key==='Tab'){const buttons=[...overlay.querySelectorAll('[data-iqc-save-choice]')],index=buttons.indexOf(document.activeElement);if(event.shiftKey&&index<=0||!event.shiftKey&&index===buttons.length-1){event.preventDefault();buttons[event.shiftKey?buttons.length-1:0].focus();}}};
      document.addEventListener('keydown',key,true);overlay.querySelectorAll('[data-iqc-save-choice]').forEach(button=>{button.onclick=()=>finish(button.dataset.iqcSaveChoice);});document.body.append(overlay);overlay.querySelector('[data-iqc-save-choice="cancel"]').focus({preventScroll:true});
    });
  }
  function settleLocalSave(attempt,data){
    const latest=saveReadSnapshot(data),later=snapshotChanges(resolveLocalPhotos(attempt.snapshot),resolveLocalPhotos(localSnapshot||attempt.snapshot),{localDisplay:true});
    if(!later.patches.length){localBase=null;localSnapshot=null;localGeneration=null;localBeginReceipt=null;pendingLocalSave=false;return;}
    const next=copy(latest),base=copy(latest);
    for(const patch of later.patches){const [kind,entity,field]=patch.path;
      if(patch.op==='insert'){if(next[kind].some(row=>row.id===patch.value.id))throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');next[kind].push(copy(patch.value));continue;}
      const row=next[kind].find(value=>value.id===entity.id),sent=attempt.chosen[kind].find(value=>value.id===entity.id),before=base[kind].find(value=>value.id===entity.id);
      if(!row||!sent||row.isDeleted)throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');
      if(patch.op==='remove'){next[kind]=next[kind].filter(value=>value.id!==entity.id);base[kind]=base[kind].map(value=>value.id===entity.id?copy(sent):value);}
      else if(kind==='items'&&field==='rules'||kind==='parts'&&field==='supplierIds'){
        const original=attempt.snapshot[kind].find(value=>value.id===entity.id)?.[field],settled=settleOrderedList(original,patch.value,sent[field],row[field],field==='supplierIds');row[field]=settled.next;before[field]=settled.base;
      }
      else if(['photos','mediaItems'].includes(field)){
        const original=resolveLocalPhotos(attempt.snapshot)[kind].find(value=>value.id===entity.id)?.[field],photos=photoChanges(original,patch.value,original);
        if(!photos||!photoChanges(sent[field],row[field],sent[field]))throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');
        for(const change of photos){applyPhotoChange(row[field],change);applyPhotoChange(before[field],{...change,value:sent[field].find(photo=>photo.id===change.id)||null,originals:sent[field].map(photo=>photo.id)});}
      }
      else{row[field]=copy(patch.value);if(sent[field]===undefined)delete before[field];else before[field]=copy(sent[field]);}
    }
    localBase=base;localSnapshot=next;localGeneration=attempt.generation;pendingLocalSave=false;
  }
  async function saveCompared(client,requestCurrent,operation,owner){
    const snapshot=resolveLocalPhotos(localSnapshot),base=resolveLocalPhotos(localBase),generation=localGeneration,photoPins=localPhotoPins(localSnapshot);let versionId=selected()?.id,pinnedGeneration=localGeneration;
    let model=control,sourceFlow=control.workflow,sourceGeneration=control.workflow?.generation,sourceRevision=control.workflow?.revision,sourcePending=control.workflow?.pendingId,loaded=loadSequence,observedRevision=revision,matchesLocal=captureSaveInput(localSnapshot),matchesBase=captureSaveInput(localBase),denied=readDenied;
    const attempt={operation,phase:'comparing',cancelled:false,close:null};const cancelled=new Promise(resolve=>{attempt.cancel=resolve;});activeSaveComparison=attempt;
    const current=()=>!attempt.cancelled&&requestCurrent()&&activePost===operation&&photosCurrent(photoPins)&&control===model&&control.workflow===sourceFlow&&control.workflow?.generation===sourceGeneration&&control.workflow?.revision===sourceRevision&&control.workflow?.pendingId===sourcePending&&loadSequence===loaded&&revision===observedRevision&&readDenied===denied&&matchesLocal(localSnapshot)&&matchesBase(localBase)&&localGeneration===pinnedGeneration&&sharedClient===client&&selected()?.id===versionId&&client.isRuntimeCurrent?.()!==false;
    try{
      if(!control.workflow&&(localBeginReceipt||dialogBeginReceipt||owner?.beginReceipt))throw Error('AUTHORITATIVE_READBACK_REQUIRED');
      let evidence=await Promise.race([client.compareForSave({isCurrent:current}),cancelled]);if(attempt.cancelled)return false;attempt.dispatched=()=>client.comparisonDispatched?.(evidence);
      owner?.assert();if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');
      let latest,flow,chosen,comparisonInput=snapshot;
      comparison: while(true){
      while(true){
        latest=saveReadSnapshot(evidence.result);flow=evidence.result.control.workflow;
        if((flow?.generation??null)!==(generation??null)||!evidence.result.control.versions.some(value=>value.id===versionId&&value.status==='draft'))throw Error('STALE_GENERATION');
        const compared=compareLocalSave(base,comparisonInput,latest),choice=compared.conflicts.length?await chooseSaveConflicts(compared.conflicts,attempt):'mine';if(choice==='cancel')return false;
        owner?.assert();if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');
        if(compared.conflicts.length){
          const shown=evidence;evidence=await Promise.race([client.compareForSave({isCurrent:current}),cancelled]);
          if(attempt.cancelled)return false;owner?.assert();if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');
          if(!saveEqual(shown.result.control,evidence.result.control)||!saveEqual(shown.result.permissions,evidence.result.permissions))continue;
        }
        chosen=compared.materialize(choice);break;
      }
      if(chosen.detail.moduleAction==='save-local-revive-v1'&&evidence.result.permissions?.create!==true)throw Error('IQC_REVIVE_CREATE_REQUIRED');
      if(!flow){
        attempt.phase='preparing';attempt.retireBegin=()=>client.retireComparedBegin?.(evidence);let begun;try{begun=await Promise.race([client.beginCompared(evidence,{isCurrent:current}),cancelled]);if(attempt.cancelled)return false;}catch(error){if(client.hasUnknownBegin())throw Object.assign(Error('RESULT_UNKNOWN_CHECK_BEFORE_RETRY'),{cause:error});throw error;}finally{attempt.retireBegin=null;}owner?.assert();if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');
        if(!begun.receipt?.generation)throw Error('AUTHORITATIVE_READBACK_REQUIRED');localBeginReceipt=copy(begun.receipt);localGeneration=begun.receipt.generation;
        validateIqcPayload(begun,false);control=begun.control;revision=begun.revision;activeDeferredId=begun.iqcProjection?.activeVersionId||'';versionReadSequence++;
        if(control.workflow?.generation!==localGeneration)throw Error('STALE_GENERATION');
        // Only acknowledged Begin updates the generation. It never replaces input or its baseline.
        model=control;sourceFlow=control.workflow;sourceGeneration=sourceFlow.generation;sourceRevision=sourceFlow.revision;sourcePending=sourceFlow.pendingId;ui.versionId=control.versions.find(value=>value.status==='draft')?.id||'';versionId=selected()?.id;pinnedGeneration=localGeneration;observedRevision=revision;loaded=loadSequence;denied=readDenied;matchesLocal=captureSaveInput(localSnapshot);matchesBase=captureSaveInput(localBase);
        attempt.phase='comparing';evidence=await Promise.race([client.compareForSave({isCurrent:current}),cancelled]);if(attempt.cancelled)return false;
        if(evidence.result.control.workflow?.generation!==localGeneration||!saveEqual(saveReadSnapshot(evidence.result),latest))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
      }
      if(chosen.detail.moduleAction==='save-local-revive-v1'&&evidence.result.permissions?.create!==true)throw Error('IQC_REVIVE_CREATE_REQUIRED');
      if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');owner?.assert();
      const mediaCurrent=()=>{if(!current())return false;const view=client.permission('view'),edit=client.permission('edit');return view===true&&edit===true&&current();};
      const uploadsNeeded=photoReferences(chosen.snapshot).some(photo=>localPhotos.has(photo.id)&&!localPhotos.get(photo.id).uploaded);
      const mediaSnapshot=await Promise.race([prepareLocalPhotos(chosen.snapshot,mediaCurrent),cancelled]);if(attempt.cancelled)return false;if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');
      if(uploadsNeeded){
        // A PUT can outlast the comparison. Keep its accepted URI and original File,
        // then compare again inside this same explicit Save before preparing any POST.
        const priorEvidence=evidence;
        evidence=await Promise.race([client.compareForSave({isCurrent:current}),cancelled]);
        if(attempt.cancelled)return false;owner?.assert();if(!current())throw Error('IQC_SAVE_COMPARISON_RETIRED');
        if(!saveEqual(saveReadSnapshot(priorEvidence.result),saveReadSnapshot(evidence.result))||!saveEqual(priorEvidence.result.permissions,evidence.result.permissions)){comparisonInput=resolveLocalPhotos(snapshot);continue comparison;}
      }
      const mediaChanges=snapshotChanges(latest,mediaSnapshot);chosen.snapshot=mediaSnapshot;chosen.detail.patches=mediaChanges.patches.filter(patch=>!chosen.detail.input?.reviveRows?.some(entry=>patch.path[0]===entry.collection&&patch.path[1]?.id===entry.id&&patch.path[2]==='isDeleted'));chosen.detail.guards=mediaChanges.guards.filter(guard=>!chosen.detail.input?.reviveRows?.some(entry=>guard.path[0]===entry.collection&&guard.path[1]?.id===entry.id&&guard.path[2]==='isDeleted'));
      break;
      }
      attempt.phase='preparing';
      if(chosen.detail.input)chosen.detail.input.draftVersionId=evidence.result.control.versions.find(value=>value.status==='draft').id;
      const command=client.prepareComparedSave(evidence,chosen.detail,{isCurrent:current});
      const submitted={snapshot,chosen:chosen.snapshot,generation:command.generation,command};pendingLocalSave=submitted;
      const result=await Promise.race([client.sendPrepared(command),cancelled]);if(attempt.cancelled)return false;owner?.assert();
      if(!requestCurrent()||activePost!==operation||sharedClient!==client||control!==model||loadSequence!==loaded||revision!==observedRevision||readDenied!==denied)throw Error('DELIVERY_SUPERSEDED');
      const data=client.verifiedReadback(result,command.operationId);if(!data)throw Error('BOUNDED_READBACK_REQUIRED');
      if(data.control?.workflow?.generation!==command.generation)throw Error('STALE_GENERATION');
      settleLocalSave(submitted,data);pruneLocalPhotos();versionReadSequence++;control=data.control;revision=data.revision;activeDeferredId=data.iqcProjection?.activeVersionId||'';
      window.dispatchEvent(new CustomEvent('quality-equipment-references-updated'));return result;
    }finally{attempt.close?.();if(activeSaveComparison===attempt)activeSaveComparison=null;}
  }
  async function load(owner) {
    assertCurrentDisplay();const displayEpoch=historyDisplayEpoch;
    owner?.assert();
    const sequence=++loadSequence,actor=identity(),actorId=actor?.id,epoch=window.ProcessSync?.identityGeneration?.();
    const delivery=window.ProcessSync?.captureDelivery?.(),client=transport();
    const assertCurrent=()=>{
      owner?.assert();
      if(displayEpoch!==historyDisplayEpoch||!historyAllowsMutation()||sequence!==loadSequence||window.ProcessSync?.requiresReload||identity()?.id!==actorId||
        (typeof epoch==='number'?window.ProcessSync?.identityGeneration?.()!==epoch:identity()!==actor)||
        delivery&&window.ProcessSync.isCurrentDelivery(delivery)===false)throw Error('DELIVERY_SUPERSEDED');
    };
    // The fresh workflow response authorizes this owner; admit control only
    // after validating the complete permission contract and response shape.
    const isCurrent=()=>{try{assertCurrent();return true;}catch{return false;}};
    const rejectRead=error=>{if(isCurrent()&&(error.status===401||error.status===403))denyRead(error);throw error;};
    // Full fresh workflow response includes both authorized control and permissions.
    // No conditional token or cached grant is admitted on this load boundary.
    const data=await client.read(undefined,{isCurrent,requireAcceptedAccess:true}).catch(rejectRead);
    assertCurrent();
    validateIqcPayload(data,true);
    readDenied=null;navigationError=null;control=data.control;revision=data.revision;activeDeferredId=data.iqcProjection?.activeVersionId||'';
    if(selected()?.snapshotDeferred){const id=selected().id;await hydrateVersion(id,()=>selected()?.id===id);}
    return data;
  }
  async function post(action, extra = {}, owner) {
    assertCurrentDisplay();const displayEpoch=historyDisplayEpoch;
    owner?.assert();
    if(readDenied)throw readDenied;
    if (ui.busy) throw Error('IQC 資料儲存中，請稍候');
    if (!Number.isInteger(revision)) throw Error('IQC 後端尚未載入，沒有寫入空資料');
    if(['save','submit'].includes(action)&&document.querySelector('.iqc-dialog-overlay'))throw Error(t('請先套用或取消目前表單，再儲存或送審。','Hãy áp dụng hoặc hủy biểu mẫu trước khi lưu hoặc gửi duyệt.'));
    if(action==='submit'&&localSnapshot)throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');
    const requestActor=identity(),requestEpoch=window.ProcessSync?.identityGeneration?.(),requestMount=mountSequence,requestRoot=root,delivery=window.ProcessSync?.captureDelivery?.();
    const requestCurrent=()=>historyAllowsMutation()&&displayEpoch===historyDisplayEpoch&&identity()===requestActor&&requestEpoch===window.ProcessSync?.identityGeneration?.()&&requestMount===mountSequence&&root===requestRoot&&(!requestRoot||requestRoot.isConnected)&&!window.ProcessSync?.requiresReload&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));
    const operation={};activePost=operation;ui.busy = true; render();
    try {
      // Pending pre-V3 cases retain their exact legacy content until concluded.
      if(action!=='import'&&(control.workflow||!control.versions.some(v=>v.status==='pending'))){
        const client=transport();if(client.hasUnknown())throw Error('PREVIOUS_OPERATION_UNKNOWN');
        if(action==='save'&&localSnapshot)return await saveCompared(client,requestCurrent,operation,owner);
        if(!control.workflow&&['save','submit'].includes(action)&&!mayEdit())throw Error(t('舊版草稿須由具編輯權限者先啟用共用草稿','Bản nháp cũ cần người có quyền sửa chuyển sang bản nháp chung'));
        if(!control.workflow||action==='begin'){
          if(localBeginReceipt||dialogBeginReceipt||owner?.beginReceipt)throw Error('AUTHORITATIVE_READBACK_REQUIRED');
          const adoptingLocal=!control.workflow&&!!localSnapshot&&localGeneration==null;
          owner?.assert();const started=await client.begin();owner?.assert();if(!requestCurrent())throw Error('IDENTITY_CHANGED');try{validateIqcPayload(started,false);}catch(error){error.operationAcknowledged=true;if(readDenied===error)readDenied.operationAcknowledged=true;throw error;}
          if(!started.receipt?.generation)throw Error('AUTHORITATIVE_READBACK_REQUIRED');
          // Retain the acknowledged original Begin, even if its authoritative
          // read sees a successor. Neither polling nor another Save may rebase it.
          if(adoptingLocal){localBeginReceipt=copy(started.receipt);localGeneration=localBeginReceipt.generation;}
          if(dialogBase&&!dialogGeneration){dialogBeginReceipt=copy(started.receipt);dialogGeneration=dialogBeginReceipt.generation;}
          if(owner&&!owner.generation){owner.beginReceipt=copy(started.receipt);owner.generation=owner.beginReceipt.generation;}
          versionReadSequence++;control=started.control;revision=started.revision;activeDeferredId=started.iqcProjection?.activeVersionId||'';ui.versionId=control.versions.find(v=>v.status==='draft')?.id||'';
          if(control.workflow?.generation!==started.receipt.generation)throw Error('STALE_GENERATION');
          if(action==='begin')return started;
        }
        if(!requestCurrent())throw Error('IDENTITY_CHANGED');
        let commandAction=action,detail={},submissionGeneration=null;const flow=control.workflow;
        if(action==='applySnapshot'){commandAction='apply';detail=snapshotChanges(extra.base,extra.snapshot);if(!detail.patches.length)return {control,revision};}
        else if(['createError','createItem'].includes(action)){commandAction='apply';detail={moduleAction:action,input:extra};}
        else if(action==='save'){await client.flush();if(localSnapshot){if(localGeneration!==flow.generation)throw Error('STALE_GENERATION');detail={moduleAction:'save-local-v1',...snapshotChanges(localBase,localSnapshot)};}}
        else if(action==='submit'){
          const submission=window.captureSharedDraftSubmission(flow);submissionGeneration=flow.generation;
          const reason=await window.VersionDraftUI.confirmSubmit(window.VersionDraftUI.reasonFor(selected(),flow),'IQC',{savedVersion:{id:submission.savedId,revision:submission.expectedRevision,at:flow.saved.at,actor:flow.saved.actor?.name}});if(!reason)return;
          if(!requestCurrent())throw Error('IDENTITY_CHANGED');
          if(control?.workflow?.generation!==submissionGeneration||control.workflow.revision!==submission.expectedRevision||control.workflow.saved?.id!==submission.savedId)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
          detail={...submission,reason};
        }else if(['approve','reject','withdraw'].includes(action)){
          commandAction=action==='reject'?'return':action;
          const caseId=extra.versionId||flow.pendingId,c=flow.cases.find(row=>row.id===caseId);
          if(!c||flow.pendingId!==caseId)throw Error('CASE_NOT_PENDING');
          const version=control.versions.find(row=>row.id===caseId);
          const scope=(version?'IQC V'+version.number:'IQC')+' · '+caseId;
          const answer=await window.VersionDraftUI.confirmReview({action,scope,reason:extra.comment||'',selfReview:action!=='withdraw'&&c.actor.id===identity()?.id});
          if(!answer)return;
          if(control.workflow?.generation!==flow.generation||control.workflow.pendingId!==caseId)throw Error('CASE_NOT_PENDING');
          detail={caseId,...answer};
        }
        owner?.assert();
        if(!requestCurrent())throw Error('IDENTITY_CHANGED');
        if(['save','submit'].includes(action)&&document.querySelector('.iqc-dialog-overlay'))throw Error(t('請先套用或取消目前表單，再儲存或送審。','Hãy áp dụng hoặc hủy biểu mẫu trước khi lưu hoặc gửi duyệt.'));
        if(action==='submit'&&localSnapshot)throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');
        const commandLoad=loadSequence,commandDenied=readDenied,commandRevision=revision,commandGeneration=control.workflow.generation,commandFlowRevision=control.workflow.revision;
        const commandCurrent=()=>requestCurrent()&&sharedClient===client&&loadSequence===commandLoad&&readDenied===commandDenied;
        const assertCommandCurrent=()=>{owner?.assert();if(!commandCurrent())throw Error('DELIVERY_SUPERSEDED');};
        const pausesBefore=new Map(['receipt','state'].map(kind=>[kind,client.readDenialVersion?.(kind)]));
        let result;
        if(action==='save'&&localSnapshot)pendingLocalSave=true;
        try{result=await client.command(['applySnapshot','createError','createItem'].includes(action)?owner?.generation||dialogGeneration||flow.generation:submissionGeneration||flow.generation,commandAction,detail);}
        catch(error){
          // This is UI quarantine, never ACK/rejection/cleanup authority. A
          // wrapped unknown error can lose HTTP status; use this exact client's
          // real owned state-read denial plus its revoked permission instead.
          let owned=false;try{assertCommandCurrent();owned=true;}catch{/* Preserve the original failure without changing newer UI state. */}
          if(owned&&client.permission('view')===false&&['receipt','state'].some(kind=>client.readDenialVersion?.(kind)!==pausesBefore.get(kind)&&[401,403].includes(client.readPauseState?.(kind)?.status)))denyRead(error);
          throw error;
        }
        assertCommandCurrent();
        const data=client.verifiedReadback?.(result,result?.receipt?.operationId);
        if(!data)throw Error('BOUNDED_READBACK_REQUIRED');
        if(control.workflow?.generation!==commandGeneration||!Number.isInteger(revision)||revision<commandRevision||data.revision<revision||data.control?.workflow?.revision<commandFlowRevision||data.control?.workflow?.revision<control.workflow?.revision)throw Error('IQC_READBACK_SUPERSEDED');
        try{validateIqcPayload(data,true);}catch(error){error.operationAcknowledged=true;if(readDenied===error)readDenied.operationAcknowledged=true;throw error;}
        versionReadSequence++;control=data.control;revision=data.revision;activeDeferredId=data.iqcProjection?.activeVersionId||'';
        if(action==='save'){pendingLocalSave=false;localBase=null;localSnapshot=null;localGeneration=null;localBeginReceipt=null;}
        owner?.assert();
        ui.versionId=control.versions.find(v=>['draft','pending'].includes(v.status))?.id||control.activeVersionId||'';
        window.dispatchEvent(new CustomEvent('quality-equipment-references-updated'));return result;
      }
      owner?.assert();
      const response = await fetch(apiUrl, { method: 'POST', headers: window.ProcessSync?.platformHeaders?.() || { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, baseRevision: revision, ...extra }) });
      const data = await response.json();
      owner?.assert();
      if (!response.ok || !data.control || !Number.isInteger(data.revision))
        throw Object.assign(Error(data.problems?.length ? `${data.error}：${data.problems.slice(0, 3).join('；')}` : data.error || `HTTP ${response.status}`), {details:data.details});
      control = data.control; revision = data.revision;
      void window.ProcessSync?.refresh?.().catch(() => { /* Dedicated CAS response already confirms the write. */ });
      window.dispatchEvent(new CustomEvent('quality-equipment-references-updated'));
      if (action === 'begin' || action === 'withdraw' || action === 'reject')
        ui.versionId = control.versions.find(version => version.status === 'draft')?.id || '';
      return data;
    } finally { if(activePost===operation){activePost=null;ui.busy = false; if(readDenied||!owner||owner.current())render();} }
  }
  function versionBar() {
    const v = selected();
    if (!v) return `<section class="iqc-panel iqc-version"><div><h2>IQC</h2><p class="iqc-muted">${t('尚無 IQC 草稿或生效版本', 'Chưa có bản nháp hoặc phiên bản IQC')}</p></div></section>`;
    return `<section class="iqc-panel iqc-version"><div><small>IQC MASTER CONTROL</small><h2>IQC · V${v.number} <span class="iqc-status">${status(v.status)}</span></h2><p class="iqc-muted">${t('最後編輯', 'Người sửa cuối')}: <span data-i18n-skip="true">${h(lastEdit(v)?.actorName || v.creatorName)}</span> · ${date(lastEdit(v)?.at || v.createdAt)}<br>${t('目前生效', 'Đang hiệu lực')}: ${active() ? `V${active().number}` : t('尚無', 'Chưa có')}${v.submittedBy?`<br>${t('送審者','Người gửi')}: ${h(v.submittedBy)} · ${date(v.submittedAt)}`:''}${v.reviewedBy ? `<br>${t('確認／發回者', 'Người duyệt/trả')}: <span data-i18n-skip="true">${h(v.reviewedBy)}</span> · ${date(v.reviewedAt)} · <span data-i18n-skip="true">${h(v.reviewComment || '')}</span>` : ''}</p></div>${v.status === 'draft' && !control.workflow && !mayEdit() ? `<p role="status" class="iqc-muted">${t('此舊版草稿須由具編輯權限者先啟用共用草稿，之後才能依獨立儲存／送審權限操作。','Bản nháp cũ cần người có quyền sửa chuyển sang bản nháp chung trước khi dùng quyền lưu/gửi riêng.')}</p>` : ''}<div class="iqc-actions"><label>${t('選擇版本', 'Chọn phiên bản')}<select id="iqc-version">${[...control.versions].sort((a,b)=>b.number-a.number).map(item => `<option value="${h(item.id)}" ${v.id === item.id ? 'selected' : ''}>V${item.number} · ${status(item.status)} · ${h(lastEdit(item)?.actorName || item.creatorName)} · ${date(lastEdit(item)?.at || item.createdAt)}</option>`).join('')}</select></label>${v.status === 'approved' && mayEdit() ? `<button class="button signal" id="iqc-begin">${t('開始修改','Bắt đầu sửa')}</button>` : ''}${v.status === 'draft' && mayDraftAction('save') ? `<button class="button ghost" id="iqc-save" ${ui.busy ? 'disabled' : ''}>${t('儲存草稿','Lưu bản nháp')}</button>` : ''}${v.status === 'draft' && mayDraftAction('submit') ? `<button class="button signal" id="iqc-submit" ${ui.busy || localSnapshot ? 'disabled' : ''}>${t('送出主管審核','Gửi quản lý duyệt')}</button>` : ''}${v.status === 'pending' && mayWithdraw() ? `<button class="button ghost" id="iqc-withdraw">${t('撤回送審','Rút hồ sơ')}</button>` : ''}</div></section>`;
  }
  function issuesPanel() {
    const issues = control?.issues || [];
    if (!issues.length) return '';
    return `<section class="iqc-panel iqc-alert"><b>${t('匯入待確認事項', 'Các mục nhập cần xác nhận')} · ${issues.length}</b><details><summary>${t('查看待確認清單', 'Xem danh sách cần xác nhận')}</summary><ul class="iqc-alert-list">${issues.map((issue, index) => `<li>${issue.row ? `${t('列', 'Dòng')} ${issue.row} · ` : ''}<span data-i18n-skip="true">${h(issue.partCode || '')} ${h(issue.message || issue.type)}</span>${issue.partCode ? `<button type="button" class="button ghost iqc-small" data-iqc-issue-index="${index}">${t('前往修正', 'Đi đến sửa')}</button>` : ''}</li>`).join('')}</ul></details></section>`;
  }
  function historyPanel() {
    const v=selected();if(!v)return '';
    return `<details class="iqc-panel iqc-work-history"><summary>${t('歷史操作','Lịch sử thao tác')} · ${(v.history||[]).length}</summary>${(v.history||[]).slice().reverse().map(event=>`<p>${h(event.action)} · ${h(event.actorName)} · ${date(event.at)} ${h(event.comment||'')}</p>`).join('')||`<p>${t('尚無操作紀錄','Chưa có thao tác')}</p>`}</details>`;
  }
  function currentContentIssues() {
    if(!draft())return selected()?.contentIssues?.issues || null;
    const result=control?.draftContentIssues,flow=control?.workflow;
    return result?.source==='working'&&flow&&result.generation===flow.generation&&result.revision===flow.revision&&Array.isArray(result.issues)?result.issues:null;
  }
  function pendingLabel(collection) {
    return {parts:t('零件','Linh kiện'),items:t('檢查項目','Hạng mục'),errors:t('錯誤名稱','Tên lỗi'),categories:t('類別','Nhóm'),suppliers:t('供應商','Nhà cung cấp')}[collection]||collection;
  }
  function pendingIssueMessage(raw) {
    if(raw==='NAME_REQUIRED')return t('名稱待補','Thiếu tên');
    const phrases={'尚未指定有效類別':'Chưa chọn nhóm hợp lệ','零件名稱空白':'Tên linh kiện còn trống','至少需要一條檢查規則':'Cần ít nhất một quy tắc kiểm tra','來源規則空白':'Quy tắc nguồn còn trống','按批次規則缺少有效數值或自訂名稱':'Quy tắc theo lô thiếu giá trị hợp lệ hoặc tên tùy chỉnh','按時間規則格式錯誤':'Định dạng quy tắc thời gian không hợp lệ'};
    for(const [zh,vi]of Object.entries(phrases))if(raw.endsWith(zh))return raw.slice(0,-zh.length)+t(zh,vi);
    return raw;
  }
  function pendingPanel() {
    const issues=currentContentIssues(),pending=issues?.filter(issue=>issue.kind==='missing');
    const source=draft()?t('來源：目前載入的共享工作稿；依送審內容規則檢查，尚未套用的表單不包含在內。','Nguồn: bản nháp chung đang tải; kiểm tra theo quy tắc gửi duyệt, không gồm biểu mẫu chưa áp dụng.'):t('來源：此送審案件的固定快照及送審時保存的待補結果；不隨後續草稿更新。','Nguồn: bản chụp cố định của hồ sơ và kết quả cần bổ sung được lưu khi gửi; không đổi theo bản nháp sau này.');
    if(!draft()&&!selected()?.contentIssues)return '';
    return `<details class="iqc-panel iqc-pending" ${draft()?'':'data-vd-source="snapshot"'}><summary>${t('內容待補','Nội dung cần bổ sung')} · ${pending?pending.length:t('尚未檢查','Chưa kiểm tra')}</summary><p>${source}</p><p>${t('待補不阻擋送審，由審核者判斷。已儲存快照與即時草稿可能不同；送審使用最後手動儲存的快照。匯入待確認、有效來源規則及選填資訊不額外計入此數。','Các mục cần bổ sung không chặn gửi duyệt; người duyệt đánh giá. Bản lưu có thể khác bản nháp; gửi duyệt dùng bản lưu thủ công cuối cùng. Ghi chú nhập, quy tắc nguồn hợp lệ và thông tin tùy chọn không tính thêm vào số này.')}</p>${pending?`<ul class="iqc-alert-list">${pending.slice(0,40).map((issue,index)=>{const collection=issue.path?.[0],row=snap()[collection]?.find(row=>row.id===issue.path?.[1]?.id);return `<li><b data-i18n-skip="true"><span data-iqc-pending-label="${h(collection)}">${h(pendingLabel(collection))}</span> · ${h(row?.checkNo||row?.code||row?.nameVi||issue.path?.[1]?.id||'')}</b> · <span data-i18n-skip="true" data-iqc-pending-message="${h(issue.message)}">${h(pendingIssueMessage(issue.message))}</span>${draft()?`<button type="button" class="button ghost iqc-small" data-iqc-pending="${index}">${t('前往修正','Đến sửa')}</button>`:''}</li>`;}).join('')}${pending.length>40?`<li>${t('其餘待補','Các mục còn lại')} · ${pending.length-40}</li>`:''}</ul>`:''}</details>`;
  }
  function dataNotesPanel() {
    const data=snap(),unstructured=data.items.filter(item=>!item.isDeleted&&!(item.rules||[]).some(rule=>['batch','time'].includes(rule.cadence))).length;
    const noSupplier=data.parts.filter(part=>!part.isDeleted&&!part.supplierIds?.length).length;
    if(!unstructured&&!noSupplier)return '';
    return `<section class="iqc-panel iqc-data-notes"><h3>${t('資料提示（非阻擋）','Thông tin dữ liệu (không chặn)')}</h3><p>${draft()?t('來源：目前載入的共享工作稿','Nguồn: bản nháp chung đang hiển thị'):t('來源：目前選取版本的固定內容','Nguồn: nội dung cố định của phiên bản đang chọn')}</p><ul><li data-iqc-note="frequency">${t('尚無結構化正式頻率','Chưa có tần suất chính thức có cấu trúc')} · ${unstructured}</li><li data-iqc-note="supplier">${t('尚未選填供應商','Chưa chọn nhà cung cấp (tùy chọn)')} · ${noSupplier}</li></ul><p>${t('這些資料狀態不額外計入內容待補，也不另加送審阻擋。有效的來源頻率文字仍可送審；供應商為選填。真正缺少必填內容（例如規則全空或來源文字空白）仍依伺服器檢查另列待補。','Các trạng thái này không cộng thêm vào số mục cần bổ sung và không thêm điều kiện chặn gửi duyệt. Văn bản tần suất nguồn hợp lệ vẫn được gửi duyệt; nhà cung cấp là tùy chọn. Nội dung thực sự còn thiếu (như không có quy tắc hoặc văn bản nguồn trống) vẫn được liệt kê riêng theo kiểm tra máy chủ.')}</p></section>`;
  }
  function importPanel() { return ''; }
  function filteredParts() {
    const data = snap();
    return data.parts.filter(part => !part.isDeleted &&
      (!ui.search || `${part.code} ${part.nameVi}`.toLocaleLowerCase().includes(ui.search.toLocaleLowerCase())) &&
      (!ui.category || part.categoryId === ui.category) &&
      (!ui.supplier || part.supplierIds.includes(ui.supplier)));
  }
  function partRows(data=snap(),parts=filteredParts()) {
    const supplierName=nameIndex(data.suppliers),categoryName=nameIndex(data.categories);
    return parts.map(part => `<div class="iqc-part ${ui.partCode === part.code ? 'active' : ''}" data-select-part="${h(part.code)}" tabindex="0" role="button" aria-label="${h(part.code)} ${h(part.nameVi)}"><div class="iqc-part-media">${part.photos[0] ? `<button class="iqc-thumb-button" data-photo-part="${h(part.code)}" aria-label="${t('查看全部照片', 'Xem tất cả ảnh')}"><img decoding="async" loading="lazy" class="iqc-part-thumb" src="${h(part.photos[0].src)}" alt="${t('零件照片', 'Ảnh linh kiện')}"></button>` : `<div class="iqc-part-thumb iqc-empty">${t('無圖', 'Không ảnh')}</div>`}${draft() && mayEdit() ? `<div class="iqc-part-tools"><button class="button ghost iqc-small" data-edit-part="${h(part.code)}">${t('修改', 'Sửa')}</button><button class="button iqc-danger iqc-small" data-delete-part="${h(part.code)}">${t('刪除', 'Xóa')}</button></div>` : ''}</div><div class="iqc-part-copy"><strong data-i18n-skip="true">${h(part.code)} ${h(part.nameVi)}</strong><span class="iqc-source"><b>${t('供應商', 'Nhà cung cấp')}:</b> <span data-i18n-skip="true">${h(part.supplierIds.length ? part.supplierIds.map(id => supplierName(id)).join(' → ') : t('待核對','Cần đối chiếu'))}</span></span><span class="iqc-category-label"><b>${t('類別', 'Nhóm')}:</b> <span data-i18n-skip="true">${h(categoryName(part.categoryId) || '—')}</span></span></div></div>`).join('') || `<div class="iqc-empty">${t('沒有符合條件的零件', 'Không có linh kiện phù hợp')}</div>`;
  }
  function listPanel() {
    const data = snap(), parts = filteredParts(),activeCount=data.parts.filter(part=>!part.isDeleted).length;
    const supplierOptions = [...data.suppliers].sort((a,b) => {
      const rank = x => x.nameVi === 'NƯỚC NGOÀI' ? 0 : x.nameVi === 'CÔNG TY' ? 1 : 2;
      return rank(a) - rank(b) || a.nameVi.localeCompare(b.nameVi, 'vi');
    });
    return `<section class="iqc-panel iqc-list"><div class="iqc-field-head"><h3>${t('零件清單', 'Danh sách linh kiện')} (${activeCount})</h3>${mayCreate() ? `<button class="button signal iqc-small" id="iqc-add-part">${t('＋新增零件','＋Thêm linh kiện')}</button>` : ''}</div><div class="iqc-field"><label for="iqc-search">${t('搜尋零件編號或名稱', 'Tìm mã hoặc tên linh kiện')}</label><input id="iqc-search" value="${h(ui.search)}" placeholder="${t('搜尋零件編號或名稱', 'Tìm mã hoặc tên linh kiện')}"></div><div class="iqc-field"><div class="iqc-field-head"><label for="iqc-supplier">${t('供應商', 'Nhà cung cấp')}</label>${mayEdit() ? `<button class="button ghost iqc-small" id="iqc-manage-suppliers">${t('修改供應商清單','Sửa danh sách nhà cung cấp')}</button>` : ''}</div><select id="iqc-supplier"><option value="">${t('所有供應商', 'Tất cả nhà cung cấp')}</option>${supplierOptions.map(item => `<option value="${h(item.id)}" ${ui.supplier === item.id ? 'selected' : ''} data-i18n-skip="true">${h(item.nameVi)}</option>`).join('')}</select></div><div class="iqc-field"><div class="iqc-field-head"><label for="iqc-category">${t('零件類別', 'Nhóm linh kiện')}</label>${mayEdit() ? `<button class="button ghost iqc-small" id="iqc-manage-categories">${t('修改類別清單','Sửa danh sách nhóm')}</button>` : ''}</div><select id="iqc-category"><option value="">${t('所有類別', 'Tất cả nhóm')}</option>${data.categories.map(item => `<option value="${h(item.id)}" ${ui.category === item.id ? 'selected' : ''} data-i18n-skip="true">${h(item.nameVi)}</option>`).join('')}</select></div><p class="iqc-muted iqc-match-count" aria-live="polite">${t('符合', 'Phù hợp')} ${parts.length} / ${activeCount} ${t('個零件', 'linh kiện')}</p><div class="iqc-part-list">${partRows(data,parts)}</div></section>`;
  }
  function detailPanel(data = snap(), state = ui, readOnly = false) {
    const part = data.parts.find(row => row.code === state.partCode && (readOnly || !row.isDeleted));
    if (!part) return `<section class="iqc-panel iqc-detail iqc-empty">${t('從左側選擇零件查看內容', 'Chọn linh kiện bên trái để xem chi tiết')}</section>`;
    const errors = data.errors.filter(row => row.partCode === part.code && !row.isDeleted);
    if (!errors.some(row => row.id === state.errorId)) state.errorId = errors[0]?.id || '';
    const error = errors.find(row => row.id === state.errorId);
    const items = data.items.filter(row => row.errorId === error?.id && !row.isDeleted);
    const frequency = item => {
      const formal = item.rules.filter(rule => rule.cadence === 'batch' || rule.cadence === 'time');
      return formal.length ? formal.map(rule => `${rule.cadence === 'batch' ? t('按批次','Theo lô') : t('按時間','Theo thời gian')} / ${ruleKindLabel(rule)}${rule.cadence === 'batch' && rule.value ? ` · ${rule.value}` : ''}`).join('；') : t('待確認', 'Chờ xác nhận');
    };
    const itemCard = item => {
      const photos = item.mediaItems || [];
      const equipment = item.equipmentSnapshot;
      const equipmentPhoto = equipment?.photoId ? `/api/routine-equipment/photo?id=${encodeURIComponent(equipment.photoId)}` : '';
      return `<article class="iqc-item">
        <div class="iqc-item-head"><span class="iqc-item-number"><b data-i18n-skip="true">${h(item.checkNo)}</b><span class="iqc-status">${item.isEnabled ? t('啟用','Đang dùng') : t('停用','Tạm ngưng')}</span></span><span class="iqc-item-title" data-i18n-skip="true">${h(item.nameVi || '—')}</span><span class="iqc-item-meta">${t('正式檢查頻率','Tần suất kiểm tra chính thức')}: ${h(frequency(item))}</span></div>
        <div class="iqc-item-body"><p><b>${t('檢測方法','Phương pháp kiểm tra')}:</b> <span data-i18n-skip="true">${h(item.methodVi || '—')}</span></p>
        ${item.inspectionSpecVi && item.inspectionSpecVi !== item.methodVi ? `<p class="iqc-compat-note"><b>${t('舊檢查規格待確認', 'Quy cách cũ cần xác nhận')}:</b> <span data-i18n-skip="true">${h(item.inspectionSpecVi)}</span></p>` : ''}
        <p><b>${t('正式檢查頻率','Tần suất kiểm tra chính thức')}:</b> ${h(frequency(item))}</p>
        <div class="iqc-equipment-inline"><b>${t('檢具／設備','Dụng cụ / thiết bị')}:</b>${item.equipmentId ? `<span class="iqc-equipment-chip">${equipmentPhoto ? `<img src="${h(equipmentPhoto)}" alt="">` : '<span class="iqc-equipment-no-photo">◇</span>'}<span><strong data-i18n-skip="true">${h(equipment?.assetCode || '')}／${h(equipment?.pieceMark || '')}</strong><br><span data-i18n-skip="true">${h(equipment?.name || '')}</span><br>${readOnly?t('核准時設備快照','Thông tin thiết bị lúc duyệt'):t('生效設備', 'Thiết bị hiệu lực')}</span></span>` : `<span>${item.inspectionMode === 'visual' ? t('目視檢查','Kiểm tra bằng mắt') : t('尚未設定','Chưa thiết lập')}</span>`}</div>
        ${readOnly&&item.equipmentId&&!equipment?`<p role="note">${t('缺少可核對的歷史檢具快照；不以現行資料補代。','Thiếu thông tin thiết bị lịch sử đã xác minh; không thay bằng dữ liệu hiện tại.')}</p>`:''}${readOnly&&item.historyMediaMissing?`<p role="note">${t('缺少可核對的歷史圖片資料','Thiếu dữ liệu ảnh lịch sử đã xác minh')}</p>`:''}<div class="iqc-item-photo-line"><b>${t('檢查照片', 'Ảnh kiểm tra')}:</b> ${photos.length ? `<button type="button" data-item-photo="${h(item.id)}" data-photo-index="0"><img src="${h(photos[0].src)}" alt=""><span>${t('照片','Ảnh')} ${photos.length} ${t('張','tấm')}</span></button>` : t('無照片','Không ảnh')}</div>
        ${!readOnly && draft() && mayEdit() ? `<div class="iqc-row-actions"><button class="button ghost iqc-small" data-edit-item="${h(item.id)}">${t('修改檢查項目','Sửa hạng mục')}</button><button class="button iqc-danger iqc-small" data-delete-item="${h(item.id)}">${t('刪除','Xóa')}</button></div>` : ''}</div></article>`;
    };
    const supplierNames = part.supplierIds.map(id => name(data.suppliers, id));
    return `<div class="iqc-detail">
      <section class="iqc-panel iqc-part-summary"><div class="iqc-detail-header"><div><h2 data-i18n-skip="true">${h(part.code)} ${h(part.nameVi)}</h2><p><b>${t('規格','Quy cách')}:</b> <span data-i18n-skip="true">${h(part.specificationVi || '—')}</span></p></div><span class="iqc-status" data-i18n-skip="true">${h(name(data.categories,part.categoryId))}</span></div><p><b>${t('供應商','Nhà cung cấp')}:</b> ${supplierNames.length ? supplierNames.map((supplier,index) => `<span class="iqc-supplier-tag"><b>${index+1}</b> <span data-i18n-skip="true">${h(supplier)}</span></span>`).join(' ') : t('待核對','Cần đối chiếu')}</p>${readOnly&&part.historyMediaMissing?`<p role="note">${t('缺少可核對的歷史圖片資料','Thiếu dữ liệu ảnh lịch sử đã xác minh')}</p>`:''}<div class="iqc-photo-strip">${part.photos.map((photo,index) => `<button data-photo-part="${h(part.code)}" data-photo-index="${index}"><img src="${h(photo.src)}" alt="${t('零件照片','Ảnh linh kiện')} ${index+1}"></button>`).join('') || t('原檔無圖','Tệp gốc không có ảnh')}</div></section>
      <section class="iqc-panel iqc-error-list"><div class="iqc-detail-header"><h3>${t('錯誤代碼','Mã lỗi')}</h3>${!readOnly && draft() && mayCreate() ? `<button class="button signal iqc-small" id="iqc-add-error">${t('＋新增錯誤代碼','＋Thêm mã lỗi')}</button>` : ''}</div><details open><summary>${t('選擇錯誤代碼','Chọn mã lỗi')} · ${errors.length}</summary><div class="iqc-error-options">${errors.map(row => `<div class="iqc-error-entry"><button type="button" class="iqc-error-choice ${row.id === state.errorId ? 'active' : ''}" data-select-error="${h(row.id)}"><b data-i18n-skip="true">${h(row.code)}</b><span data-i18n-skip="true">${h(row.nameVi)}</span></button>${!readOnly && draft() && mayEdit() ? `<div class="iqc-row-actions"><button class="button ghost iqc-small" data-edit-error="${h(row.id)}">${t('修改','Sửa')}</button><button class="button iqc-danger iqc-small" data-delete-error="${h(row.id)}">${t('刪除','Xóa')}</button></div>` : ''}</div>`).join('') || t('尚無錯誤代碼','Chưa có mã lỗi')}</div></details></section>
      <section class="iqc-panel iqc-checks"><div class="iqc-detail-header"><h3>${t('檢查項目','Hạng mục kiểm tra')}</h3>${error && !readOnly && draft() && mayCreate() ? `<button class="button signal iqc-small" data-add-item="${h(error.id)}">${t('＋新增檢查項目','＋Thêm hạng mục')}</button>` : ''}</div>${error ? `${items.map(itemCard).join('') || `<p class="iqc-muted">${t('尚無檢查項目','Chưa có hạng mục')}</p>`}` : `<p>${t('請先選擇錯誤代碼','Hãy chọn mã lỗi')}</p>`}</section>
    </div>`;
  }
  // Display-only lease: never rebinds selected(), control, RAM, generation or receipts.
  function mountApprovedHistory(shell,log,empty){
    approvedHistoryView?.retire();empty?.remove();
    const client=transport(),page=root,mount=mountSequence,actor=identity(),epoch=host.ProcessSync?.identityGeneration?.(),delivery=host.ProcessSync?.captureDelivery?.();
    if(!client.approvedHistory||!client.approvedVersion)return;
    const owner=()=>root===page&&page.isConnected&&shell.isConnected&&page.querySelector('.vd-shell')===shell&&mount===mountSequence&&actor===identity()&&client===sharedClient&&Number.isSafeInteger(epoch)&&epoch>=0&&epoch===host.ProcessSync?.identityGeneration?.()&&!host.ProcessSync?.requiresReload&&delivery!=null&&host.ProcessSync?.isCurrentDelivery?.(delivery)===true&&client.isRuntimeCurrent()!==false;
    const allowed=()=>owner()&&client.permission('view')===true&&client.permission('history')===true;
    let cache=approvedHistoryCache;
    if(!cache||cache.client!==client||cache.actor!==actor||cache.epoch!==epoch||cache.activeVersionId!==control.activeVersionId||host.ProcessSync?.isCurrentDelivery?.(cache.delivery)!==true)approvedHistoryCache=cache={client,actor,epoch,delivery,activeVersionId:control.activeVersionId,rows:new Map(),cursor:null,loaded:false,revision:-1};
    const choice=document.createElement('select');choice.id='iqc-approved-version';choice.setAttribute('aria-label',t('已核准版本／當前草稿','Phiên bản đã duyệt / bản nháp hiện tại'));
    const old=shell.querySelector('.vd-choice select');if(old){old.before(choice);old.remove();}else shell.querySelector('.vd-choice')?.append(choice);
    const notice=document.createElement('p');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');notice.setAttribute('data-iqc-approved-notice','true');shell.querySelector('.vd-card')?.append(notice);
    const display=document.createElement('section');display.className='iqc-approved-view';display.setAttribute('data-iqc-approved-view','true');display.hidden=true;shell.after(display);
    const title=shell.querySelector('.vd-top h3');let currentTitle=title?.textContent,sequence=0,retired=false,loading=false,blocking=false,selectedHistory=null,hidden=[];
    const filters={search:'',partCode:'',errorId:''};
    const live=()=>!retired&&approvedHistoryView===view&&owner();
    const canChoose=()=>!ui.busy&&!operationCheck&&!uploadsInFlight&&!activeSaveComparison&&!document.querySelector('.iqc-dialog-overlay,.iqc-lightbox');
    const hideWorking=()=>{if(hidden.length)return;const card=shell.querySelector('.vd-card'),nodes=[...page.children].filter(n=>n!==shell&&n!==display).concat([...shell.children].filter(n=>!n.matches('.vd-heading,.vd-card')),[...(card?.children||[])].filter(n=>!n.matches('.vd-top')&&n!==notice));hidden=nodes.map(n=>[n,n.hidden]);for(const [node]of hidden)node.hidden=true;};
    const restoreWorking=()=>{for(const [node,wasHidden]of hidden)node.hidden=wasHidden;hidden=[];display.hidden=true;display.replaceChildren();if(title)title.textContent=currentTitle;};
    const controls=()=>{choice.disabled=!live()||client.permission('view')===false||client.permission('history')===false||!canChoose();};
    const paint=()=>{choice.innerHTML=`<option value="">${t('當前草稿','Bản nháp hiện tại')}</option>`;for(const row of cache.rows.values()){const option=document.createElement('option');option.value=row.id;option.textContent=`V${row.number} · ${t('已核准 · 唯讀','Đã duyệt · chỉ đọc')} · ${date(row.approvalEvidence.approvedAt)}`;choice.append(option);}if(cache.cursor){const option=document.createElement('option');option.value='__more';option.textContent=t('載入更多已核准版本…','Xem thêm phiên bản đã duyệt…');choice.append(option);}if(blocking&&!loading&&!selectedHistory){const option=document.createElement('option');option.value='__blocked';option.textContent=t('請重新選擇當前草稿','Chọn lại bản nháp hiện tại');choice.prepend(option);}if(blocking&&loading){const option=document.createElement('option');option.value='__loading';option.textContent=t('正在載入版本…','Đang tải phiên bản…');choice.prepend(option);}choice.value=blocking&&loading?'__loading':selectedHistory?.id|| (blocking?'__blocked':'');controls();};
    const erase=()=>{historyDisplayEpoch++;cancelSaveComparison();quarantineEditors();sequence++;blocking=true;loading=false;selectedHistory=null;cache.rows.clear();cache.loaded=false;cache.cursor=null;hideWorking();display.hidden=true;display.replaceChildren();disposePhotoViewers();notice.textContent=t('權限或頁面已變更，請重新開啟核對。','Quyền hoặc trang đã thay đổi. Hãy mở lại và kiểm tra.');paint();};
    let unwatch=()=>{};
    const retire=()=>{if(retired)return;retired=true;sequence++;unwatch();for(const event of events)host.removeEventListener(event,invalidate);restoreWorking();if(approvedHistoryView===view)approvedHistoryView=null;};
    const invalidate=()=>{if(!live()||!allowed())erase();else controls();};
    const events=['process-delivery-invalidated','process-sync-status','pagehide'];
    const view={retire,relabel(){if(!live())return;shell.refreshLabels?.();if(!blocking)currentTitle=title?.textContent;paint();if(blocking&&title)title.textContent=selectedHistory?`V${selectedHistory.number} · ${t('已核准 · 唯讀','Đã duyệt · chỉ đọc')}`:t(loading?'正在載入版本…':'請重新選擇當前草稿',loading?'Đang tải phiên bản…':'Chọn lại bản nháp hiện tại');},get blocked(){return blocking||!!selectedHistory||!live();}};approvedHistoryView=view;
    for(const event of events)host.addEventListener(event,invalidate);unwatch=client.watchApprovedAccess(invalidate);
    const begin=()=>{if(!live())throw Error('APPROVED_HISTORY_SUPERSEDED');loading=true;const ticket=++sequence;return()=>live()&&ticket===sequence;};
    const authority=result=>{if(!allowed()||!Number.isSafeInteger(result?.revision)||result.revision<cache.revision||!['view','edit','save','submit','withdraw','approve','return','history','delete'].every(key=>typeof result.permissions?.[key]==='boolean')||result.permissions.view!==true||result.permissions.history!==true)throw Error('APPROVED_HISTORY_AUTHORITY_REQUIRED');cache.revision=result.revision;};
    const evidence=e=>e&&typeof e.approvedAt==='string'&&Number.isFinite(Date.parse(e.approvedAt))&&(e.kind==='legacy-approval'&&e.caseId===null&&e.savedId===null||e.kind==='approved-case'&&typeof e.caseId==='string'&&!!e.caseId&&typeof e.savedId==='string'&&!!e.savedId.trim()&&typeof e.approvedBy==='string'&&!!e.approvedBy.trim());
    const validRow=row=>row&&typeof row.id==='string'&&!!row.id&&!row.id.startsWith('shared-')&&!['__more','__blocked','__loading'].includes(row.id)&&Number.isSafeInteger(row.number)&&row.number>=1&&['approved','superseded'].includes(row.status)&&evidence(row.approvalEvidence)&&(row.approvalEvidence.kind!=='approved-case'||row.approvalEvidence.caseId===row.id);
    const validSnapshot=data=>completeSnapshot(data)&&['categories','suppliers','parts','errors','items'].every(key=>data[key].every(row=>row&&typeof row==='object'&&!Array.isArray(row)))&&data.parts.every(part=>Array.isArray(part.photos)&&Array.isArray(part.supplierIds))&&data.items.every(item=>Array.isArray(item.rules)&&(!item.mediaItems||Array.isArray(item.mediaItems)));
    const displaySnapshot=value=>{const data=copy(value);for(const row of [...data.parts,...data.items]){const key=Array.isArray(row.photos)?'photos':'mediaItems';const photos=row[key]||[];row[key]=photos.flatMap(photo=>{const src=client.mediaURL(photo);return src?[{...photo,src}]:[];});row.historyMediaMissing=row[key].length!==photos.length;if(row.equipmentId&&row.equipmentSnapshot?.id!==row.equipmentId)row.equipmentSnapshot=null;if(row.equipmentSnapshot?.photoId&&!/^[a-f0-9]{64}$/.test(row.equipmentSnapshot.photoId))delete row.equipmentSnapshot.photoId;}return data;};
    let data=null;
    function paintSnapshot(){
      if(!live()||!allowed()||!selectedHistory||!data)return;
      const prior=display.querySelector('[data-iqc-history-search]'),focus=prior===document.activeElement,start=prior?.selectionStart,end=prior?.selectionEnd;
      const parts=data.parts.filter(part=>!part.isDeleted&&(!filters.search||`${part.code} ${part.nameVi}`.toLowerCase().includes(filters.search.toLowerCase())));
      if(!data.parts.some(part=>part.code===filters.partCode))filters.partCode=parts[0]?.code||'';
      display.hidden=false;if(title)title.textContent=`V${selectedHistory.number} · ${t('已核准 · 唯讀','Đã duyệt · chỉ đọc')}`;
      display.innerHTML=`<p>${t('唯讀。請於同一篩選欄選擇當前草稿切回。','Chỉ đọc. Chọn bản nháp hiện tại trong cùng bộ lọc để quay lại.')}</p><p data-i18n-skip="true">${h(selectedHistory.approvalEvidence.approvedBy||'')} · ${h(date(selectedHistory.approvalEvidence.approvedAt))}</p><div class="iqc-grid"><section class="iqc-panel iqc-list"><label class="iqc-field">${t('搜尋零件編號或名稱','Tìm mã hoặc tên linh kiện')}<input type="search" data-iqc-history-search value="${h(filters.search)}"></label><div class="iqc-part-list">${parts.map(part=>`<button type="button" class="button ghost" data-i18n-skip="true" data-iqc-history-part="${h(part.code)}">${h(part.code)} · ${h(part.nameVi)}</button>`).join('')||t('沒有符合條件的零件','Không có linh kiện phù hợp')}</div></section><div data-iqc-history-detail>${detailPanel(data,filters,true)}</div></div>`;
      const current=()=>live()&&allowed()&&!!selectedHistory&&!loading;
      const bindParts=()=>{for(const button of display.querySelectorAll('[data-iqc-history-part]'))button.onclick=()=>{if(!current())return;filters.partCode=button.dataset.iqcHistoryPart;filters.errorId='';paintSnapshot();};};
      const search=display.querySelector('[data-iqc-history-search]');search.oninput=event=>{if(!current()||event.isComposing||filters.search===event.target.value)return;filters.search=event.target.value;const rows=data.parts.filter(part=>!part.isDeleted&&(!filters.search||`${part.code} ${part.nameVi}`.toLowerCase().includes(filters.search.toLowerCase())));display.querySelector('.iqc-part-list').innerHTML=rows.map(part=>`<button type="button" class="button ghost" data-i18n-skip="true" data-iqc-history-part="${h(part.code)}">${h(part.code)} · ${h(part.nameVi)}</button>`).join('')||t('沒有符合條件的零件','Không có linh kiện phù hợp');bindParts();};search.oncompositionend=search.oninput;bindParts();
      for(const button of display.querySelectorAll('[data-select-error]'))button.onclick=()=>{if(!current())return;filters.errorId=button.dataset.selectError;paintSnapshot();};
      for(const button of display.querySelectorAll('[data-photo-part]'))button.onclick=()=>{if(!current())return;const part=data.parts.find(p=>p.code===button.dataset.photoPart);photoViewerPhotos(part?.photos||[],Number(button.dataset.photoIndex||0));};
      for(const button of display.querySelectorAll('[data-item-photo]'))button.onclick=()=>{if(!current())return;const item=data.items.find(row=>row.id===button.dataset.itemPhoto);photoViewerPhotos(item?.mediaItems||[],Number(button.dataset.photoIndex||0));};
      for(const image of display.querySelectorAll('img'))image.onerror=()=>{if(!current())return;image.onerror=null;const note=document.createElement('p');note.setAttribute('role','note');note.textContent=t('無法讀取此歷史版本圖片','Không đọc được ảnh của phiên bản lịch sử');image.after(note);image.hidden=true;};
      if(focus){search.focus({preventScroll:true});if(search.setSelectionRange&&Number.isInteger(start))try{search.setSelectionRange(start,end);}catch{/* Search selection differs by browser. */}}
    }
    async function loadHistory(){if(loading||!live())return;const current=begin();try{notice.textContent=t('載入中…','Đang tải…');const permission=await client.permissions({isCurrent:current,requireAcceptedAccess:true});if(!current())return;authority(permission);const result=await client.approvedHistory({versionBefore:cache.cursor||''},{isCurrent:current});if(!current())return;authority(result);const rows=result.versions;if(result.approvedOnly!==true||!rows||!Array.isArray(rows.rows)||rows.rows.length>20||!rows.rows.every(validRow)||new Set(rows.rows.map(row=>row.id)).size!==rows.rows.length||!Number.isSafeInteger(rows.total)||rows.total<rows.rows.length||!(rows.next===null||typeof rows.next==='string'&&!!rows.next)||rows.next&&rows.next===cache.cursor)throw Error('APPROVED_HISTORY_INVALID');for(const row of rows.rows)cache.rows.set(row.id,copy(row));cache.cursor=rows.next;cache.loaded=true;notice.textContent=rows.total?'':t('尚無已核准版本','Chưa có phiên bản đã duyệt');}catch(error){if(current())notice.textContent=t('無法讀取版本','Không đọc được phiên bản')+' · '+displayDraftError(error);}finally{if(current()){loading=false;paint();}}}
    async function choose(id){
      if(!live())return;if(!canChoose()){paint();return;}if(id==='__more'){choice.value=selectedHistory?.id||'';return loadHistory();}if(['__loading','__blocked'].includes(id)||id&&!cache.rows.has(id)){paint();return;}
      historyDisplayEpoch++;blocking=true;disposePhotoViewers();const current=begin();hideWorking();display.hidden=true;display.replaceChildren();paint();
      try{notice.textContent=t('載入中…','Đang tải…');if(!id){const permission=await client.permissions({isCurrent:current,requireAcceptedAccess:true});if(!current())return;authority(permission);selectedHistory=null;blocking=false;loading=false;retire();render();root?.querySelector('#iqc-approved-version')?.focus({preventScroll:true});return;}
        const result=await client.approvedVersion(id,{isCurrent:current});if(!current())return;authority(result);const value=result.version;if(result.approvedOnly!==true||!validRow(value)||value.id!==id||!validSnapshot(value.snapshot))throw Error('APPROVED_HISTORY_INVALID');selectedHistory=copy(value);data=displaySnapshot(value.snapshot);blocking=true;notice.textContent='';loading=false;paintSnapshot();
      }catch(error){if(current()){selectedHistory=null;data=null;blocking=true;display.hidden=true;display.replaceChildren();notice.textContent=t('無法讀取版本','Không đọc được phiên bản')+' · '+displayDraftError(error);}}finally{if(current()){loading=false;paint();}}
    }
    choice.onfocus=()=>{if(!cache.loaded)return loadHistory();};choice.onchange=()=>choose(choice.value);paint();
  }

  function render() {
    if(approvedHistoryView?.blocked){approvedHistoryView.relabel();return;}
    approvedHistoryView?.retire();
    const renderDisplayEpoch=historyDisplayEpoch;
    if(renderReadDenied())return;
    if (!root?.isConnected) return;
    if (!control) return;
    if(selected()?.snapshotDeferred){
      root.innerHTML=`${versionBar()}<section class="iqc-panel" role="${versionReadError?'alert':'status'}">${h(versionReadError?displayDraftError(versionReadError):t('正在讀取生效版本…','Đang đọc phiên bản hiệu lực…'))}<button id="iqc-active-retry">${t('重新讀取','Đọc lại')}</button></section>`;
      root.querySelectorAll('button:not(#iqc-active-retry)').forEach(button=>button.disabled=true);
      root.querySelector('#iqc-version')?.addEventListener('change',event=>{void selectVersion(event.target.value);});
      root.querySelector('#iqc-active-retry')?.addEventListener('click',()=>{void retrySelectedVersion();});return;
    }
    const listScroll = root.querySelector('.iqc-part-list')?.scrollTop || 0;
    const pageScroll = window.scrollY;
    root.innerHTML = `${versionBar()}${operationStatus()}${sharedStatus()}${issuesPanel()}${historyPanel()}${pendingPanel()}${dataNotesPanel()}${importPanel()}<div class="iqc-grid">${listPanel()}${detailPanel()}</div>`;
    const checkButton=root.querySelector('#iqc-operation-check');
    checkButton?.addEventListener('click',guardWorking(checkButton,async()=>{if(checkButton.disabled)return;checkButton.disabled=true;const area=root;try{await checkOperation();}catch(error){if(area===root&&checkButton.isConnected){const message=area.querySelector('[data-iqc-operation-message]');if(message)message.textContent=unknownMessage(error);}}finally{if(checkButton.isConnected)checkButton.disabled=false;}}));
    bind();
    const list = root.querySelector('.iqc-part-list');
    if (list) list.scrollTop = listScroll;
    sharedClient?.gatePermissions?.();
    window.renderSharedDraftValidation?.({client:sharedClient,flow:control?.workflow,after:root.querySelector('#iqc-shared-status'),language:document.documentElement.lang,onLocate:issue=>{
      if(renderDisplayEpoch!==historyDisplayEpoch||!historyAllowsMutation())return;
      if(['categories','suppliers'].includes(issue.path?.[0])&&mayEdit()){
        manageList(issue.path[0]);document.querySelectorAll('[data-row-edit]').forEach(button=>{if(button.dataset.rowEdit===issue.path[1]?.id)button.click();});return;
      }
      const id=issue.path?.[1]?.id,item=snap().items.find(row=>row.id===id),part=snap().parts.find(row=>row.id===id),error=snap().errors.find(row=>row.id===id);
      const partCode=item?.partCode||part?.code||error?.partCode;if(!partCode||!mayEdit())return;
      ui.search='';ui.supplier='';ui.category='';ui.partCode=partCode;ui.errorId=item?.errorId||error?.id||'';render();if(item)editItem(item.id);else if(part)editPart(partCode);else editError(error.id);
    }});
    window.VersionDraftUI?.mount(root,{header:'.iqc-version',historyClient:transport,mountApprovedHistory,module:'IQC',scope:t('IQC 全庫','Toàn bộ IQC'),version:selected(),versions:control.versions,active:active(),flow:localSnapshot?{...control.workflow,working:localSnapshot}:control.workflow,busy:ui.busy,failed:!ui.busy&&sharedClient?.hasUnknown()&&!sharedClient?.confirmedOperation?.(),syncNotice:sharedClient?.confirmedOperation?.()?t('原操作收據已確認；核對草稿與權限中','Biên nhận gốc đã xác nhận; đang kiểm tra bản nháp và quyền'):'',actions:{begin:'#iqc-begin',save:'#iqc-save',submit:'#iqc-submit',withdraw:'#iqc-withdraw'},review:openReview,errors:'[data-shared-issue-kind="error"]',missing:'.iqc-pending,[data-shared-issue-kind="missing"]',checked:{missing:false},history:['.iqc-work-history','#iqc-case-history','[data-shared-issue-kind="warning"]'],status:['#iqc-shared-status']});
    window.scrollTo(0, pageScroll);
  }
  // Search updates only the results. Replacing a focused input on every keystroke
  // can replay a key/IME composition and turn a single "3" into "33".
  function refreshPartRows() {
    const list = root.querySelector('.iqc-part-list');
    if (!list) return;
    const data=snap(),parts=filteredParts();
    list.innerHTML = partRows(data,parts);
    root.querySelector('.iqc-match-count').textContent = `${t('符合', 'Phù hợp')} ${parts.length} / ${snap().parts.filter(part => !part.isDeleted).length} ${t('個零件', 'linh kiện')}`;
    bindPartRows();
  }
  function html() { return '<section class="iqc-page" id="iqc-page" data-i18n-skip="true"><div class="iqc-panel">正在載入 IQC 資料…</div></section>'; }
  async function mount(container) {
    retireApprovedHistory();
    root = container.querySelector('#iqc-page');
    if (!root) return;
    const mountToken=++mountSequence,mountLoadSequence=loadSequence+1,mountIdentity=identity(),mountEpoch=window.ProcessSync?.identityGeneration?.(),ownedRoot=root,delivery=window.ProcessSync?.captureDelivery?.(),current=()=>mountToken===mountSequence&&loadSequence===mountLoadSequence&&identity()===mountIdentity&&(typeof mountEpoch!=='number'||window.ProcessSync?.identityGeneration?.()===mountEpoch)&&!window.ProcessSync?.requiresReload&&root===ownedRoot&&ownedRoot.isConnected&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));
    navigationError=null;try { await load();if(!current())return; render(); } catch (error) {if(!current())return;navigationError=error; root.innerHTML = `<section class="iqc-panel iqc-alert" role="alert">${h(displayDraftError(error))} <button class="button ghost" id="iqc-retry">${t('重新載入','Tải lại')}</button></section>`; root.querySelector('#iqc-retry').onclick = () => mount(container); }
  }
  function twoConfirm(label) {
    return confirm(`${label}？`) && confirm(`${label}。此操作會寫入 IQC 草稿，請再次確認。`);
  }
  function dialog(content) {
    assertCurrentDisplay();
    if(readDenied)throw readDenied;
    if(host.ProcessSync?.requiresReload)throw Error('DELIVERY_INVALIDATED_REOPEN_REQUIRED');
    if(!document.querySelector('.iqc-dialog-overlay')){dialogBase=copy(snap());dialogGeneration=control?.workflow?.generation||null;dialogBeginReceipt=null;}
    const opener = document.activeElement, actor = identity(), actorId=actor?.id, epoch=host.ProcessSync?.identityGeneration?.(), delivery = host.ProcessSync?.captureDelivery?.();
    const overlay = document.createElement('div'); overlay.className = 'iqc-dialog-overlay'; overlay.dataset.i18nSkip = 'true';
    overlay.innerHTML = `<div class="iqc-dialog" role="dialog" aria-modal="true">${content}</div>`;
    if(control?.workflow){
      overlay.querySelectorAll('[name="nameVi"],[name="categoryId"]').forEach(input=>input.removeAttribute('required'));
      overlay.querySelectorAll('button[type="submit"]').forEach(button=>button.textContent=t('套用修改 · 尚未儲存','Áp dụng thay đổi · chưa lưu'));
    }
    document.body.append(overlay);
    sharedClient?.gatePermissions?.();
    overlay.style.zIndex = String(100010 + document.querySelectorAll('.iqc-dialog-overlay').length);
    const owner = { overlay, base:copy(snap()), generation:control?.workflow?.generation||null, photoIds:new Set(photoReferences(snap()).filter(photo=>localPhotos.has(photo.id)).map(photo=>photo.id)), terminal:false,
      detach(){overlay.inert=true;document.removeEventListener('keydown',esc);overlay.remove();},
      current(){
        if(owner.terminal)return false;
        if(host.ProcessSync?.requiresReload||identity()!==actor||identity()?.id!==actorId||host.ProcessSync?.identityGeneration?.()!==epoch||(delivery&&host.ProcessSync?.isCurrentDelivery?.(delivery)===false)){
          owner.terminal=true;owner.detach();return false;
        }
        return overlay.isConnected;
      },
      assert(){if(!owner.current())throw Error('DELIVERY_INVALIDATED_REOPEN_REQUIRED');}
    };
    editorOwners.add(owner);
    const close = () => { if(!owner.current()||owner.beforeClose?.()===false)return;owner.onClose?.();owner.terminal=true;editorOwners.delete(owner);overlay.remove();pruneLocalPhotos();if(!document.querySelector('.iqc-dialog-overlay')){dialogBase=null;dialogGeneration=null;dialogBeginReceipt=null;render();} document.removeEventListener('keydown', esc); if (opener?.isConnected) opener.focus({preventScroll:true}); };
    const esc = event => {
      if(!owner.current())return;
      if ([...document.querySelectorAll('.iqc-dialog-overlay')].at(-1) !== overlay || document.querySelector('.iqc-lightbox')) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const nodes=[...overlay.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(node=>!node.disabled&&node.getClientRects().length);
        const edge=event.shiftKey?nodes[0]:nodes.at(-1);
        if (document.activeElement===edge || !overlay.contains(document.activeElement)) {event.preventDefault();(event.shiftKey?nodes.at(-1):nodes[0])?.focus({preventScroll:true});}
      }
    };
    document.addEventListener('keydown', esc);
    overlay.querySelectorAll('[data-close]').forEach(button => button.onclick = close);
    overlay.querySelector('input:not([readonly]),textarea,select,button')?.focus({preventScroll:true});
    return { overlay, close, owner };
  }
  async function saveSnapshot(next, success = 'IQC 草稿已同步', owner) {
    assertCurrentDisplay();
    owner?.assert();
    const v = draft(); if (!v) throw Error('IQC 草稿不是可修改狀態');
    if(!mayEdit()||control.workflow?.pendingId||transport().hasUnknown())throw Error('PENDING_OR_PERMISSION_LOCKED');
    if(!localBase){localBase=copy(v.snapshot);localGeneration=owner?.generation??dialogGeneration??control.workflow?.generation;localBeginReceipt=copy(owner?.beginReceipt||dialogBeginReceipt||localBeginReceipt);}
    if(owner){
      // Apply only this form's delta onto current page input. Another form or
      // an acknowledged readback may have advanced unrelated local fields.
      const ownerBase=resolveLocalPhotos(owner.base),changes=snapshotChanges(ownerBase,resolveLocalPhotos(next),{localDisplay:true}),merged=resolveLocalPhotos(localSnapshot||v.snapshot),basisSnapshot=copy(localBase);
      for(const patch of changes.patches){const [kind,entity,field]=patch.path;
        if(patch.op==='insert'){if(merged[kind].some(row=>row.id===patch.value.id))throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');merged[kind].push(copy(patch.value));continue;}
        const row=merged[kind].find(value=>value.id===entity.id);if(!row)throw Error('IQC_LATER_INPUT_RECHECK_REQUIRED');
        if(patch.op==='remove'){merged[kind]=merged[kind].filter(value=>value.id!==entity.id);continue;}
        const basis=basisSnapshot[kind].find(value=>value.id===entity.id),old=ownerBase[kind].find(value=>value.id===entity.id);
        const orderedField=kind==='items'&&field==='rules'||kind==='parts'&&field==='supplierIds',plan=orderedField&&old?orderedListPlan(old[field],patch.value,row[field],field==='supplierIds'):null;
        // A form still displays its own base after an ACK. Reset only touched
        // cells that have no newer local intent; retain all other peer cells.
        if(plan&&basis&&orderedListPlan(old[field],basis[field],row[field],field==='supplierIds')){
          const current=copy(plan.wrap(row[field])),before=copy(plan.wrap(basis[field])),visible=plan.wrap(old[field]),currentIds=current.map(value=>value.id),basisIds=before.map(value=>value.id);
          for(const change of plan.changes){if(saveEqual(current.find(value=>value.id===change.id),before.find(value=>value.id===change.id)))applyListChange(before,{...change,value:visible.find(value=>value.id===change.id)||null});applyListChange(current,change);}
          row[field]=plan.unwrap(plan.reorder(current,'mine'));
          basis[field]=plan.unwrap((plan.localMoved||plan.localPrimary)&&saveEqual(currentIds,basisIds)?plan.restoreOrder(before,visible.map(value=>value.id)):before);
        }else if(['photos','mediaItems'].includes(field)&&old&&basis&&photoChanges(old[field],patch.value,row[field])&&photoChanges(old[field],basis[field],row[field])){
          for(const change of photoChanges(old[field],patch.value,row[field])){
            const current=row[field].find(value=>value.id===change.id),prior=basis[field].find(value=>value.id===change.id),visible=old[field].find(value=>value.id===change.id),same=change.fields?change.fields.every(key=>saveEqual(current?.[key],prior?.[key])):saveEqual(current,prior);
            if(same)applyPhotoChange(basis[field],{...change,value:visible||null});applyPhotoChange(row[field],change);
          }
        }else{if(basis&&old&&saveEqual(row[field],basis[field])){if(old[field]===undefined)delete basis[field];else basis[field]=copy(old[field]);}row[field]=copy(patch.value);}
      }
      localBase=basisSnapshot;localSnapshot=merged;
    }else localSnapshot=copy(next);
    render();
    notice(t('已套用本機修改，請保存後共用','Đã áp dụng cục bộ; lưu để chia sẻ'));

  }
  async function withDraft(action) {
    try {
      if (!mayEdit()) return;
      const pending = control.versions.find(v => v.status === 'pending');
      if (pending) return notice(t('目前版本已送審，請先撤回或發回再修改。','Phiên bản đang chờ duyệt; hãy rút hoặc trả lại trước khi sửa.'));
      if (!draft()) {
        const existing = control.versions.find(v => v.status === 'draft');
        if (existing) { ui.versionId = existing.id; render(); }
        else await post('begin');
      }
      action();
    } catch (error) { notice(displayDraftError(error)); }
  }
  async function mutateSnapshot(change, success, owner) {
    owner?.assert();
    const next = copy(owner?.base||localSnapshot||draft().snapshot); change(next); await saveSnapshot(next, success, owner);
  }
  async function upload(file, owner) {
    assertCurrentDisplay();const displayEpoch=historyDisplayEpoch;
    const current=()=>{if(displayEpoch!==historyDisplayEpoch)throw Error('APPROVED_HISTORY_SUPERSEDED');assertCurrentDisplay();owner?.assert();};
    if(readDenied)throw readDenied;current();uploadsInFlight++;
    try{const response=await fetch(photoUrl,{method:'PUT',headers:{...window.ProcessSync?.platformHeaders?.(),'Content-Type':file.type},body:file});current();const data=await response.json();current();if(!response.ok||!data.id)throw Error(data.error||'照片保存失敗');return{id:data.id,src:data.url,name:file.name};}finally{uploadsInFlight--;}
  }
  function photoViewerPhotos(photos, start = 0, label = t('照片', 'Ảnh')) {
    const owner = host.ProcessSync?.captureDelivery?.(),displayEpoch=historyDisplayEpoch;
    if (!photos.length || host.ProcessSync?.requiresReload || owner && host.ProcessSync?.isCurrentDelivery?.(owner) !== true) return;
    let index = start, closed = false;
    const overlay = document.createElement('div'); overlay.className = 'iqc-lightbox'; overlay.dataset.i18nSkip = 'true'; document.body.append(overlay);
    const current = () => displayEpoch===historyDisplayEpoch && !closed && !host.ProcessSync?.requiresReload && (!owner || host.ProcessSync?.isCurrentDelivery?.(owner) === true);
    const draw = () => { if (!current()) { close(); return; } overlay.innerHTML = `<div class="iqc-lightbox-content"><div class="iqc-actions"><button class="button ghost" id="iqc-photo-prev">←</button><b>${index+1} / ${photos.length}</b><button class="button ghost" id="iqc-photo-next">→</button><button class="button ghost" id="iqc-photo-close">${t('關閉','Đóng')}</button></div><img src="${h(photos[index].src)}" alt="${h(label)}"><p data-i18n-skip="true">${h(photos[index].note || photos[index].name || '')}</p></div>`; overlay.querySelector('#iqc-photo-prev').onclick = () => { if (!current()) { close(); return; } index = (index - 1 + photos.length) % photos.length; draw(); }; overlay.querySelector('#iqc-photo-next').onclick = () => { if (!current()) { close(); return; } index = (index + 1) % photos.length; draw(); }; overlay.querySelector('#iqc-photo-close').onclick = close; };
    const key = event => { if (!current()) { close(); return; } if (event.key === 'Escape') close(); if (event.key === 'ArrowLeft') { index = (index - 1 + photos.length) % photos.length; draw(); } if (event.key === 'ArrowRight') { index = (index + 1) % photos.length; draw(); } };
    const close = () => { if (closed) return; closed = true; document.removeEventListener('keydown', key); overlay.querySelectorAll('button').forEach(button => button.onclick = null); overlay.querySelectorAll('img').forEach(image => image.removeAttribute('src')); overlay.replaceChildren(); overlay.remove(); photoViewerDisposers.delete(close); photos = []; approvedHistoryView?.relabel(); };
    photoViewerDisposers.add(close); document.addEventListener('keydown', key); draw();
  }
  function photoViewer(partCode, start = 0) {
    const part = snap().parts.find(item => item.code === partCode);
    photoViewerPhotos(part?.photos || [], start, t('零件照片', 'Ảnh linh kiện'));
  }
  function itemPhotoViewer(itemId, start = 0) {
    const item = snap().items.find(row => row.id === itemId);
    photoViewerPhotos(item?.mediaItems || [], start, t('檢查項目照片', 'Ảnh hạng mục'));
  }

  function bindPartRows() {
    const list = root?.querySelector('.iqc-part-list');
    if (!list) return;
    list.querySelectorAll('[data-select-part]').forEach(row => {
      const select = () => { ui.partCode = row.dataset.selectPart; ui.errorId = ''; render(); };
      row.addEventListener('click',guardWorking(row,event=>{if(!event.target.closest('button'))select();}));
      row.addEventListener('keydown',guardWorking(row,event=>{if(event.target===row&&(event.key==='Enter'||event.key===' ')){event.preventDefault();select();}}));
    });
    list.querySelectorAll('[data-photo-part]').forEach(button => button.onclick = guardWorking(button,event => { event.stopPropagation(); photoViewer(button.dataset.photoPart, 0); }));
    list.querySelectorAll('[data-edit-part]').forEach(button => button.onclick = guardWorking(button,event => { event.stopPropagation(); editPart(button.dataset.editPart); }));
    list.querySelectorAll('[data-delete-part]').forEach(button => button.onclick = guardWorking(button,async event => {
      event.stopPropagation(); const code = button.dataset.deletePart;
      if (!twoConfirm(`${t('刪除零件', 'Xóa linh kiện')} ${code}`)) return;
      try { await mutateSnapshot(next => { next.parts.find(item => item.code === code).isDeleted = true; }, t('零件已標記刪除於草稿','Đã đánh dấu xóa linh kiện trong bản nháp')); if (ui.partCode === code) ui.partCode = ''; render(); }
      catch (error) { notice(displayDraftError(error)); }
    }));
  }

  async function openReview() {
    const navigation=window.ProcessDeliveryNavigation;
    if(navigation?.approval){
      const result=await navigation.approval('quality');
      if(result?.status!=='ready')return;
    }else{
      state.view='approval';
      state.approvalTab='quality';
      window.render();
    }
    document.querySelector('#approval-panel-quality [data-review-jump="iqc"]')?.click();
  }

  function bind() {
    const on = (selector, event, handler) => root.querySelectorAll(selector).forEach(node => node.addEventListener(event,guardWorking(node,handler)));
    on('#iqc-version', 'change', event => { void selectVersion(event.target.value); });
    const updateSearch = event => { if (event.isComposing || ui.search === event.target.value) return; ui.search = event.target.value; refreshPartRows(); };
    on('#iqc-search', 'input', updateSearch);
    on('#iqc-search', 'compositionend', updateSearch);
    on('#iqc-supplier', 'change', event => { ui.supplier = event.target.value; render(); });
    on('#iqc-category', 'change', event => { ui.category = event.target.value; render(); });
    bindPartRows();
    on('[data-select-error]', 'click', event => { ui.errorId = event.currentTarget.dataset.selectError; render(); });
    on('[data-iqc-issue-index]', 'click', event => {
      const issue = control.issues[Number(event.currentTarget.dataset.iqcIssueIndex)];
      if (!issue?.partCode) return;
      const code = issue.partCode;
      ui.search = ''; ui.supplier = ''; ui.category = ''; ui.partCode = code; ui.errorId = '';
      const checkNo = String(issue.message || '').match(/[A-Za-z0-9]+-IQC-L\d+-\d+/)?.[0];
      const issueItem = checkNo ? snap().items.find(item => item.checkNo === checkNo) : null;
      if (issueItem) { ui.errorId = issueItem.errorId; ui.openItems.add(issueItem.id); }
      render(); root.querySelector('.iqc-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!draft() || !mayEdit()) return;
      if (issueItem) editItem(issueItem.id);
      else if (issue.type === 'NO_SOURCE_IMAGE' || String(issue.type).startsWith('SUPPLIER_')) editPart(code);
    });
    on('[data-iqc-pending]', 'click', event => {
      const issue=currentContentIssues()?.filter(issue=>issue.kind==='missing')[Number(event.currentTarget.dataset.iqcPending)];
      if(!issue||!draft())return;
      const collection=issue.path?.[0],id=issue.path?.[1]?.id;
      if(['categories','suppliers'].includes(collection)){if(mayEdit()){manageList(collection);document.querySelectorAll('[data-row-edit]').forEach(button=>{if(button.dataset.rowEdit===id)button.click();});}return;}
      const item=collection==='items'?snap().items.find(row=>row.id===id):null,error=collection==='errors'?snap().errors.find(row=>row.id===id):null,part=snap().parts.find(row=>row.id===id),partCode=item?.partCode||error?.partCode||part?.code;
      if(!partCode)return;
      ui.search='';ui.supplier='';ui.category='';ui.partCode=partCode;ui.errorId=item?.errorId||'';
      render();root.querySelector('.iqc-detail')?.scrollIntoView({behavior:'smooth',block:'start'});
      if(!mayEdit())return;
      if(item)editItem(item.id);else if(error)editError(error.id);else editPart(partCode);
    });
    on('.iqc-detail [data-photo-part]', 'click', event => photoViewer(event.currentTarget.dataset.photoPart, Number(event.currentTarget.dataset.photoIndex || 0)));
    on('.iqc-detail [data-item-photo]', 'click', event => { event.preventDefault(); event.stopPropagation(); itemPhotoViewer(event.currentTarget.dataset.itemPhoto, Number(event.currentTarget.dataset.photoIndex || 0)); });
    on('[data-item-details]', 'toggle', event => { const id = event.currentTarget.dataset.itemDetails; if (event.currentTarget.open) ui.openItems.add(id); else ui.openItems.delete(id); });
    on('#iqc-preview','click',async()=>{const displayEpoch=historyDisplayEpoch,page=root,current=()=>historyAllowsMutation()&&displayEpoch===historyDisplayEpoch&&root===page&&page.isConnected;try{const response=await fetch('/process/iqc-source.json',{cache:'no-store'});if(!current())return;if(!response.ok)throw Error('IQC 來源預覽尚未建立');const preview=await response.json();if(!current())return;if(preview.snapshot?.parts?.length!==187)throw Error('IQC 來源筆數不符，沒有提供匯入');ui.preview=preview;ui.previewError=preview.ready?'':'類別對照檔尚未核對完成；可預覽來源，但不能匯入草稿';}catch(error){if(!current())return;ui.previewError=error.message;}if(current())render();});
    on('#iqc-import', 'click', importPreview);
    on('#iqc-begin', 'click', async () => { try { await post('begin'); notice(t('IQC 草稿已開啟','Đã mở bản nháp IQC')); } catch (error) { notice(displayDraftError(error)); } });
    on('#iqc-save', 'click', async () => { try { const saved=await post('save');if(saved===false)return;notice(t('IQC 草稿已保存並共用','Đã lưu và chia sẻ bản nháp IQC')); } catch (error) { notice(displayDraftError(error)); } });
    on('#iqc-submit', 'click', async () => { try { const result=await post('submit'); if(result)notice(t('IQC 已送審。請至版本確認平台 → 品質系統資料庫 → IQC 查看。','Đã gửi IQC. Xem tại Duyệt phiên bản → Cơ sở dữ liệu chất lượng → IQC.')); } catch (error) { notice(displayDraftError(error)); } });
    on('#iqc-withdraw', 'click', async () => { try { await post('withdraw'); void window.RoutineEquipmentUI?.reconcilePendingReplacements?.(); notice(t('IQC 送審已撤回，仍保留同一草稿','Đã rút hồ sơ IQC; bản nháp được giữ lại')); } catch (error) { notice(displayDraftError(error)); } });
    on('#iqc-manage-suppliers', 'click', () => withDraft(() => manageList('suppliers')));
    on('#iqc-manage-categories', 'click', () => withDraft(() => manageList('categories')));
    on('#iqc-add-part', 'click', () => withDraft(() => editPart()));
    on('#iqc-add-error', 'click', () => editError());
    on('[data-edit-error]', 'click', event => editError(event.currentTarget.dataset.editError));
    on('[data-delete-error]', 'click', async event => { const id = event.currentTarget.dataset.deleteError; const error = snap().errors.find(item => item.id === id); if (snap().items.some(item => item.errorId === id && !item.isDeleted)) return notice(t('請先刪除所屬檢查項目','Hãy xóa các hạng mục thuộc mã lỗi trước')); if (!twoConfirm(`${t('刪除錯誤代碼', 'Xóa mã lỗi')} ${error.code}`)) return; try { await mutateSnapshot(next => { next.errors.find(item => item.id === id).isDeleted = true; }, t('錯誤代碼已標記刪除','Đã đánh dấu xóa mã lỗi')); } catch (failure) { notice(displayDraftError(failure)); } });
    on('[data-add-item]', 'click', event => editItem('', event.currentTarget.dataset.addItem));
    on('[data-edit-item]', 'click', event => editItem(event.currentTarget.dataset.editItem));
    on('[data-delete-item]', 'click', async event => { const id = event.currentTarget.dataset.deleteItem, item = snap().items.find(row => row.id === id); if (!twoConfirm(`${t('刪除檢查項目', 'Xóa hạng mục')} ${item.checkNo}`)) return; try { await mutateSnapshot(next => { next.items.find(row => row.id === id).isDeleted = true; }, t('檢查項目已標記刪除','Đã đánh dấu xóa hạng mục')); } catch (failure) { notice(displayDraftError(failure)); } });
  }

  async function importPreview() {
    const source = ui.preview;
    if (!source?.ready || !mayEdit()) return;
    if (!confirm(`${t('確認匯入', 'Xác nhận nhập')} ${source.snapshot.parts.length} ${t('個零件至未核准草稿？', 'linh kiện vào bản nháp chưa duyệt?')}`)) return;
    const data = copy(source);
    const photos = data.snapshot.parts.flatMap(part => part.photos);
    let cursor = 0;
    const worker = async () => { while (cursor < photos.length) { const photo = photos[cursor++]; const response = await fetch(photo.webPath); if (!response.ok) throw Error(`${photo.webPath} 讀取失敗`); const bytes = await response.blob(); const uploaded = await upload(new File([bytes], photo.name || 'iqc-source.jpg', { type: 'image/jpeg' })); if (uploaded.id !== photo.id) throw Error(`${photo.webPath} 圖片校驗失敗`); photo.src = uploaded.src; delete photo.webPath; } };
    try { await Promise.all(Array.from({ length: 6 }, worker)); await post('import', { source: data }); ui.preview = null; notice('IQC Excel 已匯入未核准草稿'); }
    catch (error) { notice(`IQC 匯入未完成：${displayDraftError(error)}`); }
  }

  function manageList(kind) {
    const title = kind === 'categories' ? t('修改類別清單', 'Sửa danh sách nhóm') : t('修改供應商清單', 'Sửa danh sách nhà cung cấp');
    const rows = copy(snap()[kind]);
    const sorted = () => [...rows].sort((a,b) => {
      const rank = item => kind === 'suppliers' ? item.nameVi === 'NƯỚC NGOÀI' ? 0 : item.nameVi === 'CÔNG TY' ? 1 : 2 : 0;
      return rank(a)-rank(b) || a.nameVi.localeCompare(b.nameVi, 'vi');
    });
    const { overlay, close, owner } = dialog(`<div class="iqc-dialog-title"><h3>${title}</h3><button type="button" class="button ghost" data-close>${t('關閉', 'Đóng')}</button></div><label for="iqc-list-search">${t('搜尋清單', 'Tìm trong danh sách')}</label><input id="iqc-list-search" aria-label="${t('搜尋清單', 'Tìm trong danh sách')}"><div id="iqc-managed-rows" class="iqc-managed-list"></div><div class="iqc-list-add"><label for="iqc-list-new">${t('新增越文名稱', 'Thêm tên tiếng Việt')}</label><div class="iqc-inline"><input id="iqc-list-new" placeholder="${t('越文名稱', 'Tên tiếng Việt')}" data-i18n-skip="true"><button class="button ghost" id="iqc-list-add">${t('新增', 'Thêm')}</button></div></div><p class="iqc-error" id="iqc-list-error" role="alert"></p><footer><button class="button ghost" data-close>${t('取消', 'Hủy')}</button><button class="button signal" id="iqc-list-save">${t('套用本機修改', 'Áp dụng cục bộ')}</button></footer>`);
    const search = overlay.querySelector('#iqc-list-search');
    const applySearch = () => {if(!owner.current())return;overlay.querySelectorAll('[data-row-id]').forEach(row => {
      row.hidden = !rows.find(item => item.id === row.dataset.rowId)?.nameVi.toLocaleLowerCase().includes(search.value.toLocaleLowerCase());
    });};
    search.oninput = applySearch;
    const draw = () => {
      overlay.querySelector('#iqc-managed-rows').innerHTML = sorted().map(item => `<div class="iqc-managed-row" data-row-id="${h(item.id)}"><strong data-row-label data-i18n-skip="true">${h(item.nameVi)}</strong><input data-row-name="${h(item.id)}" value="${h(item.nameVi)}" aria-label="${t('越文名稱', 'Tên tiếng Việt')}" data-i18n-skip="true" hidden><button type="button" class="button ghost iqc-small" data-row-edit="${h(item.id)}">${t('修改', 'Sửa')}</button><button type="button" class="button iqc-danger iqc-small" data-row-remove="${h(item.id)}">${t('刪除', 'Xóa')}</button></div>`).join('');
      overlay.querySelectorAll('[data-row-edit]').forEach(button => button.onclick = () => { if(!owner.current())return; const row = button.closest('[data-row-id]'), input = row.querySelector('[data-row-name]'), label = row.querySelector('[data-row-label]'); const editing = input.hidden; input.hidden = !editing; label.hidden = editing; button.textContent = editing ? t('完成', 'Xong') : t('修改','Sửa'); if (editing) { input.focus(); input.select(); } });
      overlay.querySelectorAll('[data-row-name]').forEach(input => input.oninput = () => { if(!owner.current())return; const item = rows.find(row => row.id === input.dataset.rowName); item.nameVi = input.value; input.closest('[data-row-id]').querySelector('[data-row-label]').textContent = input.value; });
      overlay.querySelectorAll('[data-row-remove]').forEach(button => button.onclick = () => { if(!owner.current())return;
        const item = rows.find(row => row.id === button.dataset.rowRemove);
        const references = snap().parts.filter(part => kind === 'categories' ? part.categoryId === item.id : part.supplierIds.includes(item.id));
        if (references.length) { overlay.querySelector('#iqc-list-error').textContent = `${references.length} ${t('個零件仍在使用，請先改派', 'linh kiện đang sử dụng; hãy chuyển trước')}`; return; }
        if (!twoConfirm(`${t('刪除', 'Xóa')} ${item.nameVi}`)) return;
        rows.splice(rows.indexOf(item),1); draw();
      });
      applySearch();
      sharedClient?.gatePermissions?.();
    };
    draw();
    overlay.querySelector('#iqc-list-add').onclick = () => { if(!owner.current()||!mayCreate())return; const input = overlay.querySelector('#iqc-list-new'); const value = input.value.trim(); if (!value) return; if (rows.some(item => item.nameVi === value)) { overlay.querySelector('#iqc-list-error').textContent = t('名稱不可重複','Tên không được trùng'); return; } rows.push({ id: crypto.randomUUID(), nameVi: value }); input.value = ''; search.value = ''; draw(); };
    overlay.querySelector('#iqc-list-save').onclick = async () => { if(!owner.current())return; if (rows.some(item => !item.nameVi.trim()) || new Set(rows.map(item => item.nameVi.trim())).size !== rows.length) { overlay.querySelector('#iqc-list-error').textContent = t('名稱不可空白或重複', 'Tên không được trống hoặc trùng'); return; } try { await mutateSnapshot(next => { next[kind] = rows; }, `${title}已儲存`, owner); close(); } catch (error) { if(!owner.current())return;overlay.querySelector('#iqc-list-error').textContent = displayDraftError(error); } };
  }

  function editPart(code = '') {
    if(!code&&!mayCreate())return notice(t('沒有新增權限','Không có quyền thêm'));
    const formActor=identity(),formActorId=formActor?.id,formGeneration=control?.workflow?.generation,formVersionId=selected()?.id;
    const formCurrent=()=>owner.current()&&identity()===formActor&&formActor?.id===formActorId&&control?.workflow?.generation===formGeneration&&selected()?.id===formVersionId;
    const assertFormCurrent=()=>{if(!formCurrent())throw Error('DEPENDENCY_CHANGED_RECONFIRM');if(control?.workflow?.pendingId||transport().permission('edit')===false)throw Error('PENDING_OR_PERMISSION_LOCKED');};
    const data = snap(), old = data.parts.find(item => item.code === code), suppliers = [...data.suppliers].sort((a,b) => {
      const rank = x => x.nameVi === 'NƯỚC NGOÀI' ? 0 : x.nameVi === 'CÔNG TY' ? 1 : 2;
      return rank(a)-rank(b) || a.nameVi.localeCompare(b.nameVi,'vi');
    });
    const supplierIds = [...(old?.supplierIds || [])], photos = copy(old?.photos || []);
    const rawSupplierNote = old?.supplierRaw && old.supplierRaw !== supplierIds.map(id => name(data.suppliers,id)).join(' → ') ? `<details class="iqc-source-note"><summary>${t('匯入供應商備註', 'Ghi chú nhà cung cấp gốc')}</summary><p data-i18n-skip="true">${h(old.supplierRaw)}</p></details>` : '';
    const { overlay, close, owner } = dialog(`<h3>${old ? t('修改零件', 'Sửa linh kiện') : t('新增零件', 'Thêm linh kiện')}</h3><form id="iqc-part-form"><div class="iqc-form-grid"><div class="iqc-field"><label>${t('零件編號', 'Mã linh kiện')}</label><input name="code" required value="${h(old?.code || '')}" ${old ? 'readonly' : ''} data-i18n-skip="true"></div><div class="iqc-field"><label>${t('零件名稱（越文）', 'Tên linh kiện (tiếng Việt)')}</label><input name="nameVi" required value="${h(old?.nameVi || '')}" data-i18n-skip="true"></div></div><div class="iqc-field"><label>${t('規格（越文）', 'Quy cách (tiếng Việt)')}</label><textarea name="specificationVi" data-i18n-skip="true">${h(old?.specificationVi || '')}</textarea></div><div class="iqc-field"><label>${t('零件類別', 'Nhóm linh kiện')}</label><select name="categoryId" required><option value="">${t('選擇類別', 'Chọn nhóm')}</option>${data.categories.map(item => `<option value="${h(item.id)}" ${old?.categoryId === item.id ? 'selected' : ''} data-i18n-skip="true">${h(item.nameVi)}</option>`).join('')}</select></div><div class="iqc-field"><label>${t('第一、第二及後續供應商（依順序）', 'Nhà cung cấp thứ nhất, thứ hai và tiếp theo (theo thứ tự)')}</label><div id="iqc-part-suppliers"></div><button type="button" class="button ghost" id="iqc-part-add-supplier">${t('＋新增供應商位置', '＋Thêm vị trí nhà cung cấp')}</button></div>${rawSupplierNote}<div class="iqc-field"><label>${t('零件照片（可多張）', 'Ảnh linh kiện (nhiều ảnh)')}</label><input type="file" id="iqc-part-file" accept="image/jpeg,image/png,image/webp,image/gif" multiple><div id="iqc-part-photos"></div></div><p class="iqc-error" id="iqc-part-error" role="alert"></p><footer><button type="button" class="button ghost" data-close>${t('取消', 'Hủy')}</button><button class="button signal" type="submit">${window.VersionDraftUI.t('apply')}</button></footer></form>`);
    const showError = error => {if(owner.current())overlay.querySelector('#iqc-part-error').textContent = displayDraftError(error);};
    const drawSuppliers = () => { overlay.querySelector('#iqc-part-suppliers').innerHTML = supplierIds.map((id,index) => `<div class="iqc-supplier-row"><label>${t('供應商', 'Nhà cung cấp')} ${index+1}<select data-supplier-index="${index}"><option value="">${t('選擇供應商', 'Chọn nhà cung cấp')}</option>${suppliers.map(item => `<option value="${h(item.id)}" ${item.id === id ? 'selected' : ''} data-i18n-skip="true">${h(item.nameVi)}</option>`).join('')}</select></label><button type="button" class="button ghost" data-supplier-up="${index}" ${index ? '' : 'disabled'} aria-label="${t('向前移動','Chuyển lên')}">↑</button><button type="button" class="button ghost" data-supplier-down="${index}" ${index < supplierIds.length-1 ? '' : 'disabled'} aria-label="${t('向後移動','Chuyển xuống')}">↓</button><button type="button" class="button iqc-danger" data-supplier-remove="${index}">${t('移除', 'Bỏ')}</button></div>`).join(''); overlay.querySelectorAll('[data-supplier-index]').forEach(select => select.onchange = () => { if(!owner.current())return; supplierIds[Number(select.dataset.supplierIndex)] = select.value; }); overlay.querySelectorAll('[data-supplier-up]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.supplierUp); [supplierIds[i-1],supplierIds[i]]=[supplierIds[i],supplierIds[i-1]]; drawSuppliers(); }); overlay.querySelectorAll('[data-supplier-down]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.supplierDown); [supplierIds[i+1],supplierIds[i]]=[supplierIds[i],supplierIds[i+1]]; drawSuppliers(); }); overlay.querySelectorAll('[data-supplier-remove]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.supplierRemove); if (!twoConfirm(`${t('移除供應商', 'Bỏ nhà cung cấp')} ${i+1}`)) return; supplierIds.splice(i,1); drawSuppliers(); }); };
    const drawPhotos = () => { overlay.querySelector('#iqc-part-photos').innerHTML = photos.map((photo,index) => `<div class="iqc-photo-edit"><img src="${h(photo.src)}" alt="${t('零件照片', 'Ảnh linh kiện')}"><span>${index+1}</span><button type="button" class="button ghost" data-photo-up="${index}" ${index ? '' : 'disabled'}>↑</button><button type="button" class="button ghost" data-photo-down="${index}" ${index < photos.length-1 ? '' : 'disabled'}>↓</button><button type="button" class="button iqc-danger" data-photo-remove="${index}">${t('移除', 'Bỏ')}</button></div>`).join(''); overlay.querySelectorAll('[data-photo-up]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.photoUp); [photos[i-1],photos[i]]=[photos[i],photos[i-1]]; drawPhotos(); }); overlay.querySelectorAll('[data-photo-down]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.photoDown); [photos[i+1],photos[i]]=[photos[i],photos[i+1]]; drawPhotos(); }); overlay.querySelectorAll('[data-photo-remove]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.photoRemove); if (!twoConfirm(`${t('移除照片', 'Bỏ ảnh')} ${i+1}`)) return; photos.splice(i,1); drawPhotos(); }); };
    overlay.querySelector('#iqc-part-form').insertAdjacentHTML('afterbegin',`<label class="iqc-enabled"><input type="checkbox" name="partEnabled" ${old?.isEnabled!==false?'checked':''}>${t('啟用此 IQC 零件','Kích hoạt linh kiện IQC')}</label>`);
    drawSuppliers(); drawPhotos();
    overlay.querySelector('#iqc-part-add-supplier').onclick = () => { if(!owner.current())return; supplierIds.push(''); drawSuppliers(); };
    overlay.querySelector('#iqc-part-file').onchange = async event => { if(!owner.current())return; const files = [...event.target.files]; for (const file of files) { try { assertFormCurrent(); const photo=stagePhoto(file,owner); assertFormCurrent(); photos.push(photo); drawPhotos(); } catch (error) { showError(error); return; } } if(owner.current())event.target.value = ''; };
    overlay.querySelector('#iqc-part-form').onsubmit = async event => { event.preventDefault();if(!owner.current())return; const form = event.currentTarget; try { assertFormCurrent(); } catch(error) { showError(error); return; } if(!old&&!mayCreate())return showError(t('沒有新增權限','Không có quyền thêm')); const partCode = formText(form, 'code').trim(); const nameVi = formText(form, 'nameVi'); const categoryId = formText(form, 'categoryId'); if (!partCode || !nameVi.trim()) return showError(t('請填寫零件編號及越文名稱','Hãy nhập mã và tên tiếng Việt của linh kiện')); if (!categoryId) return showError(t('請選擇零件類別','Hãy chọn nhóm linh kiện')); if (supplierIds.some(id => !id) || new Set(supplierIds).size !== supplierIds.length) return showError(t('供應商不可空白或重複','Nhà cung cấp không được trống hoặc trùng')); if (!old && data.parts.some(item => item.code === partCode)) return showError(t('零件編號已存在','Mã linh kiện đã tồn tại')); try { await mutateSnapshot(next => { const part = old ? next.parts.find(item => item.id === old.id) : { id: crypto.randomUUID(), code: partCode, supplierRaw: '', standardCode: '', sourceRow: undefined }; Object.assign(part, { isEnabled:form.elements.partEnabled.checked, nameVi, specificationVi: formText(form, 'specificationVi'), categoryId, supplierIds, photos }); if (!old) next.parts.push(part); }, t('零件已儲存至 IQC 草稿','Đã lưu linh kiện vào bản nháp IQC'), owner); if(formCurrent()){ui.partCode = partCode; close(); render();} } catch (error) { showError(error); } };
  }

  function previewNumber(prefix, reserved = [], width = 0) {
    const numbers = reserved.filter(code => code.startsWith(prefix)).map(code => Number(code.slice(prefix.length))).filter(Number.isInteger);
    return prefix + String(Math.max(0, ...numbers) + 1).padStart(width, '0');
  }
  // Initial recovery scope is one existing error name only. Other IQC forms,
  // multi-row lists and all File/photo buffers remain document-lifetime only.
  const errorRecoveryScope='IQC:error-name';
  let errorRecoverySession=null,errorRecoveryOwner=null,errorRecoveryVerified=null,errorBatch=null,errorLocalRevision=0;
  let errorBaseCache=null;
  function errorBase(flow=control?.workflow,versionId=selected()?.id){const parts=[flow?.generation,flow?.revision,flow?.saved?.id||null,versionId];if(!errorBaseCache||parts.some((value,index)=>value!==errorBaseCache.parts[index]))errorBaseCache={parts,value:JSON.stringify(parts)};return errorBaseCache.value;}
  function errorWorkspaceOwner(){
    const actor=identity(),actorId=actor?.id,epoch=host.ProcessSync?.identityGeneration?.(),delivery=host.ProcessSync?.captureDelivery?.(),mount=mountSequence,load=loadSequence,versionId=selected()?.id;
    return ()=>identity()===actor&&identity()?.id===actorId&&host.ProcessSync?.identityGeneration?.()===epoch&&mountSequence===mount&&loadSequence===load&&selected()?.id===versionId&&!readDenied&&!host.ProcessSync?.requiresReload&&(!delivery||host.ProcessSync?.isCurrentDelivery?.(delivery)!==false);
  }
  function errorChanged(batch=errorBatch){return !!batch&&batch.input.value!==batch.baseName;}
  function errorRecoveryContext(owned){
    const verified=errorRecoveryVerified,flow=verified?.owned()===true?verified.flow:control?.workflow;
    return {actorId:identity()?.id,scope:errorRecoveryScope,epoch:host.ProcessSync?.identityGeneration?.(),baseVersion:errorBase(flow),canView:owned()&&sharedClient?.permission('view')===true,
      canEdit:owned()&&sharedClient?.permission('edit')===true&&selected()?.status==='draft',pending:!!flow?.pendingId,verified:verified?.owned()===true,
      hasLocalChanges:errorChanged()||[...editorOwners].some(owner=>owner!==errorBatch?.owner&&!owner.terminal&&owner.overlay.isConnected),localRevision:errorLocalRevision,
      writeState:errorBatch?.pending||sharedClient?.hasUnknown()?'unknown':'idle'};
  }
  function paintErrorRecovery(){
    const batch=errorBatch;if(!batch?.owner.current())return;
    const status=errorRecoverySession?.status(),node=batch.owner.overlay.querySelector('[data-iqc-local-status]');
    if(node)node.textContent=[batch.pending?t('操作結果待確認；只查原回執，不會重送。','Chưa xác nhận kết quả; chỉ kiểm tra biên nhận, không gửi lại.'):errorChanged(batch)?status?.durable?t('名稱未套用 · 本機副本已儲存。','Tên chưa áp dụng · bản cục bộ đã lưu.'):t('名稱未套用 · 目前輸入保留在此頁。','Tên chưa áp dụng · đầu vào đang giữ trên trang.'): '',batch.error,status&&!status.canRecover?t('此瀏覽器僅保留本次輸入，無法恢復其他執行階段。','Trình duyệt chỉ giữ đầu vào mới; không khôi phục phiên khác.'): '',status&&!['OK','EMPTY','SCHEDULED'].includes(status.code)?status.code:''].filter(Boolean).join(' · ');
    const submit=batch.owner.overlay.querySelector('button[type="submit"]');if(submit)submit.disabled=ui.busy||!!batch.pending||sharedClient?.permission('edit')!==true;
  }
  function prepareErrorRecovery(){
    if(!control?.workflow||!identity()?.id)return null;
    if(errorRecoverySession&&errorRecoveryOwner?.())return errorRecoverySession;
    errorRecoverySession?.close();errorRecoveryVerified=null;errorRecoveryOwner=errorWorkspaceOwner();
    if(!host.LocalDraftRecoverySession)throw Error('RECOVERY_HELPER_UNAVAILABLE');
    const owned=errorRecoveryOwner,session=host.LocalDraftRecoverySession.create({current:owned,getContext:()=>errorRecoveryContext(owned),onStatus:status=>{if(session===errorRecoverySession&&owned()&&status.code!=='SCHEDULED')paintErrorRecovery();}});
    errorRecoverySession=session;void session.ready.then(()=>{if(session===errorRecoverySession&&owned())paintErrorRecovery();});return session;
  }
  function errorProjection(batch=errorBatch){
    if(!batch||!batch.owner.current()||!errorRecoveryOwner?.())throw Error('RECOVERY_CONTEXT_CHANGED');
    const payload={kind:'error-name',versionId:batch.versionId,rowId:batch.rowId,baseName:batch.baseName,desiredName:batch.input.value};validateErrorProjection(payload);return payload;
  }
  function validateErrorProjection(payload,flow){
    const keys=['kind','versionId','rowId','baseName','desiredName'];
    if(!payload||Object.keys(payload).length!==keys.length||!keys.every(key=>Object.hasOwn(payload,key))||payload.kind!=='error-name'||!['versionId','rowId','baseName','desiredName'].every(key=>typeof payload[key]==='string'&&payload[key].length<=32768)||!payload.versionId||!payload.rowId)throw Error('INVALID_IQC_NAME_RECOVERY');
    if(flow){const rows=flow.working.errors.filter(row=>row.id===payload.rowId&&!row.isDeleted);if(rows.length!==1||rows[0].nameVi!==payload.baseName)throw Error('IQC_NAME_BASE_CONFLICT');}
    return payload;
  }
  function queueErrorRecovery(){
    const batch=errorBatch,session=errorRecoverySession;if(!batch||!session)return;
    const result=session.schedule(()=>{if(batch!==errorBatch||session!==errorRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');return errorProjection(batch);});
    if(!result.ok){batch.error=result.code;paintErrorRecovery();}
  }
  function persistErrorRecovery(batch){
    if(batch!==errorBatch||!errorRecoverySession)throw Error('RECOVERY_UNAVAILABLE');queueErrorRecovery();const saved=errorRecoverySession.flush();if(!saved.ok||!saved.durable)throw Error(saved.code||'RECOVERY_STORAGE_UNAVAILABLE');
  }
  function checkErrorRead(result,versionId,edit=true){
    const flow=result?.control?.workflow,current=control?.workflow;
    if(!flow||flow.scope!=='iqc'||typeof flow.generation!=='string'||!Number.isSafeInteger(flow.revision)||result.permissions?.view!==true||!completeSnapshot(flow.working))throw Error('AUTHORITATIVE_READBACK_REQUIRED');
    if(current&&(current.generation!==flow.generation||flow.revision<current.revision)||Number.isInteger(revision)&&result.revision<revision)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
    if(edit&&(result.permissions.edit!==true||flow.pendingId))throw Error(flow.pendingId?'PENDING_LOCKED':'FORBIDDEN');
    if(edit&&!result.control.versions?.some(version=>version.id===versionId&&version.status==='draft'))throw Error('STALE_GENERATION');
    return flow;
  }
  async function ensureErrorRecovery(session,owned){
    await session.ready;if(!owned()||session!==errorRecoverySession)throw Error('RECOVERY_CONTEXT_CHANGED');
    if(session.status().ready)return null;
    const result=await transport().read(undefined,{isCurrent:owned,requireAcceptedAccess:true});if(!owned())throw Error('RECOVERY_CONTEXT_CHANGED');
    const flow=checkErrorRead(result,selected()?.id,false);errorRecoveryVerified={owned,flow};
    try{const ready=await session.resume();if(!ready.ok||!ready.ready)throw Error(ready.code);return result;}finally{errorRecoveryVerified=null;}
  }
  function errorActionOwner(batch=errorBatch,trackRevision=true){
    const workspace=errorWorkspaceOwner(),localRevision=errorLocalRevision,session=errorRecoverySession,dialogOwner=batch?.owner;
    return ()=>workspace()&&batch===errorBatch&&batch?.owner===dialogOwner&&dialogOwner?.current()&&session===errorRecoverySession&&(!trackRevision||localRevision===errorLocalRevision);
  }
  async function restoreErrorRecord(key,confirmPreview){
    const batch=errorBatch,session=errorRecoverySession,owned=errorActionOwner();
    const check=()=>{if(!owned()||ui.busy||batch.pending||errorChanged(batch))throw Error('RECOVERY_CONTEXT_CHANGED');};
    try{
      check();const resumed=await ensureErrorRecovery(session,owned);check();const claim=await session.claim(key);check();if(!claim.ok)throw Error(claim.code);
      let preview=session.preview(key);if(!preview.ok||preview.kind!=='local')throw Error(preview.code||'RECEIPT_REQUIRED');
      const result=resumed||await transport().read(undefined,{isCurrent:owned,requireAcceptedAccess:true});check();const flow=checkErrorRead(result,batch.versionId),baseVersion=errorBase(flow,batch.versionId);
      errorRecoveryVerified={owned,flow};preview=session.preview(key);if(!preview.ok||!preview.canRestore)throw Error(preview.reason||preview.code);
      validateErrorProjection(preview.payload,flow);if(preview.payload.rowId!==batch.rowId||preview.payload.versionId!==batch.versionId)throw Error('IQC_RECOVERY_TARGET_MISMATCH');
      if(!await confirmPreview(preview))return false;check();
      const confirmed=await transport().read(undefined,{isCurrent:owned,requireAcceptedAccess:true});check();const latest=checkErrorRead(confirmed,batch.versionId);
      if(errorBase(latest,batch.versionId)!==baseVersion)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');validateErrorProjection(preview.payload,latest);
      errorRecoveryVerified={owned,flow:latest};const restored=session.restore(preview.token);if(!restored.ok)throw Error(restored.code);check();validateErrorProjection(restored.payload,latest);
      // Hydrate only this field after both owner-fenced GETs; do not replace the
      // entire working model or dialog baseline with a historical snapshot.
      batch.baseName=restored.payload.baseName;batch.input.value=restored.payload.desiredName;errorLocalRevision++;batch.error=t('已恢復至本機，仍須另按套用。','Đã khôi phục cục bộ; vẫn cần bấm Áp dụng.');queueErrorRecovery();paintErrorRecovery();return true;
    }finally{errorRecoveryVerified=null;}
  }
  function discardErrorInput(batch=errorBatch){
    if(!batch||batch!==errorBatch)return;
    if(ui.busy||batch.pending||sharedClient?.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
    const session=errorRecoverySession;if(!session)return;
    const cancelled=session.cancelScheduled();if(!cancelled.ok)throw Error(cancelled.code);
    for(const source of ['memory','storage']){const preview=session.preview(session.key,source);if(preview.code==='NOT_FOUND')continue;if(!preview.ok||preview.kind!=='local')throw Error(preview.code||'RECEIPT_REQUIRED');const removed=session.discard(preview.token);if(!removed.ok)throw Error(removed.code);}
    errorLocalRevision++;batch.error='';
  }
  async function discardErrorRecord(key,confirmPreview){
    const session=errorRecoverySession,owned=errorActionOwner();if(ui.busy||errorBatch?.pending)throw Error('OPERATION_IN_PROGRESS');await ensureErrorRecovery(session,owned);
    const claim=await session.claim(key);if(!owned())throw Error('RECOVERY_CONTEXT_CHANGED');if(!claim.ok)throw Error(claim.code);const preview=session.preview(key);
    if(!preview.ok||!preview.canDiscard)throw Error(preview.reason||preview.code||'RECEIPT_REQUIRED');if(!await confirmPreview(preview))return false;if(!owned())throw Error('RECOVERY_CONTEXT_CHANGED');
    const removed=session.discard(preview.token);if(!removed.ok)throw Error(removed.code);return true;
  }
  function finalizeErrorRejection(){
    const batch=errorBatch,session=errorRecoverySession,cleanup=batch?.rejectionCleanup;if(ui.busy||!batch?.owner.current()||!errorRecoveryOwner?.()||!cleanup||batch.pending!==cleanup.command)throw Error('CONFIRMED_REJECTION_REQUIRED');
    if(!cleanup.client.isConfirmedRejection(cleanup.error,cleanup.command))throw Error('CONFIRMED_REJECTION_REQUIRED');
    if(!session.wasRejected(cleanup.reservation,cleanup.error)){const result=session.retryRejected(cleanup.reservation,cleanup.error);if(!result.ok)throw Error(result.code);}
    if(cleanup.client.hasConfirmedRejection(cleanup.command))cleanup.client.finalizeRejected(cleanup.command);
    if(!batch.owner.current()||errorBatch!==batch||errorRecoverySession!==session||cleanup.client.hasConfirmedRejection(cleanup.command))throw Error('REJECTION_CLEANUP_REQUIRED');
    batch.pending=null;batch.rejectionCleanup=null;batch.error=displayDraftError(cleanup.error);persistErrorRecovery(batch);paintErrorRecovery();return true;
  }
  async function settleErrorRecord(key){
    const batch=errorBatch,session=errorRecoverySession,owned=errorActionOwner(),client=transport();if(ui.busy)throw Error('OPERATION_IN_PROGRESS');await ensureErrorRecovery(session,owned);
    const check=()=>{if(!owned())throw Error('RECOVERY_CONTEXT_CHANGED');};const claimed=await session.claim(key);check();if(!claimed.ok)throw Error(claimed.code);
    const preview=session.preview(key);if(!preview.ok||preview.kind!=='unknown'&&!(preview.kind==='resolved'&&preview.outcome==='receipt'))throw Error(preview.code||'RECEIPT_REQUIRED');
    const matching=key===session.key&&batch.pending?.operationId===preview.receipt.operationId&&batch.pending.generation===preview.receipt.generation;
    if(batch.pending&&!matching)throw Error('DIFFERENT_OPERATION_UNRESOLVED');
    try{const result=await client.receipt(preview.receipt.operationId,preview.receipt.generation);check();const read=client.verifiedReadback?.(result,result.receipt?.operationId)||await client.read(undefined,{isCurrent:owned,requireAcceptedAccess:true});check();const flow=checkErrorRead(read,null,false);validateIqcPayload(read,true);
      errorRecoveryVerified={owned,flow};const settled=preview.kind==='resolved'?session.finalizeDisposition(preview.token):session.settleReceipt(preview.token,{receipt:result.receipt,workflow:{...flow,scope:errorRecoveryScope}});if(!settled.ok)throw Error(settled.code);
      if(matching){const latest=flow.working.errors.find(row=>row.id===batch.rowId);if(!latest)throw Error('IQC_NAME_BASE_CONFLICT');batch.pending=null;batch.rejectionCleanup=null;batch.baseName=latest.nameVi;if(batch.input.value===batch.sentInput)batch.input.value=latest.nameVi;errorLocalRevision++;control=read.control;revision=read.revision;activeDeferredId=read.iqcProjection?.activeVersionId||'';}
      batch.error=t('已確認原回執；沒有重送。','Đã xác nhận biên nhận gốc; không gửi lại.');if(matching&&errorChanged(batch))queueErrorRecovery();paintErrorRecovery();return true;
    }finally{errorRecoveryVerified=null;}
  }
  // Legacy recovery code retained; new edits stay in document memory.
  // oxlint-disable-next-line no-unused-vars
  async function applyErrorName(owner,value){
    const batch=errorBatch,session=errorRecoverySession,owned=errorActionOwner(),retained=errorActionOwner(batch,false),client=transport();
    if(!batch||!session)throw Error('RECOVERY_HELPER_UNAVAILABLE');
    let pendingCommand=null;
    const check=()=>{owner.assert();if(!owned()||batch.owner!==owner||pendingCommand&&batch.pending!==pendingCommand)throw Error('RECOVERY_CONTEXT_CHANGED');};check();
    if(ui.busy||batch.pending||client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
    await ensureErrorRecovery(session,owned);check();if(ui.busy||batch.pending||client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
    if(client.permission('view')!==true||client.permission('edit')!==true||control.workflow.pendingId)throw Error('PENDING_OR_PERMISSION_LOCKED');
    if(batch.input.value.trim()!==value)throw Error('LOCAL_CHANGED');
    if(value===batch.baseName)return;
    let reservation=null,dispatched=false;ui.busy=true;paintErrorRecovery();
    try{
      persistErrorRecovery(batch);const path=['errors',{id:batch.rowId},'nameVi'],command=client.prepareRecovery(control.workflow.generation,{patches:[{op:'set',path,value}],guards:[{path,value:batch.baseName}]}),rejectionProof=client.rejectionCapability(command);
      const prepared=session.prepareWrite({operationId:command.operationId,generation:command.generation});reservation=prepared.reservation;if(!prepared.ok||!prepared.durable){if(reservation)session.cancelPrepared(reservation);throw Error(prepared.code||'RECOVERY_STORAGE_UNAVAILABLE');}
      check();batch.pending=command;pendingCommand=command;batch.sentInput=batch.input.value;dispatched=true;
      const result=await session.dispatchPrepared(reservation,command,sent=>client.sendPrepared(sent,{assertDispatch:sent=>owned()&&batch.pending===pendingCommand&&session.assertDispatch(sent)}),{rejectionProof});check();
      const read=client.verifiedReadback?.(result,result.receipt?.operationId)||await client.read(undefined,{isCurrent:owned,requireAcceptedAccess:true});check();const flow=checkErrorRead(read,null,false);validateIqcPayload(read,true);
      errorRecoveryVerified={owned,flow};const preview=session.preview(session.key);if(!preview.ok||preview.kind!=='unknown'&&!(preview.kind==='resolved'&&preview.outcome==='receipt'))throw Error(preview.code||'RECEIPT_REQUIRED');
      const settled=preview.kind==='resolved'?session.finalizeDisposition(preview.token):session.settleReceipt(preview.token,{receipt:result.receipt,workflow:{...flow,scope:errorRecoveryScope}});if(!settled.ok)throw Error(settled.code);
      batch.pending=null;batch.rejectionCleanup=null;batch.baseName=value;batch.input.value=value;batch.applied=true;batch.error='';errorLocalRevision++;control=read.control;revision=read.revision;activeDeferredId=read.iqcProjection?.activeVersionId||'';
      notice(t('錯誤名稱已同步，尚未手動儲存。','Đã đồng bộ tên lỗi, chưa lưu thủ công.'));
    }catch(error){
      // A proven-unsent original flight may be released without overwriting
      // newer input. ACK/hydration above still requires the exact input revision.
      if(retained()&&(!pendingCommand||batch.pending===pendingCommand)){
        if(!dispatched&&reservation){const cancelled=session.cancelPrepared(reservation);if(cancelled.ok)batch.pending=null;}
        if(reservation&&batch.pending&&client.isConfirmedRejection(error,batch.pending)){if(session.wasRejected(reservation,error)&&!client.hasConfirmedRejection(batch.pending)){batch.pending=null;batch.rejectionCleanup=null;}else batch.rejectionCleanup={command:batch.pending,reservation,error,client};}else if(reservation&&session.wasRejected(reservation,error))batch.pending=null;
        batch.error=displayDraftError(error);if(!batch.pending){try{persistErrorRecovery(batch);}catch(persistError){batch.error+=' · '+persistError.message;}}
      }throw error;
    }finally{errorRecoveryVerified=null;ui.busy=false;if(batch===errorBatch&&batch.owner.current())paintErrorRecovery();}
  }
  async function reconcileErrorName(confirmPreview){
    const batch=errorBatch,session=errorRecoverySession,owned=errorActionOwner(),client=transport();
    const check=()=>{if(!owned()||batch.pending||client.hasUnknown())throw Error('RECOVERY_CONTEXT_CHANGED');};
    if(!batch||!session||ui.busy)throw Error('OPERATION_IN_PROGRESS');check();await ensureErrorRecovery(session,owned);check();if(ui.busy)throw Error('OPERATION_IN_PROGRESS');ui.busy=true;paintErrorRecovery();
    try{
      const result=await client.read(undefined,{isCurrent:owned,requireAcceptedAccess:true});check();const flow=checkErrorRead(result,batch.versionId),row=flow.working.errors.find(value=>value.id===batch.rowId&&!value.isDeleted);if(!row)throw Error('IQC_NAME_BASE_CONFLICT');
      const comparison={base:batch.baseName,latest:row.nameVi,desired:batch.input.value};
      if(!await confirmPreview(comparison))return false;check();
      const confirmed=await client.read(undefined,{isCurrent:owned,requireAcceptedAccess:true});check();const latest=checkErrorRead(confirmed,batch.versionId);if(errorBase(latest,batch.versionId)!==errorBase(flow,batch.versionId))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');validateIqcPayload(confirmed,true);
      const current=latest.working.errors.filter(value=>value.id===batch.rowId&&!value.isDeleted);if(current.length!==1||current[0].nameVi!==comparison.latest)throw Error('IQC_NAME_BASE_CONFLICT');
      const payload={kind:'error-name',versionId:batch.versionId,rowId:batch.rowId,baseName:current[0].nameVi,desiredName:batch.input.value};validateErrorProjection(payload,latest);
      errorRecoveryVerified={owned,flow:latest};const rebased=await session.rebaseLocal({baseVersion:errorBase(latest,batch.versionId),workflow:{...latest,scope:errorRecoveryScope},localRevision:errorLocalRevision,payload});check();if(!rebased.ok||!rebased.durable)throw Error(rebased.code||'RECOVERY_STORAGE_UNAVAILABLE');
      // The session atomically persists a same-lineage successor before changing
      // its base; no delete-first gap or second best-effort persistence here.
      batch.baseName=payload.baseName;batch.error=t('已核對最新基準；名稱仍未套用。','Đã đối chiếu giá trị mới; tên vẫn chưa áp dụng.');errorLocalRevision++;control=confirmed.control;revision=confirmed.revision;activeDeferredId=confirmed.iqcProjection?.activeVersionId||'';return true;
    }finally{errorRecoveryVerified=null;ui.busy=false;if(batch===errorBatch&&batch.owner.current())paintErrorRecovery();}
  }
  async function openErrorRecovery(){
    const batch=errorBatch,session=errorRecoverySession,owned=errorActionOwner();if(!batch||ui.busy)return;await ensureErrorRecovery(session,owned);if(!owned())throw Error('RECOVERY_CONTEXT_CHANGED');
    const inventory=session.discover(),area=batch.owner.overlay.querySelector('[data-iqc-local-records]');area.replaceChildren();
    const info=document.createElement('p');info.setAttribute('role','status');info.textContent=[inventory.ok?t('只支援既有錯誤名稱；不會自動填入或送出。','Chỉ hỗ trợ tên lỗi hiện có; không tự điền hoặc gửi.'):inventory.code,transport().legacyRecoveryUnsupported?.()?t('舊版整筆操作暫存保留原樣，未讀取、不支援恢復。','Bản thao tác đầy đủ cũ được giữ nguyên, không đọc và không hỗ trợ khôi phục.'): ''].filter(Boolean).join(' · ');area.append(info);
    const show=preview=>{const node=document.createElement('pre');node.style.whiteSpace='pre-wrap';node.style.overflowWrap='anywhere';node.textContent=JSON.stringify(preview.kind==='local'?preview.payload:preview.receipt,null,2);area.append(node);};
    const action=(parent,label,run)=>{const button=document.createElement('button');button.type='button';button.className='button ghost';button.textContent=label;button.onclick=async()=>{if(!owned())return;try{await run();}catch(error){if(owned())info.textContent=displayDraftError(error);}};parent.append(button);};
    for(const item of inventory.items||[]){const row=document.createElement('div');area.append(row);action(row,t('預覽本機紀錄','Xem bản cục bộ'),async()=>{const claimed=await session.claim(item.key);if(!owned())throw Error('RECOVERY_CONTEXT_CHANGED');if(!claimed.ok)throw Error(claimed.code);const preview=session.preview(item.key);if(!preview.ok)throw Error(preview.code);show(preview);});
      action(row,t('恢復名稱','Khôi phục tên'),()=>restoreErrorRecord(item.key,preview=>{show(preview);return confirm(t('恢復此名稱至本機？仍須另按套用。','Khôi phục tên vào cục bộ? Vẫn cần bấm Áp dụng.'));}));
      action(row,t('放棄此本機紀錄','Bỏ bản cục bộ này'),()=>discardErrorRecord(item.key,preview=>{show(preview);return confirm(t('只刪除所選本機紀錄？','Chỉ xóa bản cục bộ đã chọn?'));}));
      action(row,t('查詢原回執','Kiểm tra biên nhận gốc'),()=>settleErrorRecord(item.key));
    }
    if(batch.rejectionCleanup)action(area,t('完成已拒絕操作清理','Hoàn tất dọn thao tác bị từ chối'),()=>finalizeErrorRejection());
  }
  // oxlint-disable-next-line no-unused-vars
  function attachErrorRecovery(owner,old){
    if(!control?.workflow)return;
    const input=owner.overlay.querySelector('[name="nameVi"]'),batch={owner,input,versionId:selected()?.id,rowId:old.id,baseName:old.nameVi,pending:null,rejectionCleanup:null,error:''};
    if(errorBatch&&errorBatch.owner.current())throw Error('IQC_NAME_EDITOR_ALREADY_OPEN');errorBatch=batch;errorLocalRevision++;
    const area=document.createElement('section');area.innerHTML=`<p>${t('本機恢復僅支援此既有錯誤名稱，不含其他表單或照片。','Khôi phục cục bộ chỉ hỗ trợ tên lỗi này, không gồm biểu mẫu khác hoặc ảnh.')}</p><p data-iqc-local-status role="status"></p><button type="button" class="button ghost" data-iqc-local-reconcile>${t('核對最新名稱','Đối chiếu tên mới nhất')}</button><button type="button" class="button ghost" data-iqc-local-open>${t('查看本機名稱恢復','Xem khôi phục tên cục bộ')}</button><div data-iqc-local-records></div>`;owner.overlay.querySelector('form').append(area);
    try{prepareErrorRecovery();}catch(error){batch.error=error.message;}
    input.oninput=()=>{if(!owner.current()||batch!==errorBatch)return;batch.applied=false;errorLocalRevision++;queueErrorRecovery();};
    owner.beforeClose=()=>{try{discardErrorInput(batch);if(!batch.applied){errorRecoverySession?.close();errorRecoverySession=null;errorRecoveryOwner=null;}return true;}catch(error){batch.error=displayDraftError(error);paintErrorRecovery();return false;}};
    owner.onClose=()=>{if(errorBatch===batch){errorBatch=null;errorLocalRevision++;}};
    area.querySelector('[data-iqc-local-reconcile]').onclick=()=>reconcileErrorName(value=>confirm(t('確認只更新比對基準，仍須另按套用。','Xác nhận chỉ cập nhật giá trị đối chiếu; vẫn cần bấm Áp dụng.')+'\n'+JSON.stringify(value,null,2))).catch(error=>{if(owner.current()){batch.error=displayDraftError(error);paintErrorRecovery();}});
    area.querySelector('[data-iqc-local-open]').onclick=()=>openErrorRecovery().catch(error=>{if(owner.current()){batch.error=displayDraftError(error);paintErrorRecovery();}});paintErrorRecovery();
  }
  function editError(id = '') {
    if(!id&&!mayCreate())return notice(t('沒有新增權限','Không có quyền thêm'));
    const old = snap().errors.find(item => item.id === id);
    const { overlay, close, owner } = dialog(`<h3>${old ? t('修改錯誤代碼', 'Sửa mã lỗi') : t('新增錯誤代碼', 'Thêm mã lỗi')}</h3><form id="iqc-error-form"><div class="iqc-field"><label>${t('錯誤代碼', 'Mã lỗi')}</label><input name="code" value="${h(old?.code || '')}" required data-i18n-skip="true"></div><div class="iqc-field"><label>${t('錯誤名稱（越文）', 'Tên lỗi (tiếng Việt)')}</label><input name="nameVi" required value="${h(old?.nameVi || '')}" data-i18n-skip="true"></div><p class="iqc-error" id="iqc-error-message"></p><footer><button type="button" class="button ghost" data-close>${t('取消', 'Hủy')}</button><button class="button signal" type="submit">${window.VersionDraftUI.t('apply')}</button></footer></form>`);

    overlay.querySelector('form').onsubmit = async event => { event.preventDefault();if(!owner.current())return; const value = formText(event.currentTarget, 'nameVi').trim(), code = formText(event.currentTarget,'code'); try { const issue=window.manualErrorCodeIssue(code,id,snap().errors,active()?.snapshot?.errors); if(issue)throw Error(issue); if(!old&&!mayCreate())throw Error('FORBIDDEN'); if (old) await mutateSnapshot(next => { Object.assign(next.errors.find(item => item.id === id),{code,nameVi:value}); }, t('錯誤代碼已套用','Đã áp dụng mã lỗi'), owner); else { await mutateSnapshot(next=>next.errors.push({id:'local-error-'+crypto.randomUUID(),partCode:ui.partCode,code,nameVi:value}), '', owner); if(!owner.current())return;notice(t('新增錯誤代碼待保存','Mã lỗi mới chưa lưu')); } close(); } catch (error) { if(!owner.current())return;overlay.querySelector('#iqc-error-message').textContent = displayDraftError(error); } };
  }

  function editItem(id = '', errorId = '') {
    if(!id&&!mayCreate())return notice(t('沒有新增權限','Không có quyền thêm'));
    const formActor=identity(),formActorId=formActor?.id,formGeneration=control?.workflow?.generation,formVersionId=selected()?.id;
    const formCurrent=()=>owner.current()&&identity()===formActor&&formActor?.id===formActorId&&control?.workflow?.generation===formGeneration&&selected()?.id===formVersionId;
    const assertFormCurrent=()=>{if(!formCurrent())throw Error('DEPENDENCY_CHANGED_RECONFIRM');if(control?.workflow?.pendingId||transport().permission('edit')===false)throw Error('PENDING_OR_PERMISSION_LOCKED');};
    const old = snap().items.find(item => item.id === id), error = snap().errors.find(item => item.id === (old?.errorId || errorId));
    if (!error) return;
    const checkNo = old ? old.checkNo : previewNumber(error.code+'-', [...(control.reservedCheckNos || []), ...snap().items.map(row=>row.checkNo)], 2);
    const rules = copy(old?.rules || [{ id: crypto.randomUUID(), cadence: 'batch', kind: 'aql', value: '', nameVi: '' }]);
    const photos = copy(old?.mediaItems || []);
    let itemOperationUncertain=false;
    let equipmentChoices = [];
    let selectedEqId = old?.equipmentId || '';
    let selectedEq = old?.equipmentSnapshot || null;
    const initialMode = selectedEqId ? 'equipment' : old?.inspectionMode === 'visual' || !old ? 'visual' : '';
    const { overlay, close, owner } = dialog(`<form id="iqc-item-form" class="iqc-item-form"><header class="iqc-item-form-header"><div><h3>${old ? t('修改檢查項目', 'Sửa hạng mục kiểm tra') : t('新增檢查項目', 'Thêm hạng mục kiểm tra')}</h3><div class="iqc-parent-error"><b>${t('錯誤代碼','Mã lỗi')}</b><code>${h(error.code)}</code><span data-i18n-skip="true">${h(error.nameVi)}</span></div></div><button type="button" class="button ghost" data-close>${t('返回', 'Quay lại')}</button></header><div class="iqc-item-form-body">
      <section class="iqc-item-form-section"><h4>${t('基本資料','Thông tin cơ bản')}</h4><div class="iqc-field"><label for="iqc-item-code">${t('IQC 檢查編號','Mã kiểm tra IQC')}</label><input id="iqc-item-code" data-quality-item-code name="checkNo" value="${h(checkNo)}" data-i18n-skip="true"></div><div class="iqc-field"><label>${t('檢查項目', 'Hạng mục kiểm tra')}</label><textarea name="nameVi" required data-i18n-skip="true">${h(old?.nameVi || '')}</textarea></div><div class="iqc-field"><label>${t('檢測方法','Phương pháp kiểm tra')}</label><textarea name="methodVi" data-i18n-skip="true">${h(old?.methodVi || '')}</textarea></div></section>
      <section class="iqc-item-form-section"><h4>${t('檢查工具／設備','Dụng cụ / thiết bị kiểm tra')}</h4><div class="iqc-tool-options"><label><input type="radio" name="inspectionMode" value="visual" ${initialMode === 'visual' ? 'checked' : ''}>${t('目視檢查','Kiểm tra bằng mắt')}</label><label><input type="radio" name="inspectionMode" value="equipment" ${initialMode === 'equipment' ? 'checked' : ''}>${t('檢具與測試設備','Dụng cụ và thiết bị thử')}</label></div><p class="iqc-muted" id="iqc-tool-pending" ${initialMode ? 'hidden' : ''}>${t('尚未指定正式檢查工具；原始資料保留在來源紀錄。','Chưa chỉ định dụng cụ chính thức; dữ liệu gốc vẫn được lưu trong nguồn.')}</p><div id="iqc-equipment-box" ${initialMode === 'equipment' ? '' : 'hidden'}><div id="iqc-selected-equipment"></div><div class="iqc-actions"><button type="button" class="button ghost" id="iqc-equipment-change">${t('選擇檢具與測試設備','Chọn dụng cụ / thiết bị đo')}</button><button type="button" class="button ghost" id="iqc-equipment-clear">${t('清除關聯','Xóa liên kết')}</button></div></div></section>
      <section class="iqc-item-form-section iqc-item-photo-editor"><h4>${t('檢查方式照片（可多張）','Ảnh cách kiểm tra (nhiều ảnh)')}</h4><input type="file" id="iqc-item-file" accept="image/jpeg,image/png,image/webp,image/gif" multiple><div id="iqc-item-photo-list"></div></section>
      <section class="iqc-item-form-section iqc-status-section"><h4>${t('標準狀態','Trạng thái tiêu chuẩn')}</h4><label class="iqc-enabled"><input type="checkbox" name="isEnabled" ${old?.isEnabled !== false ? 'checked' : ''}>${t('啟用此檢查項目','Kích hoạt hạng mục này')}</label></section>
      <section class="iqc-item-form-section iqc-rules-section"><h4>${t('檢查規則','Quy tắc kiểm tra')}</h4><div id="iqc-rule-rows"></div><button type="button" class="button ghost" id="iqc-rule-add">${t('＋增加正式規則', '＋Thêm quy tắc chính thức')}</button></section>
      <p class="iqc-error" id="iqc-item-error" role="alert"></p></div><footer><button type="button" class="button ghost" data-close>${t('取消', 'Hủy')}</button><button class="button signal" type="submit">${window.VersionDraftUI.t('apply')}</button></footer></form>`);
    const equipmentPhoto = eq => eq?.photoId ? `/api/routine-equipment/photo?id=${encodeURIComponent(eq.photoId)}` : eq?.photoPath || eq?.photoSource?.webPath || '';
    const equipmentName = eq => eq?.name || eq?.nameVi || eq?.nameZh || '';
    const searchKey = value => String(value || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // Reuse only a concurrent request inside this editor, not a stale catalog.
    let equipmentRead = null;
    function readEffectiveEquipment() {
      if (equipmentRead) return equipmentRead;
      equipmentRead = fetch('/api/routine-equipment?catalog=iqc-effective', { cache: 'no-store' })
        .then(async response => {
          const data = await response.json();
          if (!response.ok) throw Error(data.error || `HTTP ${response.status}`);
          return data;
        }).finally(() => { equipmentRead = null; });
      return equipmentRead;
    }
    function openEquipmentPicker() {
      if(!owner.current())return;
      const { overlay: picker, close: closePicker, owner: pickerOwner } = dialog(`<div class="iqc-equipment-picker"><header><h3>${t('選擇檢具與測試設備','Chọn dụng cụ / thiết bị đo')}</h3><button type="button" class="button ghost" data-close>${t('返回','Quay lại')}</button></header><div class="iqc-equipment-picker-body"><p id="iqc-picker-status" role="status">${t('載入目前生效設備…','Đang tải thiết bị đang hiệu lực…')}</p><div id="iqc-picker-filters" hidden><label>${t('類別','Nhóm')}<select id="iqc-picker-category"></select></label><label>${t('子類別','Phân nhóm')}<select id="iqc-picker-subcategory"></select></label><label>${t('規格群組','Nhóm quy cách')}<select id="iqc-picker-group"></select></label><label>${t('搜尋設備','Tìm thiết bị')}<input type="search" id="iqc-picker-search" placeholder="${t('編號、名稱、規格…','Mã, tên, quy cách…')}"></label></div><div id="iqc-picker-list"></div></div><footer><button type="button" class="button ghost" data-close>${t('取消','Hủy')}</button></footer></div>`);
      const status = picker.querySelector('#iqc-picker-status');
      const list = picker.querySelector('#iqc-picker-list');
      const category = picker.querySelector('#iqc-picker-category');
      const subcategory = picker.querySelector('#iqc-picker-subcategory');
      const group = picker.querySelector('#iqc-picker-group');
      const search = picker.querySelector('#iqc-picker-search');
      let catalog, selectedCategory = '', selectedSubcategory = '', selectedGroup = '';
      const option = (value, label, selected) => `<option value="${h(value)}" ${value === selected ? 'selected' : ''} ${value ? 'data-i18n-skip="true"' : ''}>${h(label)}</option>`;
      function drawSubcategories() {
        if(!owner.current()||!pickerOwner.current())return;
        subcategory.innerHTML = option('', t('全部子類別','Tất cả phân nhóm'), selectedSubcategory) + catalog.subcategories.filter(row => !selectedCategory || row.categoryId === selectedCategory).map(row => option(row.id, row.name || row.nameVi || row.id, selectedSubcategory)).join('');
      }
      function drawGroups() {
        if(!owner.current()||!pickerOwner.current())return;
        group.innerHTML = option('', t('全部規格群組','Tất cả nhóm quy cách'), selectedGroup) + catalog.groups.filter(row => (!selectedCategory || row.categoryId === selectedCategory) && (!selectedSubcategory || row.subcategoryId === selectedSubcategory)).map(row => option(row.id, row.name || row.nameVi || row.id, selectedGroup)).join('');
      }
      function drawList() {
        if(!owner.current()||!pickerOwner.current())return;
        const query = searchKey(search.value.trim());
        const filtered = equipmentChoices.filter(eq => (!selectedCategory || eq.categoryId === selectedCategory) && (!selectedSubcategory || eq.subcategoryId === selectedSubcategory) && (!selectedGroup || eq.groupId === selectedGroup) && (!query || searchKey(`${eq.assetCode} ${eq.pieceMark} ${equipmentName(eq)} ${eq.spec || ''}`).includes(query)));
        status.textContent = `${t('符合','Phù hợp')} ${filtered.length} / ${equipmentChoices.length} ${t('筆設備','thiết bị')}`;
        list.innerHTML = filtered.map(eq => { const photo = equipmentPhoto(eq), enabled = eq.enabled !== false; return `<article class="iqc-picker-item ${eq.id === selectedEqId ? 'selected' : ''} ${enabled ? '' : 'unavailable'}"><div class="iqc-picker-thumb">${photo ? `<img decoding="async" loading="lazy" src="${h(photo)}" alt="">` : '◇'}</div><div class="iqc-picker-info"><strong>${h(eq.assetCode || '')}／${h(eq.pieceMark || '')}</strong><span class="iqc-picker-availability">${enabled ? t('可選','Có thể chọn') : t('未啟用','Chưa kích hoạt')}</span><span data-i18n-skip="true">${h(equipmentName(eq))}</span><small data-i18n-skip="true">${h(eq.spec || '')}</small></div><button type="button" class="button ${eq.id === selectedEqId ? 'ghost' : 'signal'}" data-iqc-select-equipment="${h(eq.id)}" ${enabled ? '' : 'disabled'}>${eq.id === selectedEqId ? t('目前所選','Đã chọn') : t('選擇此設備','Chọn thiết bị')}</button></article>`; }).join('') || `<p class="iqc-muted">${t('無符合條件的設備','Không có thiết bị phù hợp')}</p>`;
        list.querySelectorAll('[data-iqc-select-equipment]').forEach(button => button.onclick = () => { if(!owner.current()||!pickerOwner.current())return;
          const eq = equipmentChoices.find(row => row.id === button.dataset.iqcSelectEquipment && row.enabled !== false);
          if (!eq) return;
          selectedEqId = eq.id; selectedEq = eq; drawSelectedEquipment(); closePicker();
        });
      }
      async function load() {
        if(!owner.current()||!pickerOwner.current())return;
        status.textContent = t('載入目前生效設備…','Đang tải thiết bị đang hiệu lực…');
        try {
          const data = await readEffectiveEquipment();
          if(!owner.current()||!pickerOwner.current())return;
          const version = data.control?.versions?.find(row => row.id === data.control.activeVersionId && row.status === 'approved');
          if (!version) throw Error(t('目前沒有生效檢具版本','Chưa có phiên bản thiết bị hiệu lực'));
          if(!owner.current()||!pickerOwner.current())return;
          catalog = { categories: version.categories || [], subcategories: version.subcategories || [], groups: version.groups || [] };
          const unavailable=new Set(data.control.calibrationUnavailable||[]);
          equipmentChoices=(version.equipment||[]).map(eq=>unavailable.has(eq.id)?{...eq,enabled:false}:eq);
          const current = equipmentChoices.find(eq => eq.id === selectedEqId);
          if (current) { selectedEq = current; selectedCategory = current.categoryId || ''; selectedSubcategory = current.subcategoryId || ''; selectedGroup = current.groupId || ''; drawSelectedEquipment(); }
          category.innerHTML = option('', t('全部類別','Tất cả nhóm'), selectedCategory) + catalog.categories.map(row => option(row.id, `${row.code || ''} · ${row.name || row.nameVi || row.id}`, selectedCategory)).join('');
          drawSubcategories(); drawGroups(); picker.querySelector('#iqc-picker-filters').hidden = false; drawList();
        } catch (error) {
          if(!owner.current()||!pickerOwner.current())return;
          status.textContent = `${t('設備載入失敗','Không tải được thiết bị')}: ${displayDraftError(error)}`;
          list.innerHTML = `<button type="button" class="button ghost" id="iqc-picker-retry">${t('重新載入設備','Tải lại thiết bị')}</button>`;
          list.querySelector('#iqc-picker-retry').onclick = load;
        }
      }
      category.onchange = () => { if(!owner.current()||!pickerOwner.current())return; selectedCategory = category.value; selectedSubcategory = ''; selectedGroup = ''; drawSubcategories(); drawGroups(); drawList(); };
      subcategory.onchange = () => { if(!owner.current()||!pickerOwner.current())return; selectedSubcategory = subcategory.value; selectedGroup = ''; drawGroups(); drawList(); };
      group.onchange = () => { if(!owner.current()||!pickerOwner.current())return; selectedGroup = group.value; drawList(); };
      search.oninput = drawList;
      void load();
    }
    function drawSelectedEquipment() {
      if(!owner.current())return;
      const card = overlay.querySelector('#iqc-selected-equipment');
      const photo = equipmentPhoto(selectedEq);
      card.innerHTML = selectedEqId && selectedEq ? `<article class="iqc-equipment-card"><div class="iqc-equipment-thumb">${photo ? `<img src="${h(photo)}" alt="">` : '◇'}</div><div class="iqc-equipment-meta" data-i18n-skip="true"><strong>${h(selectedEq.assetCode || '')}／${h(selectedEq.pieceMark || '')}</strong><span>${h(equipmentName(selectedEq))}</span><small>${h(selectedEq.spec || '')}</small></div></article>` : '';
      overlay.querySelector('#iqc-equipment-clear').hidden = !selectedEqId;
      overlay.querySelector('#iqc-equipment-change').textContent = selectedEqId ? t('選擇／更換檢具','Chọn / đổi thiết bị') : t('選擇檢具與測試設備','Chọn dụng cụ / thiết bị đo');
    }
    const updateMode = () => {
      if(!owner.current())return;
      const mode = overlay.querySelector('input[name="inspectionMode"]:checked')?.value;
      overlay.querySelector('#iqc-equipment-box').hidden = mode !== 'equipment';
      overlay.querySelector('#iqc-tool-pending').hidden = Boolean(mode);
      drawSelectedEquipment();
    };
    overlay.querySelectorAll('input[name="inspectionMode"]').forEach(input => input.onchange = updateMode);
    overlay.querySelector('#iqc-equipment-change').onclick = openEquipmentPicker;
    overlay.querySelector('#iqc-equipment-clear').onclick = () => { if(!owner.current())return;
      selectedEqId = ''; selectedEq = null;
      overlay.querySelectorAll('input[name="inspectionMode"]').forEach(input => { input.checked = false; });
      updateMode();
    };
    updateMode();
    if (selectedEqId) {
      const currentId = selectedEqId;
      void readEffectiveEquipment().then(data => {
        if (!owner.current() || selectedEqId !== currentId) return;
        const version = data?.control?.versions?.find(row => row.id === data.control.activeVersionId && row.status === 'approved');
        const current = version?.equipment?.find(eq => eq.id === currentId);
        if (current) { selectedEq = current; drawSelectedEquipment(); }
      }).catch(() => { /* Keep the saved snapshot if the catalog is temporarily unavailable. */ });
    }
    function drawItemPhotos() {
      const list = overlay.querySelector('#iqc-item-photo-list');
      list.innerHTML = photos.map((photo,index) => `<div class='iqc-photo-edit'><img src='${h(photo.src)}' alt=''><span>${index+1}</span><input data-item-photo-note='${index}' value='${h(photo.note || '')}' placeholder='${t('照片備註','Ghi chú ảnh')}' data-i18n-skip='true'><button type='button' data-item-photo-first='${index}' ${index ? '' : 'disabled'}>${t('設為首圖','Ảnh đầu')}</button><button type='button' data-item-photo-up='${index}' ${index ? '' : 'disabled'}>↑</button><button type='button' data-item-photo-down='${index}' ${index < photos.length-1 ? '' : 'disabled'}>↓</button><button type='button' data-item-photo-remove='${index}'>${t('移除','Xóa')}</button></div>`).join('');
      list.querySelectorAll('[data-item-photo-note]').forEach(input => input.oninput = () => { if(!owner.current())return; photos[Number(input.dataset.itemPhotoNote)].note = input.value; });
      list.querySelectorAll('[data-item-photo-first]').forEach(button => button.onclick = () => { if(!owner.current())return; photos.unshift(photos.splice(Number(button.dataset.itemPhotoFirst),1)[0]); drawItemPhotos(); });
      list.querySelectorAll('[data-item-photo-up]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.itemPhotoUp); [photos[i-1],photos[i]]=[photos[i],photos[i-1]]; drawItemPhotos(); });
      list.querySelectorAll('[data-item-photo-down]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.itemPhotoDown); [photos[i+1],photos[i]]=[photos[i],photos[i+1]]; drawItemPhotos(); });
      list.querySelectorAll('[data-item-photo-remove]').forEach(button => button.onclick = () => { if(!owner.current())return; const i=Number(button.dataset.itemPhotoRemove); if(twoConfirm(`${t('移除檢查照片','Xóa ảnh hạng mục')} ${i+1}`)){photos.splice(i,1);drawItemPhotos();} });
    }
    drawItemPhotos();
    overlay.querySelector('#iqc-item-file').onchange = async event => { if(!owner.current())return;
      for (const file of event.target.files) {
        try { assertFormCurrent(); const photo=stagePhoto(file,owner); assertFormCurrent(); photos.push({ ...photo, note: '' }); drawItemPhotos(); }
        catch (error) { if(!owner.current())return;overlay.querySelector('#iqc-item-error').textContent = displayDraftError(error); break; }
      }
      if(owner.current())event.target.value = '';
    };
    const kinds = rule => rule.cadence === 'batch' ? [['aql','AQL'],['fixed_count',t('固定件數','Số mẫu cố định')],['batch_quantity',t('批次數量','Số lượng lô')],['custom',t('自訂','Tùy chỉnh')]] : [['week',t('週','Tuần')],['month',t('月','Tháng')],['quarter',t('季','Quý')],['half_year',t('半年','Nửa năm')],['year',t('年','Năm')]];
    // Advisory only: drafts may retain invalid values; Submit validates the saved snapshot.
    const updateRuleNumberHint = input => {
      const index = Number(input.dataset.ruleValue), rule = rules[index];
      const value = String(rule.value ?? '').trim();
      const invalid = rule.cadence === 'batch' && rule.kind !== 'custom' && value !== '' &&
        (!Number.isFinite(Number(value)) || Number(value) <= 0);
      const hint = overlay.querySelector(`[data-rule-number-hint="${index}"]`);
      hint.textContent = invalid ? t('數值須大於 0。可暫存草稿，送審前須修正。','Giá trị phải là số lớn hơn 0. Có thể lưu bản nháp; cần sửa trước khi gửi duyệt.') : '';
      if (invalid) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    };
    const drawRules = () => {
      const body = overlay.querySelector('.iqc-item-form-body');
      const scroll = body.scrollTop;
      const opened = new Set([...overlay.querySelectorAll('[data-rule-card]')].filter(card => card.open).map(card => Number(card.dataset.ruleCard)));
      const formal = rules.map((rule,index) => ({rule,index})).filter(({rule}) => rule.cadence !== 'source');
      overlay.querySelector('#iqc-rule-rows').innerHTML = formal.map(({rule,index},position) => `<details class="iqc-rule-card" data-rule-card="${index}" ${opened.has(index) || !opened.size ? 'open' : ''}>
        <summary>${t('檢查規則','Quy tắc kiểm tra')} ${position+1} · ${rule.cadence === 'batch' ? t('按批次','Theo lô') : t('按時間','Theo thời gian')}</summary>
        <div class="iqc-rule-fields"><label>${t('方式','Cách')}<select data-rule-cadence="${index}"><option value="batch" ${rule.cadence==='batch'?'selected':''}>${t('按批次','Theo lô')}</option><option value="time" ${rule.cadence==='time'?'selected':''}>${t('按時間','Theo thời gian')}</option></select></label>
        <label>${rule.cadence === 'batch' ? t('取樣方式','Cách lấy mẫu') : t('頻率','Tần suất')}<select data-rule-kind="${index}">${rule.cadence==='batch'&&rule.kind==='all'?`<option value="all" selected disabled>${h(ruleKindLabel(rule))}</option>`:''}${rule.cadence==='time'&&rule.kind==='custom'?`<option value="custom" selected disabled>${t('既有自訂（唯讀）','Giá trị cũ (chỉ đọc)')}</option>`:''}${kinds(rule).map(([value,label]) => `<option value="${value}" ${rule.kind===value?'selected':''}>${label}</option>`).join('')}</select></label>
        ${rule.cadence === 'batch' && rule.kind === 'custom' ? `<label>${t('自訂項目名稱（必填）','Tên mục tùy chỉnh (bắt buộc)')}<input data-rule-name="${index}" value="${h(rule.nameVi||'')}" data-i18n-skip="true"></label>` : ''}
        ${rule.cadence === 'batch' ? `<label>${rule.kind === 'custom' ? t('對應數量或文字內容（必填）','Số lượng hoặc nội dung (bắt buộc)') : t('對應數值（必填）','Giá trị (bắt buộc)')}<input data-rule-value="${index}" ${rule.kind==='all'?'readonly':''} aria-describedby="iqc-rule-number-hint-${index}" value="${h(rule.value ?? '')}" ${rule.kind === 'custom' ? '' : 'inputmode="decimal"'} data-i18n-skip="true"><span class="iqc-error" id="iqc-rule-number-hint-${index}" data-rule-number-hint="${index}" role="status"></span></label>` : rule.kind === 'custom' ? `<label>${t('既有值保留；如需變更請選標準頻率','Giữ giá trị cũ; chọn tần suất chuẩn để thay đổi')}<input readonly data-rule-name="${index}" value="${h(rule.nameVi||'')}" data-i18n-skip="true"></label>` : `<p class="iqc-muted">${t('按時間不填數量','Theo thời gian không nhập số lượng')}</p>`}
        </div><button type="button" class="button iqc-danger iqc-small iqc-rule-remove" data-rule-remove="${index}" ${rules.length === 1 ? 'disabled' : ''}>${t('移除規則','Xóa quy tắc')}</button></details>`).join('');
      overlay.querySelectorAll('[data-rule-cadence]').forEach(select => select.onchange = () => { if(!owner.current())return; const rule=rules[Number(select.dataset.ruleCadence)]; rule.cadence=select.value; rule.kind=select.value==='batch'?'aql':'week'; rule.value=''; rule.nameVi=''; drawRules(); });
      overlay.querySelectorAll('[data-rule-kind]').forEach(select => select.onchange = () => { if(!owner.current())return; const rule=rules[Number(select.dataset.ruleKind)]; rule.kind=select.value; rule.value=''; rule.nameVi=''; drawRules(); });
      overlay.querySelectorAll('[data-rule-value]').forEach(input => {
        updateRuleNumberHint(input);
        input.oninput = () => { if(!owner.current())return; rules[Number(input.dataset.ruleValue)].value=input.value; updateRuleNumberHint(input); };
      });
      overlay.querySelectorAll('[data-rule-name]').forEach(input => input.oninput = () => { if(!owner.current())return; rules[Number(input.dataset.ruleName)].nameVi=input.value; });
      overlay.querySelectorAll('[data-rule-remove]').forEach(button => button.onclick = () => { if(!owner.current())return; if (rules.length === 1) { overlay.querySelector('#iqc-item-error').textContent = t('至少保留一條檢查規則', 'Phải giữ ít nhất một quy tắc'); return; } const index=Number(button.dataset.ruleRemove); if(!twoConfirm(`${t('移除檢查規則','Bỏ quy tắc kiểm tra')} ${index+1}`))return; rules.splice(index,1); drawRules(); });
      body.scrollTop = scroll;
    };
    drawRules();
    overlay.querySelector('#iqc-rule-add').onclick = () => { if(!owner.current())return; rules.push({ id: crypto.randomUUID(), cadence: 'batch', kind: 'aql', value: '', nameVi: '' }); drawRules(); overlay.querySelector(`[data-rule-card="${rules.length-1}"]`).open = true; };
    overlay.querySelector('form').onsubmit = async event => {
      event.preventDefault();if(!owner.current())return;
      if(itemOperationUncertain||ui.busy)return;
      const form = event.currentTarget;
      const nameVi = formText(form, 'nameVi');
      const toolVi = old?.toolVi || '';
      const methodVi = formText(form, 'methodVi');
      const inspectionSpecVi = old?.inspectionSpecVi || '';
      const isEnabled = Boolean(new FormData(form).get('isEnabled'));
      const chosenMode = formText(form, 'inspectionMode');
      const selectedId = selectedEqId;
      const chosen = equipmentChoices.find(eq => eq.id === selectedId) || (selectedId === old?.equipmentId ? old.equipmentSnapshot : null);
      const errorBox = overlay.querySelector('#iqc-item-error');
      try { assertFormCurrent(); } catch(error) { errorBox.textContent=displayDraftError(error); return; }
      if (!control.workflow&&!nameVi.trim()) { errorBox.textContent = t('請填寫越文檢查項目','Nhập hạng mục tiếng Việt'); return; }
      if (!control.workflow&&!rules.length) { errorBox.textContent = t('至少需要一條檢查規則','Cần ít nhất một quy tắc'); return; }
      if (!old && !chosenMode) { errorBox.textContent = t('請選擇目視檢查或檢具','Chọn kiểm tra bằng mắt hoặc thiết bị'); return; }
      if (chosenMode === 'equipment' && (!selectedId || !chosen && selectedId !== old?.equipmentId || chosen?.enabled === false)) {
        errorBox.textContent = t('請選擇目前生效且啟用的檢具','Chọn thiết bị đang hiệu lực và đã kích hoạt'); return;
      }
      for (const rule of rules) {
        if (control.workflow||rule.cadence === 'source') continue; // Business completeness is checked on the saved submission snapshot.
        if (rule.cadence === 'batch' && rule.kind === 'custom' && (!String(rule.nameVi || '').trim() || !String(rule.value || '').trim())) { errorBox.textContent = t('批次自訂須填名稱與對應數量或文字','Tùy chỉnh theo lô cần tên và số lượng hoặc nội dung'); return; }
        if (rule.cadence === 'batch' && rule.kind !== 'custom' && (!String(rule.value || '').trim() || !Number.isFinite(Number(rule.value)) || Number(rule.value) <= 0)) { errorBox.textContent = t('按批次須填有效數值','Theo lô cần giá trị hợp lệ'); return; }
        if (rule.cadence === 'time' && rule.kind === 'custom' && !String(rule.nameVi || '').trim()) { errorBox.textContent = t('自訂時間須填名稱','Chu kỳ tùy chỉnh cần tên'); return; }
      }
      const code = window.readQualityItemCode(form.querySelector('[data-quality-item-code]'), old?.id, old?.checkNo, [...snap().items, ...(active()?.snapshot?.items || [])]);
      if (code === null) return;
      const payload = { checkNo:code, nameVi, toolVi, methodVi, inspectionSpecVi, isEnabled, rules, mediaItems: photos,
        inspectionMode: chosenMode || undefined,
        equipmentId: chosenMode === 'equipment' ? selectedId : '',
        equipmentSnapshot: chosenMode === 'equipment' ? chosen ? { id: chosen.id, assetCode: chosen.assetCode || '', pieceMark: chosen.pieceMark || '', name: chosen.name || chosen.nameVi || '', spec: chosen.spec || '', ...(chosen.photoId ? {photoId:chosen.photoId} : {}) } : old?.equipmentSnapshot : null };
      try {
        if (old) await mutateSnapshot(next => { Object.assign(next.items.find(row => row.id === id), payload); }, t('檢查項目已儲存','Hạng mục đã lưu'), owner);
        else { await mutateSnapshot(next=>next.items.push({id:'local-item-'+crypto.randomUUID(),partCode:error.partCode,errorId:error.id,frequencyRaw:'',...payload}), '', owner);if(!owner.current())return;notice(t('新檢查項目待保存','Hạng mục mới chưa lưu')); }
        if(formCurrent())close();
      } catch (failure) {
        if(!owner.current())return;errorBox.textContent = displayDraftError(failure);
        if(sharedClient?.hasUnknown()){
          itemOperationUncertain=true;form.querySelector('button[type="submit"]').disabled=true;
          const button=document.createElement('button');button.type='button';button.className='button ghost';button.textContent=t('查詢結果','Kiểm tra kết quả');button.dataset.iqcItemCheck='true';errorBox.append(button);
          const message=document.createElement('p');message.setAttribute('role','status');errorBox.append(message);
          button.onclick=async()=>{if(!owner.current()||button.disabled)return;button.disabled=true;
            try{await checkOperation(owner);if(!owner.current())return;message.textContent=t('已確認原操作；請返回查看草稿。此表單不會再次送出。','Đã xác nhận thao tác gốc; quay lại xem bản nháp. Biểu mẫu này không gửi lại.');}
            catch(error){if(owner.current()){message.textContent=unknownMessage(error);button.disabled=false;}}
          };
        }
      }
    };
  }

  function reviewHTML() {
    if(readDenied)return `<section class="iqc-review" role="alert">${h(displayDraftError(readDenied))}</section>`;
    const pending = (control?.versions || []).filter(v => v.status === 'pending');
    const history = (control?.versions || []).filter(v => ['approved','superseded','rejected','withdrawn'].includes(v.status)).slice().reverse();
    const caseButton = v => `<button class="iqc-review-case" data-iqc-review="${h(v.id)}"><strong>V${v.number} · ${status(v.status)}</strong><span data-i18n-skip="true">${h(v.creatorName)} · ${date(v.submittedAt || v.updatedAt)}</span></button>`;
    return `<section class="iqc-review"><h3>IQC · ${t('待確認','Chờ duyệt')} ${pending.length}</h3><div class="quality-review-pending-list">${pending.map(caseButton).join('') || `<p>${t('目前沒有待確認 IQC 案件','Không có hồ sơ IQC chờ duyệt')}</p>`}</div><details class="quality-review-history"><summary>${t('確認歷史與內容','Lịch sử duyệt và nội dung')} · ${history.length}</summary>${history.map(caseButton).join('') || `<p>${t('尚無確認歷史','Chưa có lịch sử duyệt')}</p>`}</details><div class="iqc-review-detail"></div></section>`;
  }
  function bindReview(panel) {
    const initial = panel.querySelector('.iqc-review'), requestIdentity=identity(), requestActor=requestIdentity?.id, requestEpoch=window.ProcessSync?.identityGeneration?.(), requestDelivery=window.ProcessSync?.captureDelivery?.(), bindToken=++reviewBindSequence,reviewLoadSequence=loadSequence+1;
    reviewRoot = initial;reviewContainer=panel;
    if (!initial) return;
    const ownsInitial=()=>bindToken===reviewBindSequence&&loadSequence===reviewLoadSequence&&reviewRoot===initial&&initial.isConnected&&panel.querySelector('.iqc-review')===initial&&identity()===requestIdentity&&identity()?.id===requestActor&&(typeof requestEpoch!=='number'||window.ProcessSync?.identityGeneration?.()===requestEpoch)&&(!requestDelivery||window.ProcessSync?.isCurrentDelivery?.(requestDelivery)!==false)&&!window.ProcessSync?.requiresReload;
    initial.querySelectorAll('[data-iqc-review]').forEach(button => { button.disabled = true; });
    const ready = async () => {
      await load(); if (!ownsInitial()) return;
      navigationError=null;
      initial.outerHTML = reviewHTML(); const current = panel.querySelector('.iqc-review'); reviewRoot = current;
      let detailVersionId='';
      current.querySelectorAll('[data-iqc-review]').forEach(button => button.onclick = async () => {
        if (!current.isConnected || identity()?.id !== requestActor) return;
        const id=button.dataset.iqcReview;detailVersionId=id;versionReadSequence++;
        const detail = current.querySelector('.iqc-review-detail');
        if(control.versions.find(item=>item.id===id)?.snapshotDeferred||id===activeDeferredId){detail.textContent=t('正在讀取生效版本…','Đang đọc phiên bản hiệu lực…');try{await hydrateVersion(id,()=>detailVersionId===id&&current.isConnected);}catch(error){if(detailVersionId===id&&current.isConnected)detail.textContent=displayDraftError(error);return;}}
        if(detailVersionId!==id||!current.isConnected||identity()?.id!==requestActor)return;
        const v=control.versions.find(item=>item.id===id);if(!v||v.snapshotDeferred)return;
        detail.innerHTML = `<h4>IQC V${v.number} · ${status(v.status)}</h4><p>${t('零件','Linh kiện')} ${v.snapshot.parts.filter(item=>!item.isDeleted).length} · ${t('錯誤代碼','Mã lỗi')} ${v.snapshot.errors.filter(item=>!item.isDeleted).length} · ${t('檢查項目','Hạng mục')} ${v.snapshot.items.filter(item=>!item.isDeleted).length}</p><p>${t('修改者','Người sửa')}: <span data-i18n-skip="true">${h(v.creatorName)}</span> · ${date(v.updatedAt)}<br>${t('送審者','Người gửi')}: <span data-i18n-skip="true">${h(v.submittedBy||'')}</span> · ${date(v.submittedAt)}${v.reviewedBy?`<br>${t('確認者','Người duyệt')}: ${h(v.reviewedBy)} · ${date(v.reviewedAt)}`:''}${v.reviewComment?`<br>${t('審核意見','Ý kiến')}: ${h(v.reviewComment)}`:''}</p>${(mayReview()||mayReview('approval.reject'))&&v.status==='pending' ? `<label>${t('審核意見（選填）','Ý kiến duyệt (không bắt buộc)')}<textarea id="iqc-review-comment" rows="3"></textarea></label><div class="iqc-actions"><button class="button ghost" id="iqc-review-reject">${t('發回','Trả lại')}</button><button class="button signal" id="iqc-review-approve">${t('確認','Duyệt')}</button></div>` : ''}`;
        if(v.status==='pending'&&mayWithdraw())detail.insertAdjacentHTML('beforeend',`<button class="button ghost" id="iqc-review-withdraw">${t('撤回送審','Rút hồ sơ')}</button>`);
        detail.insertAdjacentHTML('beforeend', `<button type="button" class="button ghost" id="iqc-review-content">${t('查看固定內容／前後差異','Xem nội dung / thay đổi')}</button><p class="iqc-error" data-iqc-review-operation aria-live="assertive"></p>`);
        detail.querySelector('#iqc-review-content').onclick = async () => {
          try {
            const client = transport(); await client.permissions();
            if (!current.isConnected || identity()?.id !== requestActor) return;
            const isCase = control.workflow?.cases.some(c => c.id === v.id);
            await window.openSharedDraftHistory({client, editable:()=>false, onApplied:async()=>{}, ...(isCase ? {caseId:v.id} : {legacyFirst:true,legacyVersionId:v.id})});
          } catch (error) { if(current.isConnected) notice(displayDraftError(error)); }
        };
        sharedClient?.gatePermissions?.();
        for (const action of ['reject','approve','withdraw']) detail.querySelector(`#iqc-review-${action}`)?.addEventListener('click',async()=>{
          const resultStatus=detail.querySelector('[data-iqc-review-operation]');
          const ownsCase=()=>resultStatus?.isConnected&&detailVersionId===v.id&&identity()===requestIdentity&&
            window.ProcessSync?.identityGeneration?.()===requestEpoch&&!window.ProcessSync?.requiresReload&&
            (!requestDelivery||window.ProcessSync?.isCurrentDelivery?.(requestDelivery)===true);
          if(ui.busy||!ownsCase())return;
          const comment=action==='approve' ? detail.querySelector('#iqc-review-comment')?.value?.trim() || '' : '';
          resultStatus.textContent=t('正在處理 IQC V'+v.number+'…','Đang xử lý IQC V'+v.number+'…');
          try {
            const result=await post(action,{versionId:v.id,versionRevision:v.revision,comment});
            if(!ownsCase())return;
            if(!result){resultStatus.textContent='';return;}
            void window.RoutineEquipmentUI?.reconcilePendingReplacements?.();
            reviewRoot=panel.querySelector('.iqc-review');
            if(reviewRoot){reviewRoot.outerHTML=reviewHTML();void bindReview(panel);}
            notice(action==='approve'?t('IQC 版本已核准','Đã duyệt phiên bản IQC'):action==='withdraw'?t('IQC 送審已撤回','Đã rút hồ sơ IQC'):t('IQC 版本已發回','Đã trả lại phiên bản IQC'));
          }catch(error){
            if(ownsCase())resultStatus.textContent=displayDraftError(error);
          }
        });
      });
      current.querySelector('.quality-review-pending-list [data-iqc-review]')?.click();
    };
    return ready().catch(error => { if(ownsInitial()){navigationError=error;if(readDenied){renderReadDenied();return;}initial.innerHTML = `<p role="alert">${h(displayDraftError(error))}</p>`;} });
  }
  function pendingCount() { return readDenied?0:(control?.versions || []).filter(v => v.status === 'pending').length; }
  function renderApprovedDetail(area,data,partId,onPhoto){if(readDenied){area.innerHTML=`<p role="alert">${h(displayDraftError(readDenied))}</p>`;return;}const part=data.parts.find(p=>p.id===partId),state={partCode:part?.code||'',errorId:''};function draw(){area.innerHTML=detailPanel(data,state,true);area.querySelectorAll('[data-select-error]').forEach(b=>b.onclick=()=>{state.errorId=b.dataset.selectError;draw();});area.querySelectorAll('[data-photo-part]').forEach(b=>b.onclick=()=>onPhoto(part.photos[Number(b.dataset.photoIndex)]?.src));area.querySelectorAll('[data-item-photo]').forEach(b=>b.onclick=()=>onPhoto(data.items.find(i=>i.id===b.dataset.itemPhoto)?.mediaItems?.[Number(b.dataset.photoIndex)]?.src));}draw();}
  let navigationError=null;
  let moduleDeparture;
  host.IQCMasterUI = { navigation:{get departure(){return moduleDeparture ||= Object.assign(window.VersionDraftUI.createDeparture({
    root:()=>root,flow:()=>control?.workflow,context:()=>[mountSequence,control?.workflow?.generation,ui.versionId,sharedClient?.permission('save'),sharedClient?.permission('edit')],
    current:()=>!readDenied&&sharedActor===identity()?.id,busy:()=>ui.busy&&!comparisonCancellable(),unknown:()=>sharedClient?.hasUnknown(),failed:()=>sharedClient?.hasSyncFailures(),
    local:()=>!!localSnapshot||!!document.querySelector('.iqc-dialog-overlay'),sharedOwned:()=>false,
    unknownTransports:()=>[sharedClient],unknownReady:()=>!ui.busy,discardUnknown:()=>discardLocalInput(),canSave:()=>selected()?.status==='draft'&&!!mayDraftAction('save'),canDiscard:()=>mayEdit()&&sharedClient?.permission('edit')===true,
    save:owner=>post('save',{},owner),dialogs:()=>[...document.querySelectorAll('.iqc-dialog-overlay')],
    discard:discardLocalInput,
  }),{autoAbandon:true,allowUnload:()=>!ui.busy||comparisonCancellable()});},requiresSave:()=>false,saveForDeparture:()=>post('save'),canLeave:()=>!ui.busy||comparisonCancellable(),error:()=>navigationError,reset(){retireApprovedHistory();cancelSaveComparison();clearLocalPhotos();pendingLocalSave=false;versionReadSequence++;versionReadError=null;activeDeferredId='';loadSequence++;mountSequence++;reviewBindSequence++;readDenied=null;reviewContainer=null;disposePhotoViewers();root=null;reviewRoot=null;localBase=null;localSnapshot=null;localGeneration=null;localBeginReceipt=null;control=null;revision=null;dialogBase=null;dialogGeneration=null;dialogBeginReceipt=null;ui.versionId='';ui.preview=null;ui.openItems.clear();navigationError=null;}}, html, mount, reviewHTML, bindReview, pendingCount, renderApprovedDetail };
  function discardLocalInput(){cancelSaveComparison();pendingLocalSave=false;if(errorBatch?.pending)throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');const owners=[...editorOwners].filter(owner=>!owner.terminal&&owner.overlay.isConnected);for(const owner of owners)owner.assert();localBase=null;localSnapshot=null;localGeneration=null;localBeginReceipt=null;for(const owner of owners){owner.onClose?.();owner.terminal=true;owner.detach();editorOwners.delete(owner);}dialogBase=null;dialogGeneration=null;dialogBeginReceipt=null;clearLocalPhotos();render();}

})(window);
