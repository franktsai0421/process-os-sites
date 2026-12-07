(function(host){
 'use strict';
 const copy=value=>JSON.parse(JSON.stringify(value)),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const t=(zh,vi)=>document.documentElement.lang==='vi'?vi:zh,instances=new Map();let activePage;
 function node(tag,text,parent){const result=document.createElement(tag);if(text!==undefined)result.textContent=text;if(parent)parent.append(result);return result;}
 function editor(page){
  const actor=host.ProcessSync?.identity,epoch=host.ProcessSync?.identityGeneration?.(),delivery=host.ProcessSync?.captureDelivery?.();
  if(!actor?.id)throw Error('LOGIN_REQUIRED');
  const owner=()=>actor===host.ProcessSync?.identity&&epoch===host.ProcessSync?.identityGeneration?.()&&(!delivery||host.ProcessSync?.isCurrentDelivery?.(delivery)!==false);
  const client=host.createSharedDraftClient({endpoint:'/api/master/pages?scope='+page+'&caseMetadata=1',actorId:actor.id,durableBegin:true,allowUnknownDeparture:true,guardAccessResults:true,legacyArchive:true,headers:()=>host.ProcessSync?.platformHeaders?.()||{'Content-Type':'application/json'}});
  let container,control,permissions={},base,mine,generation,busy=false,error='',progress='',part='AB',filter='',readSequence=0,choiceDialog,choiceCancel,pendingImportFile,importApplied=false,lineFilter='',categoryFilter='',viewEpoch=0,actionEpoch=0;
  let approvedFallback,readOnlyReason;
  let selectedLine='A',lineRevision,usageLookup,usageDetail,focusStage;
  if(page==='LINES'){try{const last=host.sessionStorage?.getItem('processLinesSelected');if(['A','B','C'].includes(last))selectedLine=last;}catch{}part=selectedLine==='C'?'C':'AB';}
  function resetUsage(){
   usageLookup?.abort.abort();usageLookup=undefined;usageDetail=undefined;
  }

  const history=host.ProcessMasterPageHistory?.create({page,client,owner,control:()=>control,busy:()=>busy,dirty:()=>dirty(),dialog:()=>choiceDialog,permissions:value=>{permissions={...permissions,...value};},render:()=>render()});
  const displayCurrent=()=>history?.mutable()!==false;
  const flow=()=>control?.workflow,dirty=()=>mine!==undefined&&(!same(mine,base)||!!pendingImportFile);
  const current=()=>flow()?.working||control?.versions.find(version=>version.id===control.activeVersionId)?.snapshot||
    (page==='LINES'&&control?.rebuildFirstUse===true?{AB:{lines:[]},C:{lines:[]}}:undefined);
  const assertOwner=()=>{if(actionEpoch!==viewEpoch||!owner()||!container?.isConnected||container.dataset.activeTab!==(page==='LINES'?'line-admin':page))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');};
  function adopt(result,reset=false){assertOwner();history?.assertMutable();if(!result.control||result.control.page!==page)throw Error('MASTER_PAGE_OWNER_MISMATCH');history?.retire();if(page==='LINES'){resetUsage();lineRevision=result.revision;}control=result.control;permissions=result.permissions||permissions;
   if(reset||mine===undefined){base=copy(current());mine=copy(base);generation=flow()?.generation;pendingImportFile=undefined;importApplied=false;}}
  async function read(reset=false){
   history?.assertMutable();const ticket=history?.stamp(),sequence=++readSequence;
   let result;
   try{result=await client.read(undefined,{isCurrent:()=>history?history.current(ticket):owner()});}
   catch(failure){
    assertOwner();
    if(sequence===readSequence&&(!history||history.current(ticket))&&approvedFallback&&!flow()){
     control=undefined;permissions={};base=undefined;mine=undefined;readOnlyReason=undefined;
     if(failure.status===409&&failure.message==='MASTER_PAGE_CUTOVER_REQUIRED'){readOnlyReason='ineligible';return;}
    }
    throw failure;
   }
   assertOwner();if(history&&!history.current(ticket)||sequence!==readSequence)throw Error('MASTER_CATALOG_READ_SUPERSEDED');
   if(approvedFallback&&!result.control?.workflow&&result.permissions?.view===true&&result.permissions.edit!==true){
    permissions=result.permissions;readOnlyReason='viewer';return;
   }
   readOnlyReason=undefined;adopt(result,reset);return result;
  }
  function canEdit(){return (page!=='LINES'||control?.versions.some(v=>v.status==='draft'))&&displayCurrent()&&!!flow()&&!flow().pendingId&&permissions.edit===true&&!busy&&!client.hasUnknown();}
  function reportProgress(value){progress=value;const status=container?.querySelector('[data-page-progress]');if(status)status.textContent=progress;}
  function button(parent,label,action,enabled=true){const result=node('button',label,parent);result.type='button';result.className='button ghost';result.disabled=!enabled;result.onclick=()=>void act(action,label);return result;}
  function showStageReferences(details,alert=container?.querySelector('[data-stage-in-use]')){
   if(!alert||!owner())return;
   const labels={'product-route':t('產品路線','Tuyến sản phẩm'),'group-route':t('類別路線','Tuyến nhóm'),operation:t('製程作業','Thao tác quy trình'),'process-stage':t('製程資料工段（尚無範本）','Công đoạn trong dữ liệu quy trình (chưa có mẫu)'),'process-template':t('製程範本','Mẫu quy trình')};
   const rows=Array.isArray(details?.references)?details.references:[];
   const items=new Map();
   for(const row of rows){
    if(!row||!Object.hasOwn(labels,row.kind)||typeof row.stage!=='string'||typeof row.id!=='string'||row.module==='current')continue;
    const source=typeof row.source==='string'?row.source:'';
    const slot=source.startsWith('master:active:')?t('現行核准版','Bản đang áp dụng'):
     source.startsWith('master:working:')?t('共用草稿','Bản nháp chung'):source.startsWith('master:saved:')?t('已儲存草稿','Bản nháp đã lưu'):source.startsWith('master:pending:')?t('待審版本','Bản chờ duyệt'):'';
    const key=JSON.stringify([row.stage,row.kind,row.recordId||row.id,slot||source,row.module?.replace(/\.catalog$/,'')]);
    let item=items.get(key);
    if(!item){item=node('p',[slot,labels[row.kind]+' '+row.id,t('工段 ','Công đoạn ')+row.stage].filter(Boolean).join(' · '),alert);items.set(key,item);}
    if(typeof row.detailQuery!=='string'||item.querySelector('a'))continue;
    const scope=new URLSearchParams(row.detailQuery).get('scope');
    if(!['AB','C'].includes(scope)||row.resolveUrl!=='/process/?system=process&view=data&dataTab='+scope)continue;
    item.append(' ');const link=node('a',t('查看引用紀錄','Xem bản ghi tham chiếu'),item);
    link.href=row.resolveUrl+'#stage-reference='+encodeURIComponent(row.detailQuery);link.target='_blank';link.rel='noopener';
   }
   if(details?.hidden||details?.truncated)node('p',t('另有引用未列出。','Còn tham chiếu chưa hiển thị.'),alert);
  }
  async function act(action,label=t('載入資料','Tải dữ liệu')){
   if(busy)return;actionEpoch=viewEpoch;busy=true;error='';progress=label+'…';render();
   let impact;
   try{assertOwner();history?.assertMutable();await action();}
   catch(failure){
    if(owner()&&actionEpoch===viewEpoch){
     if(page==='LINES'&&failure.status===409&&failure.message==='STAGE_IN_USE'){error='STAGE_IN_USE';impact=failure.details;}
     else error=host.sharedDraftErrorMessage?.(failure)||failure.message;
    }
   }finally{
    busy=false;progress='';
    if(owner()){render();if(impact&&actionEpoch===viewEpoch)showStageReferences(impact);if(container&&!control&&actionEpoch!==viewEpoch)void act(()=>read(true));}
   }
  }
  function change(row,key,input){input.disabled=!canEdit();input.value=Array.isArray(row[key])?row[key].join(', '):row[key]??'';input.oninput=()=>{if(!canEdit()||!owner())return;row[key]=Array.isArray(row[key])?input.value.split(',').map(value=>value.trim()).filter(Boolean):input.value;showDirty();};}
  function field(parent,label,row,key,type='text'){const cell=node('td',undefined,parent),input=node('input',undefined,cell);input.type=type;input.setAttribute('aria-label',label);change(row,key,input);return input;}
  function showDirty(){const status=container?.querySelector('[data-page-dirty]');if(status)status.textContent=dirty()?t('本機尚未存取','Thay đổi chưa lưu'):t('沒有本機修改','Không có thay đổi cục bộ');const discard=container?.querySelector('[data-page-discard]');if(discard){discard.disabled=!canEdit()||!dirty();if(page==='LINES')discard.hidden=!dirty();}const submit=container?.querySelector('[data-page-submit]');if(submit)submit.disabled=!canSubmit();}
  function canSubmit(){
   if(busy||!flow()||flow().pendingId||permissions.submit!==true||client.hasUnknown())return false;
   return dirty()?page==='LINES'&&canEdit()&&permissions.save===true:!!flow().saved;
  }
  function table(parent,labels){const wrap=node('div',undefined,parent);wrap.className='table-wrap';wrap.style.overflowX='auto';const result=node('table',undefined,wrap),head=node('tr',undefined,node('thead',undefined,result));for(const label of labels)node('th',label,head);return node('tbody',undefined,result);}
  function confirmRemoval(message){
   if(permissions.delete!==true)throw Error('FORBIDDEN');
   if(page==='LINES'){
    if(!host.confirmMasterDeletion)throw Error(t('請重新載入以確認刪除。','Hãy tải lại để xác nhận xóa.'));
    return host.confirmMasterDeletion(message,document.documentElement.lang);
   }
   return (host.confirmMasterDeletion||host.confirm)(message);
  }
  function reorder(parent,rows,row,label){const index=rows.indexOf(row);for(const [offset,caption]of [[-1,t('向前移','Chuyển lên')],[1,t('向後移','Chuyển xuống')]])button(parent,caption+' · '+label,()=>{[rows[index],rows[index+offset]]=[rows[index+offset],rows[index]];},canEdit()&&index+offset>=0&&index+offset<rows.length);}
  function routePicker(parent,route,definitions,apply,label){const wrap=node('div',undefined,parent),list=node('ol',undefined,wrap);wrap.setAttribute('aria-label',label);
   for(let index=0;index<route.length;index++){const item=node('li',route[index]+' · '+(definitions.find(row=>row.code===route[index])?.name||''),list);for(const [delta,caption]of [[-1,'↑'],[1,'↓']])button(item,caption,()=>{const next=[...route];[next[index],next[index+delta]]=[next[index+delta],next[index]];apply(next);},canEdit()&&index+delta>=0&&index+delta<route.length);button(item,t('移除工段','Bỏ công đoạn'),()=>{const next=route.filter((_,i)=>i!==index);if(confirmRemoval(t('刪除路線中的工段？既有流程與歷史保留，核准後才更新適用路線。','Bỏ công đoạn khỏi tuyến? Giữ quy trình và lịch sử; chỉ có hiệu lực sau duyệt.')))apply(next);},canEdit()&&permissions.delete===true);}
   const select=node('select',undefined,wrap);select.setAttribute('aria-label',label+' · '+t('可選工段','Công đoạn có sẵn'));const available=definitions.filter(row=>row.active!==false&&!route.includes(row.code));for(const stage of available){const option=node('option',stage.code+' · '+stage.name,select);option.value=stage.code;}select.disabled=!canEdit();button(wrap,t('加入工段','Thêm công đoạn'),()=>{if(available.some(row=>row.code===select.value))apply([...route,select.value]);},canEdit()&&!!available.length);
  }
  function groupRoute(group,stages,preserve=false){const before=copy(mine),catalog={...copy(mine),lines:control.references.lines};if(!host.MasterAdminUI.assignableGroupRoute(catalog,host.MasterAdminUI.groupRoute(catalog,group.line,group.name),stages,preserve))throw Error(t('無法新增未核准或停用的工段。','Không thể thêm công đoạn chưa duyệt hoặc đã tắt.'));host.MasterAdminUI.setGroupRoute(catalog,group.line,group.name,stages,preserve);for(const row of catalog.categoryGroups)if(!row.id)row.id=crypto.randomUUID();const order=new Map(mine.categoryGroups.map((row,index)=>[row.id,index]));catalog.categoryGroups.sort((a,b)=>(order.get(a.id)??order.size)-(order.get(b.id)??order.size));const next={products:catalog.products,categoryGroups:catalog.categoryGroups};if(host.MasterPageTransfer.requirements(before,next,page).delete&&!confirmRemoval(t('刪除或移除群組預設路線的工段？產品例外及既有流程、歷史保留。','Bỏ công đoạn hoặc tuyến mặc định? Giữ tuyến ngoại lệ, quy trình và lịch sử.')))return;mine=next;}
  function transferToolbar(parent){
   const bar=node('div',undefined,parent);bar.className='actions';const file=node('input',undefined,bar);file.type='file';file.accept='.xlsx,.xls';file.setAttribute('aria-label',t('匯入 Excel','Nhập Excel'));file.disabled=!canEdit()||permissions.import!==true;
   if(page==='LINES'){
    file.hidden=true;
    const choose=node('button',t('選擇 Excel 檔案','Chọn tệp Excel'),bar);
    choose.type='button';choose.className='button ghost';choose.disabled=file.disabled;choose.onclick=()=>file.click();
   }
   file.onchange=()=>{if(!canEdit()||permissions.import!==true||!file.files?.[0])return;pendingImportFile=file.files[0];importApplied=false;void act(()=>importFile(pendingImportFile));};
   if(pendingImportFile){node('span',pendingImportFile.name,bar);if(!importApplied)button(bar,t('重新套用匯入檔','Áp dụng lại tệp nhập'),()=>importFile(pendingImportFile),canEdit()&&permissions.import===true);}
   button(bar,t('匯出本頁 Excel','Xuất Excel trang này'),exportFile,!busy&&permissions.export===true&&!!mine&&!client.hasUnknown());
  }
  async function transferAccess(kind,token){const result=await client.permissions({isCurrent:token,requireAcceptedAccess:true});assertOwner();if(!token())throw Error('IMPORT_CONTEXT_CHANGED');permissions=result.permissions||{};if(permissions.view!==true||permissions[kind]!==true)throw Error('FORBIDDEN');}
  async function importFile(file){
   const original=JSON.stringify(mine),initialGeneration=generation,target=container,partition=part,historyTicket=history?.stamp(),token=()=>displayCurrent()&&(!history||history.current(historyTicket))&&owner()&&container===target&&target?.isConnected&&target.dataset.activeTab===(page==='LINES'?'line-admin':page)&&generation===initialGeneration&&part===partition&&JSON.stringify(mine)===original;
   await transferAccess('import',token);if(!permissions.edit||!flow()||flow().pendingId||client.hasUnknown())throw Error('FORBIDDEN');
   const buffer=await file.arrayBuffer();if(!token())throw Error('IMPORT_CONTEXT_CHANGED');const fresh=await client.read(undefined,{isCurrent:token,requireAcceptedAccess:true});assertOwner();if(!token()||fresh.control?.workflow?.generation!==initialGeneration)throw Error('IMPORT_CONTEXT_CHANGED');permissions=fresh.permissions||{};if(!fresh.permissions?.edit||!fresh.permissions?.import||fresh.control.workflow.pendingId)throw Error('FORBIDDEN');
   const parsed=host.MasterPageTransfer.parse(buffer,page,partition),references=fresh.control.references.lines||[],next=host.MasterPageTransfer.stage(mine,parsed,page,references),needs=host.MasterPageTransfer.requirements(mine,next,page);if(needs.create&&fresh.permissions.create!==true||needs.delete&&fresh.permissions.delete!==true)throw Error('FORBIDDEN');
   if(!host.confirm(parsed.complete?t('以檔案取代本頁相同範圍的本機資料？其他頁草稿不變；線別參考不會匯入。按存取草稿才共用保存。','Thay dữ liệu cục bộ cùng phạm vi bằng tệp? Không đổi bản nháp trang khác hoặc chuyền tham khảo. Chỉ chia sẻ khi Lưu bản nháp.'):t('舊格式只新增或更新檔案內資料，其餘保留。先留本機，按存取草稿才共用保存。','Tệp cũ chỉ thêm/cập nhật dữ liệu có trong tệp. Giữ dữ liệu khác; chỉ chia sẻ khi Lưu bản nháp.')))return;
   await transferAccess('import',token);if(!permissions.edit||needs.create&&permissions.create!==true||needs.delete&&permissions.delete!==true)throw Error('FORBIDDEN');if(needs.delete&&!confirmRemoval(t('刪除檔案未保留的本頁項目或路線工段？核准後才套用，既有歷史保留。','Xóa mục hoặc công đoạn không giữ trong tệp? Chỉ áp dụng sau duyệt; giữ lịch sử.')))return;
   if(!token())throw Error('IMPORT_CONTEXT_CHANGED');mine=next;importApplied=true;
  }
  async function exportFile(){const original=JSON.stringify(mine),target=container,historyTicket=history?.stamp(),token=()=>displayCurrent()&&(!history||history.current(historyTicket))&&owner()&&container===target&&target?.isConnected&&target.dataset.activeTab===(page==='LINES'?'line-admin':page)&&JSON.stringify(mine)===original;await transferAccess('export',token);const snapshot=copy(mine),book=host.MasterPageTransfer.workbook(snapshot,page,control.references.lines||[]);if(!token())throw Error('IMPORT_CONTEXT_CHANGED');host.XLSX.writeFile(book,(page==='LINES'?'LINES':page+'_catalog')+'_'+new Date().toISOString().slice(0,10)+'.xlsx');}
  // A result belongs to the signed page revision, line and exact stage identity.
  // A missing row, hidden detail, rejected request or stale result never certifies absence.
  function lineStageKey(id,code){return JSON.stringify([id,code]);}
  function currentUsage(lookup){
   return lookup===usageLookup&&owner()&&displayCurrent()&&container?.isConnected&&container.dataset.activeTab==='line-admin'&&
    lookup.line===selectedLine&&lookup.revision===lineRevision&&lookup.view===viewEpoch&&(!history||history.current(lookup.ticket));
  }
  async function usageRead(lookup,stage){
   const params=new URLSearchParams({line:lookup.line,revision:String(lookup.revision)});
   if(stage){params.set('stageId',stage.id);params.set('code',stage.code);}
   const res=await fetch('/api/master/stage-usage?'+params,{credentials:'same-origin',cache:'no-store',headers:host.ProcessSync?.platformHeaders?.(),signal:lookup.abort.signal});
   if(!currentUsage(lookup))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
   if(!res.ok){
    lookup.rows=undefined;lookup.failed=true;usageDetail=undefined;
    if(res.status===401||res.status===403)permissions={};
    throw Error(t('引用狀態未確認，請重新載入後核對。','Chưa xác minh tham chiếu. Hãy tải lại rồi kiểm tra.'));
   }
   const result=await res.json();
   if(!currentUsage(lookup))throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
   if(result.revision!==lookup.revision||result.line!==lookup.line)throw Error(t('引用狀態未確認，請重新載入後核對。','Chưa xác minh tham chiếu. Hãy tải lại rồi kiểm tra.'));
   if(stage&&(result.stageId!==stage.id||result.code!==stage.code||typeof result.inUse!=='boolean'||
     !Number.isSafeInteger(result.details?.total)||result.details.total<0||!Array.isArray(result.details.references)||
     typeof result.details.hidden!=='boolean'||typeof result.details.truncated!=='boolean'||
     result.inUse!==(result.details.total>0)||result.details.references.length>result.details.total||
     !result.inUse&&(result.details.hidden||result.details.truncated)))throw Error(t('引用結果無法核對。','Không thể xác minh kết quả tham chiếu.'));
   return result;
  }
  function loadLineUsage(paint){
   if(usageLookup&&history&&!history.current(usageLookup.ticket))resetUsage();
   if(!usageLookup){
    usageLookup={line:selectedLine,revision:lineRevision,view:viewEpoch,ticket:history?.stamp(),abort:new AbortController()};
   }
   const lookup=usageLookup;
   lookup.paint=paint;paint(lookup);
   if(busy||lookup.started||permissions.view!==true||!Number.isSafeInteger(lineRevision)||lineRevision<0)return;
   lookup.started=true;
   void usageRead(lookup).then(data=>{
    if(!Array.isArray(data.stages))throw Error('INVALID_REFERENCE_SUMMARY');
    const rows=new Map();
    for(const stage of data.stages){
     const key=lineStageKey(stage?.stageId,stage?.code);
     if(typeof stage?.stageId!=='string'||typeof stage.code!=='string'||typeof stage.inUse!=='boolean'||rows.has(key))throw Error('INVALID_REFERENCE_SUMMARY');
     rows.set(key,stage.inUse);
    }
    if(currentUsage(lookup))lookup.rows=rows;
   }).catch(()=>{if(currentUsage(lookup))lookup.failed=true;}).finally(()=>{
    if(currentUsage(lookup))lookup.paint(lookup);else lookup.started=false;
   });
  }
  function setStageActive(stage,enabled,previous){
   if(enabled&&previous&&!Object.hasOwn(previous,'active'))delete stage.active;
   else stage.active=enabled;
  }
  function addLineStage(line,approved){
   const dialog=node('dialog');choiceDialog=dialog;dialog.className='master-edit-dialog lines-add-dialog';dialog.dataset.linesAdd='';
   const form=node('form',undefined,dialog),header=node('header',undefined,form);
   const title=node('h2',t('新增工段','Thêm công đoạn')+' · '+line.code,header);
   title.id='lines-add-heading';dialog.setAttribute('aria-labelledby',title.id);
   const body=node('div',undefined,form);body.className='master-dialog-body';
   function makeInput(label,key){
    const field=node('label',undefined,body);node('span',label,field);
    const input=node('input',undefined,field);input.required=true;input.dataset.linesAddField=key;
    return input;
   }
   const code=makeInput(t('工段代碼','Mã công đoạn'),'code'),name=makeInput(t('工段名稱','Tên công đoạn'),'name');
   const note=node('p','',body);note.className='master-dialog-error';note.setAttribute('role','status');
   const actions=node('footer',undefined,form);
   const cancel=node('button',t('取消','Hủy'),actions);cancel.type='button';cancel.className='button ghost';
   const add=node('button',t('新增','Thêm'),actions);add.type='submit';add.className='button signal';add.dataset.linesAction='confirm-add';
   const norm=value=>String(value??'').trim().toUpperCase();
   const match=()=>{
    const value=norm(code.value),rows=[];
    for(const part of ['AB','C'])for(const candidate of mine[part].lines){
     for(const stage of candidate.stages)if(value&&norm(stage.code)===value)rows.push({line:candidate,stage});
    }
    const removed=approved.filter(stage=>norm(stage.code)===value&&!rows.some(row=>row.stage.id===stage.id));
    const restore=!removed.length&&rows.length===1&&rows[0].line===line&&rows[0].stage.active===false?rows[0].stage:null;
    add.disabled=!value||!!removed.length||rows.length>0&&!restore;
    add.textContent=restore?t('恢復原工段','Khôi phục công đoạn cũ'):t('新增','Thêm');
    note.textContent=removed.length?t('請先取消原工段的刪除。','Hãy hủy yêu cầu xóa công đoạn cũ trước.'):restore?t('恢復原工段會保留識別與既有引用。','Khôi phục sẽ giữ nguyên định danh và các tham chiếu.'):
      rows.length?t('此代碼已在使用，請核對所選線別。','Mã đã được dùng. Hãy kiểm tra chuyền đã chọn.'):'';
    if(restore&&!name.value.trim())name.value=restore.name;
    return restore;
   };
   return new Promise((resolve,reject)=>{
    const done=()=>{choiceDialog=null;choiceCancel=null;dialog.remove();host.removeEventListener('pagehide',done);resolve();};
    choiceCancel=done;cancel.onclick=done;dialog.oncancel=event=>{event.preventDefault();done();};host.addEventListener('pagehide',done);
    code.oninput=match;match();
    form.onsubmit=event=>{event.preventDefault();
     try{assertOwner();history?.assertMutable();const old=match(),value=code.value.trim(),label=name.value.trim();
      if(add.disabled||!label||!old&&!/^[A-Za-z0-9_-]+$/.test(value)){note.textContent=t('請輸入名稱；新代碼可用英文、數字、連字號與底線。','Nhập tên và dùng chữ Latin, số, dấu gạch ngang hoặc gạch dưới cho mã mới.');return;}
      if(!permissions.edit||!flow()||flow().pendingId||(!old&&!permissions.create))throw Error('FORBIDDEN');
      const stage=old||{id:crypto.randomUUID(),code:value,machine:'',assetNumber:'',operators:1};
      if(old)setStageActive(stage,true,base[part].lines.find(row=>row.id===line.id)?.stages.find(s=>s.id===stage.id));else line.stages.push(stage);
      stage.name=label;focusStage=stage.id;done();
     }catch(e){choiceDialog=null;choiceCancel=null;dialog.remove();host.removeEventListener('pagehide',done);reject(e);}
    };
    document.body.append(dialog);dialog.showModal();code.focus();
   });
  }
  function lines(parent){
   const label=node('label',t('線別 ','Chuyền sản xuất '),parent),select=node('select',undefined,label);
   label.className='lines-selector';select.dataset.linesSelect='';select.disabled=busy;for(const value of ['A','B','C'])node('option',t(value+' 線','Chuyền '+value),select).value=value;
   select.value=selectedLine;
   select.onchange=()=>{if(busy||!owner()||!['A','B','C'].includes(select.value))return;resetUsage();selectedLine=select.value;try{host.sessionStorage?.setItem('processLinesSelected',selectedLine);}catch{}part=selectedLine==='C'?'C':'AB';render();container.querySelector('[data-lines-select]')?.focus();};
   const line=mine[part].lines.find(row=>row.code===selectedLine);
   if(!line){
    node('p',t('目前版本沒有此線別。','Phiên bản hiện tại không có chuyền này.'),parent);
    if(control.rebuildFirstUse===true&&flow()){
     const partAtOpen=part,code=selectedLine,caption=node('label',t('線別名稱','Tên chuyền'),parent);
     const name=node('input',undefined,caption);name.maxLength=120;name.disabled=!canEdit();name.placeholder=t('輸入原站顯示的名稱','Nhập tên hiển thị trên trang gốc');
     button(parent,t('新增此線別','Thêm chuyền này'),()=>{
      const value=name.value.trim();
      if(!value)throw Error(t('請輸入線別名稱。','Vui lòng nhập tên chuyền.'));
      if(!owner()||permissions.edit!==true||permissions.create!==true||part!==partAtOpen||selectedLine!==code||mine[partAtOpen].lines.some(row=>row.code===code))throw Error('FORBIDDEN');
      mine[partAtOpen].lines.push({id:crypto.randomUUID(),code,name:value,stages:[]});
     },canEdit()&&permissions.create===true).dataset.linesAction='first-line';
    }
    return;
   }
   const active=control.versions.find(v=>v.id===control.activeVersionId)?.snapshot;
   const approved=active?.[part]?.lines.find(row=>row.id===line.id)?.stages||[];
   const prior=base?.[part]?.lines.find(row=>row.id===line.id)?.stages||[];
   const lineHead=node('div',undefined,parent);lineHead.className='lines-group-head';
   node('h3',t(line.code+' 線','Chuyền '+line.code),lineHead);
   const originalStages=['AB','C'].flatMap(key=>(active?.[key]?.lines||[]).flatMap(row=>row.stages));
   const add=button(lineHead,t('新增工段','Thêm công đoạn'),()=>addLineStage(line,originalStages),canEdit()&&permissions.create===true);add.dataset.linesAction='add';
   const detail=usageDetail;
   if(detail?.line===selectedLine&&detail.revision===lineRevision){
    const box=node('section',undefined,parent);box.dataset.linesReferences='';box.setAttribute('role','status');
    if(detail.inUse)box.dataset.stageInUse='';
    node('h4',detail.code+' · '+(detail.inUse?t('工段仍有引用，無法刪除。','Công đoạn còn được sử dụng nên không thể xóa.'):t('無引用','Không có tham chiếu')),box);
    showStageReferences(detail.details,box);
    button(box,t('關閉','Đóng'),()=>{usageDetail=undefined;},!busy);
   }
   const stages=table(parent,[t('工段代碼','Mã công đoạn'),t('工段名稱','Tên công đoạn'),t('狀態與操作','Trạng thái và thao tác')]);
   const bindings=[];
   function toggleAction(parent,stage,original,saved){
    const off=stage.active===false;
    const toggle=button(parent,off?t('重新啟用','Kích hoạt lại'):t('停用工段','Ngừng sử dụng'),()=>{
     if(!host.confirm(off?t('恢復這個工段？核准後才恢復選用，既有引用保留。','Khôi phục công đoạn? Chỉ có thể chọn sau khi duyệt; giữ các tham chiếu.'):
       t('停用這個工段？核准後會從選項隱藏，既有引用保留。','Ngừng sử dụng công đoạn? Sau khi duyệt sẽ ẩn khỏi lựa chọn và giữ các tham chiếu.')))return;
     setStageActive(stage,off,saved);focusStage=stage.id;
    },canEdit());
    toggle.dataset.linesAction=off?'restore':'disable';
    if(off||original?.active===false){
     node('small',off?(original?.active===false?t('已停用','Đã ngừng sử dụng'):t('擬停用，核准後生效','Đề nghị ngừng, có hiệu lực sau khi duyệt')):t('擬恢復，核准後生效','Đề nghị khôi phục, có hiệu lực sau khi duyệt'),parent).dataset.stageStatus='';
    }
   }
   for(const stage of line.stages){
    const r=node('tr',undefined,stages);r.dataset.linesStageId=stage.id;
    const code=field(r,t('工段代碼','Mã công đoạn'),stage,'code');code.dataset.linesStageCode='';
    const name=field(r,t('工段名稱','Tên công đoạn'),stage,'name');name.dataset.linesStageName='';
    const actions=node('td',undefined,r),original=approved.find(s=>s.id===stage.id),saved=prior.find(s=>s.id===stage.id);
    for(const cell of r.children){const field=cell.querySelector('input');if(field)cell.dataset.fieldLabel=field.getAttribute('aria-label');}
    const localNew=!original&&!saved;
    if(localNew){
     const remove=button(actions,t('移除新工段','Gỡ công đoạn mới'),()=>{if(host.confirm(t('移除尚未存取的新工段？','Gỡ công đoạn mới chưa lưu?')))line.stages.splice(line.stages.indexOf(stage),1);},canEdit()&&permissions.create===true);
     remove.dataset.linesAction='remove-new';continue;
    }
    const target=saved||original;
    async function inspect(){
     usageDetail=undefined;const lookup=usageLookup;
     let result;
     try{result=await usageRead(lookup,target);}catch(e){if(currentUsage(lookup)){lookup.rows=undefined;lookup.failed=true;}throw e;}
     assertOwner();history?.assertMutable();lookup.rows??=new Map();lookup.rows.set(lineStageKey(target.id,target.code),result.inUse);usageDetail=result;return result;
    }
    const refs=button(actions,t('查詢引用','Kiểm tra tham chiếu'),inspect,!busy&&permissions.view===true);refs.dataset.linesAction='references';
    toggleAction(actions,stage,original,saved);
    const del=button(actions,t('刪除工段','Xóa công đoạn'),async()=>{
     const result=await inspect();if(result.inUse)return;
     if(confirmRemoval(t('刪除這個未引用工段？核准後才從線別移除，歷史版本保留。','Xóa công đoạn chưa được dùng? Chỉ xóa khỏi chuyền sau khi duyệt; giữ lịch sử.'))){
      line.stages.splice(line.stages.indexOf(stage),1);usageDetail=undefined;
     }
    },false);del.dataset.linesAction='delete';
    bindings.push({target,refs,del,code});
   }
   const removed=approved.filter(stage=>!line.stages.some(s=>s.id===stage.id));
   for(const old of removed){
    const item=node('p',old.code+' · '+old.name+' · '+t('擬刪除，核准後生效','Đề nghị xóa, có hiệu lực sau khi duyệt'),parent);item.dataset.linesRemoved=old.id;
    const undo=button(item,t('取消刪除','Hủy yêu cầu xóa'),()=>{
     const at=approved.indexOf(old),next=approved.slice(at+1).find(a=>line.stages.some(s=>s.id===a.id));
     line.stages.splice(next?line.stages.findIndex(s=>s.id===next.id):line.stages.length,0,copy(prior.find(s=>s.id===old.id)||old));focusStage=old.id;
    },canEdit()&&permissions.delete===true);undo.dataset.linesAction='undo-delete';
   }
   loadLineUsage(lookup=>{
    for(const {target,refs,del,code} of bindings){
     if(!refs.isConnected)continue;
     const used=lookup.rows?.get(lineStageKey(target.id,target.code));
     refs.textContent=used===true?t('查看引用','Xem tham chiếu'):used===false?t('無引用','Không có tham chiếu'):lookup.failed?t('引用未確認','Chưa xác minh tham chiếu'):t('查詢引用','Kiểm tra tham chiếu');
     refs.disabled=busy||permissions.view!==true;
     del.disabled=!canEdit()||permissions.delete!==true||used!==false;
     code.disabled=!canEdit()||used!==false;
    }
   });
   if(!busy&&focusStage){
    const row=[...stages.querySelectorAll('[data-lines-stage-id]')].find(r=>r.dataset.linesStageId===focusStage);
    focusStage=undefined;row?.querySelector('[data-lines-stage-name]')?.focus({preventScroll:true});
   }
  }
  function catalogs(parent){
   const label=node('label',t('搜尋產品 ','Tìm sản phẩm '),parent),search=node('input',undefined,label);search.type='search';search.value=filter;search.onchange=()=>{filter=search.value;render();};
   const refs=control.references.lines;
   const filters=node('div',undefined,parent);for(const [label,values,current,set]of [[t('篩選線別','Lọc chuyền'),refs.map(row=>row.code),lineFilter,value=>{lineFilter=value;}],[t('篩選類別','Lọc nhóm'),[...new Set(mine.products.map(row=>row.category).concat(mine.categoryGroups.map(row=>row.name)))],categoryFilter,value=>{categoryFilter=value;}]]){const select=node('select',undefined,filters);select.setAttribute('aria-label',label);for(const value of ['',...values]){const option=node('option',value||t('全部','Tất cả'),select);option.value=value;}select.value=current;select.onchange=()=>{set(select.value);render();};}

   node('p',t('產品路線僅可使用已核准的線別與工段。','Lộ trình sản phẩm chỉ dùng chuyền và công đoạn đã duyệt.'),parent);
   const body=table(parent,[t('產品代碼','Mã sản phẩm'),t('名稱','Tên'),t('規格','Quy cách'),t('單位','Đơn vị'),t('越文名稱','Tên tiếng Việt'),t('類別','Nhóm'),t('線別','Chuyền'),t('路線模式','Chế độ lộ trình'),t('工段（逗號分隔）','Công đoạn (phân cách bằng dấu phẩy)'),t('操作','Thao tác')]);
   for(const product of mine.products.filter(row=>(!lineFilter||row.line===lineFilter)&&(!categoryFilter||row.category===categoryFilter)&&(!filter||[row.code,row.name,row.category].some(value=>String(value||'').toLowerCase().includes(filter.toLowerCase()))))){
    const row=node('tr',undefined,body);field(row,t('產品代碼','Mã sản phẩm'),product,'code');field(row,t('產品名稱','Tên sản phẩm'),product,'name');field(row,t('規格','Quy cách'),product,'specification');field(row,t('單位','Đơn vị'),product,'unit');field(row,t('越文名稱','Tên tiếng Việt'),product,'nameVi');const category=field(row,t('產品類別','Nhóm sản phẩm'),product,'category');category.oninput=()=>{if(canEdit()&&owner()){product.category=category.value;product.routeMode='exception';showDirty();}};
    const line=node('select',undefined,node('td',undefined,row));line.setAttribute('aria-label',t('線別','Chuyền'));line.disabled=!canEdit();for(const ref of refs){const option=node('option',ref.code,line);option.value=ref.code;}line.value=product.line;line.onchange=()=>{if(canEdit()&&owner()){product.line=line.value;product.stages=[];product.routeMode='exception';render();}};
    const mode=node('select',undefined,node('td',undefined,row));mode.setAttribute('aria-label',t('路線模式','Chế độ lộ trình'));mode.disabled=!canEdit();
    const group=mine.categoryGroups.find(group=>group.line===product.line&&group.name===product.category);
    const own=node('option',t('獨立路線','Lộ trình riêng'),mode);own.value='exception';if(Array.isArray(group?.defaultStages)){const inherited=node('option',t('依類別預設','Theo nhóm mặc định'),mode);inherited.value='group';inherited.disabled=!host.MasterAdminUI.routeAssignable(refs.find(ref=>ref.code===product.line)?.stages||[],group.defaultStages,product.stages);}mode.value=product.routeMode||'exception';
    mode.onchange=()=>{if(!canEdit()||!owner())return;product.routeMode=mode.value;if(mode.value==='group')product.stages=copy(group.defaultStages);render();};
    const stages=field(row,t('工段代碼','Mã công đoạn'),product,'stages');stages.disabled=!canEdit()||product.routeMode==='group';stages.oninput=()=>{if(canEdit()&&owner()){const codes=stages.value.split(',').map(value=>value.trim()).filter(Boolean);const retained=base.products.find(row=>row.id===product.id&&row.line===product.line)?.stages||[];if(!host.MasterAdminUI.routeAssignable(refs.find(ref=>ref.code===product.line)?.stages||[],codes,retained)){stages.setCustomValidity(t('請使用此線已核准且啟用的工段。','Chỉ dùng công đoạn đã duyệt và đang hoạt động của chuyền này.'));return;}stages.setCustomValidity('');product.stages=codes;product.routeMode='exception';showDirty();}};stages.onchange=()=>{if(!stages.validity.valid){stages.reportValidity();stages.value=product.stages.join(', ');stages.setCustomValidity('');}};const actions=node('td',undefined,row);button(actions,t('刪除產品','Xóa sản phẩm'),()=>{if(confirmRemoval(t('刪除產品？核准後才套用，既有流程及歷史保留。','Xóa sản phẩm? Chỉ áp dụng sau duyệt; giữ quy trình và lịch sử.')))mine.products.splice(mine.products.indexOf(product),1);},canEdit()&&permissions.delete===true);reorder(actions,mine.products,product,product.code);
    const routeRow=node('tr',undefined,body),cell=node('td',undefined,routeRow);cell.colSpan=10;routePicker(cell,product.stages,refs.find(row=>row.code===product.line)?.stages||[],route=>{product.stages=route;product.routeMode='exception';},t('產品路線','Tuyến sản phẩm')+' · '+product.code);

   }
   button(parent,t('新增產品','Thêm sản phẩm'),()=>{filter='';mine.products.push({id:crypto.randomUUID(),code:'',name:'',category:categoryFilter,line:lineFilter||refs[0]?.code||'',stages:[],routeMode:'exception'});},canEdit()&&permissions.create===true);
   node('h3',t('類別與預設路線','Nhóm và lộ trình mặc định'),parent);
   const groups=table(parent,[t('類別','Nhóm'),t('線別','Chuyền'),t('預設工段（逗號分隔）','Công đoạn mặc định'),t('操作','Thao tác')]);
   for(const group of mine.categoryGroups){const row=node('tr',undefined,groups);let previous=group.name;const name=field(row,t('類別名稱','Tên nhóm'),group,'name');name.oninput=()=>{if(!canEdit()||!owner())return;const next=name.value;for(const product of mine.products)if(product.line===group.line&&product.category===previous)product.category=next;group.name=next;if(categoryFilter&&categoryFilter===previous)categoryFilter=next;previous=next;showDirty();};
    const line=node('select',undefined,node('td',undefined,row));line.setAttribute('aria-label',t('類別線別','Chuyền nhóm'));for(const ref of refs){const option=node('option',ref.code,line);option.value=ref.code;}line.value=group.line;line.disabled=!canEdit();line.onchange=()=>{if(!canEdit()||!owner())return;if(mine.products.some(product=>product.line===group.line&&product.category===group.name)){error=t('此類別已有產品，請先調整產品線別再移動類別。','Nhóm có sản phẩm; đổi chuyền sản phẩm trước khi chuyển nhóm.');render();return;}group.line=line.value;group.defaultStages=null;render();};
    const route=field(row,t('預設工段','Công đoạn mặc định'),group,'defaultStages');route.onchange=()=>{if(!canEdit()||!owner())return;void act(()=>groupRoute(group,route.value.split(',').map(value=>value.trim()).filter(Boolean)));};route.oninput=()=>{};
    const actions=node('td',undefined,row);button(actions,t('刪除類別','Xóa nhóm'),()=>{if(mine.products.some(product=>product.line===group.line&&product.category===group.name)||group.defaultStages?.length)throw Error(t('類別仍有產品或預設路線，請先移轉或移除設定。','Nhóm còn sản phẩm hoặc tuyến; chuyển hoặc gỡ trước.'));if(confirmRemoval(t('刪除空類別？核准後才套用。','Xóa nhóm trống? Chỉ áp dụng sau duyệt.')))mine.categoryGroups.splice(mine.categoryGroups.indexOf(group),1);},canEdit()&&permissions.delete===true);reorder(actions,mine.categoryGroups,group,group.name);
    const info=host.MasterAdminUI?.groupRoute({...mine,lines:refs},group.line,group.name),routeRow=node('tr',undefined,groups),cell=node('td',undefined,routeRow);cell.colSpan=4;
    if(info){node('p',t('跟隨預設／獨立設定：','Theo mặc định / Riêng: ')+info.inherited.length+' / '+info.independent.length,cell);if(info.conflicts.length)node('p',t('產品順序不同，原路線保留：','Thứ tự khác; giữ tuyến gốc: ')+info.conflicts.join(', '),cell);button(cell,t('採用最大路線','Dùng tuyến đầy đủ'),()=>{if(host.confirm(t('採用產品最大路線？保留各產品目前路線，相同者跟隨預設，其餘保留例外。','Dùng tuyến đầy đủ? Giữ tuyến hiện tại; tuyến trùng theo mặc định, còn lại giữ riêng.')))groupRoute(group,info.maximum,true);},canEdit());button(cell,t('移除預設','Bỏ mặc định'),()=>groupRoute(group,null),canEdit()&&permissions.delete===true&&info.configured);routePicker(cell,info.stages,refs.find(row=>row.code===group.line)?.stages||[],route=>groupRoute(group,route),t('群組路線','Tuyến nhóm')+' · '+group.name);}
   }
   button(parent,t('新增類別','Thêm nhóm'),()=>{mine.categoryGroups.push({id:crypto.randomUUID(),line:refs[0]?.code||'',name:'',defaultStages:[]});},canEdit()&&permissions.create===true);
  }
  async function choose(conflicts){
   return new Promise(resolve=>{const dialog=node('dialog');choiceDialog=dialog;dialog.setAttribute('data-master-page',page);dialog.className='vd-dialog';dialog.style.maxHeight='85dvh';dialog.style.overflowY='auto';dialog.style.width='min(92vw, 800px)';node('h3',t('選擇本次全部衝突','Chọn cho tất cả xung đột'),dialog);node('p',t('無衝突修改會保留。取消會保留目前輸入。','Giữ thay đổi không xung đột. Hủy để giữ nội dung đang nhập.'),dialog);
    for(const conflict of conflicts){node('h4',conflict.label,dialog);node('p',t('我的：','Của tôi: ')+JSON.stringify(conflict.mine??t('已刪除','Đã xóa')),dialog);node('p',t('對方：','Của người khác: ')+JSON.stringify(conflict.theirs??t('已刪除','Đã xóa')),dialog);}
    let closed=false;const finish=value=>{if(closed)return;closed=true;choiceDialog=null;choiceCancel=null;dialog.remove();host.removeEventListener('pagehide',cancel);resolve(value);},cancel=()=>finish('cancel');choiceCancel=cancel;
    for(const [value,label]of [['mine',t('用我的','Dùng của tôi')],['theirs',t('用對方的','Dùng của người khác')],['cancel',t('取消','Hủy')]]){const b=node('button',label,dialog);b.type='button';b.onclick=()=>finish(value);}
    dialog.addEventListener('cancel',event=>{event.preventDefault();cancel();});host.addEventListener('pagehide',cancel);document.body.append(dialog);dialog.showModal();});
  }
  async function save(){
   history?.assertMutable();
   if(pendingImportFile&&!importApplied)throw Error(t('請先套用匯入檔，或取消本機修改後再存取。','Áp dụng tệp nhập hoặc hủy thay đổi cục bộ trước khi lưu.'));if(client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
   const input=copy(mine),original=JSON.stringify(mine),oldBase=copy(base),oldGeneration=generation;
   for(let attempt=0;attempt<8;attempt++){
    reportProgress(t('正在核對最新草稿…','Đang kiểm tra bản nháp mới nhất…'));const fresh=await client.read();assertOwner();if(JSON.stringify(mine)!==original)throw Error('UNAPPLIED_CHANGES_APPLY_REQUIRED');
    const current=fresh.control?.workflow;if(!current||current.generation!==oldGeneration)throw Error('STALE_GENERATION');
    if(!['view','save'].every(key=>fresh.permissions?.[key]===true)||fresh.permissions.edit!==true&&!same(input,oldBase))throw Error('FORBIDDEN');if(current.pendingId)throw Error('PENDING_LOCKED');
    const comparison=host.ProcessPageDraftMerge.compare(oldBase,input,current.working,page),choice=comparison.conflicts.length?await choose(comparison.conflicts):'mine';assertOwner();if(choice==='cancel')return;
    const confirmed=comparison.conflicts.length?await client.read():fresh;assertOwner();if(!same(confirmed.control?.workflow,current))continue;
    if(JSON.stringify(mine)!==original)throw Error('UNAPPLIED_CHANGES_APPLY_REQUIRED');if(!['view','save'].every(key=>confirmed.permissions?.[key]===true)||confirmed.permissions.edit!==true&&!same(input,oldBase))throw Error('FORBIDDEN');
    const batches=comparison.materialize(choice).filter(batch=>batch.patches.length||batch.guards.length);if(batches.length&&confirmed.permissions.edit!==true)throw Error('FORBIDDEN');const command=client.prepare(current.generation,'save',{expectedRevision:current.revision,moduleAction:'save-local-v1',patches:batches.flatMap(batch=>batch.patches),input:{batches}});
    reportProgress(t('正在存取並核對結果，請稍候…','Đang lưu và xác minh kết quả, vui lòng chờ…'));const result=await client.sendPrepared(command);assertOwner();adopt(result,true);return result;
   }
   throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
  }
  async function submitLines(){
   if(!dirty())return lifecycle('submit');
   const reason=host.prompt(t('將先存取 A、B、C 的本頁修改，再送出審核。請輸入送審原因：','Thay đổi trên cả ba chuyền sẽ được lưu rồi gửi duyệt. Nhập lý do:'));
   if(reason===null)return;assertOwner();if(!reason.trim())throw Error('REASON_REQUIRED');
   const input=copy(mine),result=await save();
   if(!result)return; // The user canceled a save conflict.
   const saved=flow();
   if(!saved?.saved||!same(saved.working,input)||!same(saved.saved.content,input))throw Error(t('草稿已存取。請核對合併後的內容，再送出審核。','Đã lưu bản nháp. Hãy kiểm tra nội dung đã hợp nhất rồi gửi duyệt.'));
   try{await lifecycle('submit',{reason,generation:saved.generation,revision:saved.revision,savedId:saved.saved.id});}
   catch(failure){if(!client.hasUnknown()&&owner())throw Error(t('草稿已存取。','Đã lưu bản nháp. ')+(host.sharedDraftErrorMessage?.(failure)||failure.message));throw failure;}
  }
  async function lifecycle(action,afterSave){
   const view=viewEpoch,element=container;
   history?.assertMutable();
   if(dirty())throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');if(client.hasUnknown())throw Error('UNKNOWN_OPERATION_CHECK_REQUIRED');
   const fresh=await read(),current=fresh.control.workflow,pending=current?.pendingId;
   if(!same(base,current?.working)){adopt(fresh,true);throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');}
   if(afterSave&&(current.generation!==afterSave.generation||current.revision!==afterSave.revision||current.saved?.id!==afterSave.savedId||current.pendingId))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
   const reason=afterSave?afterSave.reason:host.prompt(t('本次操作包含本頁整份已存內容。請輸入原因：','Thao tác áp dụng toàn bộ nội dung đã lưu của trang. Nhập lý do:'));if(reason===null)return;assertOwner();
   if(dirty())throw Error('UNSAVED_CHANGES_SAVE_REQUIRED');
   if(page==='LINES'){
    const revision=fresh.revision;
    if(!Number.isSafeInteger(revision)||revision<0)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
    const isCurrent=()=>view===viewEpoch&&container===element&&element?.isConnected&&element.dataset.activeTab==='line-admin'&&owner();
    let check;
    try{check=await client.read('state:'+revision,{isCurrent,requireAcceptedAccess:true});}
    catch(failure){if(isCurrent()&&client.permission('view')===false)permissions={};throw failure;}
    assertOwner();
    if(!isCurrent())throw Error('ACCOUNT_CHANGED_REOPEN_REQUIRED');
    const unchanged=check.unchanged===true&&check.revision===revision&&Object.keys(check).length===3;
    const refreshed=!Object.hasOwn(check,'unchanged')&&Number.isSafeInteger(check.revision)&&check.revision>revision&&check.control?.page==='LINES'&&same(check.control.workflow,current);
    if(!unchanged&&!refreshed)throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
    permissions=check.permissions||{};
    if(permissions.view!==true||permissions[action]!==true)throw Error('FORBIDDEN');
   }else{
    const check=await client.read();assertOwner();if(!same(check.control?.workflow,current))throw Error('DRAFT_REVISION_CHANGED_RECONFIRM');
   }
   const self=action==='approve'&&current.cases.find(review=>review.id===pending)?.actor.id===actor.id;
   if(self&&!host.confirm(t('這是您送審的案件，確認自行審核？','Đây là hồ sơ bạn gửi. Xác nhận tự duyệt?')))return;
   const result=await client.command(current.generation,action,{reason,expectedRevision:current.revision,...(action==='submit'?host.captureSharedDraftSubmission(current):{caseId:pending}),...(self?{selfReviewConfirmed:true}:{})});adopt(result,true);if(action==='approve'){
    const model=host.MasterDataWorkflow,loaded=await model?.loadScope?.(page==='LINES'?'LINES':page+'.catalog');assertOwner();
    if(page==='LINES')await model?.shared?.refreshRestoredLines?.(current.active.content,flow()?.active.content,loaded?.revision??result.revision);
    assertOwner();model?.applyActive?.();
   }
  }
  function render(){
   if(!container||!container.isConnected||!owner()||container.dataset.activeTab!==(page==='LINES'?'line-admin':page))return;if(history?.historical())return;container.replaceChildren();container.dataset.masterPage=page;container.setAttribute('aria-busy',String(busy));
   if(readOnlyReason&&approvedFallback){
    try{approvedFallback(container,readOnlyReason);}catch{container.textContent=t('請重新載入以確認目前的查看權限。','Vui lòng tải lại để kiểm tra quyền xem hiện tại.');}
    return;
   }
   const isLines=page==='LINES';
   const panel=node('section',undefined,container);panel.className=isLines?'panel lines-management':'panel';panel.dataset.i18nSkip='true';const heading=node('h2',page==='LINES'?t('線別與工段管理','Chuyền và công đoạn'):page+t(' 產線與類別',' · Sản phẩm và nhóm'),panel);
   if(isLines&&control?.rebuildFirstUse===true){const notice=node('p',t('目前只儲存重建草稿，尚無已核准版本。此處不會送審或變更原測試站。','Hiện chỉ lưu bản nháp dựng lại, chưa có phiên bản được duyệt. Không gửi duyệt hoặc thay đổi trang thử nghiệm gốc.'),panel);notice.setAttribute('role','status');}
   const status=node('p','',panel);status.dataset.pageDirty='';showDirty();const activity=node('p',progress,panel);activity.dataset.pageProgress='';activity.setAttribute('role','status');activity.setAttribute('aria-live','polite');if(error){
    const inUse=page==='LINES'&&error==='STAGE_IN_USE';
    const message=node(inUse?'div':'p',inUse?t('工段仍有引用，未刪除。請先核對相關紀錄，再調整引用或保留工段。','Công đoạn vẫn được sử dụng nên chưa bị xóa. Hãy kiểm tra bản ghi liên quan rồi điều chỉnh tham chiếu hoặc giữ công đoạn.'):error,panel);
    message.setAttribute('role','alert');if(inUse)message.dataset.stageInUse='';
   }
   const toolbar=node('div',undefined,panel);toolbar.className='actions';
   const tools=isLines?node('details',undefined,panel):panel;
   if(isLines){tools.className='lines-tools';node('summary',t('資料工具','Công cụ dữ liệu'),tools);}
   const open=control?.versions.find(version=>['draft','pending','pending-test'].includes(version.status));
   const actions=[];
   function workflowAction(key,label,action,enabled,visible){
    const control=button(toolbar,label,action,enabled);
    if(isLines){control.hidden=!visible;control.className='button '+(['begin','submit'].includes(key)?'signal':'ghost');actions.push(control);}
    return control;
   }
   button(isLines?tools:toolbar,t('重新載入','Tải lại'),async()=>{if(dirty()&&!host.confirm(t('放棄本頁未存輸入並重載已保存草稿？','Bỏ đầu vào chưa lưu và tải lại bản nháp đã lưu?')))return;await read(true);},!busy&&!client.hasUnknown());
   workflowAction('begin',isLines?t('開始修改草稿','Bắt đầu chỉnh sửa'):t('開啟草稿','Mở bản nháp'),async()=>{adopt(await client.begin(),true);},!busy&&!dirty()&&!control?.versions.some(version=>['draft','pending','pending-test'].includes(version.status))&&permissions.edit===true&&!client.hasUnknown(),!!control&&!open&&permissions.edit===true);
   workflowAction('save',t('存取草稿','Lưu bản nháp'),save,!busy&&!!flow()&&!flow().pendingId&&permissions.save===true&&!client.hasUnknown(),open?.status==='draft'&&permissions.save===true);
   workflowAction('submit',page==='LINES'?t('送出審核','Gửi duyệt'):t('送審','Gửi duyệt'),()=>page==='LINES'?submitLines():lifecycle('submit'),canSubmit(),open?.status==='draft'&&permissions.submit===true).dataset.pageSubmit='';
   for(const [action,label]of [['withdraw',t('撤回','Rút lại')],['approve',t('核准','Duyệt')],['return',t('退回','Trả lại')]]){
    if(isLines&&action!=='withdraw'&&host.MasterReview?.open&&host.MasterReview.readableScopes?.().includes('LINES'))continue;
    workflowAction(action,label,()=>lifecycle(action),!busy&&!!flow()?.pendingId&&permissions[action]===true&&!client.hasUnknown(),!!flow()?.pendingId&&permissions[action]===true);
   }
   if(client.hasUnknown())button(toolbar,t('查詢原操作結果','Tra cứu kết quả thao tác'),async()=>{const result=await client.resolveUnknown();assertOwner();if(result?.control)adopt(result,true);else await read(true);},!busy);
   if(page==='LINES')host.mountMasterRequestProgress?.(container,client,document.documentElement.lang==='vi'?'vi':'zh',{outside:true});
   if(!control){if(isLines){tools.hidden=true;status.hidden=true;}if(error)button(panel,t('重試讀取','Thử tải lại'),()=>read(true),!busy);else node('p',t('載入中…','Đang tải…'),panel);return;}
   if(flow()?.pendingId){
    node('p',t('本頁整份草稿待審，無法修改。','Toàn bộ bản nháp của trang đang chờ duyệt, không thể sửa.'),panel);
    if(page==='LINES'&&host.MasterReview?.open&&host.MasterReview.readableScopes?.().includes('LINES')){
     const pending=flow().pendingId,open=node('button',t('查看送審案件','Xem hồ sơ chờ duyệt'),panel);open.type='button';open.className='button ghost';actions.push(open);
     open.onclick=()=>{if(owner()&&flow()?.pendingId===pending)host.MasterReview.open('LINES',pending);};
    }
   }
   transferToolbar(tools);button(isLines?tools:toolbar,t('取消本機修改','Hủy thay đổi cục bộ'),()=>{if(host.confirm(t('放棄本頁尚未存取的修改？','Bỏ thay đổi chưa lưu của trang?'))){discardLocal();pendingImportFile=undefined;importApplied=false;}},canEdit()&&dirty()).dataset.pageDiscard='';if(page==='LINES')lines(panel);else catalogs(panel);history?.mount(container);history?.guardDOM(container);
   if(isLines){
    panel.append(tools);
    const area=container.querySelector('.vd-card .vd-actions');
    if(area){heading.remove();status.hidden=open?.status!=='draft';for(const action of actions)area.append(action);area.prepend(status,activity);
     const note=node('p',t('儲存／送審範圍：整份線別與工段（A、B、C 線）。篩選只影響顯示。','Phạm vi lưu / gửi duyệt: Toàn bộ chuyền và công đoạn (A, B, C). Bộ lọc chỉ thay đổi nội dung hiển thị.'),area.parentElement);note.className='vd-scope-notice';}
    showDirty();
   }
  }
  const discardLocal=()=>{if(base!==undefined)mine=copy(base);pendingImportFile=undefined;importApplied=false;};
  const departure=host.VersionDraftUI?.createDeparture({root:()=>container,flow,ownsRuntimeLocal:()=>true,sharedOwned:()=>false,current:owner,
   context:()=>[page,generation,epoch,permissions.edit,permissions.save],busy:()=>busy,unknown:()=>client.hasUnknown(),failed:()=>client.hasSyncFailures(),unknownTransports:()=>[client],
   local:dirty,localSave:()=>true,canSave:()=>permissions.save===true,canDiscard:()=>permissions.edit===true,save,discard:discardLocal,discardUnknown:discardLocal,
   dialogs:()=>choiceDialog?[choiceDialog]:[],closeClean:()=>{if(choiceDialog&&!busy){choiceDialog.remove();choiceDialog=null;}}});
  if(departure){departure.autoAbandon=true;departure.allowUnload=()=>!busy;}
  return {owner,departure,relabel(){if(!busy&&!choiceDialog)render();},busy:()=>busy,deactivate(){viewEpoch++;if(page==='LINES'){resetUsage();client.stopMasterWait();}choiceCancel?.();history?.retire();container=null;control=undefined;base=undefined;mine=undefined;generation=undefined;pendingImportFile=undefined;importApplied=false;},mount(element,fallback){container=element;approvedFallback=fallback;readOnlyReason=undefined;render();if(!control||!dirty()&&!busy)void act(()=>read(true));},dirty,save:()=>act(save),reset(){viewEpoch++;if(page==='LINES'){resetUsage();client.stopMasterWait();}choiceCancel?.();history?.retire();container=null;},inspect:()=>({base:base===undefined?undefined:copy(base),mine:mine===undefined?undefined:copy(mine),generation,pendingImportFile,importApplied,error,permissions})};
 }
 host.addEventListener('process-language-change',()=>instances.get(activePage)?.relabel());
 host.ProcessMasterPages={departure:()=>instances.get(activePage)?.departure,leave(){if(activePage)instances.get(activePage)?.deactivate();activePage=null;},mount(container,{page,approvedFallback}){if(activePage&&activePage!==page)instances.get(activePage)?.deactivate();activePage=page;if(!['AB','C','LINES'].includes(page))throw Error('SCOPE_INVALID');let instance=instances.get(page);if(!instance?.owner()){instance=editor(page);instances.set(page,instance);}instance.mount(container,approvedFallback);return instance;},reset(){for(const instance of instances.values())instance.reset();instances.clear();activePage=null;},busy:()=>[...instances.values()].some(instance=>instance.busy())};
})(window);
