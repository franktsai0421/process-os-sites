(() => {
'use strict';
const tr=(zh,vi)=>document.documentElement.lang.toLowerCase().startsWith('vi')?vi:zh;
const names={pauseRequest:['停用申請','Đề nghị tạm ngưng'],maintenance:['已核准停用','Tạm ngưng đã duyệt'],disabled:['停用','Ngừng sử dụng'],failed:['不合格','Không đạt'],failure:['不合格模具','Khuôn không đạt'],retestRequest:['復測申請','Đề nghị kiểm tra lại'],scrapRequest:['報廢申請','Đề nghị thanh lý'],review:['待審文件','Hồ sơ chờ duyệt'],
 available:['可使用','Có thể sử dụng'],near:['30 天內到期','Đến hạn trong 30 ngày'],expired:['已到期','Đã quá hạn'],missing:['待補設定','Thiếu thiết lập'],suspended:['暫停使用','Tạm ngưng'],retired:['已報廢','Đã thanh lý'],
 internal:['內校','Nội bộ'],external:['外校','Bên ngoài'],pass:['合格','Đạt'],fail:['不合格','Không đạt'],abnormal:['異常','Bất thường'],retestPass:['複校合格','Hiệu chuẩn lại đạt'],retestFail:['複校不合格','Hiệu chuẩn lại không đạt'],
 plan:['校準計畫','Kế hoạch hiệu chuẩn'],initial:['初校報告','Báo cáo lần đầu'],retest:['複校報告','Báo cáo hiệu chuẩn lại'],handling:['異常處理','Xử lý bất thường'],scrap:['報廢申請','Đề nghị thanh lý'],draft:['草稿','Bản nháp'],discarded:['已放棄','Đã bỏ'],pending:['待核准','Chờ phê duyệt'],approved:['已核准','Đã duyệt'],
 mark:['單件標記','Mã từng chiếc'],individual:['單件數量','Số lượng từng chiếc'],expiry:['到期日','Ngày hết hạn'],cycle:['週期','Chu kỳ']
};

const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Keep business labels and evidence verbatim; only local UI copy is adapted.
const moldText=(zh,vi)=>tr(
 String(zh).replaceAll('檢具與測試設備校準','模具檢查').replaceAll('固定資產編號','模具型號').replaceAll('單件標記','個別模具編號').replaceAll('複校','復測').replaceAll('初校','初檢').replaceAll('內校','內部檢查').replaceAll('外校','外部檢查').replaceAll('校準','檢查').replaceAll('設備','模具'),
 String(vi).replace(/Hiệu chuẩn dụng cụ và thiết bị thử nghiệm/gu,'Kiểm tra khuôn').replace(/Hiệu chuẩn/gu,'Kiểm tra').replace(/hiệu chuẩn/gu,'kiểm tra').replaceAll('Thiết bị','Khuôn').replaceAll('thiết bị','khuôn').replaceAll('mã tài sản cố định','mã mẫu khuôn'));
window.MoldInspection={mount(root, context){
const t=moldText;
const n=k=>names[k]?t(...names[k]):k;
const apiPath='/api/mold-inspection';
const stageKey='moldStage',modalId='mold-'+crypto.randomUUID();
const photoPath=apiPath+'/photo',photoRead=photoPath+'?id=';
const toolingPhoto='/api/tooling/photo?id=';
const referenceLabel=()=>tr('器具參考圖','Ảnh tham khảo của khuôn');
const referenceURL=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?toolingPhoto+id:'';
function referenceImage(id,compact=false){
 const src=referenceURL(id),label=referenceLabel(),missing=tr('無參考圖','Không có ảnh tham khảo');
 const image=src?'<img src="'+src+'" loading="lazy" decoding="async" width="56" height="56" alt="">':'';
 return '<span class="mold-reference'+(compact?' mold-reference-compact':'')+'">'+(src?'<a class="mold-reference-link" data-mold-reference href="'+src+'" aria-label="'+h(label)+'"><span aria-hidden="true">▧</span>'+image+'</a>':'<span class="mold-reference-empty" role="img" aria-label="'+h(missing)+'" title="'+h(missing)+'">▧</span>')+(compact?'':'<small>'+h(src?label:missing)+'</small>')+'</span>';
}
const title=()=>t('檢具與測試設備校準','Hiệu chuẩn dụng cụ và thiết bị thử nghiệm');
const fieldLabel=(r,key)=>r[key+'Vi']?tr(r[key]||r[key+'Vi'],r[key+'Vi']):r[key];
const fieldValue=(r,key)=>r[key]||r[key+'Vi']||'';
const freq=r=>r.cycle??r.frequencyMonths;
const frequency=r=>{const f=freq(r);if(!f)return '—';const m=Number(String(f).replace(/^m(?:onths?:?)?/,''));return Number.isInteger(m)&&m>0?tr('每 '+m+' 個月',m+' tháng/lần'):({monthly:tr('每月','Hàng tháng'),quarterly:tr('每季','Hàng quý'),halfyear:tr('每半年','Nửa năm'),yearly:tr('每年','Hàng năm'),weekly:tr('每週','Hàng tuần')})[f]||String(f);};
const pane=root;
let filters,results,documents,summary,message,state,busy=false,gen=0,detailDoc=null,detailContext=[],pieceIndex=new Map();
const selected=new Set(),expanded=new Set(),expandedMolds=new Set();
const moldKey=r=>r.toolId?'master:'+r.toolId:'piece:'+r.id;
function moldGroups(rows){
 const groups=new Map();
 for(const row of rows){const key=moldKey(row);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
 return groups;
}
const allowed=a=>state.actions.includes(a);
const get=sel=>pane.querySelector(sel);
const has=(r,value)=>value==='retired'?r.status==='retired':Array.isArray(r.historyFilters)?r.historyFilters.includes(value):(r.history||[]).some(x=>
 value==='retestPass'||value==='retestFail'?x.kind==='retest'&&x.result?.outcome===(value==='retestPass'?'pass':'fail'):x.result?.outcome===value);
function visible(overrides={}){
 const f={...Object.fromEntries(new FormData(filters)),...overrides};
 const pool=(f.history==='retired')?[...state.items,...(state.archive||[]).filter(r=>r.status==='retired')]:state.items;
 return pool.filter(r=>((f.scope!=='due')||f.history==='retired'||r.due)&&(!r.retirement||f.history==='retired')&&
 (!f.search||[r.assetCode,r.mark,r.name,r.nameVi].some(x=>String(x||'').toLocaleLowerCase().includes(f.search.trim().toLocaleLowerCase())))&&
 ['category','group','status'].every(k=>!f[k]||fieldValue(r,k)===f[k])&&(!f.history||(f.history==='retired')&&r.status==='retired'||has(r,f.history)));
}
function selection(){
 if(stage!=='items')return;
 const rows=visible(),ids=new Set(rows.map(r=>r.id)),hidden=[...selected].filter(id=>!ids.has(id)).length;
 summary.textContent=(tr('顯示 '+moldGroups(rows).size+' 組／'+rows.length+' 件，已選 '+selected.size+' 件'+(hidden?'（篩選隱藏 '+hidden+' 件）':''),'Hiện '+moldGroups(rows).size+' mẫu / '+rows.length+' chiếc · Đã chọn '+selected.size+(hidden?' (bộ lọc ẩn '+hidden+' chiếc)':'')));
 for(const detail of results.querySelectorAll('[data-mold-master]')){
   const group=shownMolds.get(detail.dataset.moldMaster)||[];
   const count=group.filter(r=>selected.has(r.id)).length,flag=detail.querySelector('[data-mold-selected]');
   flag.hidden=!count;flag.textContent=tr('已選 '+count+' 件','Đã chọn '+count);
 }
 get('[data-clear]').disabled=!selected.size;
 const seen=new Set();
 get('[data-selected-list]').innerHTML=[...selected].map(id=>pieceSummary(id,null,seen)).join('');
 get('[data-selection-details]').hidden=!selected.size;
 get('[data-selected-label]').textContent=t('已選設備','Thiết bị đã chọn')+' · '+selected.size;
 const hint=get('[data-mold-selection-hint]');
 hint.hidden=!hidden;
 const guidance=hidden?tr('篩選藏了 '+hidden+' 件已選模具。要建立計畫，請到「篩選」按「清除所有篩選」；已選模具會保留。','Bộ lọc đang ẩn '+hidden+' khuôn đã chọn. Để lập kế hoạch, vào “Bộ lọc” và chọn “Xóa tất cả bộ lọc”. Các khuôn đã chọn vẫn được giữ.'):'';
 if(hint.textContent!==guidance)hint.textContent=guidance;
 get('[data-create]').disabled=busy||!allowed('newPlan')||!selected.size||!!hidden||new Set(rows.filter(r=>selected.has(r.id)).map(r=>r.method)).size!==1;
}
function repaintFrom(control){
 const anchor=filters.querySelector('.rf-status-filters');
 const restore=window.RoutineFQCUI?.keepListAnchor?.(anchor,()=>anchor,()=>control);
 renderRows();restore?.();
}
const unknownAsset=()=>t('未記錄固定資產編號','Chưa ghi mã tài sản cố định');
// Keep the original master mark. Qualify colliding display labels with the existing record ID.
const ambiguousIds=new Set();
function indexPieceLabels(items){
 ambiguousIds.clear();
 const first=new Map();
 for(const item of items){
   const key=JSON.stringify([item.assetCode,item.mark].map(v=>String(v||'').trim().toUpperCase()));
   if(first.has(key)){ambiguousIds.add(first.get(key));ambiguousIds.add(item.id);}
   else first.set(key,item.id);
 }
}
const recordLabel=r=>ambiguousIds.has(r?.id)?t('件號重複，請核對實物；紀錄編號 ','Trùng mã từng chiếc, hãy đối chiếu thiết bị. Mã hồ sơ ')+r.id:'';
const identity=r=>r?.missingMaster?t('單件主檔未記錄 · ','Chưa ghi danh mục thiết bị · ')+r.id:[r?.assetCode||unknownAsset(),tr(r?.name||r?.nameVi,r?.nameVi||r?.name)||t('未記錄名稱','Chưa ghi tên'),r?.mark,recordLabel(r)].filter(Boolean).join(' · ');
const byId=id=>pieceIndex.get(id);
const reference=id=>h(identity(byId(id)));
function masterDetails(r){
 const group=(heading,entries)=>'<section class="cal-detail-group"><h4>'+heading+'</h4><dl class="cal-facts">'+entries.map(([label,value])=>'<div><dt>'+h(label)+'</dt><dd>'+h(value||'—')+'</dd></div>').join('')+'</dl></section>';
 const category=group(t('設備資料','Thông tin thiết bị'),[[t('類別','Loại'),fieldLabel(r,'category')],[tr('模具型號','Mã mẫu khuôn'),r.group],
 [t('數量／單位','Số lượng / đơn vị'),[r.quantity,r.unit].filter(x=>x!=null&&x!=='').join(' ')],[tr('保管單位','Đơn vị giữ'),r.custodyUnit]]);
 const dates=group(t('校準狀態','Tình trạng hiệu chuẩn'),[[t('最近校準日','Lần hiệu chuẩn gần nhất'),r.dates?.calibratedAt],[t('有效期限','Ngày hết hạn'),r.dates?.expiresAt],[t('狀態','Trạng thái'),n(r.status)],[tr('入庫日期','Ngày nhập kho'),r.inboundDate],[tr('共用檢查頻率','Tần suất kiểm tra chung'),frequency(r)]]);
 return '<div class="cal-detail-grid">'+category+dates+'</div>';
}
function pieceSummary(id,doc,seen){
 const frozen=doc?.status==='approved'&&['initial','retest'].includes(doc.kind);
 const row=byId(id),photo=frozen?doc.rows?.find(row=>row.id===id)?.referencePhotoId:row?.referencePhotoId;
 const key=(row?.toolId||id)+':'+referenceURL(photo),show=!seen.has(key);seen.add(key);
 const image=show?referenceImage(photo):'';
 const r=byId(id);
 if(!r)return '<article class="cal-piece-summary"><div class="mold-summary-identity">'+image+'<strong>'+reference(id)+'</strong></div><p>'+t('目前設備主檔無此單件資料','Danh mục hiện tại không có thông tin thiết bị này')+'</p></article>';
 return '<article class="cal-piece-summary"><div class="mold-summary-identity">'+image+'<strong>'+reference(id)+'</strong></div><p>'+h(n(r.method))+' · '+t('有效期限','Hạn hiệu chuẩn')+' '+h(r.dates?.expiresAt||'—')+' · '+t('現況','Hiện trạng')+' <span class="cal-status" data-tone="'+h(r.status)+'">'+h(n(r.status))+'</span></p><details><summary>'+t('設備明細','Chi tiết thiết bị')+'</summary>'+masterDetails(r)+'</details></article>';
}
function submittedInfo(d){
 const info=d.submitter;
 if(!info)return '';
 const date=new Date(info.at);
 const time=Number.isFinite(date.valueOf())?Intl.DateTimeFormat(t('zh-TW','vi-VN'),{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}).format(date)+' (UTC+7)':'';
 return [info.name,time].filter(Boolean).map(h).join(' · ');
}
function itemCard(r){
 const entry=(label,value)=>'<div><dt>'+h(label)+'</dt><dd>'+h(value||'—')+'</dd></div>';
 const values=([entry(tr('入庫日期','Ngày nhập kho'),r.inboundDate),entry(tr('上次檢查日期','Lần kiểm tra gần nhất'),r.dates.calibratedAt),entry(tr('有效期限','Ngày hết hạn'),r.dates.expiresAt)]);
 const selectable=r.selectable&&allowed('newPlan');
 const reason=r.missing.length?t('主檔待補：','Thiếu thiết lập: ')+r.missing.map(n).join('、'):
   r.status==='retired'?t('設備已報廢','Đã thanh lý'):
   (r.status==='maintenance')?tr('已核准停用，待復測或報廢','Tạm ngưng đã duyệt; chờ kiểm tra lại hoặc thanh lý'):
   ['failed','suspended'].includes(r.status)?t('已有不合格結果','Đã có kết quả không đạt'):
   !r.selectable?t('計畫進行中','Đang có kế hoạch'):t('無建計畫權限','Không có quyền lập kế hoạch');
 const heading='<span class="cal-title"><span class="cal-code">'+h((tr('個別模具編號','Mã từng chiếc')))+'</span><strong>'+h((r.mark||tr('未填編號','Chưa nhập mã')))+'</strong>'+(ambiguousIds.has(r.id)?'<small class="cal-record-label">'+h(recordLabel(r))+'</small>':'')+'</span>';
 const picker=selectable?'<label class="cal-pick-line"><span class="cal-pick-control"><input type="checkbox" data-id="'+h(r.id)+'" '+(selected.has(r.id)?'checked':'')+'><span class="cal-available">'+((!r.due)?tr('可提前排程','Có thể lập lịch sớm'):t('可勾選','Có thể chọn'))+'</span><span class="cal-picked">'+t('已選取','Đã chọn')+'</span></span>'+heading+'</label>':
   '<div class="cal-pick-line"><span class="cal-pick-lock"><b><span aria-hidden="true">🔒</span> '+t('不可勾選','Không thể chọn')+'</b><small>'+h(reason)+'</small></span>'+heading+'</div>';
 return '<article class="rf-calendar-card cal-item'+((' mold-piece'))+'"><div class="cal-top">'+picker+'<span class="rf-period-chip cal-status" data-tone="'+h(r.status)+'">'+h(n(r.status))+'</span></div><dl class="cal-properties">'+values.join('')+'</dl>'+
 (r.missing.length?'<p class="cal-warning">'+t('請在設備主檔補齊並核准。','Bổ sung và phê duyệt trong danh mục thiết bị.')+'</p>':'')+
 '<div class="cal-row-actions"><button type="button" class="rf-btn" data-piece-record="'+h(r.id)+'">'+t('紀錄','Hồ sơ')+'</button><details data-expand="'+h(r.id)+'" '+(expanded.has(r.id)?'open':'')+'><summary>'+t('設備明細與操作','Chi tiết và thao tác')+'</summary>'+masterDetails(r)+(r.retirement?'<p>'+h([r.retirement.date,r.retirement.reason,r.retirement.reviewer].join(' · '))+'</p>':'')+((''))+'</details></div></article>';
}
let shownMolds=new Map();
function moldMasterCard(key,rows,total){
 const r=rows[0],due=rows.filter(p=>p.due).length,missing=rows.filter(p=>p.missing.includes('expiry')).length;
 const open=expandedMolds.has(key),count=rows.length===total?tr(total+' 件',''+total+' chiếc'):tr('顯示 '+rows.length+'／'+total+' 件','Hiện '+rows.length+' / '+total+' chiếc');
 const name=tr(r.name||r.nameVi,r.nameVi||r.name)||tr('未記錄名稱','Chưa ghi tên');
 const filteredCategory=!!filters.elements.category?.value;
 const alerts=[['maintenance',rows.filter(p=>p.status==='maintenance').length],['retired',rows.filter(p=>p.status==='retired').length],['failed',rows.filter(p=>p.status!=='retired'&&(p.currentlyFailed??['failed','suspended'].includes(p.status))).length]].filter(([,total])=>total);
 return '<div class="mold-master-shell">'+referenceImage(r.referencePhotoId,true)+'<details class="rf-calendar-card mold-master" data-mold-master="'+h(key)+'"'+(open?' open':'')+'><summary><span class="mold-master-heading"><span class="cal-code">'+h(r.assetCode||unknownAsset())+'</span><strong>'+h(name)+'</strong></span>'+
 '<span class="mold-master-facts">'+[!filteredCategory&&fieldLabel(r,'category'),frequency(r),count].filter(Boolean).map(v=>'<span>'+h(v)+'</span>').join('')+'</span>'+
 '<span class="mold-master-status">'+alerts.map(([tone,total])=>'<span class="rf-period-chip cal-status" data-tone="'+tone+'">'+h(n(tone)+' · '+total)+'</span>').join('')+(due?'<span class="rf-period-chip cal-status" data-tone="expired">'+tr('到期 '+due+' 件',due+' đến hạn')+'</span>':'')+(missing?'<span class="rf-period-chip cal-status" data-tone="missing">'+tr('待補期限 '+missing+' 件',missing+' thiếu hạn')+'</span>':'')+
 '<span class="rf-period-chip cal-status" data-tone="available" data-mold-selected hidden></span><span class="mold-master-expand" aria-hidden="true"></span><span class="mold-master-expand-label">'+tr('單件明細與操作','Chi tiết và thao tác từng chiếc')+'</span></span></summary>'+
 '<div class="mold-master-pieces" data-mold-pieces>'+(open?rows.map(itemCard).join(''):'')+'</div></details></div>';
}
// Project only this physical piece's approved documents; the master asset code is not a join key.
function pieceCycles(piece,sourceDocs=state.docs){
 const docs=sourceDocs.filter(d=>d.ids?.includes(piece.id)&&(d.status==='approved'||d.kind==='plan'&&['draft','pending','discarded'].includes(d.status)));
 const groups=new Map(),seen=new Set();
 for(const d of docs){
   if(d.kind==='plan'&&d.plan&&!groups.has(d.plan))groups.set(d.plan,{key:d.plan,plan:d,events:[]});
 }
 const legacy={key:null,events:[]};
 for(const d of docs){
   const group=groups.get(d.plan);
   if(d.kind==='plan'&&group?.plan===d){seen.add(d.id);continue;}
   const result=d.rows?.find(row=>row.id===piece.id);
   (group||legacy).events.push({id:d.id,kind:d.kind,result,reason:d.reason,scheduled:d.scheduled,scheduledEnd:d.scheduledEnd,window:result?.retestTiming||approvedRetestWindow(d,sourceDocs),review:d.review,submitter:d.submitter});
   seen.add(d.id);
 }
 for(const event of piece.history||[]){
   if(seen.has(event.id)||event.result&&event.result.id!==piece.id)continue;
   legacy.events.push(event);seen.add(event.id);
 }
 if(piece.retirement&&![...docs,...(piece.history||[])].some(e=>e.kind==='scrap'||e.kind==='scrapRequest')){
   legacy.events.push({kind:'scrap',retiredOn:piece.retirement.date,reason:piece.retirement.reason});
 }
 const grouped=[...groups.values()].reverse();
 const ordered=grouped;
 if(ordered.length)ordered[0].latestActual=true;
 // Keep the round number independent of searching, expansion and later plans.
 ordered.forEach((round,index)=>{round.number=ordered.length-index;});
 for(const d of sourceDocs){
   if(!['pending','draft'].includes(d.status)||!d.ids?.includes(piece.id)||d.kind==='plan')continue;
   const round=groups.get(d.plan);
   if(round)round.current={kind:d.kind,status:d.status};
 }
 if(legacy.events.length)ordered.push(legacy);
 return ordered;
}
const isReport=e=>e.kind==='initial'||e.kind==='retest';
function eventDay(e){
 const at=e.review?.at;
 if(!at||!Number.isFinite(Date.parse(at)))return '';
 return new Date(Date.parse(at)+7*3600000).toISOString().slice(0,10);
}
function closeReason(c){
 if(!c.plan)return '';
 const last=c.events.at(-1);
 if(last?.kind==='scrap'||last?.kind==='scrapRequest')return 'scrap';
 return isReport(last||{})&&last.result?.outcome==='pass'?'pass':'';
}
function cycleStatus(c){
 if(!c.plan)return t('原計畫未確認','Chưa rõ kế hoạch gốc');
 if(c.plan.status!=='approved')return n('plan')+' · '+n(c.plan.status);
 const end=closeReason(c);
 if(end==='scrap')return t('報廢結案','Đã thanh lý');
 if(end==='pass')return t('合格結案','Đạt · Đã đóng');
 const active=c.current;
 if(active&&active.kind!=='failure'){
   const pending=active.status==='pending';
   return n(active.kind)+' · '+(pending?t('待核准','Chờ duyệt'):t('待填寫','Chờ lập'));
 }
 const last=c.events.at(-1);
 if(!last)return t('待初校報告','Chờ báo cáo lần đầu');
 if(last.kind==='pauseRequest')return n('maintenance');
 if(last.kind==='retestRequest')return t('待復測報告','Chờ báo cáo kiểm tra lại');
 if(last.result?.outcome==='fail')return t('不合格，待後續處理','Không đạt · Chờ xử lý');
 return n(last.kind)+' · '+t('待後續處理','Chờ xử lý');
}
function eventMarkup(e,repeat=0){
 const result=e.result;
 const photos=(result?.photos||[]).filter(id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id));
 const window=e.window||result?.retestTiming;
 const facts=[result?.date&&t('實際日 ','Ngày thực tế ')+result.date,result?.outcome&&n(result.outcome),result?.expiresAt&&t('有效至 ','Hạn đến ')+result.expiresAt,e.scheduled&&((tr('預定日期（越南） ','Ngày dự kiến (Việt Nam) ')))+windowText({start:e.scheduled,end:e.scheduledEnd||e.scheduled}),window&&((tr('核准預定日期（越南） ','Ngày dự kiến đã duyệt (Việt Nam) ')))+windowText(window),lateText(result?.date,window),e.retiredOn&&t('報廢日 ','Ngày thanh lý ')+e.retiredOn,e.reason,e.submitter?.at&&t('送審 ','Đã gửi ')+eventDay({review:e.submitter})+' '+(e.submitter.name||''),eventDay(e)?t('核准 ','Đã duyệt ')+eventDay(e)+' '+(e.review?.name||''):t('核准日期未記錄','Chưa ghi ngày duyệt')].filter(Boolean);
 return '<li data-step="'+h(e.kind)+'"><strong>'+h(n(e.kind))+(repeat?' · '+repeat:'')+'</strong><p>'+facts.map(h).join(' · ')+'</p>'+(isReport(e)?referenceImage(result?.referencePhotoId):'')+photos.map((id,i)=>'<a class="cal-evidence" href="'+photoRead+encodeURIComponent(id)+'" target="_blank" rel="noopener">'+t('照片 ','Ảnh ')+(i+1)+'</a>').join(' ')+'</li>';
}
function roundTimeline(c){
 let repeat=0;
 // The ledger creates the next document only after approval of its predecessor.
 // Do not sort the workflow by a backdated measurement or a scheduled appointment.
 const trail=c.events.map(e=>eventMarkup(e,e.kind==='retest'?++repeat:0)).join('');
 if(!c.plan)return '<p>'+t('找不到已核准的原計畫，本區不計入流程輪數。','Chưa xác định được kế hoạch gốc đã duyệt. Phần này không tính vào số đợt.')+'</p><ol class="cal-timeline">'+trail+'</ol>';
 const plan=c.plan, submitted=eventDay({review:plan.submitter}), approved=eventDay(plan);
 const missing=t('日期未記錄','Chưa ghi ngày');
 const step=(key,label,detail)=>'<li data-step="'+key+'"><strong>'+h(label)+'</strong><p>'+h(detail)+'</p></li>';
 let steps='';
 if(submitted)steps+=step('plan-submit',t('計畫送審','Gửi duyệt kế hoạch'),submitted+' '+(plan.submitter.name||''));
 if(plan.status==='approved')steps+=step('plan-approve',t('計畫核准','Phê duyệt kế hoạch'),(approved||missing)+' '+(plan.review?.name||'')+(submitted?'':t(' · 送審時間未記錄',' · Chưa ghi thời điểm gửi duyệt')));
 steps+=trail;
 const closed=closeReason(c);
 steps+=step(closed?'closed':'current',closed?t('流程結案','Kết thúc đợt'):t('目前進度','Bước hiện tại'),cycleStatus(c));
 return '<ol class="cal-timeline">'+steps+'</ol>';
}
let recordPiece=null,recordButton=null,cycles=[],latestPlanByPiece={};
function renderCycles(){
 const query=get('[data-record-search]').value.trim().toLocaleLowerCase();
 const hits=cycles.filter(c=>(/^\d{4}-\d{2}-\d{2}$/.test(query)&&c.plan?.start<=query&&query<=c.plan?.end)||[c.key,c.plan?.id,c.plan?.start,c.plan?.end,eventDay(c.plan||{}),cycleStatus(c),...c.events.flatMap(e=>[e.result?.date,scheduleValue(e.scheduled),scheduleValue(e.scheduledEnd),e.retiredOn,eventDay(e)])].some(v=>String(v||'').toLocaleLowerCase().includes(query)));
 const approvedRounds=cycles.filter(c=>c.plan?.status==='approved');
 const total=approvedRounds.length,closed=approvedRounds.filter(c=>closeReason(c)).length;
 get('[data-round-count]').textContent=t('已核准校準流程 '+total+' 輪',total+' đợt hiệu chuẩn đã duyệt');
 get('[data-round-status]').textContent=t('已結案 '+closed+' 輪 · 進行中 '+(total-closed)+' 輪','Đã đóng '+closed+' · Đang thực hiện '+(total-closed));
 const rule=get('[data-record-reset-rule]');
 rule.hidden=(context.review)||!allowed('reset')||!cycles.some(c=>c.latestActual);
 if(!rule.hidden)rule.textContent=tr('只可重設最新一輪。共用計畫須是所有參與模具的最新一輪，確認後會重設整張計畫。','Chỉ đặt lại được đợt mới nhất. Kế hoạch chung phải là đợt mới nhất của mọi khuôn tham gia; xác nhận sẽ đặt lại cả kế hoạch.');
 const missing=t('未記錄','Chưa ghi');
 get('[data-cycle-list]').innerHTML=hits.map((c,i)=>{
   const period=c.plan?[c.plan.start||missing,c.plan.end||missing].join(' ～ '):t('舊紀錄：原計畫未記錄','Hồ sơ cũ: chưa ghi kế hoạch gốc');
   const rank=c.plan?t('第 '+c.number+' 輪','Đợt '+c.number):t('未計入輪數','Không tính vào số đợt');
   const blockers=c.latestActual?c.plan.ids.flatMap(id=>{
     const latest=Object.hasOwn(latestPlanByPiece,id)?latestPlanByPiece[id]:null;
     return latest===c.key?[]:[identity(byId(id))+' · '+(latest||tr('無法核對最新輪次','Chưa xác minh được đợt gần nhất'))];
   }):[];
   const blockMessage=blockers.length?t('請先重設較新的計畫：','Hãy đặt lại kế hoạch mới hơn trước: ')+blockers.join('；'):'';
   const reset=c.latestActual&&!context.review&&allowed('reset')?'<button type="button" class="rf-btn cal-reset" data-reset-plan="'+h(c.key)+'" '+(blockers.length?'disabled':'')+'>'+t('重設這一輪','Đặt lại đợt này')+'</button>':'';
   const latest=c.latestActual?' <small data-latest-round>'+t('最新一輪','Đợt mới nhất')+'</small>':'';
   return '<details class="cal-cycle" name="cal-cycle-detail" '+(!i?'open':'')+'><summary><b>'+h(rank+' · '+period)+latest+'</b><span>'+h(cycleStatus(c))+'</span>'+(c.key?'<small>'+t('計畫編號','Mã kế hoạch')+' <code>'+h(c.key)+'</code></small>':'')+'</summary><div>'+roundTimeline(c)+reset+(blockMessage?'<p data-round-block>'+h(blockMessage)+'</p>':'')+'</div></details>';
 }).join('')||'<p class="cal-record-empty">'+(cycles.length?t('沒有符合的紀錄','Không tìm thấy hồ sơ phù hợp'):t('此單件尚無已核准的校準紀錄','Thiết bị này chưa có hồ sơ hiệu chuẩn được duyệt'))+'</p>';
}
async function openRecord(button){
 const id=button.dataset.pieceRecord;
 if(!state||!byId(id)||needsRead)return;
 busy=true;button.disabled=true;
 try{
  const data=await scopedRead({piece:id},state.revision);
  const piece=data.piece||[...data.items,...data.archive].find(r=>r.id===id);
  if(piece?.id!==id)throw Error('DOCUMENT');
  recordPiece=piece;recordButton=button;latestPlanByPiece=data.latestPlanByPiece||{};
  cycles=pieceCycles(piece,data.docs.filter(d=>d.ids?.includes(id)));
  get('[data-record-identity]').textContent=identity(piece);get('[data-record-reset-note]').textContent='';get('[data-record-search]').value='';
  renderCycles();get('[data-piece-dialog]').showModal();get('[data-close-record]').focus({preventScroll:true});
 }catch(error){readFailure(error);}finally{busy=false;if(button.isConnected)button.disabled=false;if(state)selection();}
}
// Readbacks still replace the complete authorized model. The item grid is only
// consumed on the Items step, including when the user returns from a document.
function paintItems(){
 if(stage==='items'){renderFilters();renderRows();}
}
function renderRows(){
 const rows=visible();
 for(const tile of filters.querySelectorAll('[data-facet]')){
   const key=tile.dataset.facet,value=tile.value;
   tile.setAttribute('aria-pressed',String(filters.elements[key].value===value));
   tile.querySelector('b').textContent=visible({[key]:value}).length;
 }
 let noRows=t('沒有符合條件的核准單件。請檢查設備主檔的啟用狀態與校準方式。','Không có thiết bị đã duyệt phù hợp. Kiểm tra trạng thái và phương pháp trong danh mục.');
 {
  const total=state.items.length,due=state.items.filter(r=>r.due).length,missing=state.items.filter(r=>r.missing.includes('expiry')).length;
  const scope=filters.elements.scope.value;
  const groupTotal=moldGroups(state.items).size;
  get('[data-mold-totals]').textContent=tr('已納入 '+groupTotal+' 組／'+total+' 件 · 已到期 '+due+' 件 · 待補期限 '+missing+' 件','Đã đưa vào: '+groupTotal+' mẫu / '+total+' chiếc · Đến hạn: '+due+' · Thiếu hạn: '+missing);
  noRows=!total?tr('目前沒有可列入的模具。請在資料後台核對：模具須啟用，且已核准的群組要有檢查頻率。','Chưa có khuôn trong danh sách. Kiểm tra danh mục: khuôn đang dùng và nhóm đã duyệt phải có tần suất kiểm tra.'):scope==='due'&&!due?tr('目前沒有到期模具。可在「篩選 → 顯示範圍」選「全部單件」查看未到期件並提前排程。','Chưa có khuôn đến hạn. Vào “Bộ lọc → Phạm vi hiển thị” và chọn “Tất cả khuôn” để xem và lập lịch sớm.'):tr('沒有符合目前篩選條件的模具。','Không có khuôn phù hợp với bộ lọc hiện tại.');
 }
 const allMolds=(moldGroups([...state.items,...(filters.elements.history.value==='retired'?(state.archive||[]).filter(r=>r.status==='retired'):[])]));
 shownMolds=moldGroups(rows);
 results.innerHTML=(([...shownMolds].map(([key,pieces])=>moldMasterCard(key,pieces,allMolds.get(key).length)))).join('')||'<p class="rf-empty ri-empty">'+h(noRows)+'</p>';
 const archive=[...new Map([...(state.archive||[]),...state.items.filter(r=>r.retirement)].map(r=>[r.id,r])).values()];
 const unlinked=state.docs.filter(d=>d.status==='approved'&&!d.ids?.length);
 const panel=get('[data-archived]');
 panel.hidden=!archive.length&&!unlinked.length;
 panel.querySelector('summary').textContent=t('已停用、報廢或待核對的單件紀錄','Hồ sơ thiết bị ngừng dùng, thanh lý hoặc cần đối chiếu');
 get('[data-archived-list]').innerHTML=archive.map(p=>'<p>'+h(identity(p))+((' · '+h(n(p.status||'disabled'))+(p.noFrequency?' · '+tr('未設定頻率，不再排程','Chưa có tần suất, không xếp lịch'):'')))+' <button type="button" class="rf-btn" data-piece-record="'+h(p.id)+'">'+t('紀錄','Hồ sơ')+'</button></p>').join('')+
 unlinked.map(d=>'<details><summary>'+t('舊文件・單件未記錄','Hồ sơ cũ · chưa ghi mã thiết bị')+' · '+h(n(d.kind))+' · '+h(d.id)+'</summary><p>'+h([d.start,d.end,d.reason,(windowText({start:d.scheduled,end:d.scheduledEnd||d.scheduled})),eventDay(d),d.review?.name].filter(Boolean).join(' · '))+'</p><ul>'+(d.rows||[]).map(r=>eventMarkup({kind:d.kind,result:r,review:d.review})).join('')+'</ul></details>').join('');
 selection();
}
function choices(k,values){return '<select name="'+k+'"><option value="">'+(k==='outcome'?t('請選擇','Chọn kết quả'):t('全部','Tất cả'))+'</option>'+values.filter(Boolean).map(v=>'<option value="'+h(v)+'">'+h(['category','subcategory','group'].includes(k)?v:n(v))+'</option>').join('')+'</select>';}
function renderFilters(){
 const keep=Object.fromEntries(new FormData(filters));
 const facets=(key,label,options)=>'<section class="rf-status-filters"><header><strong>'+label+'</strong>'+(key==='status'?'<button class="rf-btn" type="reset">'+t('清除所有篩選','Xóa tất cả bộ lọc')+'</button>':'')+'</header><input type="hidden" name="'+key+'"><div class="rf-status-tiles">'+options.map(v=>'<button type="button" data-facet="'+key+'" value="'+v+'" aria-pressed="false">'+h(n(v))+' <b></b></button>').join('')+'</div></section>';
 filters.innerHTML='<div class="rf-source-filters"><label>'+t('搜尋編號、名稱','Tìm theo mã, tên')+'<input name="search" type="search"></label>'+
 (('<label>'+tr('顯示範圍','Phạm vi hiển thị')+'<select name="scope"><option value="all">'+tr('全部單件（含待補設定）','Tất cả khuôn (kể cả thiếu thiết lập)')+'</option><option value="due">'+tr('已到期單件','Khuôn đến hạn')+'</option></select></label>'))+
 [['category',t('類別','Loại')],['group',tr('模具型號','Mã mẫu khuôn')]].map(([k,label])=>{
  const options=new Map(state.items.filter(r=>fieldValue(r,k)).map(r=>[fieldValue(r,k),fieldLabel(r,k)]));
  return '<label>'+label+'<select name="'+k+'"><option value="">'+t('全部','Tất cả')+'</option>'+[...options].map(([value,label])=>'<option value="'+h(value)+'">'+h(label)+'</option>').join('')+'</select></label>';
 }).join('')+'</div>'+
 facets('status',t('目前狀態','Trạng thái hiện tại'),['available','near','expired','missing','failed','suspended','maintenance'])+
 facets('history',t('歷史結果','Kết quả trước đây'),['pass','fail','retestPass','retestFail','abnormal','retired']);
 for(const [k,v] of Object.entries(keep))if(filters.elements[k])filters.elements[k].value=v;
}
const empty=label=>'<section class="rf-empty ri-empty"><h3>'+h(label)+'</h3></section>';
let chosen=null,docFilter='',confirmation=null;
const uncertain=new Map();
let feedback=null;
function notify(text,tone='info',focus=false){
 feedback={text,tone};paintFeedback(focus);
}
function paintFeedback(focus=false){
 const area=get('[data-review-feedback]');
 area.hidden=!feedback;
 area.dataset.tone=feedback?.tone||'';
 area.querySelector('span').textContent=feedback?.text||'';
 area.querySelector('button').hidden=feedback?.tone!=='check';
 if(focus&&area.isConnected){area.focus({preventScroll:true});const box=area.getBoundingClientRect();if(box.bottom<0||box.top>innerHeight)area.scrollIntoView({block:'nearest'});}
}
function reconcile(verified){
 for(const [id,intent] of uncertain){
   if(context.review&&!state.docs.some(d=>d.id===id)){
     if(state.revision<intent.revision+(intent.ack?0:1))continue;
     uncertain.delete(id);
     if(intent.ack)notify(intent.label+' · '+t('已核准，待審清單已更新。','Đã duyệt. Danh sách chờ duyệt đã cập nhật.'),'success');
     else notify(t('文件已不在待審清單；未收到核准回覆，請到模具檢查紀錄核對結果。','Hồ sơ không còn trong danh sách chờ duyệt; chưa nhận được phản hồi duyệt. Hãy kiểm tra lịch sử kiểm tra khuôn.'));
     continue;
   }
   const doc=verified?.id===id?verified:state.docs.find(d=>d.id===id);
   if(doc?.status==='approved'){
     uncertain.delete(id);notify(humanDoc(doc)+' · '+t('已核准，待審清單已更新。','Đã duyệt. Danh sách chờ duyệt đã cập nhật.'),'success');
   }else if(verified?.id===id&&doc&&!intent.ack&&state.revision>intent.revision){
     uncertain.delete(id);notify(humanDoc(doc)+' · '+t('已讀回最新版本。請核對目前狀態','Đã tải phiên bản mới. Hãy kiểm tra trạng thái')+' · '+n(doc.status));
   }
 }
}
function humanDoc(d){return n(d.kind)+' · '+d.ids.map(id=>identity(byId(id))).join(', ');}
function confirmPanel(d){
 if(confirmation?.id!==d.id)return '';
 return '<section class="cal-confirm" aria-label="'+t('核准確認','Xác nhận duyệt')+'"><strong>'+t('核准這份文件？','Duyệt hồ sơ này?')+'</strong><p>'+h(humanDoc(d))+'</p><div><button type="button" class="rf-btn primary" data-confirm-approve>'+t('確認核准','Xác nhận duyệt')+'</button><button type="button" class="rf-btn" data-cancel-approve>'+t('取消','Hủy')+'</button></div></section>';
}
function approvedRetestWindow(report,docs=(detailDoc?.id===report.id&&detailContext.length?detailContext:state.docs)){
 // The ledger appends each report immediately after approval of its per-piece request.
 // A previous report on the same piece ends that pairing, including for legacy data.
 if(report.kind!=='retest'||report.flow!==2||report.ids.length!==1)return '';
 if(report.retestWindow)return report.retestWindow;
 for(let i=docs.findIndex(doc=>doc.id===report.id)-1;i>=0;i--){
   const d=docs[i];
   if(d.plan!==report.plan||!d.ids.includes(report.ids[0]))continue;
   if(d.kind==='retestRequest'&&d.status==='approved'&&d.ids.length===1)return d.scheduled?{start:d.scheduled,end:d.scheduledEnd||d.scheduled}:null;
   if(d.kind==='retest'||d.kind==='initial'||d.kind==='failure')break;
 }
 return '';
}
const scheduleValue=value=>(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)?value.slice(0,10):'');
function windowText(w){
 if(!w?.start||!w.end)return '';
 const start=scheduleValue(w.start).replace('T',' '),end=scheduleValue(w.end).replace('T',' ');
 if(!start||!end)return '';
 return start===end?start:start+' ～ '+end;
}
function moldScheduleLine(d){

 const window=d.kind==='retestRequest'?{start:d.scheduled,end:d.scheduledEnd||d.scheduled}:approvedRetestWindow(d);
 const label=windowText(window);
 return label?'<small data-mold-scheduled-window>'+tr('預定復測：','Kiểm tra lại dự kiến: ')+h(label)+'</small>':'';
}
function lateText(day,w){
 return day&&w?.end&&day>w.end.slice(0,10)?t('逾期復測','Kiểm tra lại trễ hạn'):'';
}
function actualDayIssue(day,kind){
 const label=kind==='retest'?t('實際復測日','Ngày kiểm tra lại thực tế'):t('實際校準日','Ngày hiệu chuẩn thực tế');
 if(!day)return t('請填寫'+label+'。','Hãy điền '+label.toLocaleLowerCase('vi')+'.');
 if(day<=state.today)return '';
 return t(label+' '+day+' 晚於越南今日 '+state.today+'。請在完成後填寫實際日期。',label+' '+day+' sau ngày hôm nay tại Việt Nam ('+state.today+'). Hãy ghi ngày thực tế sau khi thực hiện.');
}
function renderDocs(){

 const queue=state.docs.filter(d=>inStage(d,stage)).reverse();
 const rows=queue.filter(d=>!docFilter||d.status===docFilter);
 const header=rows.find(d=>d.id===chosen);
 const selectedDoc=header&&detailDoc?.id===chosen?detailDoc:null;
 get('[data-doc-tools]').hidden=context.review;
 get('[data-doc-tools]').innerHTML=['','draft','pending'].map(status=>'<button type="button" class="rf-btn '+(status===docFilter?'primary':'')+'" data-doc-filter="'+status+'" aria-pressed="'+(status===docFilter)+'">'+(status?h(n(status)):t('全部','Tất cả'))+' · '+queue.filter(d=>!status||d.status===status).length+'</button>').join('');
 get('[data-doc-layout]').classList.toggle('has-selection',!!header);
 documents.innerHTML=rows.map(d=>d.kind==='failure'?'<article class="rf-calendar-document"><strong>'+d.ids.map(reference).join(', ')+'</strong><span class="cal-status" data-tone="'+(byId(d.ids[0])?.status==='maintenance'?'maintenance':'failed')+'">'+h(n(byId(d.ids[0])?.status==='maintenance'?'maintenance':'failed'))+'</span>'+(allowed('branch')?((byId(d.ids[0])?.status!=='maintenance')?['retestRequest','pauseRequest','scrapRequest']:['retestRequest','scrapRequest']).map(k=>'<button class="rf-btn" data-branch="'+k+'" data-source="'+h(d.id)+'">'+(k==='retestRequest'?t('復測','Kiểm tra lại'):k==='pauseRequest'?tr('申請停用','Đề nghị tạm ngưng'):t('報廢','Thanh lý'))+'</button>').join(''):'')+'</article>':'<button type="button" class="rf-calendar-document '+(d.id===chosen?'selected':'')+'" data-open="'+h(d.id)+'"><span class="rf-calendar-doc-top"><strong>'+h(n(d.kind))+'</strong><span class="rf-tag">'+h(n(d.status))+'</span></span><small>'+d.ids.map(reference).join(' / ')+'</small>'+moldScheduleLine(d)+(Number.isSafeInteger(d.photoCount)?'<small>'+t('已存照片','Ảnh đã lưu')+' · '+d.photoCount+'</small>':'')+(d.status==='pending'&&submittedInfo(d)?'<small>'+submittedInfo(d)+'</small>':'')+'</button>').join('')||empty(t('此階段沒有工作','Không có việc ở bước này'));
 get('[data-doc-detail]').innerHTML=selectedDoc?[selectedDoc].map(d=>{
 const button=(a,name)=>allowed(a)?'<button class="rf-btn '+(['save','submit','approve'].includes(a)?'primary':'')+'" type="button" data-act="'+a+'" '+(a==='approve'&&(busy||uncertain.has(d.id)||confirmation?.id===d.id)?'disabled':'')+'>'+name+'</button>':'';
 const retestWindow=approvedRetestWindow(d),seenReferencePhotos=new Set();
 const evidence=(d.rows||[]).map(r=>'<article class="ri-batch"><strong>'+reference(r.id)+'</strong><p>'+(d.kind==='retest'?t('實際復測日','Ngày kiểm tra lại thực tế'):t('實際校準日','Ngày hiệu chuẩn thực tế'))+' '+h(r.date)+' · <b>'+t('本次判定','Kết quả lần này')+' '+h(n(r.outcome))+'</b>'+ (lateText(r.date,retestWindow)?' · <strong data-late>'+h(lateText(r.date,retestWindow))+'</strong>':'')+'</p>'+(r.photos||[]).map((id,i)=>'<a class="rf-photo" target="_blank" rel="noopener" href="'+photoRead+encodeURIComponent(id)+'">'+t('照片','Ảnh')+' '+(i+1)+'</a>').join(' ')+'</article>').join('');
 const fields=d.ids.map(id=>{const row=(d.rows||[]).find(r=>r.id===id);
 return '<fieldset data-row="'+h(id)+'"><legend>'+reference(id)+'</legend><label>'+(d.kind==='retest'?t('實際復測日','Ngày kiểm tra lại thực tế'):t('實際校準日','Ngày hiệu chuẩn thực tế'))+'<input type="date" name="day" aria-describedby="cal-day-'+h(id)+'" max="'+h(state.today)+'" value="'+h(row?.date)+'"><small id="cal-day-'+h(id)+'" data-date-error aria-live="polite"></small><small data-retest-late aria-live="polite"></small></label><label>'+t('判定','Kết quả')+choices('outcome',d.flow===2?['pass','fail']:['pass','fail','abnormal']).replace('value="'+h(row?.outcome)+'"','selected value="'+h(row?.outcome)+'"')+'</label><label>'+((tr('報告照片（送審時至少一張）','Ảnh báo cáo (ít nhất một khi gửi duyệt)')))+'<input type="file" name="photos" accept="image/jpeg,image/png,image/webp,image/gif" multiple></label><small>'+t('已存照片','Ảnh đã lưu')+' '+(row?.photos?.length||0)+'</small>'+(((row?.photos||[]).map((pid,i)=>'<a class="rf-photo" target="_blank" rel="noopener" href="'+photoRead+encodeURIComponent(pid)+'">'+tr('查看照片 ','Xem ảnh ')+(i+1)+'</a>').join(' ')))+'<small data-new-photos></small></fieldset>';}).join('');
 const reason='<label>'+t('原因','Lý do')+'<textarea name="reason">'+h(d.reason)+'</textarea></label>';
 const sched=(tr('預定復測日期（越南）','Ngày kiểm tra lại dự kiến (Việt Nam)'));
 const inputType=('date');
 const starts=(tr('預定復測開始日期（越南）','Ngày bắt đầu kiểm tra lại dự kiến (Việt Nam)'));
 const ends=(tr('預定結束日期（選填；留白為同一天）','Ngày kết thúc dự kiến (không bắt buộc; bỏ trống nếu cùng ngày)'));
 const edit=d.kind==='plan'?range(d):['initial','retest'].includes(d.kind)?fields:d.kind==='retestRequest'?'<label>'+starts+'<input type="'+inputType+'" name="scheduled" '+(('required '))+'value="'+h(scheduleValue(d.scheduled))+'"></label><label>'+ends+'<input type="'+inputType+'" name="scheduledEnd" value="'+h(scheduleValue(d.scheduledEnd))+'"></label>':reason;
 const fieldsForActor=allowed('save')&&!context.review?edit:'<fieldset disabled><legend>'+tr('唯讀草稿','Bản nháp chỉ đọc')+'</legend>'+edit+'</fieldset>';
 const last=d.events?.at(-1);
 const events=(d.events||[]).map(e=>{const actions={save:t('儲存','Lưu'),submit:t('送審','Gửi duyệt'),withdraw:t('撤回','Thu hồi'),return:t('退回','Trả về'),approve:t('核准','Phê duyệt'),discard:t('放棄','Hủy bỏ'),branch:t('選擇處置','Chọn hướng xử lý')};return '<li>'+h(actions[e.action]||e.action)+' · '+submittedInfo({submitter:e})+(e.reason?' · '+h(e.reason):'')+'</li>';}).join('');
 const audit=events?'<details class="cal-audit"><summary>'+t('文件歷程','Lịch sử hồ sơ')+'</summary><ol>'+events+'</ol></details>':'';
 const plan=(detailContext.length?detailContext:state.docs).find(x=>x.kind==='plan'&&x.plan===d.plan);
 const facts=(d.status!=='draft'&&submittedInfo(d)?'<p><b>'+t('送審人／時間','Người gửi / thời điểm')+'</b> '+submittedInfo(d)+'</p>':'')+(plan?.start&&!(d.kind==='plan'&&d.status==='draft')?'<p><b>'+(d.kind==='retest'||d.kind==='retestRequest'?t('原校準計畫期間','Thời gian kế hoạch hiệu chuẩn ban đầu'):t('計畫期間','Thời gian kế hoạch'))+'</b> '+h(plan.start)+' ～ '+h(plan.end)+'</p>':'')+(d.kind==='retest'?'<p><b>'+((tr('核准的預定復測日期（越南）','Ngày kiểm tra lại dự kiến đã duyệt (Việt Nam)')))+'</b> '+(retestWindow?h(windowText(retestWindow)):t('未記錄','Chưa ghi nhận'))+'</p>':'')+(d.scheduled?'<p>'+sched+' '+h(windowText({start:d.scheduled,end:d.scheduledEnd||d.scheduled}))+'</p>':'')+(d.reason&&d.status!=='draft'?'<p><b>'+t('原因','Lý do')+'</b> '+h(d.reason)+'</p>':'');
 return '<section data-doc="'+h(d.id)+'"><button class="rf-btn" data-back>'+t('返回清單','Về danh sách')+'</button><h3>'+h(n(d.kind))+' · '+h(n(d.status))+'</h3><div class="cal-pieces">'+d.ids.map(id=>pieceSummary(id,d,seenReferencePhotos)).join('')+'</div>'+(last?.action==='return'?'<p>'+t('退回原因','Lý do trả về')+' '+h(last.reason)+'</p>':'')+facts+(d.status==='draft'?'':evidence)+'<div class="rf-actions">'+
 (d.status==='draft'?fieldsForActor+'<div class="cal-draft-actions">'+button('save',t('儲存草稿','Lưu nháp'))+'<div class="cal-submit"><button class="rf-btn primary" type="button" data-act="submit" disabled>'+t('送審','Gửi duyệt')+'</button><small data-submit-hint></small></div>'+(d.flow===2?button('discard',t('放棄草稿','Bỏ bản nháp')):'')+'</div>':d.status==='pending'?(context.review?button('approve',t('核准','Phê duyệt'))+(d.flow===2?button('return',t('退回','Trả về')):''):(d.flow===2?button('withdraw',t('撤回','Thu hồi')):'')):d.kind==='handling'&&!state.docs.some(x=>x.plan===d.plan&&x.kind==='scrap'&&x.ids.includes(d.ids[0]))?button('scrap',n('scrap')):'')+'</div><p role="status" class="cal-draft-notice" data-draft-notice></p>'+confirmPanel(d)+audit+'</section>';}).join(''):empty(header?t('正在讀取文件…','Đang tải hồ sơ…'):t('選擇一筆工作開始','Chọn một hồ sơ'));
 updateDraftControls();
}
function draftIssue(doc,block,submit){
 if(doc.kind==='plan'){
   const start=block.querySelector('[name=start]').value,end=block.querySelector('[name=end]').value;
   if(submit&&(!start||!end))return t('請填完整計畫起日、迄日並儲存。','Điền đủ ngày bắt đầu và kết thúc, rồi lưu.');
   if(start&&end&&end<start)return t('迄日不可早於起日。','Ngày kết thúc phải từ ngày bắt đầu trở đi.');
 }
 if(doc.kind==='retestRequest'){
   const start=block.querySelector('[name=scheduled]').value,end=block.querySelector('[name=scheduledEnd]').value;
   if(!start)return (tr('請填預定復測開始日期。','Hãy điền ngày bắt đầu kiểm tra lại.'));
   if(end&&end<start)return (tr('結束日期不可早於開始日期。','Ngày kết thúc không được trước ngày bắt đầu.'));
 }
 if(['pauseRequest','scrapRequest','scrap','handling'].includes(doc.kind)&&!block.querySelector('[name=reason]').value.trim())return t('請填原因。','Hãy điền lý do.');
 for(const field of block.querySelectorAll('[data-row]')){
   const id=field.dataset.row,prefix=(byId(id)?.assetCode||unknownAsset())+' · ';
   const row=doc.rows.find(r=>r.id===id),files=Array.from(field.querySelector('[name=photos]').files);
   const date=field.querySelector('[name=day]').value;
   const issue=actualDayIssue(date,doc.kind);if(issue)return prefix+issue;
   if(!field.querySelector('[name=outcome]').value)return prefix+t('請選擇校準結果。','Hãy chọn kết quả hiệu chuẩn.');
   if(submit&&!row?.photos?.length&&!files.length)return prefix+t('請選擇至少一張證據照片。','Chọn ít nhất một ảnh minh chứng.');
   if((row?.photos?.length||0)+files.length>30)return prefix+t('每件最多 30 張照片。','Mỗi thiết bị tối đa 30 ảnh.');
   if(files.length&&!state.photoUploadAllowed)return prefix+t('目前帳號沒有設備照片上傳權限。','Tài khoản không có quyền tải ảnh thiết bị.');
   if(files.some(f=>!f.size||f.size>5000000))return prefix+t('每張照片須有內容，且不超過 5 MB。','Mỗi ảnh phải có nội dung và không vượt quá 5 MB.');
 }
 return '';
}
function updateDraftControls(){
 const block=get('[data-doc]'),submit=block?.querySelector('[data-act=submit]');
 if(!submit)return;
 const doc=detailDoc;
 for(const f of block.querySelectorAll('[data-row]')){
   const day=f.querySelector('[name=day]'),error=f.querySelector('[data-date-error]');
   const issue=day.value?actualDayIssue(day.value,doc.kind):'';
   day.setAttribute('aria-invalid',String(!!issue));
   if(error.textContent!==issue)error.textContent=issue;
   const late=f.querySelector('[data-retest-late]'),note=issue?'':lateText(day.value,approvedRetestWindow(doc));
   if(late.textContent!==note)late.textContent=note;
   const count=f.querySelector('[name=photos]').files.length;
   f.querySelector('[data-new-photos]').textContent=count?t('本次選取 '+count+' 張；草稿儲存成功後才會列入已存照片。','Đã chọn '+count+' ảnh. Ảnh sẽ được ghi nhận sau khi lưu nháp thành công.'):'';
 }
 const hint=!allowed('submit')?t('目前帳號沒有送審權限。','Tài khoản không có quyền gửi duyệt.'):draftIssue(doc,block,true)||
   (!doc.saved||dirty?t('請先儲存草稿，再送審。','Lưu bản nháp trước khi gửi duyệt.'):'');
 submit.disabled=!!hint||busy||needsRead;
 block.querySelector('[data-submit-hint]').textContent=needsRead?t('請重新讀取最新文件。','Hãy tải lại hồ sơ mới nhất.'):hint;
}
function tell(text){
 message.textContent=text;
 const local=get('[data-draft-notice]');if(local)local.textContent=text;
 const reread=get('[data-mold-recovery]');if(reread)reread.hidden=!needsRead;
}
const replacementSiblings=new WeakMap();
async function upload(file,input){
 if(!context.current())throw Error('DELIVERY_SUPERSEDED');
 let type=file.type;
 if(!type||type==='application/octet-stream'){
   const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
   const {photoTypeMatches}=await import('./photo-policy.mjs?v=20261023-lossless1');
   type=['image/png','image/jpeg','image/webp','image/gif'].find(k=>photoTypeMatches(head,k));
 }
 const format=t('請使用 JPG、PNG、WebP 或 GIF 照片。','Hãy dùng ảnh JPG, PNG, WebP hoặc GIF.');
 if(!['image/png','image/jpeg','image/webp','image/gif'].includes(type))throw Error(format);
 const unknown=t('照片上傳未確認；草稿尚未送出。','Chưa xác nhận tải ảnh. Bản nháp chưa được gửi.');
 let r;
 if(!context.current())throw Error('DELIVERY_SUPERSEDED');
 try{r=await fetch(photoPath,{method:'PUT',headers:{'content-type':type},body:file});}
 catch{throw Error(unknown);}
 if(r.status===409&&(await r.json().catch(()=>null))?.error==='PHOTO_REVOKED'){
   replacementSiblings.set(input,Array.from(input.files).filter(selected=>selected!==file));
   throw Error(t('「'+file.name+'」的存取已撤銷。請在同一欄選擇其他照片取代，再儲存草稿。其他選取會保留。','Quyền truy cập ảnh “'+file.name+'” đã bị thu hồi. Hãy chọn ảnh khác trong cùng ô rồi lưu lại bản nháp. Các lựa chọn khác sẽ được giữ nguyên.'));
 }
 if(!r.ok)throw Error(r.status===403?t('沒有上傳照片的權限。','Không có quyền tải ảnh.'):r.status===413?t('每張照片最多 5 MB。','Mỗi ảnh tối đa 5 MB.'):r.status===415||r.status===422?format:unknown);
 const reply=await r.json().catch(()=>null);
 if(!/^[a-f0-9]{64}$/.test(reply?.id||''))throw Error(unknown);
 return reply.id;
}
async function api(cmd,select={}){
 if(!context.current())throw Error('DELIVERY_SUPERSEDED');
 const q=new URLSearchParams({view:context.review?'review':'list',...select});
 const readback=cmd&&['save','submit','withdraw','approve','return'].includes(cmd.action)?'?readback='+(context.review?'review':'list'):'';
 const res=await fetch(cmd?apiPath+readback:apiPath+'?'+q,cmd?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({revision:state.revision,...cmd})}:{cache:'no-store'});
 const body=await res.json().catch(()=>null);
 if(!res.ok){const err=Error(body?.error||String(res.status));err.http=res.status;err.blockers=body?.blockers;throw err;}
 if(!body)throw Error('INVALID_RESPONSE');
 return body;
}
function assertRead(data){
 if(!context.current())throw Error('DELIVERY_SUPERSEDED');
 if(data.identityId!==context.identityId()||!Number.isSafeInteger(data.revision))throw Error('AUTHORITY_CHANGED');
 return data;
}
async function scopedRead(select,revision){
 const data=assertRead(await api(null,select));
 if(data.revision!==revision)throw Error('REVISION');
 return data;
}
function checkDocument(data,id){
 const doc=data.document||data.docs?.find(entry=>entry.id===id);
 if(doc?.id!==id||!Array.isArray(doc.ids)||!Array.isArray(doc.rows))throw Error('DOCUMENT');
 return doc;
}
function revokeView(){
 state=undefined;detailDoc=null;detailContext=[];chosen=null;confirmation=null;pieceIndex.clear();selected.clear();uncertain.clear();dirty=false;needsRead=false;feedback=null;
 for(const selector of ['[data-reset]','[data-archived]','[data-review-feedback]','[data-selection-details]','[data-mold-selection-hint]'])get(selector).hidden=true;
 get('[data-mold-selection-hint]').textContent='';
 for(const selector of ['[data-selected-list]','[data-archived-list]','[data-mold-totals]','[data-doc-detail]','[data-doc-tools]','[data-cycle-list]','[data-count]'])get(selector).replaceChildren();
 for(const el of pane.querySelectorAll('[data-mold-stage-count],[data-mold-stages] .rf-flow-count'))el.textContent='';
 for(const el of pane.querySelectorAll('[data-create],[data-clear]'))el.disabled=true;
 for(const dialog of pane.querySelectorAll('dialog[open]'))dialog.close();
 filters.replaceChildren();results.replaceChildren();documents.replaceChildren();summary.textContent='';releasePhoto();
}
function readFailure(error){
 if(!context.current()||error.message==='DELIVERY_SUPERSEDED')return;
 if(error.message==='AUTHORITY_CHANGED'||[401,403].includes(error.http)||(error.http===404&&error.message!=='DOCUMENT')){
  revokeView();tell(tr('目前帳號無法讀取模具檢查。','Tài khoản hiện không thể đọc kiểm tra khuôn.'));
 }else{
  needsRead=true;tell(error.message==='DOCUMENT'?tr('文件已不在此清單，請重新讀取。','Hồ sơ không còn trong danh sách này. Hãy tải lại.'):error.message==='REVISION'?tr('資料已變更，請重新讀取。','Dữ liệu đã thay đổi. Hãy tải lại.'):tr('無法讀取最新資料，請重試。','Không tải được dữ liệu mới nhất. Vui lòng thử lại.'));
 }
}
function pendingCount(){
 return Number.isSafeInteger(state.pendingCount)?state.pendingCount:state.docs.filter(d=>d.status==='pending').length;
}
function addReadPieces(data){
 for(const row of [...(data.items||[]),...(data.archive||[])])pieceIndex.set(row.id,row);
 indexPieceLabels(pieceIndex.values());
}
async function sync({verify=null,reviewReceipt=null,receipt=null}={}){
 const seq=++gen,focus=!context.review&&verify;
 const next=assertRead(receipt?.readback&&receipt.readback.revision===receipt.revision?receipt.readback:await api(null,focus?{focus}:{}));
 if(!Array.isArray(next.items)||!Array.isArray(next.archive)||!Array.isArray(next.docs)||!Array.isArray(next.actions))throw Error('INVALID_RESPONSE');
 // Review detail exists only while pending. Refresh the authorized queue, never
 // fetch a now-closed document using review scope or fall back to broader access.
 if(reviewReceipt&&(!context.review||next.revision<reviewReceipt.revision||next.docs.some(d=>d.id===reviewReceipt.doc)))throw Error('READBACK');
 const candidate=verify||[...uncertain.keys()][0]||chosen;
 const visible=next.docs.some(d=>d.id===candidate);
 const id=(context.review?visible:verify||visible)?candidate:null;
 // An older server will simply omit focus: retain independently verified scoped readback.
 const bundled=focus&&id===focus&&Object.hasOwn(next,'focus');
 const scoped=bundled?next.focus:id?await scopedRead({document:id},next.revision):null;
 if(seq!==gen||!context.current())return;
 const detail=id?checkDocument(scoped,id):null;
 needsRead=false;state=next;detailDoc=detail?.id===chosen?detail:null;detailContext=detailDoc?(bundled?[...(scoped.docs||[]),detail]:scoped.docs||[]):[];
 pieceIndex=new Map();addReadPieces(next);if(scoped&&!bundled)addReadPieces(scoped);
 for(const id of selected)if(!state.items.some(r=>r.id===id&&r.selectable))selected.delete(id);
 if(context.review||state.actions.includes('approve')||state.actions.includes('return'))context.recordCount?.(next.revision,pendingCount());
 get('[data-count]').textContent=context.review?n('review')+' · '+pendingCount():t('設備主檔已核准單件','Thiết bị theo danh mục đã duyệt')+' · '+state.items.length;
 paintStage();paintItems();renderDocs();get('[data-reset]').hidden=context.review||!allowed('reset');
 reconcile(detail);return detail;
}
let resetPreview=null,resetFocus=null;
const resetIssue=code=>({
 EMPTY:t('沒有可重設的校準輪次。','Không có đợt hiệu chuẩn để đặt lại.'),
 RESET_CHECKPOINT_UNVERIFIED:t('無法完整驗證本次重設的復原資料。請保留現有紀錄並聯絡管理者。','Không thể xác minh đầy đủ bản khôi phục cho lần đặt lại này. Hãy giữ nguyên hồ sơ và liên hệ quản trị viên.'),
 NEWER_ROUND:t('此計畫不是所有參與設備的最新一輪。請先處理較新的計畫。','Đây không phải đợt mới nhất của mọi thiết bị. Hãy đặt lại kế hoạch mới hơn trước.'),
 DATE_AMENDMENT_PENDING:t('設備已有日期變更待審，請先處理，未重設任何資料。','Thiết bị có thay đổi ngày chờ duyệt. Hãy xử lý trước. Chưa đặt lại dữ liệu.'),
 BASELINE_UNVERIFIED:t('無法核對原有日期或報廢來源，未重設任何資料。','Không xác minh được ngày ban đầu hoặc hồ sơ thanh lý. Không có dữ liệu nào bị đặt lại.'),
 REVISION:t('資料已變更，請關閉後重新預覽影響。','Dữ liệu đã thay đổi. Đóng và xem trước lại.'),
 CONFIRM:t('重設確認不相符，請重新預覽。','Xác nhận không khớp. Hãy xem trước lại.'),
 FORBIDDEN:t('目前帳號沒有重設權限。','Tài khoản không có quyền đặt lại.'),
})[code]||t('未能確認重設結果，請重新讀取。','Chưa xác minh được kết quả. Hãy tải lại.');
function renderReset(){
 const box=get('[data-reset-dialog]'),p=resetPreview;if(!p||!box.open)return;
 const all=p.scope==='all',c=p.counts;
 const labels={plans:t('計畫','Kế hoạch'),documents:t('文件','Hồ sơ'),submitted:t('已送審','Đã gửi'),pending:t('待審','Chờ duyệt'),approved:t('已核准','Đã duyệt'),reports:t('校準／復測報告','Báo cáo hiệu chuẩn/kiểm tra lại'),photos:t('移除存取的照片','Ảnh bị thu hồi truy cập')};
 const list=p.pieces.map(r=>'<li><b>'+h((r.assetCode||r.id)+' · '+(r.mark||''))+'</b> · '+t('上次','Gần nhất')+' '+h(r.restore.calibratedAt||'—')+' · '+t('下次／效期','Tiếp theo/Hết hạn')+' '+h(r.restore.expiresAt||'—')+' · '+h(n(r.status))+'</li>').join('');
 box.innerHTML='<h3 id="'+modalId+'-reset-title">'+(all?t('全部校準重設','Đặt lại toàn bộ hiệu chuẩn'):t('重設最近一輪校準','Đặt lại đợt hiệu chuẩn gần nhất'))+'</h3>'+(all?'':'<p>'+t('整張計畫','Toàn bộ kế hoạch')+' · <code>'+h(p.planId)+'</code></p>')+'<p>'+t('會移除下列校準資料。設備、分類、週期與其他系統資料保留。','Xóa dữ liệu hiệu chuẩn dưới đây. Giữ nguyên thiết bị, phân loại, chu kỳ và dữ liệu hệ thống khác.')+'</p><ul>'+Object.entries(labels).map(([k,label])=>'<li>'+label+'：'+h(c[k])+'</li>').join('')+'</ul><h4>'+t('受影響設備及還原後日期','Thiết bị bị ảnh hưởng và ngày sau khôi phục')+' · '+p.pieces.length+'</h4><ul>'+list+'</ul><p role="status" data-reset-feedback></p><div class="rf-actions"><button type="button" class="rf-btn" data-reset-close>'+t('取消','Hủy')+'</button><button type="button" class="rf-btn cal-reset" data-reset-confirm>'+t('確認重設','Xác nhận đặt lại')+'</button></div>';
}
async function previewReset(id,button,planId){
 if(dirty)throw Error(t('請先儲存或放棄尚未儲存的內容。','Hãy lưu hoặc bỏ thay đổi chưa lưu trước.'));
 let p;
 try{p=await api({action:'resetPreview',id,planId});}
 catch(error){
  if([401,403,404].includes(error.http)||error.message==='REVISION')readFailure(error);
  if(!state)return;
  throw Error(resetIssue(error.message)+(error.blockers?.length?' '+error.blockers.map(b=>[b.assetCode,b.mark,b.planId].filter(Boolean).join(' · ')).join('；'):''));
 }
 if(!context.current())return;
 resetPreview=p;resetFocus=button;get('[data-reset-dialog]').showModal();renderReset();get('[data-reset-close]').focus();
}
async function confirmReset(button){
 const p=resetPreview;if(!p)return;
 busy=true;button.disabled=true;
 try{
  const all=p.scope==='all';
  const result=await api({action:'reset',...(all?{id:null}:{planId:p.planId}),revision:p.revision,token:p.token,confirm:all?'RESET all':'RESET round'});
  if(result.resetAppliedAtRevision!==p.revision+1)throw Error('READBACK');
  chosen=null;docFilter='';selected.clear();confirmation=null;get('[data-reset-dialog]').close();if(get('[data-piece-dialog]').open)get('[data-piece-dialog]').close();
  await sync();tell(t('校準資料已重設，設備仍保留。','Đã đặt lại dữ liệu hiệu chuẩn và giữ nguyên thiết bị.'));
 }catch(e){
  const target=get('[data-reset-feedback]');if(target)target.textContent=resetIssue(e.message);else tell(resetIssue(e.message));
  if(e.message==='REVISION'||e.message==='CONFIRM'||e.message==='BASELINE_UNVERIFIED'||e.message==='RESET_CHECKPOINT_UNVERIFIED'){button.disabled=true;return;}
  button.disabled=false;
 }finally{busy=false;}
}
async function act(button){
 let cmd;
 if(button.hasAttribute('data-create')){cmd={action:'newPlan',ids:[...selected]};}
 else if(button.dataset.branch){cmd={action:'branch',doc:button.dataset.source,kind:button.dataset.branch};}
 else if(button.hasAttribute('data-reset')||button.hasAttribute('data-reset-plan')){
   return button.dataset.resetPlan?previewReset(recordPiece?.id,button,button.dataset.resetPlan):previewReset(null,button);
 }else{
   const block=button.closest('[data-doc]'),d=detailDoc;
   if(!block||d?.id!==block.dataset.doc)throw Error('DOCUMENT');
   cmd={action:button.dataset.act,doc:d.id};
   if(cmd.action==='return'){cmd.reason=prompt(t('退回原因','Lý do trả về'));if(!cmd.reason)return;}
   if(cmd.action==='discard'&&!confirm(t('放棄這份草稿？','Bỏ bản nháp này?')))return;
   if(cmd.action==='approve')return;
   if(['save','submit'].includes(cmd.action)){const issue=draftIssue(d,block,cmd.action==='submit');if(issue)throw Error(issue);}
   if(cmd.action==='save'&&['initial','retest'].includes(d.kind)){
     cmd.rows=[];for(const f of block.querySelectorAll('[data-row]')){
       const id=f.dataset.row,photos=[...(d.rows.find(r=>r.id===id)?.photos||[])];
       const input=f.querySelector('[name=photos]');
       for(const file of input.files)photos.push(await upload(file,input));
       cmd.rows.push({id,date:f.querySelector('[name=day]').value,outcome:f.querySelector('[name=outcome]').value,photos});
     }
   }else if(cmd.action==='save'&&d.kind==='plan'){cmd.start=block.querySelector('[name=start]').value;cmd.end=block.querySelector('[name=end]').value;}
   else if(cmd.action==='save'&&d.kind==='retestRequest'){cmd.scheduled=block.querySelector('[name=scheduled]').value;cmd.scheduledEnd=block.querySelector('[name=scheduledEnd]').value;}
   else if(cmd.action==='save')cmd.reason=block.querySelector('textarea').value;
 }
 let response;
 try{response=await api(cmd);}catch(err){
   if([401,403,404].includes(err.http)){readFailure(err);return;}
   if(!err.http||err.http>=500)needsRead=true;
   const details={SCHEDULE:(tr('請核對預定復測日期，結束日期不可早於開始日期。','Kiểm tra ngày dự kiến; ngày kết thúc không được trước ngày bắt đầu.')),PERIOD:t('請核對計畫起迄日。','Kiểm tra thời gian kế hoạch.'),RATING_DATE:t('請核對每件的日期及判定。','Kiểm tra ngày và kết quả từng thiết bị.'),REVISION:t('資料已更新，請重新讀取。','Dữ liệu đã thay đổi. Hãy tải lại.'),FORBIDDEN:t('目前帳號沒有此權限。','Tài khoản không có quyền thực hiện.'),UNAVAILABLE:t('設備已被列入計畫或已不可選。','Thiết bị đã có trong kế hoạch hoặc không còn khả dụng.'),PHOTO_MISSING:t('找不到已上傳的證據照片。','Không tìm thấy ảnh minh chứng.')};
   throw Error(details[err.message]||err.message);
 }
 dirty=false;
 if(cmd.action==='newPlan'){
   stage='plan';chosen=response.doc;docFilter='';const u=new URL(location.href);u.searchParams.set(stageKey,stage);
   if(!window.ProcessDeliveryNavigation?.replaceDisplayURL?.(u))history.replaceState(history.state,'',u);
 }
 try{
   const returned=context.review&&cmd.action==='return';
   const expected={newPlan:'draft',save:'draft',submit:'pending',withdraw:'draft'}[cmd.action];
   if(returned&&(response.doc!==cmd.doc||response.revision!==state.revision+1))throw Error('READBACK');
   const doc=await sync({verify:expected?(cmd.doc||response.doc):null,reviewReceipt:returned?response:null,receipt:response});
   if(expected&&(!doc||doc.status!==expected||cmd.action==='save'&&!doc.saved))throw Error('READBACK');
   if(cmd.action==='save'&&doc.kind==='plan'&&(doc.start!==cmd.start||doc.end!==cmd.end))throw Error('READBACK');
   if(cmd.scheduled!==undefined&&(scheduleValue(doc.scheduled)!==cmd.scheduled||(cmd.scheduledEnd?scheduleValue(doc.scheduledEnd)!==cmd.scheduledEnd:!['',cmd.scheduled].includes(scheduleValue(doc.scheduledEnd)))))throw Error('READBACK');
   if(cmd.action==='save'&&cmd.reason!==undefined&&doc.reason!==cmd.reason.trim())throw Error('READBACK');
   if(cmd.rows&&!cmd.rows.every(row=>{const saved=doc.rows.find(r=>r.id===row.id);return saved&&saved.date===row.date&&saved.outcome===row.outcome&&row.photos.every(photo=>saved.photos.includes(photo));}))throw Error('READBACK');
 }catch(error){readFailure(error);if(state)needsRead=true;throw Error(t('站台已接受操作，請重新讀取以確認最新文件。','Hệ thống đã nhận thao tác. Hãy tải lại để xác minh hồ sơ.'));}
 const messages={return:t('已退回，待審清單已更新。','Đã trả về. Danh sách chờ duyệt đã cập nhật.'),newPlan:t('已建立計畫草稿，可填寫期間。','Đã tạo bản nháp. Bạn có thể điền thời gian kế hoạch.'),submit:t('已送審，等待核准。','Đã gửi, đang chờ duyệt.'),withdraw:t('已撤回，可編輯草稿。','Đã thu hồi, có thể sửa bản nháp.')};
 tell(messages[cmd.action]||t('已儲存','Đã lưu'));}
async function approve(button){
 const intent=confirmation,doc=detailDoc;
 if(!intent||intent.id!==doc?.id||doc.status!=='pending'||!allowed('approve')||!context.review||uncertain.has(doc.id))return;
 confirmation=null;
 if(intent.revision!==state.revision){renderDocs();notify(t('文件版本已更新，請重新核對。','Phiên bản đã thay đổi. Hãy kiểm tra lại.'),'check',true);return;}
 busy=true;const box=button.closest('.cal-confirm');box.setAttribute('aria-busy','true');for(const b of box.querySelectorAll('button'))b.disabled=true;
 button.textContent=t('核准中…','Đang duyệt…');
 const pending=t('核准中，正在等待站台確認。','Đang duyệt, chờ hệ thống xác nhận.');
 notify(pending);let accepted=false;
 try{
   const receipt=await api({action:'approve',doc:doc.id,revision:intent.revision,selfConfirmed:true});
   accepted=receipt.doc===doc.id&&receipt.revision===intent.revision+1;
   if(!accepted)throw Error('INVALID_RECEIPT');
   uncertain.set(doc.id,{revision:receipt.revision,ack:true,label:humanDoc(doc)});await sync({receipt});
   if(uncertain.has(doc.id))notify(t('尚未讀回核准狀態，請重新讀取。','Chưa xác minh được trạng thái, hãy tải lại.'),'check');
 }catch(error){
   if(error.message==='AUTHORITY_CHANGED'||[401,403,404].includes(error.http)){readFailure(error);return;}
   if(!accepted&&[400,409,422].includes(error.http)){
     if(error.message==='REVISION')needsRead=true;
     const details={FORBIDDEN:t('目前帳號沒有核准權限','Tài khoản không có quyền duyệt'),REVIEW:t('審核人或待審狀態不符','Người duyệt hoặc trạng thái không phù hợp'),REVISION:t('文件版本已變更','Phiên bản đã thay đổi'),DATE_LOCKED:t('設備已進入校準或日期已鎖定，請退回日期變更。','Thiết bị đang hiệu chuẩn hoặc ngày đã khóa. Hãy trả lại hồ sơ sửa ngày.'),PHOTO_MISSING:t('找不到報告照片','Thiếu ảnh của báo cáo'),MASTER_CHANGED:t('設備主檔已變更','Danh mục thiết bị đã thay đổi')};
     notify(t('未核准','Chưa duyệt')+' · '+(details[error.message]||error.message),'check');
   }else{
     if(!accepted)uncertain.set(doc.id,{revision:intent.revision,ack:false});
     notify(accepted?t('站台已接受核准，尚未讀回最新清單。請重新讀取。','Hệ thống đã nhận phê duyệt. Hãy tải lại danh sách để xác minh.'):t('核准結果待確認，請重新讀取。','Chưa xác nhận được kết quả duyệt. Hãy tải lại.'),'check');
   }
 }finally{busy=false;if(context.current()&&state){renderDocs();paintFeedback(true);selection();}}
}
function range(d){return '<label>'+t('期間起日','Từ ngày')+'<input name="start" type="date" value="'+h(d.start)+'"></label><label>'+t('期間迄日','Đến ngày')+'<input name="end" type="date" value="'+h(d.end)+'"></label>';}
const stageLabels=()=>context.review?[['review',n('review')]]:[['items',t('校準項目','Hạng mục hiệu chuẩn')],['plan',n('plan')],['initial',t('校準報告','Báo cáo hiệu chuẩn')],['failure',n('failure')]];
let stages=stageLabels();
const requested=new URL(location.href).searchParams.get(stageKey);
if(!context.review&&requested==='history'){
 const url=new URL(location.href);url.searchParams.set(stageKey,'items');
 if(!window.ProcessDeliveryNavigation?.replaceDisplayURL?.(url))history.replaceState(history.state,'',url);
}
let stage=stages.some(([key])=>key===requested)?requested:stages[0][0];
const inStage=(d,key)=>{
 if(key==='review')return d.status==='pending';
 if(!['draft','pending'].includes(d.status))return key==='failure'&&d.kind==='handling'&&d.status==='approved'&&!state.docs.some(x=>x.kind==='scrap'&&x.plan===d.plan&&x.ids.includes(d.ids[0]));
 return key==='initial'?['initial','retest'].includes(d.kind):key==='failure'?['failure','retestRequest','pauseRequest','scrapRequest','handling','scrap'].includes(d.kind):d.kind===key;
};
function stageCount(key){
 if(!state)return '';
 const count=Number.isSafeInteger(state.counts?.[key])?state.counts[key]:key==='items'?state.items.length:state.docs.filter(d=>inStage(d,key)).length;
 return (key==='items')?tr(count+' 件',count+' chiếc'):count;
}
function stageButton(key,label,i){
 const count=stageCount(key);
 return '<button type="button" data-stage="'+key+'" aria-current="'+(stage===key?'page':'false')+'" class="'+(i>=5?'rf-btn ':'')+(stage===key?'active':'')+'">'+(i<3?'<span class="rf-flow-number">'+(i+1)+'</span>':'')+h(label)+' <span class="rf-flow-count">'+count+'</span></button>';
}
function paintStage(){
 if(!context.review){
  get('[data-mold-stages]').innerHTML=stageButton('failure',n('failure'),8);
  for(const button of pane.querySelectorAll('.mold-step[data-stage]')){
   const key=button.dataset.stage;
   button.querySelector('[data-mold-stage-count]').textContent=stageCount(key);
   button.classList.toggle('active',stage===key);
   button.setAttribute('aria-current',stage===key?'page':'false');
  }
 }

 get('[data-items]').hidden=stage!=='items';get('[data-documents]').hidden=stage==='items';
 get('[data-doc-title]').textContent=stages.find(([key])=>key===stage)[1];
}
function moldFlow(){
 if(context.review)return '<p class="rf-subtle" data-mold-breadcrumb>'+tr('版本確認平台 › 例行檢查 › 模具檢查','Duyệt phiên bản › Kiểm tra định kỳ › Kiểm tra khuôn')+'</p>';
 const arrow='<span class="rf-flow-arrow step" aria-hidden="true">→</span>';
 const diagram=[['items',tr('檢查項目','Hạng mục kiểm tra'),tr('可選未到期件','Có thể chọn trước hạn')],['plan',tr('檢查計畫','Kế hoạch kiểm tra'),tr('送審並核准','Gửi và duyệt')],['initial',tr('檢查報告','Báo cáo kiểm tra'),tr('附照片，送審並核准','Kèm ảnh, gửi và duyệt')]];
 const step=([key,label,detail],i)=>'<button type="button" class="mold-step" data-stage="'+key+'"><span class="mold-step-title"><span class="rf-flow-number" aria-hidden="true">'+(i+1)+'</span><span>'+label+'</span><span class="rf-flow-count" data-mold-stage-count="'+key+'">'+stageCount(key)+'</span></span><small>'+detail+'</small></button>';
 const branch=(zh,vi)=>'<div>'+tr(zh,vi)+'</div>';
 return '<section class="cal-route mold-flow" aria-label="'+tr('檢查流程圖','Sơ đồ kiểm tra')+'"><h3>'+tr('檢查流程','Quy trình kiểm tra')+'</h3><div class="cal-route-main"><div class="mold-flow-steps">'+diagram.map(step).join(arrow)+'</div><span class="cal-route-arrow" aria-hidden="true">→</span><div data-outcomes><div class="cal-route-pass"><b>'+n('pass')+'</b>'+arrow+tr('結案','Kết thúc')+'</div><div class="cal-route-fail"><b>'+n('fail')+'</b>'+arrow+'<div class="mold-branches">'+branch('復測申請核准 ↩ 回報告（附照片）','Duyệt kiểm tra lại ↩ Về báo cáo (kèm ảnh)')+branch('停用申請核准 → 暫停使用；復測合格核准後恢復','Duyệt tạm ngưng → Ngừng dùng; dùng lại sau khi duyệt kết quả đạt')+branch('報廢申請核准 → 結案','Duyệt thanh lý → Kết thúc')+'</div></div></div></div></section><nav data-mold-stages class="mold-stages" aria-label="'+tr('工作頁籤','Các bước làm việc')+'"></nav>';
}
function shellMarkup(){return `
  <section class="ri-app rf-app piece-cal mold-inspection" data-i18n-skip="true">
    <header class="rf-calendar-hero"><div>
      <span>${t('例行品質管理','Quản lý chất lượng định kỳ')}</span><h2>${title()}</h2>
    </div><button type="button" class="rf-btn" data-reset hidden>${t('管理工具：全部校準重設','Quản trị: Đặt lại toàn bộ hiệu chuẩn')}</button></header>
    ${context.moduleNav()}
    <div class="rf-main rf-calendar">
      ${moldFlow()}
      <div class="ri-work-context">${(context.review)?'<button type="button" class="rf-btn" data-mold-destination>'+tr('返回例行模具檢查','Về kiểm tra khuôn định kỳ')+'</button>':''}<p class="rf-subtle" data-count></p>${('<button class="rf-btn" type="button" data-mold-recovery data-reread hidden>'+tr('重新讀取最新狀態','Tải lại trạng thái')+'</button>')}</div>
      <p role="status" class="rf-notice"></p>
      <section data-items class="ri-pick-work">
        <h3>${stages[0][1]}</h3>${('<div class="mold-scope-note"><span>'+tr('只列核准且已設共用頻率的模具。各件保留自己的到期日，也可提前排程；缺有效期限則待補設定，不能排程。','Chỉ liệt kê khuôn đã duyệt và có tần suất chung. Mỗi chiếc giữ hạn riêng và có thể lập lịch sớm; thiếu hạn thì chưa thể lập lịch.')+'</span><strong data-mold-totals></strong></div>')}
        <details data-filters ${matchMedia('(min-width:700px)').matches?'open':''}><summary>${t('篩選','Bộ lọc')}</summary><form></form></details>
        <div class="rf-calendar-toolbar"><b data-summary role="status"></b>
          <button class="rf-btn primary" type="button" data-create aria-describedby="${modalId}-selection-hint" disabled>${t('建立校準計畫','Lập kế hoạch hiệu chuẩn')}</button>
          <button class="rf-btn" data-clear disabled>${t('清除選取','Bỏ chọn')}</button>
          <p id="${modalId}-selection-hint" data-mold-selection-hint hidden></p>
        </div><section data-selection-details hidden><b data-selected-label></b><div data-selected-list class="cal-pieces"></div></section><div data-results class="rf-calendar-groups"></div><details data-archived hidden><summary></summary><div data-archived-list></div></details>
      </section>
      <dialog data-photo-dialog class="cal-record-dialog" aria-labelledby="${modalId}-photo-title">
        <header><h3 id="${modalId}-photo-title"></h3><form method="dialog"><button class="rf-btn" type="submit" data-close-photo></button></form></header>
        <p role="status"></p><div data-photo-content></div>
      </dialog>
      <dialog data-reset-dialog class="cal-record-dialog" aria-labelledby="${modalId}-reset-title"></dialog>
      <dialog data-piece-dialog class="cal-record-dialog" aria-labelledby="${modalId}-record-title">
      <header><div><h3 id="${modalId}-record-title" data-mold-record-title>${t('單件校準紀錄','Hồ sơ hiệu chuẩn từng thiết bị')}</h3><b data-record-identity></b></div><button class="rf-btn" type="button" data-close-record>${t('關閉','Đóng')}</button></header>
      <section class="cal-round-totals"><strong data-round-count></strong><small data-round-status></small></section><p class="rf-subtle" data-record-reset-rule hidden></p>
      <label>${t('查詢計畫編號或日期','Tìm mã kế hoạch hoặc ngày')}<input type="search" data-record-search></label><p role="status" data-record-reset-note></p><section data-cycle-list></section></dialog>
      <section data-documents><h3 data-doc-title></h3><div class="cal-feedback" data-review-feedback tabindex="-1" hidden><span role="status" aria-live="polite"></span><button type="button" class="rf-btn" data-reread hidden>${t('重新讀取最新狀態','Tải lại trạng thái')}</button></div><nav data-doc-tools class="rf-calendar-tools rf-work-states"></nav>
        <div data-doc-layout class="rf-layout">
          <section class="rf-panel rf-list-panel"><div data-docs class="rf-calendar-document-list"></div></section>
          <section class="rf-panel rf-detail-panel"><div class="rf-detail" data-doc-detail></div></section>
        </div>
      </section>
    </div>
  </section>`;}
pane.innerHTML=shellMarkup();
filters=get('form');results=get('[data-results]');documents=get('[data-docs]');summary=get('[data-summary]');message=get('.rf-notice');
paintStage();
const photoDialog=get('[data-photo-dialog]');
const photoContent=photoDialog.querySelector('[data-photo-content]');
let photoRequest=null,photoObjectURL=null;
function releasePhoto(){
 photoRequest?.abort();photoRequest=null;photoContent.replaceChildren();
 if(photoObjectURL){URL.revokeObjectURL(photoObjectURL);photoObjectURL=null;}
}
photoDialog.addEventListener('close',()=>{if(!photoDialog.open)releasePhoto();});
async function viewPhoto(link){
 releasePhoto();
 const request=new AbortController();photoRequest=request;
 const label=link.getAttribute('aria-label')||link.textContent.trim(),status=photoDialog.querySelector('[role=status]');
 photoDialog.querySelector('h3').textContent=label;
 photoDialog.querySelector('[data-close-photo]').textContent=t('關閉','Đóng');
 status.textContent=t('正在載入照片…','Đang tải ảnh…');
 link.focus({preventScroll:true});photoDialog.showModal();
 try{
   // Recheck access on every open, including when the browser already decoded this image.
   const response=await fetch(link.href,{cache:'no-store',signal:request.signal});
   if(!response.ok)throw Error('UNAVAILABLE');
   const blob=await response.blob();
   if(request.signal.aborted||!photoDialog.open||!context.current())return;
   const image=new Image();image.alt=label;photoObjectURL=URL.createObjectURL(blob);image.src=photoObjectURL;
   await image.decode();
   if(request.signal.aborted||!photoDialog.open||!context.current())return;
   photoContent.replaceChildren(image);status.textContent='';
 }catch{
   if(request.signal.aborted||!photoDialog.open||!context.current())return;
   releasePhoto();status.textContent=t('目前無法開啟這張照片。請關閉後重新整理紀錄。','Hiện không thể mở ảnh này. Hãy đóng và tải lại hồ sơ.');
 }
}
const recordDialog=get('[data-piece-dialog]');
recordDialog.addEventListener('close',()=>{const trigger=recordButton?.isConnected?recordButton:[...pane.querySelectorAll('[data-piece-record]')].find(b=>b.dataset.pieceRecord===recordPiece?.id);recordPiece=null;cycles=[];latestPlanByPiece={};trigger?.focus({preventScroll:true});recordButton=null;});
get('[data-record-search]').oninput=renderCycles;
filters.oninput=e=>{if(state)repaintFrom(e.target);};filters.onsubmit=e=>e.preventDefault();filters.onreset=e=>{e.preventDefault();for(const field of filters.querySelectorAll('input,select'))field.value='';if(filters.elements.scope)filters.elements.scope.value='all';if(state)repaintFrom(filters.querySelector('[type=reset]'));};
results.addEventListener('toggle',e=>{
 const detail=e.target,key=detail.dataset.moldMaster;
 if(key&&detail.isConnected){
  if(detail.open){
   expandedMolds.add(key);
   const pieces=detail.querySelector('[data-mold-pieces]');
   if(!pieces.children.length)pieces.innerHTML=(shownMolds.get(key)||[]).map(itemCard).join('');
  }else expandedMolds.delete(key);
 }else if(detail.dataset.expand&&detail.isConnected)detail.open?expanded.add(detail.dataset.expand):expanded.delete(detail.dataset.expand);
},true);
results.onchange=e=>{if(e.target.dataset.id){
 const control=e.target,anchor=control.closest('.cal-item');
 const restore=window.RoutineFQCUI?.keepListAnchor?.(anchor,()=>anchor,()=>control);
 control.checked?selected.add(control.dataset.id):selected.delete(control.dataset.id);selection();restore?.();
}};
get('[data-reset-dialog]').addEventListener('close',()=>{resetPreview=null;if(resetFocus?.isConnected)resetFocus.focus({preventScroll:true});resetFocus=null;});
get('[data-reset-dialog]').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
let dirty=false,needsRead=false;
function draftChanged(e){
 if(!detailDoc||!get('[data-doc-detail]').contains(e.target))return;
 const input=e.target;
 if(e.type==='change'&&replacementSiblings.has(input)&&input.files.length){
   const files=new DataTransfer();
   for(const file of [...replacementSiblings.get(input),...input.files])files.items.add(file);
   input.files=files.files;replacementSiblings.delete(input);
 }
 dirty=true;updateDraftControls();tell('');
}
pane.addEventListener('input',draftChanged);pane.addEventListener('change',draftChanged);
function mayDiscard(){
 if(dirty&&!confirm(t('要離開並放棄尚未儲存的內容嗎？','Rời trang và bỏ thay đổi chưa lưu?')))return false;
 dirty=false;return true;
}
pane.addEventListener('load',event=>{if(event.target.matches?.('.mold-reference-link img'))event.target.classList.add('mold-image-ready');},true);
pane.onclick=async e=>{
 const photo=e.target.closest('a[data-mold-reference], a.cal-evidence, [data-doc] a.rf-photo');
 if(photo&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&context.current()){
   e.preventDefault();viewPhoto(photo);return;
 }
 const b=e.target.closest('button');if(!b||busy||!context.current())return;
 if(b.hasAttribute('data-mold-destination')){
   if(needsRead||uncertain.size){tell(tr('請先重新讀取，確認前次操作。','Hãy tải lại để kiểm tra thao tác trước.'));return;}
   if(!mayDiscard())return;
   if(context.review)window.ProcessDeliveryNavigation?.navigate('quality-inspections',null,'quality');
   return;
 }
 if(b.hasAttribute('data-reset-close')){get('[data-reset-dialog]').close();return;}
 if(b.hasAttribute('data-reset-confirm')){await confirmReset(b);return;}
 if(b.hasAttribute('data-piece-record')){await openRecord(b);return;}
 if(b.hasAttribute('data-close-record')){recordDialog.close();return;}
 if(b.hasAttribute('data-confirm-approve')){await approve(b);return;}
 if(b.hasAttribute('data-cancel-approve')){confirmation=null;renderDocs();get('[data-act=approve]')?.focus({preventScroll:true});return;}
 if(b.dataset.act==='approve'){
   const d=detailDoc;
   if(!context.review||!d||d.status!=='pending'||!allowed('approve')||uncertain.has(d.id))return;
   confirmation={id:d.id,revision:state.revision};feedback=null;paintFeedback();renderDocs();
   const target=get('[data-confirm-approve]');target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});return;
 }
 if(b.hasAttribute('data-reread')||b.hasAttribute('data-refresh')){
   if(!needsRead&&!mayDiscard())return;
   busy=true;b.disabled=true;confirmation=null;if(context.review&&state){renderDocs();b.setAttribute('aria-busy','true');}try{await sync();needsRead=false;dirty=false;tell('');if(b.hasAttribute('data-reread')&&!uncertain.size&&feedback?.tone==='check')notify(t('已重新讀取，請核對最新文件。','Đã tải lại. Hãy kiểm tra hồ sơ mới nhất.'));}
   catch(error){readFailure(error);}finally{busy=false;b.disabled=false;b.removeAttribute('aria-busy');if(state){selection();if(context.review)renderDocs();else updateDraftControls();}}return;
 }
 if(b.dataset.riAction?.startsWith('module:')){context.switchTo(b.dataset.riAction.slice(7));return;}
 if(b.dataset.facet&&state){const f=filters.elements[b.dataset.facet];f.value=f.value===b.value?'':b.value;repaintFrom(b);return;}
 if(b.hasAttribute('data-open')||b.hasAttribute('data-back')||b.hasAttribute('data-doc-filter')){
   if(!mayDiscard())return;
   if(b.hasAttribute('data-doc-filter'))docFilter=b.dataset.docFilter;
   if(!state||needsRead)return;
   confirmation=null;chosen=b.dataset.open||null;detailDoc=null;detailContext=[];
   if(chosen){
    busy=true;renderDocs();
    try{
     const exact=await scopedRead({document:chosen},state.revision);
     detailDoc=checkDocument(exact,chosen);detailContext=exact.docs||[];addReadPieces(exact);
    }catch(error){chosen=null;detailDoc=null;detailContext=[];readFailure(error);}
    finally{busy=false;if(state)renderDocs();}
   }else renderDocs();
   const target=chosen?get('[data-back]'):b.hasAttribute('data-doc-filter')?get('[data-doc-filter="'+docFilter+'"]'):get('[data-open]');
   target?.focus({preventScroll:true});return;
 }
 if(b.dataset.stage){if(b.dataset.stage===stage||needsRead||uncertain.size||!mayDiscard())return;confirmation=null;chosen=null;detailDoc=null;detailContext=[];docFilter='';
   stage=b.dataset.stage;const url=new URL(location.href);url.searchParams.set(stageKey,stage);
   if(!window.ProcessDeliveryNavigation?.replaceDisplayURL?.(url))history.replaceState(history.state,'',url);
   paintStage();if(state){paintItems();renderDocs();}get('[data-stage="'+stage+'"]')?.focus({preventScroll:true});return;
 }
 if(!state)return;
 if(b.hasAttribute('data-clear')){selected.clear();renderRows();return;}
 if(!b.matches('[data-act],[data-branch],[data-create],[data-reset],[data-reset-plan]'))return;
 if(needsRead){tell(t('操作結果待核對，請先重新讀取。','Cần xác minh kết quả. Hãy tải lại trước.'));return;}
 busy=true;b.disabled=true;updateDraftControls();tell(t('處理中…','Đang xử lý…'));
 try{await act(b);}catch(err){if(b.hasAttribute('data-reset-plan'))get('[data-record-reset-note]').textContent=err.message;tell(err.message+(needsRead?' · '+((tr('請按「重新讀取最新狀態」','Chọn “Tải lại trạng thái”'))) :''));}finally{busy=false;if(b.isConnected)b.disabled=false;if(state){selection();updateDraftControls();}}
};
let pendingAnchor;
function anchorBeforeLanguage(){
 if(!state||pane.closest('[hidden]'))return;
 const anchorSelector='.mold-master,.cal-item,.rf-calendar-toolbar,.rf-status-filters';
 const candidates=[...pane.querySelectorAll(anchorSelector)];
 const onScreen=el=>el.getBoundingClientRect().bottom>0&&el.getBoundingClientRect().top<innerHeight;
 const anchor=candidates.find(el=>el.matches('.mold-master,.cal-item')&&onScreen(el))||candidates.find(onScreen);
 if(!anchor)return;
 const index=candidates.indexOf(anchor),top=anchor.getBoundingClientRect().top;
 return ()=>{const next=pane.querySelectorAll(anchorSelector)[index];
   if(!next?.isConnected)return;
   let scroller=next.parentElement;
   while(scroller&&scroller!==document.body&&!(scroller.scrollHeight>scroller.clientHeight&&/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement;
   const delta=next.getBoundingClientRect().top-top;
   if(scroller&&scroller!==document.body)scroller.scrollTop+=delta;else window.scrollBy({top:delta,behavior:'instant'});
 };
}
function languageChanged(){
 if(!state||!context.current())return;
 const restore=pendingAnchor||anchorBeforeLanguage();pendingAnchor=null;
 const focus=document.activeElement;
 const attr=focus?.closest('.piece-cal')&&['data-id','data-facet','name','data-stage'].find(a=>focus.hasAttribute(a));
 const masterFocus=focus?.matches('.mold-master>summary')?focus.parentElement.dataset.moldMaster:null;
 stages=stageLabels();
 const tmp=document.createElement('div');tmp.innerHTML=shellMarkup();
 for(const selector of ['.rf-calendar-hero>div','.rf-modules','.mold-flow','.mold-scope-note','[data-mold-breadcrumb]','[data-mold-destination]','.rf-flow-gate','[data-items]>h3','[data-filters]>summary','[data-create]','[data-clear]','[data-reset]','[data-refresh]','[data-mold-recovery]','[data-mold-record-title]','[data-close-record]']){
   const el=get(selector),fresh=tmp.querySelector(selector);if(el&&fresh)el.innerHTML=fresh.innerHTML;
 }
 get('[data-count]').textContent=context.review?n('review')+' · '+state.docs.filter(d=>d.status==='pending').length:t('設備主檔已核准單件','Thiết bị theo danh mục đã duyệt')+' · '+state.items.length;
 get('[data-record-search]').parentElement.firstChild.textContent=tmp.querySelector('[data-record-search]').parentElement.firstChild.textContent;
 if(recordPiece){get('[data-record-identity]').textContent=identity(recordPiece);renderCycles();}
 paintStage();paintItems();if(!dirty&&!busy)renderDocs();renderReset();
 if(attr){const el=[...pane.querySelectorAll('['+attr+']')].find(e=>e.getAttribute(attr)===focus.getAttribute(attr)&&(!focus.dataset.facet||e.value===focus.value));el?.focus({preventScroll:true});}
 else if(masterFocus)[...results.querySelectorAll('[data-mold-master]')].find(el=>el.dataset.moldMaster===masterFocus)?.querySelector('summary').focus({preventScroll:true});
 restore?.();if(restore)requestAnimationFrame(restore);
}
function canLeave(){return !busy&&!dirty&&!needsRead&&!uncertain.size&&!pane.querySelector('dialog[open]');}
function canSwitch(){
 if(busy||needsRead||uncertain.size||pane.querySelector('dialog[open]')){tell(tr('請先確認目前操作。','Hãy xác minh thao tác hiện tại trước.'));return false;}
 return mayDiscard();
}
async function resume(){
 busy=true;
 try{await sync();if(state)tell('');}
 catch(error){readFailure(error);}
 finally{busy=false;if(state){selection();updateDraftControls();}}
}
function dispose(){++gen;revokeView();pane.replaceChildren();}
return {dispose,captureLanguage:()=>{pendingAnchor=anchorBeforeLanguage();},languageChanged,stage:()=>stage,busy:()=>busy,canLeave,canSwitch,resume,ready:resume()};
}};
})();
