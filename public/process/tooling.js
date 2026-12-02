/* Tooling uses the shared transport/kernel and VersionDraftUI. No localStorage business copy. */
(() => {
 'use strict';
 const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const t=(vi,zh)=>document.documentElement.lang==='vi'?vi:zh;
 function toolingErrorText(code){switch(code){
  case 'UNKNOWN_OPERATION_CHECK_REQUIRED':return t('Kết quả thao tác trước chưa được xác nhận. Hãy giữ trang này và kiểm tra lại biên nhận.','前一次操作的結果尚未確認。請保留本頁並查詢原操作收據。');
  case 'RESULT_UNKNOWN_CHECK_BEFORE_RETRY':
  case 'OPERATION_NOT_FOUND':return t('Chưa xác nhận được kết quả lưu. Giữ trang này và chọn Kiểm tra trạng thái để tra biên nhận. Có thể sửa tiếp sau khi xác nhận.','儲存結果尚未確認。請保留本頁並按「查詢狀態」核對回條，確認後即可繼續修改。');
  case 'PHOTO_UPLOAD_RESULT_UNKNOWN':return t('Chưa xác nhận kết quả tải ảnh. Bấm Lưu lần nữa để kiểm tra; ảnh này sẽ không được tải lại.','圖片上傳結果尚未確認。再次按存取查證，這張圖片不會重傳。');
  case 'PHOTO_OWNER_CHANGED':return t('Tài khoản hoặc bản nháp gắn với ảnh đã thay đổi. Hãy kiểm tra tài khoản và bản nháp hiện tại; giữ trang này để đối chiếu ảnh.','圖片所屬的登入或草稿已變更。請核對目前登入與草稿，並保留此頁以便確認圖片。');
  case 'PHOTO_SAVE_CONTEXT_CHANGED':return t('Nội dung trang hoặc bản nháp đã thay đổi. Hãy kiểm tra nội dung hiện tại rồi bấm Lưu để so sánh lại; giữ trang này để đối chiếu ảnh.','頁面或草稿內容已變更。請核對目前內容，再按存取重新比較；保留此頁以便確認圖片。');
  case 'MOLD_LEDGER_INVALID':return t('Không xác minh được trạng thái kiểm tra. Không có thay đổi nào được lưu.','無法核對檢查資料，未儲存變更。');
  case 'TOOLING_MOLD_DISABLED':return t('Kiểm tra khuôn chưa được bật. Không thể thay đổi dữ liệu từng chiếc.','尚未啟用模具檢查，不能變更分件資料。');
  case 'TOOLING_USE_INSPECTION':return t('Chỉ đổi trạng thái qua duyệt kiểm tra khuôn định kỳ.','請至例行檢查的模具檢查，經核准後變更使用狀態。');
  case 'TOOLING_APPROVED_PIECE_MUST_REMAIN':return t('Không thể xóa một chiếc đã duyệt; hãy đề nghị ngưng sử dụng trong Kiểm tra khuôn.','已核准的模具不可移除；停用請至例行檢查申請。');
  case 'TOOLING_PIECE_PLAN_OPEN':return t('Có vòng kiểm tra đang mở. Không thể ngưng sử dụng hoặc lưu trữ khuôn này.','該模具有未結案的檢查，不可停用或封存。');
  case 'TOOLING_PIECE_DATES_LOCKED':return t('Đã có vòng kiểm tra. Ngày chỉ được sửa khi không còn vòng nào.','已有檢查輪次；所有輪次清空後才可修改日期。');
  case 'TOOLING_PIECE_RETIRED':return t('Đã thanh lý trong quy trình kiểm tra; không thể đổi ở đây.','該模具已於檢查流程報廢，無法在此變更狀態。');
  case 'TOOLING_PIECE_ID':return t('Nhận dạng khuôn đã thay đổi. Hãy tải lại trước khi tiếp tục.','模具分件識別已變更，請重新載入。');
  case 'TOOLING_PIECE_COUNT':return t('Số lượng phải là số nguyên từ 1 đến 500.','數量請填 1 到 500 的整數。');
  case 'TOOLING_PIECE_DUPLICATE':return t('Mã riêng trùng trong cùng một dụng cụ.','同一筆器具的個別編號不能重複。');
  case 'TOOLING_PIECE_DATE_ORDER':return t('Hạn hiệu lực không được trước ngày hiệu chuẩn gần nhất.','有效期限不能早於上次校準日期。');
  case 'TOOLING_PIECE_DATE':
  case 'TOOLING_PIECE_FIELDS':return t('Hãy kiểm tra mã và ngày của từng chiếc.','請核對各件的編號和日期。');
  default:return code;
 }}
 const title=()=>t('Thiết bị khuôn','模具設備'),scope=()=>t('Toàn bộ thiết bị khuôn','模具設備全庫');
 // Bound both headers and response bodies; abort is best-effort and never proves a write failed.
 async function boundedToolingRead(url,options={},kind='json'){
  const controller=new AbortController(),owner=window.ProcessSync?.identity,delivery=window.ProcessSync?.captureDelivery?.(),epoch=viewEpoch;let timer;
  try{return await Promise.race([(async()=>{const response=await fetch(url,{...options,signal:options.signal?AbortSignal.any([options.signal,controller.signal]):controller.signal});const body=await response[kind]();if(owner!==window.ProcessSync?.identity||epoch!==viewEpoch||delivery!=null&&window.ProcessSync?.isCurrentDelivery?.(delivery)!==true)throw Error('DELIVERY_SUPERSEDED');return {response,body};})(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error(t('Hết thời gian chờ; hãy kiểm tra lại.','讀取逾時，請重新檢查。')));},45000);})]);}
  finally{clearTimeout(timer);}
 }
 const empty=()=>({tools:[],categories:[],custodians:[],suppliers:[],manufacturers:[],transfers:[]});
 const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v)),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 let readOnlyBusy=false,viewEpoch=0,beginRecovery=null,checksRun=null,checksStatus='unchecked',checksPaintPending=false;
 let localBase=null,localSnapshot=null,localGeneration=null,pendingLocalSave=false;
 let historyDisplayEpoch=0,approvedHistoryView=null;
 const historyAllowsMutation=()=>!approvedHistoryView?.blocked;
 const assertCurrentDisplay=()=>{if(!historyAllowsMutation())throw Error('APPROVED_HISTORY_READ_ONLY');};
 const guardWorking=(node,callback)=>{const epoch=historyDisplayEpoch,page=host;return function(...args){if(epoch!==historyDisplayEpoch||!historyAllowsMutation()||page!==host||(!node?.isConnected&&args[0]?.type!=='close'))return;const result=callback.apply(this,args);if(result&&typeof result.finally==='function')return result.finally(()=>approvedHistoryView?.refreshControls?.());approvedHistoryView?.refreshControls?.();return result;};};
 // Page RAM only. A dispatched photo PUT has no durable operation receipt:
 // retain its content hash and only read that URI after an ambiguous response.
 const photoFiles=new Map(),photoOutcomes=new Map();let photoFileObjects=new WeakMap();
 const photoUrl=photo=>photoFiles.get(photo.id)?.url||'/api/tooling/photo?id='+photo.id;
 function clearPhotoFiles(retainConfirmed=false){for(const entry of photoFiles.values())URL.revokeObjectURL(entry.url);photoFiles.clear();if(!retainConfirmed){photoFileObjects=new WeakMap();photoOutcomes.clear();}}
 function prunePhotoFiles(extra=[]){const used=new Set([...(localSnapshot?.tools||[]).flatMap(row=>row.photos||[]),...extra].map(photo=>photo.id));for(const [id,entry]of photoFiles)if(!used.has(id)){URL.revokeObjectURL(entry.url);photoFiles.delete(id);}}
 const photoOwner=()=>({identity:window.ProcessSync?.identity,epoch:window.ProcessSync?.identityGeneration?.(),delivery:window.ProcessSync?.captureDelivery?.(),generation:flow()?.generation,client,view:viewEpoch});
 const photoOwnerCurrent=owner=>owner.identity===window.ProcessSync?.identity&&Number.isSafeInteger(owner.epoch)&&owner.epoch>=0&&owner.epoch===window.ProcessSync?.identityGeneration?.()&&owner.delivery!=null&&window.ProcessSync?.isCurrentDelivery?.(owner.delivery)===true&&owner.generation===flow()?.generation&&owner.client===client&&owner.client?.isRuntimeCurrent?.()!==false&&owner.client?.isBeginRuntimeCurrent?.()!==false&&owner.view===viewEpoch&&!window.ProcessSync?.requiresReload;
 async function resolvePhotoFiles(details){
  const owner=photoOwner(),snapshot=localSnapshot,basis=localBase,selectedId=selected,c=client;
  const check=()=>{if(!photoOwnerCurrent(owner)||snapshot!==localSnapshot||basis!==localBase||selectedId!==selected||c.hasUnknown())throw Error('PHOTO_SAVE_CONTEXT_CHANGED');};
  const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
  for(const patch of details.patches){const photos=patch.op==='insert'&&patch.path[0]==='tools'?patch.value.photos:patch.op==='set'&&patch.path[0]==='tools'&&patch.path[2]==='photos'?patch.value:null;if(!Array.isArray(photos))continue;
   for(const photo of photos){const entry=photoFiles.get(photo.id);if(!entry)continue;check();if(!photoOwnerCurrent(entry.owner))throw Error('PHOTO_OWNER_CHANGED');
    if(!entry.hash){const {prepareBrowserPhoto}=await import('./photo-policy.mjs?v=20261023-lossless1');check();entry.payload=(await prepareBrowserPhoto(entry.file)).blob;check();const bytes=await entry.payload.arrayBuffer();check();entry.hash=await digest(bytes);check();}
    // File selection may return a new File object for the same bytes. Keep
    // outcomes by normalized content hash, without retaining File/payload data.
    let outcome=photoOutcomes.get(entry.hash);if(!outcome){outcome={owner:entry.owner,dispatched:false,confirmed:null};photoOutcomes.set(entry.hash,outcome);}if(!photoOwnerCurrent(outcome.owner))throw Error('PHOTO_OWNER_CHANGED');entry.dispatched=outcome.dispatched;entry.confirmed=outcome.confirmed;
    if(!entry.confirmed){
     if(entry.dispatched){const {response,body}=await boundedToolingRead('/api/tooling/photo?id='+entry.hash,{cache:'no-store'},'arrayBuffer');check();if(!response.ok||await digest(body)!==entry.hash)throw Error('PHOTO_UPLOAD_RESULT_UNKNOWN');check();entry.confirmed=outcome.confirmed=entry.hash;}
     else{entry.dispatched=outcome.dispatched=true;let response,result;try{({response,body:result}=await boundedToolingRead('/api/tooling/photo',{method:'PUT',headers:{'Content-Type':entry.payload.type},body:entry.payload}));}catch{throw Error('PHOTO_UPLOAD_RESULT_UNKNOWN');}if(response.ok&&result.id===entry.hash)entry.confirmed=outcome.confirmed=result.id;check();if(!entry.confirmed)throw Error('PHOTO_UPLOAD_RESULT_UNKNOWN');}
    }
    photo.id=entry.confirmed;
   }
   // A reselected File may be the same content as an existing/peer photo.
   const seen=new Set();for(let i=0;i<photos.length;)if(seen.has(photos[i].id))photos.splice(i,1);else{seen.add(photos[i].id);i++;}
  }
  check();return details;
 }

 let control=null,client=null,actor='',host=null,reviewHost=null,selected='',checks=null,error='',busy=false,dialog=null,iqc=null,page=0;
 const caseVersionNumbers=new Map();
 // Owned full server reads only. Local form snapshots and POST receipts never establish a comparison basis.
 const saveReadBasis=new WeakMap();
 const moldEnabled=()=>window.ProcessSync?.features?.moldInspection===true&&window.hasPermission?.('tooling.view')===true;
 const moldLiveDisplay=()=>['draft','pending','pending-test'].includes(version()?.status)||version()?.id===active()?.id;
 let pieceSummary=null,summaryFlight=null,summaryState='loading',masterRevision;
 const clearPieceSummary=()=>{summaryFlight?.controller.abort();summaryFlight=null;pieceSummary=null;summaryState='loading';masterRevision=undefined;};
 const pieceKey=(p,i)=>p?.pieceId||('legacy-'+(i+1));
 const stablePieceKey=/^(?:legacy-[1-9]\d{0,2}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
 const modeledCount=r=>{
  if(!Number.isSafeInteger(r.quantity)||r.quantity<0)return null;
  if(r.pieces===undefined)return r.quantity>=1&&r.quantity<=500?r.quantity:null;
  if(!Array.isArray(r.pieces)||!r.pieces.length||r.pieces.length>500)return null;
  const structured=r.pieces.some(p=>p?.pieceId!==undefined||p?.inactive!==undefined);
  if(r.pieces.some(p=>!p||typeof p!=='object'||Object.keys(p).length!==(structured?6:4)||
    ['pieceCode','inboundDate','lastCalibrationDate','validUntil'].some(k=>typeof p[k]!=='string')||
    structured&&(typeof p.pieceId!=='string'||!stablePieceKey.test(p.pieceId)||typeof p.inactive!=='boolean')))return null;
  if(structured&&new Set(r.pieces.map(p=>p.pieceId)).size!==r.pieces.length)return null;
  return (structured?r.pieces.filter(p=>!p.inactive).length:r.pieces.length)===r.quantity?r.pieces.length:null;
 };
 const idsFor=r=>Array.from({length:modeledCount(r)??0},(_,i)=>[r.id+':'+pieceKey(r.pieces?.[i],i),r.pieces?.[i]]);
 function summaryFor(r){
  const effective=pieceSummary?.get(r.id),byId=effective?.byId,ids=idsFor(r);
  if(modeledCount(r)===null||byId?.size!==ids.length||!ids.every(([id])=>byId.has(id)))return {unavailable:true};
  const inUse=r.enabled&&!r.archived?ids.filter(([id,p])=>!p?.inactive&&!['retired','maintenance'].includes(byId.get(id)?.status)).length:0;
  return {inUse,alerts:effective?.alerts};
 }
 function statusAlerts(approved){
  const buckets={failed:[],retired:[],paused:[]};
  for(const r of approved){
   if(r.status==='retired'){buckets.retired.push(r);continue;}
   if(r.currentlyFailed??['failed','suspended'].includes(r.status))buckets.failed.push(r);
   if(r.status==='maintenance')buckets.paused.push(r);
  }
  return buckets;
 }
 function renderMasterAlerts(alerts){
  if(!alerts)return '';
  const kinds=[['failed',t('Hiện không đạt','目前不合格')],['retired',t('Đã thanh lý','已報廢')],['paused',t('Tạm ngưng đã duyệt','已核准停用')]];
  const code=r=>'<li>'+h(r.mark||t('Chưa ghi mã riêng','未填個別編號'))+'</li>';
  const groups=kinds.flatMap(([kind,label])=>{
   const rows=alerts[kind];if(!rows.length)return [];
   return ['<div class="tooling-master-alert" data-mold-alert="'+kind+'"><strong>'+h(label)+' · '+h(t(rows.length+' chiếc',rows.length+' 件'))+'</strong><ul>'+rows.slice(0,4).map(code).join('')+'</ul>'+
    (rows.length>4?'<details><summary>'+h(t('Xem '+(rows.length-4)+' mã còn lại','查看其餘 '+(rows.length-4)+' 個編號'))+'</summary><ul>'+rows.slice(4).map(code).join('')+'</ul></details>':'')+'</div>'];
  }).join('');
  return groups?'<div class="tooling-master-alerts" aria-label="'+h(t('Trạng thái theo từng chiếc đã duyệt','已核准的個別模具狀態'))+'">'+groups+'</div>':'';
 }
 function updatePieceSummary(revision){
  if(!moldEnabled()||!host?.isConnected||host.dataset.activeTab!=='quality-mold-equipment')return;
  const masterId=active()?.id||null;
  if(summaryFlight?.client===client&&summaryFlight.revision===revision&&summaryFlight.masterId===masterId&&summaryFlight.view===viewEpoch&&summaryState!=='error')return;
  summaryFlight?.controller.abort();
  const flight=summaryFlight={revision,masterId,client,view:viewEpoch,controller:new AbortController()};summaryState='loading';pieceSummary=null;
  void (async()=>{try{
    const {response,body}=await boundedToolingRead('/api/mold-inspection?view=tooling',{cache:'no-store',signal:flight.controller.signal});
    if(!response.ok||!Array.isArray(body.items))throw Error('MOLD_SUMMARY');
    if(summaryFlight!==flight||client!==flight.client||viewEpoch!==flight.view||!moldEnabled())return;
    if(body.masterVersionId!==flight.masterId||!Number.isSafeInteger(body.revision)||Number.isSafeInteger(flight.revision)&&body.revision<flight.revision)throw Error('MOLD_SUMMARY_STALE');
    const grouped=new Map();
    for(const p of body.items){
     // Use the approved master and approved piece mark from the same response,
     // never a draft rename or the group's editable quantity.
     if(!p.toolId)continue;
     if(!grouped.has(p.toolId))grouped.set(p.toolId,{byId:new Map(),alerts:null});
     grouped.get(p.toolId).byId.set(p.id,p);
    }
    for(const group of grouped.values())group.alerts=statusAlerts(group.byId.values());
    pieceSummary=grouped;summaryState='ready';
   }catch{if(summaryFlight!==flight||client!==flight.client||viewEpoch!==flight.view)return;summaryState='error';}
   if(historyAllowsMutation()&&host?.isConnected&&!dialog)paintList();
  })();
 }
 const filters={search:'',category:'',supplier:'',manufacturer:'',archived:false};
 const names={categories:['Loại dụng cụ','器具類別'],custodians:['Đơn vị giữ nội bộ','內部保管單位'],suppliers:['Nhà cung cấp','供應商'],manufacturers:['Nhà chế tạo','製造商']};
 const flow=()=>control?.workflow,active=()=>control?.versions.find(v=>v.id===control.activeVersionId),open=()=>control?.versions.find(v=>['draft','pending','pending-test'].includes(v.status));
 const version=()=>control?.versions.find(v=>v.id===selected)||open()||active();
 const content=()=>version()?.status==='draft'?(localSnapshot||flow().working):version()?.snapshot||empty();
 const draftActionAllowed=permission=>historyAllowsMutation()&&!beginRecovery&&!window.ProcessSync?.requiresReload&&actor===window.ProcessSync?.identity?.id&&version()?.status==='draft'&&!flow()?.pendingId&&client?.isRuntimeCurrent?.()!==false&&client?.isBeginRuntimeCurrent?.()!==false&&client?.permission(permission)===true;
 const editing=()=>draftActionAllowed('edit')&&!client?.hasUnknown();
 const option=(value,label,current)=>`<option value="${h(value)}" ${value===current?'selected':''}>${h(label)}</option>`;
 const displayName=r=>t(r.nameVi||r.name||r.nameZh||'—',r.nameZh||r.nameVi||r.name||'—');
 const options=(rows,value,blank=true)=>`${blank?option('',t('Chưa chọn','未選擇'),value):''}${rows.map(r=>option(r.id,`${r.code?r.code+' · ':''}${displayName(r)}`,value)).join('')}`;
 const button=(id,label,disabled=false,cls='ghost')=>`<button type="button" class="button ${cls}" ${disabled?'disabled':''} ${id.startsWith('data-')?id:`id="${id}"`}>${h(label)}</button>`;
 function discardCatalogInputs(){host?.querySelectorAll('.tooling-catalog-entry,.tooling-inline-editor').forEach(node=>node.remove());}
 function transport(){const id=window.ProcessSync?.identity?.id;if(!id)throw Error(t('Vui lòng đăng nhập','請先登入'));if(actor!==id||client?.isRuntimeCurrent?.()===false||client?.isBeginRuntimeCurrent?.()===false){discardCatalogInputs();clearPhotoFiles();localBase=null;localSnapshot=null;localGeneration=null;checksRun?.controller.abort();checksRun=null;checksStatus='unchecked';actor=id;control=null;clearPieceSummary();selected='';iqc=null;checks=null;caseVersionNumbers.clear();try{beginRecovery=JSON.parse(sessionStorage.getItem('tooling-begin-recovery:'+id)||'null');}catch{beginRecovery={invalid:true};}client=window.createSharedDraftClient({durableBegin:true,externalDurableBounded:{scope:'TOOLING'},allowUnknownDeparture:true,guardAccessResults:true,endpoint:'/api/tooling/workflow?caseMetadata=1',conditionalState:true,actorId:id,headers:()=>({'Content-Type':'application/json'})});}return client;}
 async function read(response,current=()=>true){assertCurrentDisplay();const displayEpoch=historyDisplayEpoch;const delivery=window.ProcessSync?.captureDelivery?.(),assertOwned=()=>{if(displayEpoch!==historyDisplayEpoch||!historyAllowsMutation()||!current()||delivery&&window.ProcessSync.isCurrentDelivery(delivery)===false)throw Error('DELIVERY_SUPERSEDED');};const c=transport();if(c.hasUnknown()){let recovered;
    try{recovered=await c.resolveUnknown();}catch(e){
     assertOwned();
     if(e.status!==404||e.message!=='OPERATION_NOT_FOUND')throw e;
     // A missing receipt leaves the write locked. The authoritative case can still be viewed.
     if(!reviewHost?.isConnected)error='UNKNOWN_OPERATION_CHECK_REQUIRED';
    }
    assertOwned();response=recovered?.control?recovered:undefined;if(recovered?.recoveryKind==='begin-v1')selected='';if(recovered&&pendingLocalSave&&!c.hasUnknown()){localBase=null;localSnapshot=null;localGeneration=null;pendingLocalSave=false;clearPhotoFiles(true);}}
  const settledBegin=response?.operationKind==='begin-v1'&&response.recoveryKind==='begin-v1'&&response.receipt?.operationId;
  if(response&&!settledBegin)response=response.receipt?.operationId&&c.verifiedReadback?.(response,response.receipt.operationId);
  const result=response||await c.read(undefined,{requireAcceptedAccess:true,isCurrent:current});
  assertOwned();control=result.control;
  if(result.permissions?.view===true&&Number.isSafeInteger(result.revision)&&result.revision>=0)
   saveReadBasis.set(control,{client:c,identity:window.ProcessSync.identity,identityEpoch:window.ProcessSync.identityGeneration?.(),revision:result.revision});
  if(beginRecovery?.acknowledged===true&&confirmedBegin(result)){sessionStorage.removeItem('tooling-begin-recovery:'+actor);beginRecovery=null;selected='';error='';}if(beginRecovery)error=beginUnconfirmed();if(!control.versions.some(v=>v.id===selected))selected=open()?.id||active()?.id||'';
  for(const v of control.versions)caseVersionNumbers.set(v.id,v.number);
  if(reviewHost?.isConnected&&(control.workflow?.cases||[]).some(c=>!caseVersionNumbers.has(c.id))){let cursor='';try{do{const {response:r,body:metadata}=await boundedToolingRead('/api/tooling/workflow?uiHistory=1'+(cursor?'&versionBefore='+encodeURIComponent(cursor):''),{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);assertOwned();for(const v of metadata.versions.rows)caseVersionNumbers.set(v.id,v.number);cursor=metadata.versions.next||'';}while(cursor&&(control.workflow?.cases||[]).some(c=>!caseVersionNumbers.has(c.id)));}catch{assertOwned();error=t('Không tải được số phiên bản lịch sử; tải lại để thử lại','歷史版本編號載入失敗；重新載入重試');}}
  if(!beginRecovery&&host?.isConnected&&host.dataset.activeTab==='quality-mold-equipment')scheduleChecks(result);
  masterRevision=result.revision;if(moldEnabled()&&moldLiveDisplay())updatePieceSummary(masterRevision);
 }
 function confirmedBegin(result){
  const c=result.control,f=c?.workflow,drafts=c?.versions.filter(v=>v.status==='draft')||[],ack=beginRecovery.acknowledged===true?beginRecovery.ack:null;
  const base=ack?ack.activeVersionId:beginRecovery.activeVersionId;
  if(beginRecovery.invalid||beginRecovery.actorId!==actor||base!==c?.activeVersionId||result.permissions?.view!==true||result.permissions?.edit!==true||f?.scope!=='tooling'||typeof f.generation!=='string'||!f.generation||f.pendingId!==null||f.baseId!==c.activeVersionId||drafts.length!==1||drafts[0].id!=='shared-'+f.generation||!same(drafts[0].snapshot,f.working))return false;
  // A successful server Begin can legitimately join another editor's shared
  // draft. Bind its exact ACK identity, not its creator to the current actor.
  if(beginRecovery.acknowledged===true)return !!ack&&ack.scope===f.scope&&ack.baseId===f.baseId&&ack.generation===f.generation&&ack.draftId===drafts[0].id&&ack.creatorId===drafts[0].creatorId;
  return (beginRecovery.generation===null||beginRecovery.generation===f.generation)&&drafts[0].creatorId===actor;
 }
 function scheduleChecks(result){
  const f=flow(),key=JSON.stringify([actor,viewEpoch,result.revision,control.activeVersionId,f?.generation,f?.revision,f?.saved?.id||null]);
  if(checksRun?.key===key&&checksStatus!=='failed')return;
  checksRun?.controller.abort();checks=null;checksStatus='loading';checksPaintPending=false;
  const delivery=window.ProcessSync?.captureDelivery?.(),epoch=viewEpoch,owner=actor,activeId=control.activeVersionId;
  const task=checksRun={key,controller:new AbortController()},owns=()=>checksRun===task&&epoch===viewEpoch&&owner===actor&&owner===window.ProcessSync?.identity?.id&&control?.activeVersionId===activeId&&flow()?.generation===f?.generation&&flow()?.revision===f?.revision&&(flow()?.saved?.id||null)===(f?.saved?.id||null)&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));
  void (async()=>{try{const {response:r,body:next}=await boundedToolingRead('/api/tooling/checks',{cache:'no-store',signal:task.controller.signal});if(!r.ok)throw Error('HTTP '+r.status);if(!owns())return;
   if(next.stateRevision!==result.revision||next.activeVersionId!==control.activeVersionId||next.generation!==f?.generation||next.revision!==f?.revision||next.savedId!==(f?.saved?.id||null)||next.sourceAvailable!==true||typeof next.iqcVersionId!=='string'||!next.iqcVersionId)throw Error('TOOLING_CHECKS_NOT_CURRENT');
   checks=next;checksStatus='ready';
  }catch{if(!owns())return;checks=null;checksStatus='failed';}
  if(owns()){checksPaintPending=owns;flushChecks();}
  })();
 }
 function flushChecks(){if(!historyAllowsMutation()||approvedHistoryView?.reading)return;if(checksPaintPending&&!checksPaintPending()){checksPaintPending=false;return;}if(!checksPaintPending||busy||dialog||host?.querySelector('.tooling-inline-editor')||document.activeElement?.isConnected&&document.activeElement.matches('input,textarea,select'))return;checksPaintPending=false;paint();paintReview();syncActions();}
 function syncActions(){approvedHistoryView?.refreshControls?.();for(const [selector,permission,allowed]of [['#tooling-begin','edit',!beginRecovery&&!flow()?.pendingId],['#tooling-save','save',draftActionAllowed('save')],['#tooling-submit','submit',draftActionAllowed('submit')&&!localSnapshot],['#tooling-withdraw','withdraw',!!flow()?.pendingId&&!client?.hasUnknown()]]){const b=host?.querySelector(selector);if(b)b.disabled=busy||!allowed||!client?.permission(permission);}const recovery=host?.querySelector('#tooling-enter-existing');if(recovery)recovery.disabled=busy||!beginRecovery||!!beginRecovery.invalid;reviewHost?.querySelectorAll('[data-tooling-action]').forEach(b=>b.disabled=busy||client?.hasUnknown()||!client?.permission(b.dataset.toolingAction));}
 async function run(action,readOnly=false){if(busy||!historyAllowsMutation())return;readOnlyBusy=readOnly;const epoch=viewEpoch,delivery=window.ProcessSync?.captureDelivery?.(),owns=()=>epoch===viewEpoch&&(!delivery||window.ProcessSync.isCurrentDelivery(delivery));busy=true;syncActions();error='';window.VersionDraftUI.updateSync(host,true,false);try{const response=await action();await read(response?.control?response:undefined,owns);if(!owns())return;paint();paintReview();return response;}catch(e){if(!owns())return;error=e.message;const node=dialog?.querySelector('[data-editor-error]')||host?.querySelector('.tooling-inline-editor [role=alert]');if(node)node.textContent=toolingErrorText(error);else paint();paintReview();}finally{if(owns()){busy=false;readOnlyBusy=false;window.VersionDraftUI.updateSync(host,false,!!error);syncActions();}}}
 const beginUnconfirmed=()=>t('Kết quả tạo bản nháp chưa xác nhận. Chỉ đọc lại trạng thái; không gửi lại yêu cầu tạo.','建立要求結果尚未確認。請重新檢查並進入已存在草稿；不會重送建立要求。');
 async function beginDraft(){
  assertCurrentDisplay();
  if(beginRecovery)throw Error(beginUnconfirmed());
  const c=transport(),epoch=viewEpoch,result=await c.begin();if(c!==client||epoch!==viewEpoch||actor!==window.ProcessSync?.identity?.id)throw Error('DELIVERY_SUPERSEDED');selected='';return result;
 }
 async function enterExistingDraft(){const c=transport(),marker=beginRecovery,epoch=viewEpoch,delivery=window.ProcessSync?.captureDelivery?.();if(!marker)throw Error(beginUnconfirmed());const result=await c.read();if(marker!==beginRecovery||c!==client||epoch!==viewEpoch||delivery&&!window.ProcessSync.isCurrentDelivery(delivery))throw Error('DELIVERY_SUPERSEDED');if(!confirmedBegin(result))throw Error(beginUnconfirmed());sessionStorage.removeItem('tooling-begin-recovery:'+actor);beginRecovery=null;selected='';return result;}
 function firstRowsById(rows){
  const byId=new Map();
  for(const row of rows)if(!byId.has(row.id))byId.set(row.id,row);
  return byId;
 }
 // This candidate is document-local. Its guards always refer to the original
 // server basis, never a later poll or a previous local form confirmation.
 function localChanges(){
  const patches=[],guards=[];
  if(!localSnapshot)return {patches,guards};
  for(const key of ['categories','custodians','suppliers','manufacturers','tools','transfers']){
   const before=localBase[key],after=localSnapshot[key];
   if(before===after)continue;
   const originals=firstRowsById(before),remaining=new Set();
   for(const row of after){
    remaining.add(row.id);
    const old=originals.get(row.id);
    if(old===row)continue;
    if(!old){const value=clone(row);for(const field of ['code','source','iqcSource','createdAt','createdBy','createdById','updatedAt','updatedBy','updatedById','quantityAtTransfer'])delete value[field];patches.push({op:'insert',path:[key],value});}
    else for(const field of Object.keys(row)){if(['id','code','source','iqcSource','createdAt','createdBy','createdById','updatedAt','updatedBy','updatedById'].includes(field)||same(old[field],row[field]))continue;const path=[key,{id:row.id},field];patches.push({op:'set',path,value:row[field]});guards.push({path,value:old[field]});}
   }
   for(const old of before)if(!remaining.has(old.id)){const path=[key,{id:old.id}];patches.push({op:'remove',path});guards.push({path,value:old});}
  }
  return {patches,guards};
 }
 function stageChanges({patches,guards=[]}){
  if(busy)throw Error('OPERATION_IN_PROGRESS');if(!editing())throw Error('FORBIDDEN');
  if(localSnapshot&&localGeneration!==flow().generation)throw Error('STALE_GENERATION');
  const basis=content();
  for(const guard of guards){const [key,entity,field]=guard.path,row=basis[key].find(r=>r.id===entity.id);if(!same(field?row?.[field]:row,guard.value))throw Error('DEPENDENCY_CHANGED_RECONFIRM');}
  // Keep the original guards independent of server refreshes. Only the touched
  // arrays and rows belong to this apply; publish them after the entire batch succeeds.
  const original=localBase||clone(basis),source=localSnapshot||original,next={...source};
  for(const p of patches){
   const [key,entity,field]=p.path;
   if(next[key]===source[key])next[key]=source[key].slice();
   const rows=next[key];
   if(p.op==='insert'){
    if(rows.some(row=>row.id===p.value.id))throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
    rows.push(clone(p.value));
   }else{
    const index=rows.findIndex(row=>row.id===entity.id);
    if(index<0)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
    if(p.op==='remove')rows.splice(index,1);
    else rows[index]={...rows[index],[field]:clone(p.value)};
   }
  }
  if(!localBase){localBase=original;localGeneration=flow().generation;}
  localSnapshot=next;
  if(!localChanges().patches.length){localBase=null;localSnapshot=null;localGeneration=null;}
 }
 async function command(action,details={}){assertCurrentDisplay();if(beginRecovery)throw Error(beginUnconfirmed());if(action==='apply'){stageChanges(details);return;}return transport().command(flow().generation,action,details);}
 function chooseSaveConflicts(conflicts){return new Promise(resolve=>{
  const d=document.createElement('dialog');d.className='tooling-save-conflicts pe-shared-preview';d.dataset.i18nSkip='true';
  const add=(tag,text,parent=d)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;};
  add('h2',t('Xung đột khi lưu: chọn cho tất cả trường xung đột','儲存衝突：一次選擇全部衝突欄位'));
  add('p',t('Giữ mọi thay đổi không xung đột. Lựa chọn sẽ tiếp tục lưu; hủy không lưu.','非衝突修改完整保留。選擇後繼續儲存；取消不儲存。'));
  for(const c of conflicts){const section=add('section','');add('h3',c.path.map(p=>typeof p==='string'?p:p.id).join(' / '),section);for(const [label,value]of [[t('Của tôi','我的內容'),c.mine],[t('Của người khác','對方內容'),c.latest]]){add('h4',label,section);add('pre',JSON.stringify(value,null,2)??t('Đã xóa','已移除'),section);}}
  const actions=add('div','');actions.className='pe-review-actions';
  let answer=null;for(const [value,label]of [['mine',t('Dùng của tôi','用我的')],['latest',t('Dùng của người khác','用對方的')],[null,t('Hủy','取消')]]){const b=add('button',label,actions);b.type='button';b.dataset.conflictChoice=value||'cancel';b.onclick=()=>{answer=value;d.close();};}
  d.onclose=()=>{d.remove();resolve(answer);};document.body.append(d);d.showModal();
 });}
 // IQC links are membership, not an ordered replacement. Replay only local
 // additions/removals over the fresh set so independent peer links survive.
 function mergeReferences(before,mine,latest){
  const valid=rows=>Array.isArray(rows)&&rows.every(id=>typeof id==='string'&&id)&&new Set(rows).size===rows.length;
  if(![before,mine,latest].every(valid))return null;
  const removed=new Set(before.filter(id=>!mine.includes(id))),added=mine.filter(id=>!before.includes(id));return [...latest.filter(id=>!removed.has(id)),...added.filter(id=>!latest.includes(id))];
 }
 // Stable photo IDs permit field merge and independent appends. Deletion vs
 // modification is one conflict for that ID; ambiguous arrays stay whole-field.
 function mergePhotos(before,mine,latest,choice='mine',path=[]){
  const valid=rows=>Array.isArray(rows)&&rows.every(row=>row&&typeof row==='object'&&!Array.isArray(row)&&typeof row.id==='string'&&row.id)&&new Set(rows.map(row=>row.id)).size===rows.length;
  if(![before,mine,latest].every(valid))return null;
  const result=[],conflicts=[],ids=[...new Set([...latest.map(row=>row.id),...mine.map(row=>row.id),...before.map(row=>row.id)])];
  for(const id of ids){const b=before.find(row=>row.id===id),m=mine.find(row=>row.id===id),r=latest.find(row=>row.id===id);let value;
   if(same(m,b))value=r;else if(same(r,b)||same(m,r))value=m;
   else if(!m||!r){conflicts.push({path:[...path,{id}],before:b,mine:m,latest:r});value=choice==='latest'?r:m;}
   else{value={id};for(const field of new Set([...Object.keys(b||{}),...Object.keys(m),...Object.keys(r)])){if(field==='id')continue;const base=b?.[field],local=m[field],remote=r[field];let next;if(same(local,base))next=remote;else if(same(remote,base)||same(local,remote))next=local;else{conflicts.push({path:[...path,{id},field],before:base,mine:local,latest:remote});next=choice==='latest'?remote:local;}if(next!==undefined)value[field]=clone(next);}}
   if(value)result.push(clone(value));
  }
  const rows=new Map(result.map(row=>[row.id,row])),oldIds=before.map(row=>row.id),oldSet=new Set(oldIds),mineIds=mine.map(row=>row.id).filter(id=>rows.has(id)),latestIds=latest.map(row=>row.id).filter(id=>rows.has(id));
  const common=oldIds.filter(id=>mineIds.includes(id)&&latestIds.includes(id)),commonSet=new Set(common),ownOrder=mineIds.filter(id=>commonSet.has(id)),peerOrder=latestIds.filter(id=>commonSet.has(id)),ownMoved=!same(common,ownOrder),peerMoved=!same(common,peerOrder);
  const addedBoth=mineIds.filter(id=>!oldSet.has(id)&&latestIds.includes(id)),slot=(list,id)=>list.slice(0,list.indexOf(id)).filter(key=>commonSet.has(key)).sort();
  let orderConflict=ownMoved&&peerMoved&&!same(ownOrder,peerOrder)||!same(mineIds.filter(id=>addedBoth.includes(id)),latestIds.filter(id=>addedBoth.includes(id)))||addedBoth.some(id=>!same(slot(mineIds,id),slot(latestIds,id)));
  const candidateOrder=ownMoved?ownOrder:peerOrder;
  // Independent insertions retain their relative slot, including "after all"
  // when a peer reorders existing photos. Crossing anchors require one choice.
  for(const list of [mineIds,latestIds])for(const id of list.filter(id=>!commonSet.has(id))){const at=list.indexOf(id),left=list.slice(0,at).filter(key=>commonSet.has(key)),right=list.slice(at+1).filter(key=>commonSet.has(key));if(left.some(a=>right.some(b=>candidateOrder.indexOf(a)>candidateOrder.indexOf(b))))orderConflict=true;}
  if(orderConflict)conflicts.push({path:[...path,'order'],before:oldIds,mine:mineIds,latest:latestIds});
  const preferMine=orderConflict?choice!=='latest':ownMoved,primary=preferMine?mineIds:latestIds,secondary=preferMine?latestIds:mineIds,order=primary.slice();
  for(const id of secondary)if(!order.includes(id)){const after=new Set(secondary.slice(secondary.indexOf(id)+1).filter(key=>commonSet.has(key))),index=order.findIndex(key=>after.has(key));if(index>=0)order.splice(index,0,id);else order.push(id);}
  for(const id of rows.keys())if(!order.includes(id))order.push(id);
  return {value:order.map(id=>rows.get(id)),conflicts};
 }
 async function prepareLocalSave(){
  const c=client,owner=actor,identity=window.ProcessSync?.identity,identityEpoch=window.ProcessSync?.identityGeneration?.(),epoch=viewEpoch,selectedId=selected,basis=localBase,snapshot=localSnapshot,generation=localGeneration||flow()?.generation,delivery=window.ProcessSync?.captureDelivery?.();
  const owns=()=>c===client&&owner===actor&&owner===window.ProcessSync?.identity?.id&&epoch===viewEpoch&&selectedId===selected&&basis===localBase&&snapshot===localSnapshot&&!window.ProcessSync?.requiresReload&&(typeof identityEpoch==='number'?identityEpoch===window.ProcessSync?.identityGeneration?.():identity===window.ProcessSync?.identity)&&(!delivery||window.ProcessSync.isCurrentDelivery?.(delivery)!==false);
  const original=localChanges(),serverControl=control,pin=saveReadBasis.get(serverControl);
  const readOptions={requireAcceptedAccess:true,isCurrent:owns};
  const canCompare=pin&&pin.client===c&&pin.identity===identity&&pin.identityEpoch===identityEpoch;
  let fresh=await c.read(canCompare?'state:'+pin.revision:undefined,readOptions);
  if(!owns())throw Error('DELIVERY_SUPERSEDED');
  if(fresh.unchanged===true&&!fresh.control){
   if(fresh.permissions?.view!==true||fresh.permissions?.edit!==true||fresh.permissions?.save!==true)throw Error('PENDING_OR_PERMISSION_LOCKED');
   // The endpoint reauthorizes before answering an exact global revision. Drift returns the full model.
   if(canCompare&&fresh.revision===pin.revision&&control===serverControl)fresh={...fresh,control:serverControl};
   else fresh=await c.read(undefined,readOptions);
  }
  let f=fresh.control?.workflow;
  const check=()=>{if(!owns())throw Error('DELIVERY_SUPERSEDED');if(f?.generation!==generation||flow()?.generation!==generation)throw Error('STALE_GENERATION');if(fresh.permissions?.view!==true||fresh.permissions?.edit!==true||fresh.permissions?.save!==true||f.pendingId||!fresh.control.versions.some(v=>v.status==='draft'))throw Error('PENDING_OR_PERMISSION_LOCKED');};
  for(;;){check();
  const value=path=>{let v=f.working;for(const part of path)v=typeof part==='string'?v?.[part]:Array.isArray(v)?v.find(row=>row.id===part.id):undefined;return v;};
  const comparisons=original.patches.map(p=>{const before=original.guards.find(g=>same(g.path,p.path))?.value,latest=p.op==='insert'?value(p.path)?.find(r=>r.id===p.value.id):value(p.path),mine=p.op==='remove'?undefined:p.value,item={patch:p,path:p.path,before,latest,mine,conflict:p.op==='insert'?!!latest&&!same(latest,mine):!same(latest,before)&&!same(latest,mine)};
   if(p.op==='set'&&p.path[0]==='tools'&&p.path[2]==='iqcIds'){const merged=mergeReferences(before,mine,latest);if(merged){item.resolve=()=>merged;item.conflict=false;}}
   if(p.op==='set'&&p.path[0]==='tools'&&p.path[2]==='photos'){const merged=mergePhotos(before,mine,latest,'mine',p.path);if(merged){item.resolve=choice=>mergePhotos(before,mine,latest,choice,p.path).value;item.conflict=!!merged.conflicts.length;item.conflicts=merged.conflicts;}}
   return item;
  }),conflicts=comparisons.flatMap(item=>item.conflicts|| (item.conflict?[item]:[]));
  const choice=conflicts.length?await chooseSaveConflicts(conflicts):'mine';if(!choice)return null;check();
  if(conflicts.length){const checked=await c.read(undefined,{requireAcceptedAccess:true}),basis=value=>{const c=value.control,f=c.workflow;return {generation:f.generation,revision:f.revision,working:f.working,savedId:f.saved?.id,pendingId:f.pendingId,baseId:f.baseId,activeVersionId:c.activeVersionId,drafts:c.versions.filter(v=>v.status==='draft').map(v=>v.id)};},changed=!same(basis(fresh),basis(checked));fresh=checked;f=fresh.control?.workflow;check();if(changed)continue;}

  const patches=[],guards=[];
  for(const item of comparisons){const p=item.patch,desired=item.resolve?item.resolve(choice):item.mine;if(item.conflict&&choice==='latest'&&!item.resolve||same(item.latest,desired))continue;
   // A removed row is authoritative; choosing local fields cannot recreate its
   // immutable source/code/history under a different insert operation.
   if(p.op!=='insert'&&p.path.length===3&&!value(p.path.slice(0,2)))throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
   if(p.op==='insert'&&item.latest)throw Error('ENTITY_REMOVED_OR_AMBIGUOUS');
   patches.push(p.op==='set'?{...clone(p),value:clone(desired)}:clone(p));if(p.op!=='insert')guards.push({path:clone(p.path),value:clone(item.latest)});
  }
  return {moduleAction:'save-local-v1',patches,guards,expectedRevision:f.revision};
  }
 }
 async function saveOrSubmit(action){
  if(!draftActionAllowed(action))throw Error('FORBIDDEN');
  if(dialog||host?.querySelector('.tooling-inline-editor'))throw Error(t('Áp dụng hoặc hủy biểu mẫu trước khi lưu / gửi duyệt; dữ liệu nhập được giữ lại.','請先套用或取消目前表單，再儲存或送審；輸入仍保留。'));
  if(action==='save'){
   if(localSnapshot&&localGeneration!==flow().generation)throw Error('STALE_GENERATION');
   if(client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
   const details=localSnapshot?await prepareLocalSave():{};if(details===null)return null;if(localSnapshot)await resolvePhotoFiles(details);
   pendingLocalSave=!!localSnapshot;
   try{const result=await command('save',details);localBase=null;localSnapshot=null;localGeneration=null;pendingLocalSave=false;clearPhotoFiles(true);return result;}
   catch(e){if(!client.hasUnknown()){pendingLocalSave=false;client.discardRejected(details.patches?.map(p=>p.path)||[]);}throw e;}
  }
  if(localSnapshot)throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');
  const f=flow(),snapshot=window.captureSharedDraftSubmission(f),generation=f.generation,c=client,owner=actor,identity=window.ProcessSync?.identity,identityEpoch=window.ProcessSync?.identityGeneration?.(),epoch=viewEpoch,selectedId=version()?.id,delivery=window.ProcessSync?.captureDelivery?.();
  const reason=await window.VersionDraftUI.confirmSubmit('',scope(),{missingCount:checks?.saved?.length||0,savedVersion:{id:snapshot.savedId,revision:snapshot.expectedRevision,at:f.saved.at,actor:f.saved.actor?.name}});if(reason===null)return;
  if(c!==client||owner!==actor||owner!==window.ProcessSync?.identity?.id||epoch!==viewEpoch||selectedId!==version()?.id||!draftActionAllowed('submit')||(typeof identityEpoch==='number'?identityEpoch!==window.ProcessSync?.identityGeneration?.():identity!==window.ProcessSync?.identity)||delivery&&window.ProcessSync?.isCurrentDelivery?.(delivery)===false)throw Error('DELIVERY_SUPERSEDED');
  if(flow()?.generation!==generation||flow()?.revision!==snapshot.expectedRevision||flow()?.saved?.id!==snapshot.savedId)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
  return c.command(generation,'submit',{...snapshot,reason});
 }
 function currentLocation(s,id,transfers=s.transfers,tool=s.tools.find(r=>r.id===id)){
  const effective=new Map(),roots=new Map();
  for(let i=0;i<transfers.length;i++){
   if(!(i in transfers))continue;
   const tr=transfers[i];
   if(tr.toolId!==id)continue;
   const key=tr.correctionOf?roots.get(tr.correctionOf):tr.id;
   if(!key)continue;
   roots.set(tr.id,key);
   effective.set(key,tr);
  }
  let location=tool?.location;
  for(const tr of effective.values()){
   const holders=tr.to.kind==='internal'?s.custodians:s.suppliers;
   if(tr.to.holderId&&holders.some(h=>h.id===tr.to.holderId))location=tr.to;
  }
  return location;
 }
 function locationName(s,l){return !l?'—':`${l.kind==='internal'?t('Nội bộ','內部'):t('Bên ngoài','外部')} · ${(l.kind==='internal'?s.custodians:s.suppliers).find(r=>r.id===l.holderId)?.nameVi||t('Chưa chọn','未選擇')}`;}
 const issueText=i=>{const labels={nameVi:['Tên tiếng Việt','越文名稱'],nameZh:['Tên tiếng Hoa','中文翻譯'],categoryId:['Loại dụng cụ','器具類別'],assetCode:['Mã tài sản','資產編號'],specification:['Quy cách','規格'],unit:['Đơn vị','單位'],manufacturerId:['Nhà chế tạo','製造商']},label=labels[i.path?.at(-1)];if(label&&String(i.message).startsWith('Cần bổ sung / 待補:'))return t('Cần bổ sung: '+label[0],label[1]+'待補');const parts=String(i.message).split(' / ');return t(parts[0],parts.at(-1));};
 function issueHTML(list,source){if(!list)return`<p class="vd-unchecked">${h(checksStatus==='failed'?t('Không kiểm tra được; tải lại để thử lại','檢查失敗；重新整理重試'):t('Chưa kiểm tra; đang tải kiểm tra bổ sung','尚未檢查；待補檢查載入中'))}</p>`;return`<details data-vd-source="${source}" class="${list.length?'has-issues':''}"><summary data-vd-source="true">${h(source==='snapshot'?t('Bản chụp đã lưu','已儲存快照'):t('Nội dung trên máy chủ','伺服器工作內容'))} · ${list.length}</summary><ul>${list.slice(0,24).map(i=>`<li><div>${h(content()[i.path[0]]?.find(r=>r.id===i.path[1]?.id)?.code||'')} · ${h(issueText(i))}</div>${i.path[0]==='tools'?button(`data-issue-tool="${h(i.path[1].id)}"`,t('Bổ sung / xem','補填／查看')):names[i.path[0]]?button(`data-issue-catalog="${h(i.path[0])}" data-id="${h(i.path[1].id)}"`,t('Bổ sung / xem','補填／查看')):''}</li>`).join('')}</ul>${list.length>24?`<p>${h(t('Hiển thị 24 mục đầu; chọn từng dụng cụ để bổ sung.','顯示前 24 項；可逐筆進入器具補充。'))}</p>`:''}</details>`;}
 function html(){return`<section class="tooling-page" data-i18n-skip="true"><p role="status">${h(t('Đang tải thiết bị khuôn…','正在載入模具設備…'))}</p></section>`;}
 const historyFields={tools:['器具','Dụng cụ'],categories:['器具類別','Loại dụng cụ'],custodians:['內部保管單位','Đơn vị giữ nội bộ'],suppliers:['供應商','Nhà cung cấp'],manufacturers:['製造商','Nhà chế tạo'],transfers:['移轉紀錄','Lịch sử chuyển'],id:['識別碼','Mã'],code:['編號','Mã'],nameVi:['越文名稱','Tên tiếng Việt'],nameZh:['中文名稱','Tên tiếng Hoa'],categoryId:['類別','Loại'],assetCode:['資產編號','Mã tài sản'],specification:['規格','Quy cách'],quantity:['數量','Số lượng'],pieces:['個別模具資料','Thông tin từng chiếc'],pieceCode:['個別模具編號','Mã khuôn riêng'],lastCalibrationDate:['上次校準日期','Ngày hiệu chuẩn gần nhất'],validUntil:['有效期限','Hạn hiệu lực'],unit:['單位','Đơn vị'],manufacturerId:['製造商','Nhà chế tạo'],location:['位置','Vị trí'],kind:['類型','Loại'],holderId:['保管單位','Đơn vị giữ'],inboundDate:['入庫日期','Ngày nhập'],inboundDateLost:['入庫日期遺失','Thiếu ngày nhập'],enabled:['使用中','Đang dùng'],inactiveReason:['停用原因','Lý do ngưng'],archived:['封存','Lưu trữ'],archiveReason:['封存原因','Lý do lưu trữ'],notes:['備註','Ghi chú'],frequencyMonths:['檢查週期（月）','Chu kỳ kiểm tra (tháng)'],inspectionFrequency:['檢查頻率','Tần suất kiểm tra'],photos:['照片','Ảnh'],iqcIds:['IQC 關聯','Liên kết IQC'],toolId:['器具','Dụng cụ'],from:['原位置','Vị trí cũ'],to:['新位置','Vị trí mới'],reason:['原因','Lý do'],createdAt:['建立時間','Thời gian tạo'],createdBy:['建立者','Người tạo'],approvedAt:['核准時間','Thời gian duyệt'],approvedBy:['核准者','Người duyệt'],caseId:['核准案件','Hồ sơ duyệt'],correctionOf:['更正紀錄','Sửa bản ghi'],quantityAtTransfer:['移轉時數量','Số lượng khi chuyển']};
 function mountApprovedHistory(shell,log,emptyNode){
  const c=client,pageRoot=host;approvedHistoryView?.retire();
  approvedHistoryView=window.VersionDraftUI.createApprovedHistory({root:host.querySelector('.tooling-page'),shell,client:c,empty:emptyNode,selectId:'tooling-approved-version',cacheKey:control?.activeVersionId||null,
   isCurrent:()=>client===c&&host===pageRoot&&host.dataset.activeTab==='quality-mold-equipment',
   canChoose:()=>!busy&&!beginRecovery&&!dialog&&!document.querySelector('.tooling-save-conflicts,.tooling-inline-editor'),
   onIdle(){flushChecks();},
   onBoundary(){historyDisplayEpoch++;checksRun?.controller.abort();checksRun=null;checksPaintPending=false;},
   onDenied(){const old=dialog;dialog=null;if(old){old.close();old.remove();}host?.querySelector('.tooling-inline-editor')?.remove();},
   renderCurrent(){approvedHistoryView=null;paint();},
   validateSnapshot:snapshot=>snapshot&&['tools','categories','custodians','suppliers','manufacturers','transfers'].every(key=>Array.isArray(snapshot[key])&&snapshot[key].every(row=>row&&typeof row==='object'&&!Array.isArray(row)))&&snapshot.tools.every(row=>Array.isArray(row.photos)&&Array.isArray(row.iqcIds)),
   renderSnapshot:(target,snapshot,current)=>window.VersionDraftUI.renderApprovedCollections(target,snapshot,{collections:['tools','categories','custodians','suppliers','manufacturers','transfers'],fields:historyFields,mediaURL:photo=>typeof photo?.id==='string'&&/^[a-f0-9]{64}$/.test(photo.id)?'/api/tooling/photo?id='+encodeURIComponent(photo.id):null},current)
  });
 }
 function paint(){if(!host?.isConnected||host.dataset.activeTab!=='quality-mold-equipment')return;if(approvedHistoryView?.blocked){approvedHistoryView.relabel();return;}approvedHistoryView?.retire();approvedHistoryView=null;const catalogInputs=Object.keys(names).map(key=>({key,inputs:Array.from(host.querySelector(`[data-catalog="${key}"] [data-catalog-editor]`)?.children||[])}));const preserve=window.VersionDraftUI.preserveView(host),s=content(),v=version(),f=flow(),editable=editing();
  host.innerHTML=`<section class="tooling-page" data-i18n-skip="true"><div class="tooling-version"><select aria-label="${h(t('Phiên bản','版本'))}" id="tooling-version">${(control?.versions||[]).map(row=>option(row.id,`V${row.number} · ${row.status}`,v?.id)).join('')}</select>${!open()?button('tooling-begin',t('Bắt đầu sửa bản nháp','開始修改草稿'),!client?.permission('edit')||!!f?.pendingId):''}${button('tooling-save','Save',!draftActionAllowed('save')||busy)}${button('tooling-submit','Submit',!draftActionAllowed('submit')||busy||!!localSnapshot)}${f?.pendingId?button('tooling-withdraw','Withdraw',!client?.permission('withdraw')):''}</div>
   <p role="status" data-tooling-local>${localSnapshot?h(t('Chưa lưu; chỉ có trên trang này','尚未存取；修改僅在本畫面')):''}</p><div id="tooling-errors">${error?`<details class="has-issues" open><summary>${h(t('Thao tác chưa hoàn tất','操作尚未完成'))}</summary><p role="alert">${h(toolingErrorText(error))}</p>${button('tooling-retry',toolingErrorText(error)===error?t('Tải lại / kiểm tra kết quả','重新載入／查詢結果'):t('Kiểm tra trạng thái','查詢狀態'))}${beginRecovery?button('tooling-enter-existing',t('Kiểm tra lại và vào bản nháp đã tồn tại','重新檢查並進入已存在草稿'),busy||!!beginRecovery.invalid):''}</details>`:''}</div>
   <div id="tooling-missing">${issueHTML(checks&&checks.generation===f?.generation&&checks.revision===f?.revision?checks.working:null,'working')}${f?.saved?issueHTML(checks?.saved,'snapshot'):''}</div>
   <section class="tooling-search-card"><div class="tooling-section-heading"><div><h3>${h(t('Tìm dụng cụ','搜尋器具'))}</h3><p>${h(t('Lọc danh sách; lưu và gửi duyệt vẫn gồm toàn bộ mô-đun.','篩選清單；儲存與送審仍包含整個模組。'))}</p></div>${button('tooling-reset',t('Xóa bộ lọc','清除篩選'))}</div><div class="tooling-filters"><label>${h(t('Tìm mã / tên / mã tài sản','搜尋代碼／名稱／資產編號'))}<input id="tooling-search" value="${h(filters.search)}"></label><label>${h(t('Loại dụng cụ','器具類別'))}<select id="tooling-category">${options(s.categories,filters.category)}</select></label><label>${h(t('Nhà cung cấp','供應商'))}<select id="tooling-supplier">${options(s.suppliers,filters.supplier)}</select></label><label>${h(t('Nhà chế tạo','製造商'))}<select id="tooling-manufacturer">${options(s.manufacturers,filters.manufacturer)}</select></label><label class="tooling-check"><input id="tooling-archived" type="checkbox" ${filters.archived?'checked':''}>${h(t('Bao gồm đã lưu trữ','包含封存'))}</label></div></section>
   <details class="tooling-catalogs" id="tooling-catalogs"><summary>${h(t('Danh mục','目錄'))}<span class="tooling-summary-note">${h(t('Loại · Đơn vị giữ · Nhà cung cấp · Nhà chế tạo','器具類別 · 保管單位 · 供應商 · 製造商'))}</span></summary>${Object.entries(names).map(([key,label])=>`<section data-catalog="${key}"><div class="tooling-bar"><h3>${h(t(...label))} · ${s[key].length}</h3>${editable?button(`data-catalog-add="${key}"`,t('Thêm','新增')):''}</div><div data-catalog-editor></div><div class="tooling-table"><table><thead><tr>${key==='custodians'?'':`<th>${h(t('Mã','編號'))}</th>`}<th>${h(t('Tên','名稱'))}</th>${['suppliers','manufacturers'].includes(key)?'<th>ERP</th>':''}<th>${h(t('Thao tác','操作'))}</th></tr></thead><tbody>${s[key].map(r=>`<tr>${key==='custodians'?'':`<td>${h(r.code)}</td>`}<td>${h(displayName(r))}</td>${['suppliers','manufacturers'].includes(key)?`<td>${h(r.erp||'—')}</td>`:''}<td><div class="tooling-row-actions">${button(`data-catalog-view="${key}" data-id="${h(r.id)}"`,t('Xem','查看'))}${editable?button(`data-catalog-edit="${key}" data-id="${h(r.id)}"`,t('Sửa','修改')):''}${editable&&client.permission('delete')?button(`data-catalog-delete="${key}" data-id="${h(r.id)}"`,t('Xóa','刪除'),false,'ghost tooling-danger'):''}</div></td></tr>`).join('')}</tbody></table></div></section>`).join('')}</details>
   <div class="tooling-bar"><h2>${h(t('Danh sách dụng cụ','器具清單'))} · ${s.tools.length}</h2>${editable?button('tooling-add',t('Thêm dụng cụ','新增器具'),false,'signal'):''}</div><div id="tooling-list"></div></section>`;
  for(const {key,inputs}of catalogInputs){host.querySelector(`[data-catalog="${key}"] [data-catalog-editor]`)?.append(...inputs);for(const entry of inputs){const allowed=editable&&entry.toolingCatalogEditable&&entry.toolingCatalogCurrent?.()===true;entry.querySelectorAll('fieldset').forEach(node=>node.disabled=!allowed);const submit=entry.querySelector('button[type=submit]');if(submit)submit.disabled=!allowed;}}
  host.querySelector('#tooling-version').onchange=guardWorking(host.querySelector('#tooling-version'),e=>{discardCatalogInputs();clearPhotoFiles();localBase=null;localSnapshot=null;localGeneration=null;selected=e.target.value;page=0;if(moldEnabled()&&moldLiveDisplay())updatePieceSummary(masterRevision);paint();});host.querySelector('#tooling-begin')?.addEventListener('click',guardWorking(host.querySelector('#tooling-begin'),()=>run(beginDraft)));host.querySelector('#tooling-reset').onclick=guardWorking(host.querySelector('#tooling-reset'),()=>{Object.assign(filters,{search:'',category:'',supplier:'',manufacturer:'',archived:false});page=0;paint();});host.querySelector('#tooling-save').onclick=guardWorking(host.querySelector('#tooling-save'),()=>run(()=>saveOrSubmit('save')));
  host.querySelector('#tooling-submit').onclick=guardWorking(host.querySelector('#tooling-submit'),()=>run(()=>saveOrSubmit('submit')));host.querySelector('#tooling-withdraw')?.addEventListener('click',guardWorking(host.querySelector('#tooling-withdraw'),()=>reviewAction('withdraw',f.pendingId)));host.querySelector('#tooling-retry')?.addEventListener('click',guardWorking(host.querySelector('#tooling-retry'),()=>run(async()=>{})));host.querySelector('#tooling-enter-existing')?.addEventListener('click',guardWorking(host.querySelector('#tooling-enter-existing'),()=>run(enterExistingDraft)));
  for(const key of ['search','category','supplier','manufacturer','archived'])host.querySelector('#tooling-'+key).addEventListener(key==='search'?'input':'change',guardWorking(host.querySelector('#tooling-'+key),e=>{filters[key]=key==='archived'?e.target.checked:e.target.value;page=0;paintList();}));
  host.querySelector('#tooling-add')?.addEventListener('click',guardWorking(host.querySelector('#tooling-add'),()=>editTool()));host.querySelectorAll('[data-issue-tool]').forEach(b=>b.onclick=guardWorking(b,()=>editTool(b.dataset.issueTool)));
  host.querySelectorAll('[data-issue-catalog]').forEach(b=>b.onclick=guardWorking(b,()=>{host.querySelector('#tooling-catalogs').open=true;editCatalog(b.dataset.issueCatalog,b.dataset.id,!editing());}));host.querySelectorAll('[data-catalog-view]').forEach(b=>b.onclick=guardWorking(b,()=>editCatalog(b.dataset.catalogView,b.dataset.id,true)));host.querySelectorAll('[data-catalog-add]').forEach(b=>b.onclick=guardWorking(b,()=>editCatalog(b.dataset.catalogAdd)));host.querySelectorAll('[data-catalog-edit]').forEach(b=>b.onclick=guardWorking(b,()=>editCatalog(b.dataset.catalogEdit,b.dataset.id)));host.querySelectorAll('[data-catalog-delete]').forEach(b=>b.onclick=guardWorking(b,()=>remove(b.dataset.catalogDelete,b.dataset.id)));
  window.VersionDraftUI.mount(host,{header:'.tooling-version',module:title(),scope:scope(),version:v,versions:control?.versions||[],active:active(),flow:f,historyClient:()=>client,mountApprovedHistory,actions:{begin:'#tooling-begin',save:'#tooling-save',submit:'#tooling-submit',withdraw:'#tooling-withdraw'},errors:error?'#tooling-errors details':null,missing:'#tooling-missing>details,#tooling-missing>.vd-unchecked',checked:{errors:!!control},failed:!!error,review:()=>showReview(f?.pendingId)});
  host.querySelector('#tooling-errors')?.remove();host.querySelector('#tooling-missing')?.remove();paintList();preserve();
 }
 const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase();
 function filteredTools(s){
  const query=normalize(filters.search);
  // Each supplier match needs just this tool's transfers, in their original correction order.
  const transfersByTool=new Map();
  const toolsById=filters.supplier?firstRowsById(s.tools):null;
  if(toolsById)s.transfers.forEach(tr=>{
   if(!transfersByTool.has(tr.toolId))transfersByTool.set(tr.toolId,[]);
   transfersByTool.get(tr.toolId).push(tr);
  });
  return s.tools.filter(r=>(filters.archived||!r.archived)&&
   (!filters.category||r.categoryId===filters.category)&&
   (!filters.manufacturer||r.manufacturerId===filters.manufacturer)&&
   (!toolsById||currentLocation(s,r.id,transfersByTool.get(r.id)||[],toolsById.get(r.id))?.holderId===filters.supplier)&&
   (!query||normalize(r.code+' '+r.nameVi+' '+r.nameZh+' '+r.assetCode).includes(query)));
 }
 function paintLegacyList(){const area=host?.querySelector('#tooling-list');if(!area)return;const s=content(),rows=filteredTools(s);page=Math.min(page,Math.max(0,Math.ceil(rows.length/20)-1));
  area.innerHTML=`<div class="tooling-table"><table><thead><tr>${[t('Ảnh','照片'),t('Mã / tên dụng cụ','器具代碼／名稱'),t('Mã tài sản','資產編號'),t('Số lượng','數量'),t('Vị trí đã duyệt','核准位置'),t('Trạng thái','狀態'),t('Thao tác','操作')].map(x=>`<th>${h(x)}</th>`).join('')}</tr></thead><tbody>${rows.slice(page*20,page*20+20).map(r=>`<tr><td>${r.photos[0]?`<button type="button" class="button ghost" data-photo="${r.photos[0].id}"><img decoding="async" class="tooling-photo" loading="lazy" src="${h(photoUrl(r.photos[0]))}" alt="${h(r.code)}"></button>`:'—'}</td><td><strong>${h(r.code)}</strong><br>${h(r.nameVi)}<small>${h(r.nameZh)}</small></td><td>${h(r.assetCode||'—')}</td><td>${r.quantity} ${h(r.unit)}</td><td>${h(active()?.snapshot.tools.some(x=>x.id===r.id)?locationName(active().snapshot,currentLocation(active().snapshot,r.id)):t('Chưa có vị trí được duyệt','尚無核准位置'))}<small>${h(t('Bản đang xem: ','目前檢視：')+locationName(s,currentLocation(s,r.id)))}</small></td><td>${h(r.archived?t('Lưu trữ','封存'):r.enabled?t('Đang sử dụng','使用中'):t('Ngưng sử dụng','停用'))}</td><td><div class="tooling-row-actions">${button(`data-tool-view="${h(r.id)}"`,t('Xem','查看'))}${draftActionAllowed('edit')?button(`data-tool-edit="${h(r.id)}"`,t('Sửa','修改'),!!client?.hasUnknown()):''}${editing()&&client.permission('delete')?button(`data-tool-delete="${h(r.id)}"`,t('Xóa','刪除'),false,'ghost tooling-danger'):''}</div></td></tr>`).join('')}</tbody></table></div><div class="tooling-pager">${button('tooling-prev',t('Trang trước','上一頁'),page===0)}<span>${page+1} / ${Math.max(1,Math.ceil(rows.length/20))} · ${rows.length}</span>${button('tooling-next',t('Trang sau','下一頁'),(page+1)*20>=rows.length)}</div>`;
  area.querySelector('#tooling-prev').onclick=guardWorking(area.querySelector('#tooling-prev'),()=>{page--;paintList();});area.querySelector('#tooling-next').onclick=guardWorking(area.querySelector('#tooling-next'),()=>{page++;paintList();});area.querySelectorAll('[data-tool-view]').forEach(b=>b.onclick=guardWorking(b,()=>editTool(b.dataset.toolView,true)));area.querySelectorAll('[data-tool-edit]').forEach(b=>b.onclick=guardWorking(b,()=>editTool(b.dataset.toolEdit)));area.querySelectorAll('[data-tool-delete]').forEach(b=>b.onclick=guardWorking(b,()=>remove('tools',b.dataset.toolDelete)));area.querySelectorAll('[data-photo]').forEach(b=>b.onclick=guardWorking(b,()=>showPhoto(photoUrl({id:b.dataset.photo}))));
 }
 function paintList(){if(!moldEnabled()||!moldLiveDisplay()){paintLegacyList();return;}const area=host?.querySelector('#tooling-list');if(!area)return;const s=content(),rows=filteredTools(s);page=Math.min(page,Math.max(0,Math.ceil(rows.length/20)-1));
  const approved=active()?.snapshot;
  const cell=(key,label,markup)=>`<td role="cell" data-col="${key}">${label?'<span class="tooling-mobile-label" aria-hidden="true">'+h(label)+'</span>':''}${markup}</td>`;
  const body=rows.slice(page*20,page*20+20).map(r=>{
   const published=approved?.tools.find(tool=>tool.id===r.id);
   const {inUse,alerts,unavailable}=published&&summaryState==='ready'?summaryFor(published):{};
   const masterStatus=r.archived?t('Lưu trữ','封存'):!r.enabled?t('Ngưng sử dụng','停用'):inUse===0?t('Không còn chiếc đang dùng','無在用模具'):t('Đang sử dụng','使用中');
   const primaryName=displayName(r),alternateName=t(r.nameZh,r.nameVi);
   const cells=[
    cell('photo','',r.photos[0]?`<button type="button" class="button ghost" data-photo="${r.photos[0].id}"><img decoding="async" class="tooling-photo" loading="lazy" src="${h(photoUrl(r.photos[0]))}" alt="${h(r.code)}"></button>`:'—'),
    cell('identity','',`<strong>${h(r.code)}</strong><br>${h(primaryName)}${alternateName&&alternateName!==primaryName?'<small>'+h(alternateName)+'</small>':''}${renderMasterAlerts(alerts)}${summaryState==='error'?'<small>'+h(t('Chưa tải được trạng thái kiểm tra','檢查狀態未載入'))+'</small>':''}`),
    cell('asset',t('Mã tài sản','資產編號'),h(r.assetCode||'—')),
    cell('quantity',t('Số lượng','數量'),`${h(inUse??'—')} ${h(r.unit)}<small>${h(!published?t('Chưa duyệt','尚未核准'):unavailable?t('Chưa xác minh từng chiếc · số lượng gốc: '+published.quantity,'分件未驗證 · 原始數量：'+published.quantity):summaryState==='error'?t('Không tải được số đang dùng','在用數量未載入'):summaryState==='ready'?t('Đang dùng','在用'):t('Đang đọc','讀取中'))}</small>`),
    cell('location',t('Vị trí đã duyệt','核准位置'),`${h(approved?.tools.some(x=>x.id===r.id)?locationName(approved,currentLocation(approved,r.id)):t('Chưa có vị trí được duyệt','尚無核准位置'))}<small>${h(t('Bản đang xem: ','目前檢視：')+locationName(s,currentLocation(s,r.id)))}</small>`),
    cell('state',t('Trạng thái nhóm','群組狀態'),h(masterStatus)),
    cell('actions','',`<div class="tooling-row-actions">${button(`data-tool-view="${h(r.id)}"`,t('Xem','查看'))}${draftActionAllowed('edit')?button(`data-tool-edit="${h(r.id)}"`,t('Sửa','修改'),!!client?.hasUnknown()):''}${editing()&&client.permission('delete')?button(`data-tool-delete="${h(r.id)}"`,t('Xóa','刪除'),false,'ghost tooling-danger'):''}</div>`)
   ];
   return `<tr role="row" data-mold-master-row="${h(r.id)}">${cells.join('')}</tr>`;
  }).join('');
  area.innerHTML=`<div class="tooling-table tooling-master-table"><table role="table"><thead role="rowgroup"><tr role="row">${[t('Ảnh','照片'),t('Mã / tên dụng cụ','器具代碼／名稱'),t('Mã tài sản','資產編號'),t('Số lượng','數量'),t('Vị trí đã duyệt','核准位置'),t('Trạng thái nhóm','群組狀態'),t('Thao tác','操作')].map(x=>`<th role="columnheader" scope="col">${h(x)}</th>`).join('')}</tr></thead><tbody role="rowgroup">${body}</tbody></table></div><div class="tooling-pager">${button('tooling-prev',t('Trang trước','上一頁'),page===0)}<span>${page+1} / ${Math.max(1,Math.ceil(rows.length/20))} · ${rows.length}</span>${button('tooling-next',t('Trang sau','下一頁'),(page+1)*20>=rows.length)}</div>`;
  area.querySelector('#tooling-prev').onclick=guardWorking(area.querySelector('#tooling-prev'),()=>{page--;paintList();});area.querySelector('#tooling-next').onclick=guardWorking(area.querySelector('#tooling-next'),()=>{page++;paintList();});area.querySelectorAll('[data-tool-view]').forEach(b=>b.onclick=guardWorking(b,()=>editTool(b.dataset.toolView,true)));area.querySelectorAll('[data-tool-edit]').forEach(b=>b.onclick=guardWorking(b,()=>editTool(b.dataset.toolEdit)));area.querySelectorAll('[data-tool-delete]').forEach(b=>b.onclick=guardWorking(b,()=>remove('tools',b.dataset.toolDelete)));area.querySelectorAll('[data-photo]').forEach(b=>b.onclick=guardWorking(b,()=>showPhoto(photoUrl({id:b.dataset.photo}))));
 }
 async function remove(collection,id){if(!editing())return;const row=content()[collection].find(r=>r.id===id);if(collection==='tools'&&(active()?.snapshot.tools.some(tool=>tool.id===id)||content().transfers.some(tr=>tr.toolId===id)||localBase?.transfers.some(tr=>tr.toolId===id))){error='TOOLING_HISTORY_DELETE_FORBIDDEN';paint();return;}if(!confirm(t('Xóa '+(row.code||row.nameVi)+'? Dữ liệu có lịch sử hoặc liên kết sẽ được giữ lại.','刪除 '+(row.code||row.nameVi)+'？有歷史或引用的資料將保留，不能刪除。')))return;if(!confirm(t('Xác nhận lần hai: xóa khỏi bản nháp?','第二次確認：從草稿刪除？')))return;try{await command('apply',{patches:[{op:'remove',path:[collection,{id}]}],guards:[{path:[collection,{id}],value:row}]});paint();}catch(e){error=e.message;paint();}}
 async function applyRow(collection,before,after){const patches=before?Object.keys(after).filter(k=>!['id','code','source','iqcSource','createdAt','createdBy','createdById','updatedAt','updatedBy','updatedById'].includes(k)&&!same(before[k],after[k])).map(k=>({op:'set',path:[collection,{id:before.id},k],value:after[k]})):[{op:'insert',path:[collection],value:after}];if(patches.length)try{await command('apply',{patches,guards:before?patches.map(p=>({path:p.path,value:before[p.path[2]]})):[]});}catch(e){e.toolingPaths=patches.map(p=>p.path);throw e;}}
 function input(label,name,value,type='text'){return`<label>${h(label)}<input name="${name}" type="${type}" value="${h(value)}"></label>`;}
 function select(label,name,rows,value){return`<label>${h(label)}<select name="${name}">${options(rows,value)}</select></label>`;}
 function checkbox(label,name,value){return`<label class="tooling-check"><input type="checkbox" name="${name}" ${value?'checked':''}>${h(label)}</label>`;}
 function editCatalog(key,id,viewOnly=false){const holder=host.querySelector(`[data-catalog="${key}"] [data-catalog-editor]`),entryId=id||'$new',existing=[...holder.children].find(node=>node.dataset.catalogEntry===entryId);
  // Same-page catalog selection never replaces another unfinished form. Keep
  // one DOM-owned entry per row, including raw text not yet staged locally.
  if(existing&&(viewOnly||existing.querySelector('button[type=submit]'))){existing.querySelector('input')?.focus();return;}existing?.remove();
  const s=content(),before=s[key].find(r=>r.id===id),row=clone(before||{id:crypto.randomUUID(),nameVi:'',...(key==='custodians'?{}:{nameZh:''}),...(['suppliers','manufacturers'].includes(key)?{erp:'',addresses:[],phones:[],contacts:[]}:{} )}),area=document.createElement('div'),editable=editing()&&!viewOnly,editorClient=client,editorActor=window.ProcessSync?.identity,editorEpoch=window.ProcessSync?.identityGeneration?.(),editorGeneration=flow()?.generation,editorVersion=selected,editorView=viewEpoch,editorDelivery=window.ProcessSync?.captureDelivery?.();
  const current=()=>area.isConnected&&editorClient===client&&editorActor===window.ProcessSync?.identity&&editorEpoch===window.ProcessSync?.identityGeneration?.()&&editorGeneration===flow()?.generation&&editorVersion===selected&&editorView===viewEpoch&&(!editorDelivery||window.ProcessSync?.isCurrentDelivery?.(editorDelivery)!==false);
  area.className='tooling-catalog-entry';area.dataset.catalogEntry=entryId;area.toolingCatalogCurrent=current;area.toolingCatalogEditable=editable;holder.append(area);
  area.innerHTML=`<form class="tooling-inline-editor"><h4>${h(t(...names[key]))} ${h(row.code||'')}</h4><fieldset ${editable?'':'disabled'}><div class="tooling-fields">${input(key==='custodians'?t('Tên đơn vị','單位名稱'):t('Tên tiếng Việt','越文名稱'), 'nameVi',row.nameVi)}${key==='custodians'?'':input(t('Tên tiếng Hoa','中文名稱'),'nameZh',row.nameZh||'')}${['suppliers','manufacturers'].includes(key)?input('ERP','erp',row.erp):''}</div>${['suppliers','manufacturers'].includes(key)?['addresses','phones','contacts'].map(f=>`<label>${h(({addresses:t('Địa chỉ','地址'),phones:t('Điện thoại','電話'),contacts:t('Người liên hệ','聯絡人')})[f])}<div class="tooling-array" data-array="${f}"></div>${button(`data-plus="${f}"`,'＋')}</label>`).join(''):''}</fieldset><p class="tooling-error" role="alert"></p><div class="tooling-bar">${editable?'<button type="submit" class="button signal">'+h(t('Xác nhận','確認'))+'</button>':''}${button('data-catalog-cancel',t('Đóng / hủy','關閉／取消'))}</div></form>`;
  const paintArray=f=>{const box=area.querySelector(`[data-array="${f}"]`);box.innerHTML=row[f].map((v,i)=>`<div><input aria-label="${f} ${i+1}" value="${h(v)}" data-array-index="${i}">${button(`data-array-remove="${i}"`,'−')}</div>`).join('');box.querySelectorAll('input').forEach(el=>el.oninput=guardWorking(el,()=>row[f][Number(el.dataset.arrayIndex)]=el.value));box.querySelectorAll('button').forEach(el=>el.onclick=guardWorking(el,()=>{row[f].splice(Number(el.dataset.arrayRemove),1);paintArray(f);}));};
  area.querySelectorAll('[data-plus]').forEach(b=>{const f=b.dataset.plus;paintArray(f);b.onclick=guardWorking(b,()=>{row[f].push('');paintArray(f);area.querySelector(`[data-array="${f}"] input:last-of-type`)?.focus();});});area.querySelector('[data-catalog-cancel]').onclick=guardWorking(area.querySelector('[data-catalog-cancel]'),()=>{if(current())client.discardRejected(area.rejectedPaths||[]);area.remove();flushChecks();});
  area.querySelector('form').onsubmit=guardWorking(area.querySelector('form'),async e=>{e.preventDefault();if(!editable)return;try{if(!current()||!editing())throw Error('DELIVERY_SUPERSEDED');for(const el of area.querySelectorAll('[name]'))row[el.name]=el.value;await applyRow(key,before,row);area.remove();paint();}catch(err){area.rejectedPaths=err.toolingPaths||[];const alert=area.querySelector('[role=alert]');if(alert)alert.textContent=err.message;}});area.querySelector('input')?.focus();
 }
 function makeDialog(label,body){const opener=document.activeElement,d=document.createElement('dialog');d.className='tooling-dialog';d.dataset.i18nSkip='true';d.setAttribute('aria-label',label);d.innerHTML=body;document.body.append(d);d.showModal();d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null;approvedHistoryView?.refreshControls?.();if(opener?.isConnected)opener.focus({preventScroll:true});flushChecks();},{once:true});return d;}
 function showPhoto(url){const d=makeDialog(t('Ảnh gốc','原圖'),`<img class="tooling-original" src="${h(url)}" alt="${h(t('Ảnh gốc','原圖'))}"><div>${button('data-close',t('Đóng','關閉'))}</div>`);d.querySelector('[data-close]').onclick=()=>d.close();}
 const frequencies=[['weekly','Hàng tuần','每周'],['monthly','Hàng tháng','每月'],['quarterly','Hàng quý','每季'],['semiannual','Nửa năm','每半年'],['annual','Hàng năm','每年']];
 const frequencyMonths={weekly:null,monthly:1,quarterly:3,semiannual:6,annual:12};
 const frequencyValue=row=>row.inspectionFrequency||frequencies.find(([key])=>frequencyMonths[key]===row.frequencyMonths&&key!=='weekly')?.[0]||(row.frequencyMonths?'legacy:'+row.frequencyMonths:'');
 const iqcPhoto=p=>{const photo=p?.photos?.[0];return photo?(photo.src&&/^(?:\/|assets\/|data:image\/)/.test(photo.src)?photo.src.startsWith('assets/')?'/process/'+photo.src:photo.src:'/api/iqc/photo?id='+photo.id):'';};
 function intakeDateValue(raw){
  const parts=/^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(raw||'');
  if(!parts)return '';
  const iso=parts[1]+'-'+parts[3].padStart(2,'0')+'-'+parts[4].padStart(2,'0');
  const date=new Date(iso+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===iso?iso:'';
 }
 function editTool(id,viewOnly=false){if(dialog||busy)return;const s=content(),before=s.tools.find(r=>r.id===id),row=clone(before||{id:crypto.randomUUID(),nameVi:'',nameZh:'',categoryId:s.categories[0]?.id||'',assetCode:'',specification:'',quantity:1,unit:'PCS',manufacturerId:'',location:{kind:'internal',holderId:''},inboundDate:'',inboundDateLost:false,enabled:true,inactiveReason:'',archived:false,archiveReason:'',notes:'',frequencyMonths:null,photos:[],iqcIds:[]}),editable=editing()&&!viewOnly,formal=active()?.snapshot.tools.some(x=>x.id===row.id),transfers=clone(s.transfers.filter(r=>r.toolId===row.id)),originalFrequency=frequencyValue(row),fileOwner=photoOwner(),editorClient=client,editorActor=actor,editorDelivery=window.ProcessSync?.captureDelivery?.();
  const mold=moldEnabled(),pieceSupported=modeledCount(row)!==null,moldEditor=mold&&pieceSupported,protectedMaster=mold||row.pieces!==undefined;
  const tabs=[['basic',t('Cơ bản','基本資料')],['iqc',t('Sản phẩm IQC','IQC 產品')],['transfers',t('Chuyển vị trí / lịch sử','移轉／歷史')],['frequency',t('Tần suất kiểm tra','檢查頻率')]];
  const d=dialog=makeDialog(row.code||title(),`<form><header class="tooling-editor-heading"><div><p class="eyebrow">${h(editable?t('CHỈNH SỬA DỤNG CỤ','修改器具'):t('XEM DỤNG CỤ','查看器具'))}</p><h2>${h(row.code||t('Thêm dụng cụ','新增器具'))}</h2><p>${h(displayName(row))}</p></div>${button('data-editor-close',t('Đóng','關閉'))}</header><nav class="tooling-tabs" role="tablist" aria-label="${h(title())}">${tabs.map(([key,label],i)=>`<button type="button" role="tab" aria-selected="${i===0}" tabindex="${i===0?0:-1}" id="tooling-tab-${key}" aria-controls="tooling-panel-${key}" data-tab="${key}" class="button ghost">${h(label)}</button>`).join('')}</nav>
   <section data-panel="basic" id="tooling-panel-basic" role="tabpanel" aria-labelledby="tooling-tab-basic" class="tooling-panel"><div class="tooling-basic-grid"><aside class="tooling-photo-card"><h3>${h(t('Ảnh dụng cụ','器具照片'))}</h3><div class="tooling-album" data-album></div>${editable?`<label class="tooling-upload">${h(t('Thêm ảnh','新增照片'))}<input data-upload type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple></label>`:''}</aside><div class="tooling-basic-content"><fieldset ${editable?'':'disabled'}><div class="tooling-fields">${input(t('Tên tiếng Việt','越文名稱'),'nameVi',row.nameVi)}${input(t('Tên tiếng Hoa','中文名稱'),'nameZh',row.nameZh)}${select(t('Loại dụng cụ','器具類別'),'categoryId',s.categories,row.categoryId)}${input(t('Mã tài sản','資產編號'),'assetCode',row.assetCode)}${input(t('Quy cách','規格'),'specification',row.specification)}${mold?(`<label>${h(t('Số chiếc đang dùng','在用數量'))}<output data-piece-count>—</output></label>`):(protectedMaster?`<label>${h(t('Số lượng','數量'))}<output>${h(row.quantity)}</output></label>`:input(t('Số lượng','數量'),'quantity',row.quantity,'number'))}${input(t('Đơn vị','單位'),'unit',row.unit)}${select(t('Nhà chế tạo','製造商'),'manufacturerId',s.manufacturers,row.manufacturerId)}${input(t('Ngày nhập','入庫日期'),'inboundDate',intakeDateValue(row.inboundDate),'date')}${row.inboundDate&&!intakeDateValue(row.inboundDate)?'<small>'+h(t('Ngày cũ cần xác nhận','請核對原入庫日期')+' · '+row.inboundDate)+'</small>':''}${checkbox(t('Đã mất ngày nhập','入庫日期遺失'),'inboundDateLost',row.inboundDateLost)}</div></fieldset>${mold?(moldEditor?'<section class="tooling-piece-card" data-tool-pieces></section>':`<p role="status">${h(t('Chưa xác minh dữ liệu từng chiếc; giữ nguyên số lượng và ngày cũ.','未能驗證分件資料；保留原始數量與日期。'))}</p>`):''}<section class="tooling-location-card"><h3>${h(t('Vị trí / đơn vị giữ','位置／保管單位'))}</h3><div class="tooling-location-summary"><span>${h(t('Đã duyệt','核准位置'))}</span><strong>${h(locationName(active()?.snapshot||empty(),active()?currentLocation(active().snapshot,row.id):null))}</strong></div><fieldset ${!editable||formal?'disabled':''}><div data-tool-location></div></fieldset>${formal?`<small>${h(t('Tạo lần chuyển mới hoặc bản ghi sửa trong thẻ chuyển vị trí. Vị trí có hiệu lực sau duyệt.','請於移轉／歷史選擇新增移轉或更正，核准後更新正式位置。'))}</small>`:''}</section><fieldset ${editable?'':'disabled'}><div class="tooling-fields">${checkbox(t('Đang sử dụng','啟用'),'enabled',row.enabled)}${input(t('Lý do ngưng sử dụng','停用原因'),'inactiveReason',row.inactiveReason)}</div><label>${h(t('Ghi chú','備註'))}<textarea name="notes" rows="3">${h(row.notes)}</textarea></label></fieldset></div></div></section>
   <section data-panel="iqc" id="tooling-panel-iqc" role="tabpanel" aria-labelledby="tooling-tab-iqc" class="tooling-panel" hidden><div class="tooling-section-heading"><div><h3>${h(t('Sản phẩm được liên kết','已選 IQC 產品'))}</h3><p>${h(t('Liên kết đến dữ liệu IQC đã duyệt. Chọn ảnh để xem bản gốc.','引用已核准 IQC 資料，點擊縮圖查看原圖。'))}</p></div>${editable?button('data-iqc-picker',t('Chọn sản phẩm IQC','選擇 IQC 產品'),false,'signal'):''}</div><div class="tooling-linked-list" data-iqc-linked></div><div data-iqc-picker-host></div></section>
   <section data-panel="transfers" id="tooling-panel-transfers" role="tabpanel" aria-labelledby="tooling-tab-transfers" class="tooling-panel" hidden><div class="tooling-section-heading"><div><h3>${h(t('Bản ghi đang soạn','目前草稿紀錄'))}</h3><p>${h(t('Lưu cùng toàn bộ mô-đun. Sau khi gửi duyệt, bản ghi bị khóa; bản đã duyệt chỉ đọc.','隨整個模組儲存及送審。待審鎖定，已核准紀錄唯讀。'))}</p></div></div>${editable&&before?`<div class="tooling-transfer-composer"><label>${h(t('Loại thao tác','操作類型'))}<select data-transfer-mode>${option('new',t('Lần chuyển mới','新增移轉'),'new')}${option('correction',t('Sửa bản ghi đã duyệt','更正紀錄'),'')}</select></label><label data-correction-label hidden>${h(t('Bản ghi cần sửa','選擇要更正的紀錄'))}<select data-correction-target></select></label>${button('data-transfer-add',t('Tạo bản ghi','建立紀錄'),false,'signal')}</div>`:''}<div data-transfers></div><details class="tooling-transfer-history"><summary>${h(t('Lịch sử chuyển vị trí','移轉歷史'))}<span data-transfer-history-count></span></summary><div data-transfer-history></div></details></section>
   <section data-panel="frequency" id="tooling-panel-frequency" role="tabpanel" aria-labelledby="tooling-tab-frequency" class="tooling-panel" hidden><h3>${h(t('Tần suất kiểm tra','檢查頻率'))}</h3><fieldset ${editable?'':'disabled'}><label>${h(t('Tần suất kiểm tra','檢查頻率'))}<select data-frequency>${option('',t('Chưa chọn','未選擇'),originalFrequency)}${frequencies.map(([key,vi,zh])=>option(key,t(vi,zh),originalFrequency)).join('')}${originalFrequency.startsWith('legacy:')?option(originalFrequency,row.frequencyMonths+' '+t('tháng (giá trị cũ, chỉ đọc)','個月（既有唯讀）'),originalFrequency).replace('<option ','<option disabled '):''}</select></label></fieldset></section>
   <p class="tooling-error" role="alert" data-editor-error></p><footer class="tooling-editor-footer"><span>${h(editable?t('Chỉ giữ trên trang này; bấm Lưu bản nháp để chia sẻ.','修改只留在本畫面；按頁首存取草稿才共用。'):t('Chế độ chỉ xem','唯讀查看'))}</span><div class="tooling-row-actions">${button('data-editor-cancel',t('Hủy / đóng','取消／關閉'))}${editable?'<button type="submit" class="button signal">'+h(t('Xong','完成修改'))+'</button>':''}</div></footer></form>`);
  const locationFields=(area,l,disabled=false)=>{area.innerHTML=`<div class="tooling-fields"><label>${h(t('Loại vị trí','位置類型'))}<select data-kind ${disabled?'disabled':''}>${option('internal',t('Nội bộ','內部'),l.kind)}${option('external',t('Bên ngoài','外部'),l.kind)}</select></label><label>${h(t('Đơn vị giữ','保管單位'))}<select data-holder ${disabled?'disabled':''}>${options(l.kind==='internal'?s.custodians:s.suppliers,l.holderId)}</select></label></div>`;area.querySelector('[data-kind]').onchange=guardWorking(area.querySelector('[data-kind]'),e=>{l.kind=e.target.value;l.holderId='';locationFields(area,l,disabled);});area.querySelector('[data-holder]').onchange=guardWorking(area.querySelector('[data-holder]'),e=>l.holderId=e.target.value);};locationFields(d.querySelector('[data-tool-location]'),formal?clone(currentLocation(s,row.id)):row.location);
  const piecePanel=d.querySelector('[data-tool-pieces]'), countOutput=d.querySelector('[data-piece-count]');
  const pieceFields=[['pieceCode','Mã khuôn riêng','個別模具編號','text'],['inboundDate','Ngày nhập','入庫日期','date'],['lastCalibrationDate','Ngày kiểm tra gần nhất','上次檢查日期','date'],['validUntil','Hạn hiệu lực','有效期限','date']];
  const approvedTool=active()?.snapshot.tools.find(x=>x.id===row.id),approvedKeys=new Set(approvedTool?idsFor(approvedTool).map(([id])=>id):[]);
  const liveDisplay=['draft','pending','pending-test'].includes(version()?.status)||version()?.id===active()?.id;
  let statuses=new Map(),statusRead=approvedTool&&liveDisplay?'loading':'ready',pieceTouched=false;
  const pieceData=Array.from({length:moldEditor?modeledCount(row):0},(_,i)=>{
   const p=row.pieces?.[i];
   return {pieceId:p?.pieceId||(formal?pieceKey(p,i):crypto.randomUUID()),inactive:p?.inactive===true,pieceCode:p?.pieceCode||'',inboundDate:p?.inboundDate||'',lastCalibrationDate:p?.lastCalibrationDate||'',validUntil:p?.validUntil||''};
  });
  const usedCodes=new Set(pieceData.map(p=>p.pieceCode.trim().toLowerCase()).filter(Boolean));
  function suggest(start){if(!row.code)return '';let n=start,code;do{code=row.code+'-'+String(n++).padStart(2,'0');}while(usedCodes.has(code.toLowerCase()));if(code.length>80)return '';usedCodes.add(code.toLowerCase());return code;}
  pieceData.forEach((p,i)=>{if(!p.pieceCode&&(!row.pieces?.[i]||(!row.pieces[i].pieceId&&editable)))p.pieceCode=suggest(i+1);});
  const stateForPiece=p=>statuses.get(row.id+':'+p.pieceId)||{};
  const protectedPiece=p=>approvedKeys.has(row.id+':'+p.pieceId);
  const waiting=p=>protectedPiece(p)&&liveDisplay&&statusRead!=='ready';
  const isArchived=p=>p.inactive||['retired','maintenance'].includes(stateForPiece(p).status);
  const paintPieces=()=>{
   const archiveOpen=piecePanel.querySelector('details')?.open||false, archived=pieceData.filter(isArchived),inUse=row.enabled&&!row.archived?pieceData.length-archived.length:0;
   const approvedCount=approvedTool?.enabled&&!approvedTool.archived?idsFor(approvedTool).filter(([id,p])=>!p?.inactive&&!['retired','maintenance'].includes(statuses.get(id)?.status)).length:0;
   countOutput.textContent=statusRead==='ready'?(editable&&approvedCount!==inUse?t('Đã duyệt '+approvedCount+' · Dự thảo '+inUse,'已核准 '+approvedCount+' · 草稿 '+inUse):String(inUse)):'—';
   function renderPiece(p){
    const i=pieceData.indexOf(p),f=stateForPiece(p),approved=protectedPiece(p),wait=waiting(p),readOnly=!editable||isArchived(p);
    const status=f.status==='retired'?t('Đã thanh lý','已報廢'):f.status==='maintenance'?t('Tạm ngưng đã duyệt','已核准停用'):p.inactive?t('Ngưng sử dụng','停用'):['failed','suspended'].includes(f.status)?t('Hiện không đạt','目前不合格'):f.open?t('Đang kiểm tra','檢查中'):!approved?t('Chưa duyệt','尚未核准'):'';
    return `<div class="tooling-piece-row mold-piece-grid" data-piece-row="${h(p.pieceId)}">${pieceFields.map(([key,vi,zh,type])=>{
     const dateKey=key==='validUntil'?'expiresAt':key==='lastCalibrationDate'?'calibratedAt':null,locked=dateKey&&f.locked;
     const value=locked?(f.dates?.[dateKey]||''):p[key];
     return `<label><span>${h(t(vi,zh))}</span><input type="${type}" ${type==='text'?'maxlength="80"':''} autocomplete="off" data-piece-index="${i}" data-piece-key="${key}" value="${h(value)}" ${readOnly||dateKey&&(locked||wait)?'readonly aria-readonly="true"':''}></label>`;
    }).join('')}<div class="tooling-piece-actions">${status?`<strong class="${['retired','maintenance','failed','suspended'].includes(f.status)?'tooling-piece-alert':''}">${h(status)}</strong>`:''}${f.locked?`<small>${h(t('Ngày do quy trình quản lý','日期由檢查流程管理'))}</small>`:''}${editable&&!approved&&!isArchived(p)?button(`data-piece-action="${i}"`,t('Bỏ dòng','移除此列'),!!(f.open||wait||(!approved&&pieceData.length===1))):''}</div></div>`;
   }
   piecePanel.innerHTML=`<div class="tooling-section-heading"><h3>${h(t('Từng chiếc khuôn','個別模具'))}</h3>${editable?button('data-piece-add',t('＋ Thêm một chiếc','＋ 新增一件'),pieceData.length>=500):''}</div>
    <p>${h(t('Tần suất dùng chung; mã và ngày theo từng chiếc. Số lượng được tính tự động; đề nghị tạm ngưng tại Kiểm tra khuôn.','同組共用頻率；編號與日期各自填寫。在用數量自動計算；停用請從例行檢查申請。'))}</p>
    ${statusRead!=='ready'?`<p role="status">${h(statusRead==='error'?t('Không tải được trạng thái; tạm khóa ngày kiểm tra.','未能讀取檢查狀態；暫時鎖定檢查日期。'):t('Đang đọc trạng thái kiểm tra…','正在讀取檢查狀態…'))} ${statusRead==='error'?button('data-piece-retry',t('Thử lại','重試')):''}</p>`:''}
    <div class="tooling-piece-list">${pieceData.filter(p=>!isArchived(p)).map(renderPiece).join('')||`<small>${h(t('Không có chiếc đang dùng','目前沒有在用模具'))}</small>`}</div>
    ${archived.length?renderMasterAlerts(statusAlerts(archived.map(p=>({...stateForPiece(p),mark:p.pieceCode})))):''}
    ${archived.length?`<details ${archiveOpen?'open':''}><summary>${h(t('Ngưng sử dụng / Đã thanh lý','停用／報廢紀錄'))} · ${archived.length}</summary><div class="tooling-piece-list">${archived.map(renderPiece).join('')}</div></details>`:''}`;
  };
  const loadStatuses=async()=>{
   if(!approvedTool||!liveDisplay)return;
   statusRead='loading';paintPieces();
   const masterId=active()?.id||null;
   try{const {response,body}=await boundedToolingRead('/api/mold-inspection?view=tooling&toolId='+encodeURIComponent(row.id),{cache:'no-store'});
    if(!response.ok||!Array.isArray(body.items)||body.masterVersionId!==masterId||
       active()?.id!==masterId||!moldEnabled()||!Number.isSafeInteger(body.revision)||
       Number.isSafeInteger(masterRevision)&&body.revision<masterRevision)throw Error('MOLD_STATUS');
    statuses=new Map(body.items.map(p=>[p.id,p]));
    if(statuses.size!==approvedKeys.size||[...approvedKeys].some(id=>!statuses.has(id)))throw Error('MOLD_STATUS');
    statusRead='ready';
   }catch{statusRead='error';}
   if(d.isConnected&&dialog===d)paintPieces();
  };
  piecePanel?.addEventListener('input',guardWorking(piecePanel,e=>{
   const el=e.target;if(!editable||!el.matches('[data-piece-key]')||el.readOnly)return;
   const p=pieceData[Number(el.dataset.pieceIndex)],key=el.dataset.pieceKey;
   if(!p||!pieceFields.some(f=>f[0]===key))return;p[key]=el.value;pieceTouched=true;
  }));
  piecePanel?.addEventListener('click',guardWorking(piecePanel,e=>{
   const el=e.target.closest('button');if(!el||el.disabled)return;
   if(el.hasAttribute('data-piece-retry')){void loadStatuses();return;}if(!editable)return;
   if(el.hasAttribute('data-piece-add')&&pieceData.length<500){
    pieceData.forEach(p=>usedCodes.add(p.pieceCode.trim().toLowerCase()));
    const p={pieceId:crypto.randomUUID(),pieceCode:suggest(pieceData.length+1),inboundDate:'',lastCalibrationDate:'',validUntil:'',inactive:false};pieceData.push(p);pieceTouched=true;paintPieces();piecePanel.querySelector(`[data-piece-row="${p.pieceId}"] input`)?.focus();
   }else if(el.hasAttribute('data-piece-action')){
    const i=Number(el.dataset.pieceAction),p=pieceData[i];if(!p||waiting(p)||stateForPiece(p).open||stateForPiece(p).status==='retired')return;
    if(protectedPiece(p))return;else if(pieceData.length>1)pieceData.splice(i,1);else return;
    pieceTouched=true;paintPieces();
   }
  }));
  if(moldEditor){
   if(approvedTool&&liveDisplay)void loadStatuses();
   else paintPieces();
  }
  const collectPieces=()=>{
   if(!moldEditor||!pieceTouched&&before)return true;
   if(!moldEnabled()){d.querySelector('[data-editor-error]').textContent=toolingErrorText('TOOLING_MOLD_DISABLED');return false;}
   if(approvedTool&&liveDisplay&&statusRead!=='ready'){d.querySelector('[data-editor-error]').textContent=t('Hãy tải trạng thái kiểm tra trước khi sửa từng chiếc.','請先載入檢查狀態再修改個別模具。');return false;}
   const codes=new Set(),error=d.querySelector('[data-editor-error]');
   for(const [i,p] of pieceData.entries()){
    p.pieceCode=p.pieceCode.trim();const code=p.pieceCode.toLowerCase();
    if(code&&codes.has(code)){error.textContent=toolingErrorText('TOOLING_PIECE_DUPLICATE');piecePanel.querySelector(`[data-piece-index="${i}"][data-piece-key="pieceCode"]`)?.focus();return false;}
    if(code)codes.add(code);
    if(p.lastCalibrationDate&&p.validUntil&&p.validUntil<p.lastCalibrationDate){error.textContent=toolingErrorText('TOOLING_PIECE_DATE_ORDER');return false;}
   }
   // Effective inspection dates and scrap outcomes are projections, never master draft values.
   row.pieces=clone(pieceData);row.quantity=pieceData.filter(p=>!p.inactive).length;return true;
  };
  const dateInput=d.querySelector('[name=inboundDate]'),lostInput=d.querySelector('[name=inboundDateLost]'),enabledInput=d.querySelector('[name=enabled]'),inactiveInput=d.querySelector('[name=inactiveReason]');
  if(protectedMaster){enabledInput.disabled=true;enabledInput.title=t('Trạng thái do quy trình kiểm tra quản lý','使用狀態由例行檢查流程管理');}
  let disabledIntent=false;const requiresInactiveReason=()=>!enabledInput.checked&&(!before||before.enabled!==false||disabledIntent||inactiveInput.value!==before.inactiveReason);
  const syncBasic=()=>{dateInput.disabled=!editable;if(lostInput.checked)dateInput.value='';inactiveInput.disabled=protectedMaster||!editable||enabledInput.checked;inactiveInput.required=editable&&!protectedMaster&&requiresInactiveReason();inactiveInput.closest('label').hidden=enabledInput.checked;};
  dateInput.addEventListener('input',guardWorking(dateInput,()=>{if(dateInput.value)lostInput.checked=false;}));
  lostInput.addEventListener('change',guardWorking(lostInput,syncBasic));enabledInput.addEventListener('change',guardWorking(enabledInput,()=>{if(!enabledInput.checked)disabledIntent=true;syncBasic();}));inactiveInput.addEventListener('input',guardWorking(inactiveInput,syncBasic));syncBasic();
  const showTab=b=>{d.querySelectorAll('[data-tab]').forEach(x=>{x.setAttribute('aria-selected',String(x===b));x.tabIndex=x===b?0:-1;});d.querySelectorAll('[data-panel]').forEach(x=>x.hidden=x.dataset.panel!==b.dataset.tab);};d.querySelectorAll('[data-tab]').forEach(b=>{b.onclick=guardWorking(b,()=>showTab(b));b.onkeydown=guardWorking(b,e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const buttons=[...d.querySelectorAll('[data-tab]')],i=buttons.indexOf(b),next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;showTab(buttons[next]);buttons[next].focus();});});d.querySelector('[data-editor-cancel]').onclick=d.querySelector('[data-editor-close]').onclick=guardWorking(d.querySelector('[data-editor-close]'),()=>d.close());d.addEventListener('close',guardWorking(d,()=>{prunePhotoFiles();if(editorClient===client&&editorActor===window.ProcessSync?.identity?.id&&(!editorDelivery||window.ProcessSync.isCurrentDelivery(editorDelivery)))editorClient.discardRejected(d.rejectedPaths||[]);}));
  const linked=()=>{if(!d.isConnected)return;const area=d.querySelector('[data-iqc-linked]');area.innerHTML=row.iqcIds.map(id=>{const p=iqc?.parts.find(p=>p.id===id),url=iqcPhoto(p);return`<article class="tooling-linked-card">${url?`<button type="button" class="button ghost tooling-image-button" data-iqc-photo="${h(id)}" aria-label="${h(t('Xem ảnh gốc','查看原圖'))}"><img class="tooling-photo" src="${h(url)}" alt="${h(p.code)}"></button>`:`<span class="tooling-photo-placeholder">${h(t('Chưa có ảnh','暫無照片'))}</span>`}<div><strong>${h(p?.code||id)}</strong><p>${h(p?displayName(p):t('Nguồn đã bị gỡ; cần đối chiếu lại','來源已移除／待重新對應'))}</p><small>${h(p?.sourceStatus==='disabled'?t('Đã ngưng sử dụng','已停用'):p?.sourceStatus==='removed'||!p?t('Nguồn đã bị gỡ; cần đối chiếu lại','來源已移除／待重新對應'):t('Dữ liệu đã duyệt','正式生效資料'))}</small>${p?button(`data-iqc-detail="${h(id)}"`,t('Xem nguồn IQC','查看 IQC 來源')):''}</div>${editable?button(`data-iqc-remove="${h(id)}"`,t('Bỏ liên kết','移除引用')):''}</article>`;}).join('')||`<p class="tooling-empty">${h(t('Chưa chọn sản phẩm IQC','尚未選取 IQC 產品'))}</p>`;area.querySelectorAll('[data-iqc-remove]').forEach(b=>b.onclick=guardWorking(b,()=>{row.iqcIds=row.iqcIds.filter(id=>id!==b.dataset.iqcRemove);linked();}));area.querySelectorAll('[data-iqc-detail]').forEach(b=>b.onclick=guardWorking(b,()=>showIqcDetail(b.dataset.iqcDetail)));area.querySelectorAll('[data-iqc-photo]').forEach(b=>b.onclick=guardWorking(b,()=>showPhoto(iqcPhoto(iqc.parts.find(p=>p.id===b.dataset.iqcPhoto)))));};linked();
  if(row.iqcIds.length)void (async()=>{try{const {response:r,body:result}=await boundedToolingRead('/api/tooling/iqc',{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);if(d.isConnected){iqc=result;linked();}}catch(e){if(d.isConnected){const p=document.createElement('p');p.className='tooling-error';p.textContent=t('Không tải được IQC; giữ nguyên liên kết. ','IQC 載入失敗；保留既有引用。 ')+e.message;d.querySelector('[data-iqc-linked]').append(p);}}})();
  d.querySelector('[data-iqc-picker]')?.addEventListener('click',guardWorking(d.querySelector('[data-iqc-picker]'),()=>picker(d.querySelector('[data-iqc-picker-host]'),row,linked)));
  const album=()=>{d.querySelector('[data-album]').innerHTML=row.photos.map(p=>`<figure><button type="button" class="button ghost tooling-image-button" data-original="${p.id}" aria-label="${h(t('Xem ảnh gốc','查看原圖'))}"><img decoding="async" loading="lazy" src="${h(photoUrl(p))}" alt="${h(row.code||t('Ảnh','照片'))}"></button>${editable?button(`data-photo-remove="${p.id}"`,t('Bỏ ảnh','移除照片')):''}</figure>`).join('')||`<p class="tooling-empty">${h(t('Chưa có ảnh','尚無照片'))}</p>`;d.querySelectorAll('[data-original]').forEach(b=>b.onclick=guardWorking(b,()=>showPhoto(photoUrl({id:b.dataset.original}))));d.querySelectorAll('[data-photo-remove]').forEach(b=>b.onclick=guardWorking(b,()=>{row.photos=row.photos.filter(p=>p.id!==b.dataset.photoRemove);prunePhotoFiles(row.photos);album();}));};album();
  d.querySelector('[data-upload]')?.addEventListener('change',guardWorking(d.querySelector('[data-upload]'),e=>{try{if(!editable||busy||dialog!==d||!d.isConnected||!photoOwnerCurrent(fileOwner)||!editing())throw Error('PHOTO_OWNER_CHANGED');for(const file of e.target.files){if(!['image/png','image/jpeg','image/gif','image/webp'].includes(file.type)||file.size<=0||file.size>25000000)throw Error('TOOLING_PHOTO_INVALID');let entry=photoFileObjects.get(file);if(!entry){entry={id:'local-photo:'+crypto.randomUUID(),file,owner:fileOwner,url:URL.createObjectURL(file),hash:null,dispatched:false,confirmed:null};photoFileObjects.set(file,entry);}else if(!photoFiles.has(entry.id))entry.url=URL.createObjectURL(file);photoFiles.set(entry.id,entry);if(!row.photos.some(p=>p.id===entry.id||entry.confirmed&&p.id===entry.confirmed))row.photos.push({id:entry.id});}album();}catch(err){d.querySelector('[data-editor-error]').textContent=toolingErrorText(err.message);}}));
  const approvedTransfer=tr=>active()?.snapshot.transfers.some(x=>x.id===tr.id);
  const historyCard=tr=>{const meta=control.transferApprovals?.[tr.id];return`<details class="tooling-transfer"><summary><strong>${h(tr.correctionOf?t('Bản ghi sửa','更正紀錄'):t('Chuyển vị trí','移轉紀錄'))}</strong><span class="tooling-status">${h(t('Đã duyệt','已核准'))}</span><small>${h(locationName(s,tr.from))} → ${h(locationName(s,tr.to))}</small><small>${h(t('Người chuyển: ','移轉操作者：')+(tr.createdBy||'—'))} · ${h(window.VersionDraftUI.date(tr.createdAt))} · ${tr.quantity===undefined?h(t('Số lượng lúc chuyển chưa được ghi','當時數量未記錄')):h(tr.quantity)+' '+h(tr.unit||'')}</small>${meta?`<small>${h(t('Đã duyệt: ','核准：')+meta.approvedBy+' · '+window.VersionDraftUI.date(meta.approvedAt)+' · V'+meta.versionNumber)}</small>`:''}</summary><div class="tooling-history-detail"><p>${h(t('Lý do: ','原因：')+tr.reason)}</p><p>${h(t('Người tạo: ','建立者：')+(tr.createdBy||'—'))} · ${h(window.VersionDraftUI.date(tr.createdAt))}</p>${meta?`<p>${h(t('Duyệt: ','核准：')+'V'+meta.versionNumber+' · '+meta.approvedBy+' · '+window.VersionDraftUI.date(meta.approvedAt))}</p>${button(`data-transfer-case="${h(meta.caseId)}"`,t('Xem nội dung / lịch sử duyệt','查看內容／核准歷史'))}`:''}${tr.correctionOf?`<p>${h(t('Sửa cho bản ghi: ','更正紀錄：')+window.VersionDraftUI.date(transfers.find(x=>x.id===tr.correctionOf)?.createdAt))}</p>`:''}</div></details>`;};
  const paintTransfers=()=>{const area=d.querySelector('[data-transfers]'),drafts=transfers.filter(tr=>!approvedTransfer(tr)),history=transfers.filter(approvedTransfer);area.innerHTML=drafts.map(tr=>`<article class="tooling-transfer tooling-transfer-draft" data-transfer="${h(tr.id)}"><div class="tooling-section-heading"><h3>${h(tr.correctionOf?t('Bản ghi sửa','更正紀錄'):t('Chuyển vị trí mới','新增移轉'))}</h3><span class="tooling-status">${h(editable?t('Có thể chỉnh sửa','可修改草稿'):version()?.status==='pending'?t('Đang chờ duyệt','待審鎖定'):t('Chỉ xem','唯讀'))}</span></div><small>${h(tr.createdBy||t('Chưa áp dụng','尚未套用'))} · ${h(window.VersionDraftUI.date(tr.createdAt))}</small><fieldset ${editable?'':'disabled'}><div class="tooling-transfer-route"><div><h4>${h(t('Từ','來源'))}</h4><div data-from></div></div><span aria-hidden="true">→</span><div><h4>${h(t('Đến','目的'))}</h4><div data-to></div></div>${input(t('Lý do','原因'),'transferReason',tr.reason)}</fieldset></article>`).join('')||`<p class="tooling-empty">${h(t('Không có bản ghi đang soạn','目前沒有移轉草稿'))}</p>`;for(const tr of drafts){const box=area.querySelector(`[data-transfer="${CSS.escape(tr.id)}"]`);locationFields(box.querySelector('[data-from]'),tr.from,!tr.correctionOf);locationFields(box.querySelector('[data-to]'),tr.to);box.querySelector('[name=transferReason]').oninput=guardWorking(box.querySelector('[name=transferReason]'),e=>tr.reason=e.target.value);}
   d.querySelector('[data-transfer-history-count]').textContent=' · '+history.length;d.querySelector('[data-transfer-history]').innerHTML=history.slice().reverse().map(historyCard).join('')||`<p class="tooling-empty">${h(t('Chưa có lịch sử đã duyệt','尚無已核准移轉歷史'))}</p>`;d.querySelectorAll('[data-transfer-case]').forEach(b=>b.onclick=guardWorking(b,()=>showReview(b.dataset.transferCase)));const targets=d.querySelector('[data-correction-target]');if(targets){const prior=targets.value;targets.innerHTML=history.map(tr=>option(tr.id,window.VersionDraftUI.date(tr.createdAt)+' · '+locationName(s,tr.from)+' → '+locationName(s,tr.to)+' · '+(tr.reason||t('Chưa ghi lý do','未填原因')),prior)).join('');}};paintTransfers();
  d.querySelector('[data-transfer-mode]')?.addEventListener('change',guardWorking(d.querySelector('[data-transfer-mode]'),e=>{d.querySelector('[data-correction-label]').hidden=e.target.value!=='correction';}));
  d.querySelector('[data-transfer-add]')?.addEventListener('click',guardWorking(d.querySelector('[data-transfer-add]'),()=>{const mode=d.querySelector('[data-transfer-mode]').value,correctionOf=mode==='correction'?d.querySelector('[data-correction-target]').value:'';if(mode==='correction'&&!correctionOf){d.querySelector('[data-editor-error]').textContent=t('Chưa có bản ghi đã duyệt để sửa.','尚無已核准紀錄可更正。');return;}const target=correctionOf?transfers.find(tr=>tr.id===correctionOf):null,current=currentLocation({...s,tools:[row],transfers},row.id);transfers.push({id:crypto.randomUUID(),toolId:row.id,from:clone(target?.from||current),to:clone(target?.to||current),reason:target?.reason||'',...(correctionOf?{correctionOf}:{})});paintTransfers();areaFocus();}));
  const areaFocus=()=>d.querySelector('[data-transfers] article:last-child [data-to] select')?.focus({preventScroll:true});
  d.querySelector('form').onsubmit=guardWorking(d.querySelector('form'),async e=>{e.preventDefault();if(!editable)return;const submit=d.querySelector('button[type=submit]');if(submit.disabled||!collectPieces())return;if(before?.inboundDate&&!intakeDateValue(before.inboundDate)&&!dateInput.value&&!lostInput.checked){d.querySelector('[data-editor-error]').textContent=t('Hãy xác nhận ngày nhập cũ hoặc đánh dấu đã mất.','請確認原入庫日期或勾選日期遺失。');dateInput.focus();return;}if(!protectedMaster&&requiresInactiveReason()&&!inactiveInput.value.trim()){d.querySelector('[data-editor-error]').textContent=t('Hãy nhập lý do ngưng sử dụng.','請填寫停用原因。');inactiveInput.focus();return;}submit.disabled=true;for(const el of d.querySelectorAll('[name]:not([name=transferReason])'))row[el.name]=el.type==='checkbox'?el.checked:el.name==='quantity'?el.value===''?null:Number(el.value):el.value;
   const frequency=d.querySelector('[data-frequency]').value;if(frequency!==originalFrequency){row.frequencyMonths=frequency?frequencyMonths[frequency]:null;if(frequency)row.inspectionFrequency=frequency;else delete row.inspectionFrequency;}
   const patches=[],guards=[];if(before){for(const k of new Set([...Object.keys(row),...Object.keys(before)]))if(!['id','code','source','iqcSource'].includes(k)&&!same(row[k],before[k])){const path=['tools',{id:row.id},k];patches.push({op:'set',path,value:row[k]??null});guards.push({path,value:before[k]});}}else patches.push({op:'insert',path:['tools'],value:row});
   for(const tr of transfers){const old=s.transfers.find(x=>x.id===tr.id);if(!old)patches.push({op:'insert',path:['transfers'],value:tr});else for(const k of ['from','to','reason','correctionOf'])if(!same(tr[k],old[k])){const path=['transfers',{id:tr.id},k];patches.push({op:'set',path,value:tr[k]});guards.push({path,value:old[k]});}}
   try{if(patches.length)await command('apply',{patches,guards});d.close();paint();}catch(err){d.rejectedPaths=patches.map(p=>p.path);d.querySelector('[data-editor-error]').textContent=toolingErrorText(err.message);}finally{submit.disabled=false;}
  });d.querySelector(editable?'input':'[data-editor-close]')?.focus({preventScroll:true});
 }
 async function picker(area,row,onchange){if(area.classList.contains('tooling-iqc-picker')||area.dataset.pickerLoading==='true'){area.querySelector('[data-iqc-search]')?.focus();return;}area.dataset.pickerLoading='true';area.innerHTML=`<p>${h(t('Đang tải IQC…','正在載入 IQC…'))}</p>`;try{const {response:r,body:result}=await boundedToolingRead('/api/tooling/iqc',{cache:'no-store'});if(!r.ok)throw Error(result.error);if(!area.isConnected)return;iqc=result;onchange();}catch(e){area.innerHTML=`<p class="tooling-error">${h(e.message)} · ${h(t('Giữ nguyên liên kết hiện có','保留既有引用'))}</p>${button('data-iqc-retry',t('Thử lại','重試'))}`;area.querySelector('button').onclick=guardWorking(area.querySelector('button'),()=>picker(area,row,onchange));return;}finally{delete area.dataset.pickerLoading;}
  area.classList.add('tooling-iqc-picker');const selection=new Set(row.iqcIds),filter={search:'',categories:new Set(),suppliers:new Set(),disabled:false},state={page:0};area.innerHTML=`<div class="tooling-filters"><label>${h(t('Tìm sản phẩm','搜尋產品'))}<input data-iqc-search></label><label>${h(t('Loại (chọn nhiều)','類別（複選）'))}<select multiple size="4" data-iqc-category>${options(iqc.categories,'',false)}</select></label><label>${h(t('Nhà cung cấp (chọn nhiều)','供應商（複選）'))}<select multiple size="4" data-iqc-supplier>${options(iqc.suppliers,'',false)}</select></label><label class="tooling-check"><input type="checkbox" data-iqc-disabled>${h(t('Bao gồm đã ngưng (chỉ xem)','包含已停用（僅查看）'))}</label></div><div data-iqc-results></div><div class="tooling-bar">${button('data-iqc-add',t('Thêm các mục đã chọn','加入所選項目'))}${button('data-iqc-cancel',t('Hủy','取消'))}</div>`;
  function paint(){const query=normalize(filter.search),rows=iqc.parts.filter(p=>p.sourceStatus!=='removed'&&(filter.disabled||p.sourceStatus!=='disabled')&&normalize(p.code+' '+p.nameVi+' '+(p.nameZh||'')+' '+p.specificationVi+' '+(p.specificationZh||'')).includes(query)&&(!filter.categories.size||filter.categories.has(p.categoryId))&&(!filter.suppliers.size||(p.supplierIds||[]).some(id=>filter.suppliers.has(id))));state.page=Math.min(state.page,Math.max(0,Math.ceil(rows.length/8)-1));const target=area.querySelector('[data-iqc-results]');target.innerHTML=`<p>${rows.length} · ${h(t('Đã chọn','已選取'))} ${selection.size}</p><div class="tooling-iqc-list">${rows.slice(state.page*8,state.page*8+8).map(p=>{const photo=p.photos?.[0],url=photo?(photo.src&&/^(?:\/|assets\/|data:image\/)/.test(photo.src)?photo.src.startsWith('assets/')?'/process/'+photo.src:photo.src:'/api/iqc/photo?id='+photo.id):'';return`<label class="tooling-iqc-row"><input type="checkbox" value="${h(p.id)}" ${selection.has(p.id)?'checked':''} ${p.sourceStatus==='disabled'?'disabled':''}>${url?`<img decoding="async" class="tooling-photo" loading="lazy" src="${h(url)}" alt="${h(p.code)}">`:''}<span><strong>${h(p.code)}</strong>${p.sourceStatus==='disabled'?` · ${h(t('Đã ngưng sử dụng','已停用'))}`:''}<br>${h(p.nameVi)}<small>${h(iqc.categories.find(c=>c.id===p.categoryId)?.nameVi||'')} · ${h((p.supplierIds||[]).map(id=>iqc.suppliers.find(s=>s.id===id)?.nameVi||id).join(', '))}</small></span></label>`;}).join('')}</div><div class="tooling-pager">${button('data-iqc-prev',t('Trang trước','上一頁'),!state.page)}<span>${state.page+1} / ${Math.max(1,Math.ceil(rows.length/8))}</span>${button('data-iqc-next',t('Trang sau','下一頁'),(state.page+1)*8>=rows.length)}</div>`;target.querySelectorAll('input').forEach(el=>el.onchange=guardWorking(el,()=>{if(el.checked)selection.add(el.value);else selection.delete(el.value);}));target.querySelector('[data-iqc-prev]').onclick=guardWorking(target.querySelector('[data-iqc-prev]'),()=>{state.page--;paint();});target.querySelector('[data-iqc-next]').onclick=guardWorking(target.querySelector('[data-iqc-next]'),()=>{state.page++;paint();});}
  area.querySelector('[data-iqc-disabled]').onchange=guardWorking(area.querySelector('[data-iqc-disabled]'),e=>{filter.disabled=e.target.checked;state.page=0;paint();});area.querySelector('[data-iqc-search]').oninput=guardWorking(area.querySelector('[data-iqc-search]'),e=>{filter.search=e.target.value;state.page=0;paint();});for(const [name,key]of [['category','categories'],['supplier','suppliers']])area.querySelector('[data-iqc-'+name+']').onchange=guardWorking(area.querySelector('[data-iqc-'+name+']'),e=>{filter[key]=new Set([...e.target.selectedOptions].map(o=>o.value));state.page=0;paint();});area.querySelector('[data-iqc-add]').onclick=guardWorking(area.querySelector('[data-iqc-add]'),()=>{row.iqcIds=[...selection];onchange();area.replaceChildren();area.classList.remove('tooling-iqc-picker');});area.querySelector('[data-iqc-cancel]').onclick=guardWorking(area.querySelector('[data-iqc-cancel]'),()=>{area.replaceChildren();area.classList.remove('tooling-iqc-picker');});paint();
 }
 async function showIqcDetail(id){const d=makeDialog(t('Nguồn IQC đã duyệt','正式 IQC 來源'),`<p data-status>${h(t('Đang tải…','載入中…'))}</p><div data-iqc-detail-body></div>${button('data-close',t('Trở lại dụng cụ','返回器具'))}`);d.querySelector('[data-close]').onclick=guardWorking(d.querySelector('[data-close]'),()=>d.close());try{const {response,body:result}=await boundedToolingRead('/api/tooling/iqc?partId='+encodeURIComponent(id),{cache:'no-store'});if(!response.ok)throw Error(result.error);if(!d.isConnected)return;d.querySelector('[data-status]').textContent=(result.sourceStatus==='removed'?t('Nguồn đã bị gỡ; nội dung lưu trữ','來源已移除；保留固定歷史'):result.sourceStatus==='disabled'?t('Đã ngưng sử dụng','已停用'):t('Dữ liệu đã duyệt','正式生效資料'))+' · '+result.versionId;window.IQCMasterUI.renderApprovedDetail(d.querySelector('[data-iqc-detail-body]'),result.snapshot,id,showPhoto);}catch(e){if(d.isConnected)d.querySelector('[data-status]').textContent=e.message;}}
 function reviewHTML(){return`<section class="tooling-page" data-i18n-skip="true"><h3>${h(title())}</h3><div data-tooling-review><p>${h(t('Đang tải hồ sơ…','正在載入案件…'))}</p></div></section>`;}
 async function showReview(id){if(!id)return;try{await window.openSharedDraftHistory({client:transport(),caseId:id,editable:()=>false,onApplied:async()=>{}});}catch(e){error=e.message;paint();}}
 function paintReview(){const area=reviewHost?.querySelector('#review-tooling [data-tooling-review]')||reviewHost?.querySelector('[data-tooling-review]');if(!area)return;const cases=flow()?.cases||[],pending=cases.filter(c=>c.status==='pending'),history=cases.filter(c=>c.status!=='pending').slice().reverse(),preserve=window.VersionDraftUI.preserveView(area);
  const card=c=>`<details class="vd-review-case" data-case-id="${h(c.id)}" ${c.status==='pending'?'open':''}><summary><strong>${h(title())} · V${h(caseVersionNumbers.get(c.id)||'—')} · ${h(c.status==='approved'?t('Đã duyệt','已核准'):window.VersionDraftUI.t(c.status))}</strong><small>${h(c.actor.name)} · ${h(window.VersionDraftUI.date(c.at))}</small></summary><p>${h(t('Lý do gửi: ','送審原因：')+c.reason)}</p>${c.result?`<p>${h(t('Đã xử lý: ','確認結果：')+(c.result.actor?.name||'')+' · '+window.VersionDraftUI.date(c.result.at))}</p>`:''}${c.result?.reason?`<p>${h(t('Ý kiến xác nhận: ','確認意見：')+c.result.reason)}</p>`:''}${button(`data-tooling-compare="${h(c.id)}"`,t('Xem nội dung / trước và sau','查看內容／前後差異'))}${c.contentIssues?.issues.length?`<p class="tooling-notice">${c.contentIssues.issues.length} ${h(t('mục cần bổ sung; không chặn duyệt','項待補；不阻擋核准'))}</p>`:''}${c.status==='pending'?`<div class="vd-actions">${button(`data-tooling-action="approve" data-case="${h(c.id)}"`,t('Duyệt','核准'),!client?.permission('approve'),'signal')}${button(`data-tooling-action="return" data-case="${h(c.id)}"`,t('Trả lại','發回'),!client?.permission('return'))}${button(`data-tooling-action="withdraw" data-case="${h(c.id)}"`,t('Rút hồ sơ','撤回'),!client?.permission('withdraw'))}</div>`:''}</details>`;
  area.innerHTML=pending.map(card).join('')||`<p>${h(t('Không có hồ sơ chờ duyệt','目前沒有待審案件'))}</p>`;area.insertAdjacentHTML('beforeend',`<details class="quality-review-history"><summary>${h(t('Lịch sử duyệt và nội dung','確認歷史與內容'))} · ${history.length}</summary>${history.map(card).join('')||`<p>${h(t('Chưa có lịch sử duyệt','尚無確認歷史'))}</p>`}</details>`);area.querySelectorAll('[data-tooling-compare]').forEach(b=>b.onclick=()=>showReview(b.dataset.toolingCompare));area.querySelectorAll('[data-tooling-action]').forEach(b=>b.onclick=()=>reviewAction(b.dataset.toolingAction,b.dataset.case));if(error||client?.hasUnknown()){
   const p=document.createElement('p');p.className=error?'tooling-error':'tooling-notice';
   p.textContent=toolingErrorText(error||'UNKNOWN_OPERATION_CHECK_REQUIRED');area.append(p);
  }preserve();}
 async function reviewAction(action,id){await run(async()=>{const c=flow().cases.find(c=>c.id===id);const confirmed=await window.VersionDraftUI.confirmReview({action:action==='return'?'reject':action,scope:scope(),selfReview:action!=='withdraw'&&c.actor.id===actor});if(confirmed)return command(action,{caseId:id,...confirmed});});}
 // Pre-v1 Begin markers lack server operation IDs. Departure may retain the
 // exact marker, but it never converts a GET into a receipt or enables a retry.
 const legacyBeginPins=new WeakMap();
 const legacyBeginDeparture={
  hasUnknown:()=>!!beginRecovery,departureIdle:()=>!busy,hasSyncFailures:()=>false,
  departureUnknown(){try{const key='tooling-begin-recovery:'+actor,raw=sessionStorage.getItem(key);if(!beginRecovery||raw===null)return null;const pin=Object.freeze({kind:'tooling-legacy-begin'});legacyBeginPins.set(pin,{key,raw,actor,epoch:viewEpoch,client});return pin;}catch{return null;}},
  coverDeparture(pin,check){const value=legacyBeginPins.get(pin);const current=()=>{try{return !!value&&value.actor===actor&&actor===window.ProcessSync?.identity?.id&&value.client===client&&sessionStorage.getItem(value.key)===value.raw&&check()===true;}catch{return false;}};if(!current()||value.epoch!==viewEpoch)throw Error('DEPARTURE_CONTEXT_CHANGED');let live=true;return {current:()=>live&&current(),release(){live=false;}};},
  otherDeparturePending:()=>client?.otherDeparturePending([client])||false,
 };
 let moduleDeparture;
 window.ToolingUI={navigation:{get departure(){return moduleDeparture ||= Object.assign(window.VersionDraftUI.createDeparture({
  root:()=>host,flow,context:()=>[viewEpoch,actor,selected,flow()?.generation,client?.permission('save'),client?.permission('edit')],
  current:()=>actor===window.ProcessSync?.identity?.id,busy:()=>busy&&!readOnlyBusy||client?.permission('edit')!==false&&!!dialog?.querySelector('button[type=submit]:disabled'),
  unknown:()=>client?.hasUnknown()||!!beginRecovery,failed:()=>client?.hasSyncFailures(),
  unknownTransports:()=>beginRecovery?[client,legacyBeginDeparture]:[client],unknownReady:()=>true,discardUnknown(){this.discard();},
  local:()=>!!localSnapshot||!!dialog?.querySelector('button[type=submit]')||!!host?.querySelector('.tooling-inline-editor'),
  canSave:()=>draftActionAllowed('save'),canDiscard:()=>editing(),
  save:()=>run(()=>saveOrSubmit('save')),
  dialogs:()=>dialog?[dialog]:[],
  closeClean(){if(dialog&&!dialog.querySelector('button[type=submit]')){const old=dialog;dialog=null;old.close();old.remove();}},
  discard(){clearPhotoFiles();localBase=null;localSnapshot=null;localGeneration=null;const old=dialog;dialog=null;if(old){old.close();old.remove();}discardCatalogInputs();},
 }),{autoAbandon:true,allowUnload:()=>!busy});},requiresSave:()=>false,saveForDeparture:()=>run(()=>saveOrSubmit('save')),canLeave:()=>!(busy&&!readOnlyBusy)&&!dialog&&!host?.querySelector('.tooling-inline-editor'),error:()=>error?Error(error):null,reset(){historyDisplayEpoch++;approvedHistoryView?.retire();approvedHistoryView=null;discardCatalogInputs();clearPhotoFiles();localBase=null;localSnapshot=null;localGeneration=null;viewEpoch++;checksRun?.controller.abort();checksRun=null;checksStatus='unchecked';checksPaintPending=false;busy=false;readOnlyBusy=false;host=null;reviewHost=null;control=null;checks=null;selected='';iqc=null;caseVersionNumbers.clear();error='';}},html,mount(root){historyDisplayEpoch++;approvedHistoryView?.retire();approvedHistoryView=null;host=root;return run(async()=>{},true);},reviewHTML,bindReview(root){reviewHost=root;return run(async()=>{},true);},pendingCount:()=>flow()?.pendingId?1:0};
 window.addEventListener('process-language-change',()=>{if(!dialog){paint();paintReview();}});
 document.addEventListener('focusout',()=>{void Promise.resolve().then(flushChecks);});

})();
