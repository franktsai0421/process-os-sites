(function(host){
 'use strict';
 const create=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const cloneHistory=value=>JSON.parse(JSON.stringify(value));
 const date=value=>host.VersionDraftUI.date(value);
 const t=key=>host.VersionDraftUI.t(key);
  const approvedPageCaches=new WeakMap();
  function createApprovedHistory(options){
    const {root,shell,client}=options;
    if(!root||!shell||!client?.approvedHistory||!client?.approvedVersion)throw Error('APPROVED_HISTORY_ADAPTER_REQUIRED');
    client.useAccessResultGuard?.();
    const sync=host.ProcessSync,actor=sync?.identity,epoch=sync?.identityGeneration?.(),delivery=sync?.captureDelivery?.();
    const owner=()=>root.isConnected&&shell.isConnected&&root.contains(shell)&&actor===host.ProcessSync?.identity&&!!actor?.id&&Number.isSafeInteger(epoch)&&epoch>=0&&epoch===host.ProcessSync?.identityGeneration?.()&&!host.ProcessSync?.requiresReload&&delivery!=null&&host.ProcessSync?.isCurrentDelivery?.(delivery)===true&&client.isRuntimeCurrent?.()!==false&&options.isCurrent()===true;
    const allowed=()=>owner()&&client.permission('view')===true&&client.permission('history')===true;
    let cache=approvedPageCaches.get(client);
    if(!cache||cache.actor!==actor||cache.epoch!==epoch||cache.key!==options.cacheKey||host.ProcessSync?.isCurrentDelivery?.(cache.delivery)!==true){cache={actor,epoch,delivery,key:options.cacheKey,rows:new Map(),cursor:null,loaded:false,revision:-1};approvedPageCaches.set(client,cache);}
    options.empty?.remove();
    const choice=create('select','');choice.id=options.selectId;choice.dataset.vdApprovedChoice='true';
    const old=shell.querySelector('.vd-choice select');if(old){old.before(choice);old.remove();}else shell.querySelector('.vd-choice')?.append(choice);
    const notice=create('p','vd-approved-notice');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');shell.querySelector('.vd-card')?.append(notice);
    const display=create('section','vd-approved-view');display.setAttribute('data-vd-approved-view','true');display.hidden=true;shell.after(display);
    const title=shell.querySelector('.vd-top h3');let currentTitle=title?.textContent,sequence=0,retired=false,loading=false,blocking=options.initialBlocked===true,selected=null,data=null,hidden=[];
    const live=()=>!retired&&owner();
    const canChoose=()=>options.canChoose()===true;
    const text=(zh,vi)=>document.documentElement.lang==='vi'?vi:zh;
    const hideWorking=()=>{if(hidden.length)return;const nodes=[];let child=shell;while(child&&child!==root){for(const sibling of child.parentElement?.children||[])if(sibling!==child&&sibling!==display)nodes.push(sibling);child=child.parentElement;}const card=shell.querySelector('.vd-card');nodes.push(...[...shell.children].filter(n=>!n.matches('.vd-heading,.vd-card')),...[...(card?.children||[])].filter(n=>!n.matches('.vd-top')&&n!==notice));hidden=[...new Set(nodes)].map(n=>[n,n.hidden]);for(const [node]of hidden)node.hidden=true;};
    const restoreWorking=()=>{for(const [node,wasHidden]of hidden)node.hidden=wasHidden;hidden=[];display.hidden=true;display.replaceChildren();if(title)title.textContent=currentTitle;};
    function paint(){
      choice.replaceChildren();const option=(value,label)=>{const node=create('option','',label);node.value=value;choice.append(node);};
      option('',options.currentLabel?.()||text('當前草稿','Bản nháp hiện tại'));
      for(const row of cache.rows.values())option(row.id,`${options.versionLabel?.(row)||'V'+row.number} · ${text('已核准 · 唯讀','Đã duyệt · chỉ đọc')} · ${date(row.approvalEvidence.approvedAt)}`);
      if(cache.cursor)option('__more',text('載入更多已核准版本…','Xem thêm phiên bản đã duyệt…'));
      if(blocking&&!selected)option(loading?'__loading':'__blocked',text(loading?'正在載入版本…':'請重新選擇當前草稿',loading?'Đang tải phiên bản…':'Chọn lại bản nháp hiện tại'));
      choice.value=blocking&&loading?'__loading':selected?.id||(blocking?'__blocked':'');choice.setAttribute('aria-label',text('已核准版本／當前草稿','Phiên bản đã duyệt / bản nháp hiện tại'));choice.disabled=!live()||!allowed()||!canChoose();
      if(blocking&&title)title.textContent=selected?`V${selected.number} · ${text('已核准 · 唯讀','Đã duyệt · chỉ đọc')}`:text(loading?'正在載入版本…':'請重新選擇當前草稿',loading?'Đang tải phiên bản…':'Chọn lại bản nháp hiện tại');
    }
    const erase=()=>{if(retired)return;options.onBoundary();options.onDenied?.();sequence++;blocking=true;loading=false;selected=null;data=null;cache.rows.clear();cache.cursor=null;cache.loaded=false;hideWorking();display.hidden=true;display.replaceChildren();notice.textContent=text('權限或頁面已變更，請重新開啟核對。','Quyền hoặc trang đã thay đổi. Hãy mở lại và kiểm tra.');paint();};
    const invalidate=()=>{if(!live()||!allowed())erase();else paint();};
    const events=['process-delivery-invalidated','process-sync-status','pagehide'];
    const onPageHide=()=>erase();for(const event of events)host.addEventListener(event,event==='pagehide'?onPageHide:invalidate);
    const unwatch=client.watchApprovedAccess(invalidate);
    function retire(){if(retired)return;retired=true;sequence++;unwatch();for(const event of events)host.removeEventListener(event,event==='pagehide'?onPageHide:invalidate);restoreWorking();display.remove();}
    const begin=()=>{if(!live())throw Error('APPROVED_HISTORY_SUPERSEDED');loading=true;const ticket=++sequence;return()=>live()&&ticket===sequence;};
    const authority=result=>{if(!allowed()||!Number.isSafeInteger(result?.revision)||result.revision<cache.revision||!['view','edit','save','submit','withdraw','approve','return','history','delete'].every(key=>typeof result.permissions?.[key]==='boolean')||result.permissions.view!==true||result.permissions.history!==true)throw Error('APPROVED_HISTORY_AUTHORITY_REQUIRED');cache.revision=result.revision;};
    const evidence=e=>e&&typeof e.approvedAt==='string'&&Number.isFinite(Date.parse(e.approvedAt))&&(e.kind==='legacy-approval'&&e.caseId===null&&e.savedId===null||e.kind==='approved-case'&&typeof e.caseId==='string'&&!!e.caseId&&typeof e.savedId==='string'&&!!e.savedId.trim()&&typeof e.approvedBy==='string'&&!!e.approvedBy.trim());
    const validRow=row=>row&&typeof row.id==='string'&&!!row.id&&!row.id.startsWith('shared-')&&!['__more','__blocked','__loading'].includes(row.id)&&Number.isSafeInteger(row.number)&&row.number>=1&&['approved','superseded'].includes(row.status)&&evidence(row.approvalEvidence)&&(row.approvalEvidence.kind!=='approved-case'||row.approvalEvidence.caseId===row.id||options.validateProjectedIdentity?.(row)===true)&&(!['legacy-ab:','legacy-master-page:','legacy-routine-page:'].some(prefix=>row.id.startsWith(prefix))||options.validateProjectedIdentity?.(row)===true);
    const message=error=>text('無法讀取版本','Không đọc được phiên bản')+' · '+String(error?.message||error);
    async function load(){if(loading||!live()||!canChoose())return;const current=begin();try{notice.textContent=text('載入中…','Đang tải…');authority(await client.permissions({isCurrent:current,requireAcceptedAccess:true}));if(!current())return;const result=await client.approvedHistory({versionBefore:cache.cursor||''},{isCurrent:current});if(!current())return;authority(result);const rows=result.versions;if(result.approvedOnly!==true||!rows||!Array.isArray(rows.rows)||rows.rows.length>20||!rows.rows.every(validRow)||new Set(rows.rows.map(row=>row.id)).size!==rows.rows.length||!Number.isSafeInteger(rows.total)||rows.total<rows.rows.length||!(rows.next===null||typeof rows.next==='string'&&!!rows.next)||rows.next&&rows.next===cache.cursor)throw Error('APPROVED_HISTORY_INVALID');for(const row of rows.rows)cache.rows.set(row.id,cloneHistory(row));cache.cursor=rows.next;cache.loaded=true;notice.textContent=rows.total?'':text('尚無已核准版本','Chưa có phiên bản đã duyệt');}catch(error){if(current())notice.textContent=message(error);}finally{if(current()){loading=false;paint();options.onIdle?.();}}}
    function renderSnapshot(){if(!live()||!allowed()||!selected||!data)return;display.hidden=false;display.replaceChildren();const hint=create('p','',text('唯讀。請於同一篩選欄選擇當前草稿切回。','Chỉ đọc. Chọn bản nháp hiện tại trong cùng bộ lọc để quay lại.'));display.append(hint,create('p','',`${selected.approvalEvidence.approvedBy||''} · ${date(selected.approvalEvidence.approvedAt)}`));options.renderSnapshot(display,cloneHistory(data),()=>live()&&allowed()&&!!selected&&!loading);}
    async function choose(id,fromApprovedCase=false){
      if(!live())return;if(!canChoose()){paint();return;}if(id==='__more')return load();if(['__loading','__blocked'].includes(id)||id&&!cache.rows.has(id)&&!fromApprovedCase){paint();return;}
      if(typeof id!=='string'||fromApprovedCase&&!id)return;
      options.onBoundary();blocking=true;const current=begin();hideWorking();display.hidden=true;display.replaceChildren();selected=null;data=null;paint();
      try{notice.textContent=text('載入中…','Đang tải…');if(!id){const permission=await client.permissions({isCurrent:current,requireAcceptedAccess:true});if(!current())return;authority(permission);blocking=false;loading=false;retire();options.renderCurrent();document.querySelector('#'+options.selectId)?.focus({preventScroll:true});return;}
        const result=await client.approvedVersion(id,{isCurrent:current});if(!current())return;authority(result);const value=result.version;if(result.approvedOnly!==true||!validRow(value)||value.id!==id||!options.validateSnapshot(value.snapshot))throw Error('APPROVED_HISTORY_INVALID');selected=cloneHistory(value);cache.rows.set(value.id,cloneHistory({id:value.id,number:value.number,status:value.status,approvalEvidence:value.approvalEvidence,...(options.validateProjectedIdentity?.(value)===true?{sourceScope:value.sourceScope,sourceVersionId:value.sourceVersionId}:{})}));data=cloneHistory(value.snapshot);loading=false;notice.textContent='';renderSnapshot();
      }catch(error){if(current()){selected=null;data=null;blocking=true;display.hidden=true;display.replaceChildren();notice.textContent=message(error);}}finally{if(current()){loading=false;paint();}}
    }
    choice.onfocus=()=>{if(!cache.loaded)return load();};choice.onchange=()=>choose(choice.value);
    const view={retire,refreshControls(){if(live())paint();},openVersion:id=>choose(id,true),get selectedId(){return selected?.id||'';},get historical(){return blocking||!!selected;},get reading(){return loading;},get blocked(){return blocking||!live();},relabel(){if(!live())return;shell.refreshLabels?.();if(!blocking)currentTitle=title?.textContent;paint();if(selected)renderSnapshot();}};
    shell.refreshHistoryLabels=paint;if(blocking){hideWorking();notice.textContent=text('請重新選擇當前草稿','Chọn lại bản nháp hiện tại');}paint();return view;
  }
  // Read-only field renderer for explicit module schemas. Data, labels and media
  // come solely from the selected snapshot and the adapter's immutable route.
  function renderApprovedCollections(target,snapshot,{collections,fields,mediaURL,mediaFields=[]},current){
    const text=(zh,vi)=>document.documentElement.lang==='vi'?vi:zh;
    const label=key=>fields[key]?.[document.documentElement.lang==='vi'?1:0]||key;
    function value(node,data,key,ancestors=[]){
      if(data==null){node.append(create('span','','—'));return;}
      if(typeof data!=='object'){node.append(create('span','',typeof data==='boolean'?text(data?'是':'否',data?'Có':'Không'):String(data)));return;}
      if(['photos','mediaItems','standardPhotos','methodPhotos',...mediaFields].includes(key)){for(const photo of Array.isArray(data)?data:[]){const url=mediaURL?.(photo);if(!url){node.append(create('p','',text('此歷史圖片無法讀取','Không đọc được ảnh lịch sử này')));continue;}const img=create('img','');img.loading='lazy';img.alt=photo.name||text('歷史圖片','Ảnh lịch sử');img.src=url;img.onerror=()=>{if(!current())return;img.onerror=null;img.hidden=true;img.after(create('p','',text('此歷史圖片無法讀取','Không đọc được ảnh lịch sử này')));};node.append(img);}return;}
      if(Array.isArray(data)){const list=create('ol','');for(const row of data){const item=create('li','');value(item,row,'',ancestors);list.append(item);}node.append(list);return;}
      const list=create('dl','');for(const [field,item]of Object.entries(data)){if(field==='equipmentSnapshot'&&data.equipmentId&&item?.id!==data.equipmentId){list.append(create('dt','',label(field)),create('dd','',text('此版本未保存相符設備','Phiên bản này không lưu thiết bị phù hợp')));continue;}const dd=create('dd','');value(dd,item,field,[...ancestors,key]);list.append(create('dt','',label(field)),dd);}node.append(list);
    }
    for(const key of collections){const section=create('section','vd-approved-collection'),rows=snapshot[key],heading=create('h3','',`${label(key)} · ${rows.length}`),searchLabel=create('label','',text('搜尋','Tìm kiếm')),search=create('input',''),area=create('div',''),nav=create('nav','vd-pages'),prev=create('button','button ghost',t('prev')),next=create('button','button ghost',t('next')),count=create('span','');let page=0,query='';search.setAttribute('type','search');search.setAttribute('aria-label',text('搜尋','Tìm kiếm')+' · '+label(key));searchLabel.append(search);prev.type=next.type='button';nav.append(prev,count,next);section.append(heading,searchLabel,area,nav);target.append(section);
      function paintRows(){if(!current())return;const filtered=rows.filter(row=>!query||JSON.stringify(row).toLocaleLowerCase().includes(query.toLocaleLowerCase()));page=Math.min(page,Math.max(0,Math.ceil(filtered.length/10)-1));area.replaceChildren();for(const row of filtered.slice(page*10,page*10+10)){const detail=create('details',''),summary=create('summary','',row.code||row.nameZh||row.nameVi||row.name||row.title||row.id||text('資料','Dữ liệu')),body=create('div','');detail.append(summary,body);detail.ontoggle=()=>{if(!current()||!detail.open||body.children.length)return;value(body,row,key);};area.append(detail);}if(!filtered.length)area.append(create('p','',t('none')));count.textContent=`${page+1} / ${Math.max(1,Math.ceil(filtered.length/10))} · ${filtered.length}`;prev.disabled=page===0;next.disabled=(page+1)*10>=filtered.length;}
      search.oninput=event=>{if(!current()||event.isComposing)return;query=search.value;page=0;paintRows();};search.oncompositionend=search.oninput;prev.onclick=()=>{if(current()){page--;paintRows();}};next.onclick=()=>{if(current()){page++;paintRows();}};paintRows();
    }
  }

 host.ProcessCanvasHistory={createApprovedHistory,renderApprovedCollections};
})(window);
