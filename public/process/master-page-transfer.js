// Page-owned workbook operations. Pure transforms: no fetch, storage or Save.
(function(host){
 'use strict';
 const FORMAT='PROCESS_OS_OWNED_MASTER_PAGE',VERSION=1,copy=value=>JSON.parse(JSON.stringify(value)),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),clean=value=>String(value??'').trim();
 const owner=page=>page==='LINES'?'LINES':page+'.catalog';
 function metadata(book){const sheet=book.Sheets['格式說明'];if(!sheet)return{};return Object.fromEntries(XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true}).filter(row=>row.length>1).map(row=>[clean(row[0]),clean(row[1])]));}
 function objectJSON(value){if(!value)return{};const parsed=JSON.parse(String(value));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('IMPORT_EXTRA_FIELDS_INVALID');return parsed;}
 function ownedLineRows(lines){const rows=host.LineStageExcel.rowsFor(lines),byCode=new Map(lines.map(line=>[line.code,line]));for(const row of rows){const line=byCode.get(row['線別']),stage=line.stages.find(value=>value.code===row['工段編號']),pick=(value,fields)=>Object.fromEntries(fields.filter(key=>Object.hasOwn(value,key)).map(key=>[key,value[key]]));row['工段啟用']=stage?(stage.active!==false):'';row['原始欄位JSON']=JSON.stringify({line:pick(line,['code','name']),stage:stage?pick(stage,['code','name','machine','assetNumber','operators','active']):null});}return rows;}
 function activeCell(value){
  if(value===true||clean(value).toUpperCase()==='TRUE')return true;
  if(value===false||clean(value).toUpperCase()==='FALSE')return false;
  if(clean(value)==='')return undefined;
  throw Error('IMPORT_STAGE_INVALID');
 }
 function ownedLines(sheet,activationEdits){const raw=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true});if(!raw.length)return[];const lines=host.LineStageExcel.parseRows(raw),headers=raw[0],column=key=>headers.indexOf(key),snapshotColumn=column('原始欄位JSON'),byCode=new Map(lines.map(line=>[line.code,line]));if(snapshotColumn<0)throw Error('IMPORT_SHEETS_REQUIRED');const fields={code:'工段編號',name:'工段名稱',machine:'設備',assetNumber:'固定資產編號',operators:'人數'};for(const row of raw.slice(1)){const line=byCode.get(clean(row[column('線別')]).toUpperCase());if(!line)continue;const snapshot=objectJSON(row[snapshotColumn]),stage=line.stages.find(value=>value.code===clean(row[column('工段編號')]).toUpperCase());const restore=(value,original,mapping)=>{if(!value||!original)return;for(const [key,label]of Object.entries(mapping)){const display=key==='operators'?(original[key]??''):(original[key]||'');if(String(row[column(label)]??'')===String(display)){if(Object.hasOwn(original,key))value[key]=copy(original[key]);else delete value[key];}}};
   if(stage&&column('工段啟用')>=0){
    const active=activeCell(row[column('工段啟用')]);
    if(active!==undefined&&(!snapshot.stage||active!==(snapshot.stage.active!==false))){
     stage.active=active;activationEdits.push(stage.code);
    }else if(snapshot.stage&&Object.hasOwn(snapshot.stage,'active'))stage.active=snapshot.stage.active;
    else delete stage.active;
   }
   restore(stage,snapshot.stage,fields);restore(line,snapshot.line,{code:'線別',name:'線別名稱'});}return lines;}
 function workbook(content,page,references=[]){
  if(!['AB','C','LINES'].includes(page))throw Error('SCOPE_INVALID');
  const book=XLSX.utils.book_new(),append=(rows,name)=>XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows),name);
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['格式識別',FORMAT],['格式版本',VERSION],['草稿所有權',owner(page)],['說明',page==='LINES'?'AB/C 是同一線別工段頁草稿的分區。匯入先留本機，存取草稿才保存。':'只包含本頁產品／類別；已核准線別工段參考不會被匯入修改。匯入先留本機。']]),'格式說明');
  if(page==='LINES'){for(const part of ['AB','C'])append(ownedLineRows(content[part].lines),part+' 線別與工段');}
  else{append(host.MasterPageExcel.productRows(content).map((row,index)=>({...row,'原始欄位JSON':JSON.stringify(Object.fromEntries(['code','name','category','line','specification','unit','stages'].filter(key=>Object.hasOwn(content.products[index],key)).map(key=>[key,content.products[index][key]])))})),'產品資料');append(host.MasterPageExcel.categoryRows({...content,products:[]}),'產品類別');append(host.LineStageExcel.rowsFor(references),'已核准線別參考');}
  return book;
 }
 function parseCatalog(book,page){
  const sheetName=page==='C'&&book.SheetNames.includes('SKU BTP')?'SKU BTP':book.SheetNames.includes('產品資料')?'產品資料':book.SheetNames[0],sheet=book.Sheets[sheetName];if(!sheet)throw Error('IMPORT_SHEETS_REQUIRED');
  const rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true}),start=rows.findIndex(row=>row.some(value=>/MÃ SẢN PHẨM|產品編號/i.test(String(value))));if(start<0)throw Error('IMPORT_PRODUCT_COLUMNS_REQUIRED');
  const headers=rows[start].map(clean),find=patterns=>headers.findIndex(value=>patterns.some(pattern=>pattern.test(value))),columns={category:find([/NHÓM SẢN PHẨM/i,/產品類別/]),code:find([/MÃ SẢN PHẨM/i,/產品編號/]),name:find([/TÊN SẢN PHẨM/i,/產品名稱/]),specification:find([/QUY CÁCH/i,/規格/]),unit:find([/ĐVT/i,/單位/]),line:find([/^LINE$/i,/線別/]),route:find([/製程路線/,/MÃ QUY TRÌNH/i]),extra:find([/其他資料JSON/])},stageColumns=headers.map((value,index)=>/CÔNG ĐOẠN/i.test(value)?index:-1).filter(index=>index>=0);
  const products=rows.slice(start+1).filter(row=>clean(row[columns.code])).map(row=>{const result={...objectJSON(row[columns.extra]),code:clean(row[columns.code]),name:clean(row[columns.name])||'待補',category:clean(row[columns.category])||'待補',line:(clean(row[columns.line])||(page==='C'?'C':'A')).toUpperCase(),stages:(stageColumns.length?stageColumns.map(index=>row[index]):clean(row[columns.route]).split(/[/→,，>]+/)).map(value=>clean(value).replace(/C-\s+/i,'C-').toUpperCase()).filter(Boolean)};for(const key of ['specification','unit'])if(columns[key]>=0)result[key]=clean(row[columns[key]]);const snapshotColumn=headers.indexOf('原始欄位JSON');if(snapshotColumn>=0){const original=objectJSON(row[snapshotColumn]);for(const key of ['code','name','category','line','specification','unit','stages']){const actual=row[columns[key==='stages'?'route':key]]??'',display=key==='stages'?(original.stages||[]).join(' → '):(original[key]||'');if(String(actual)===String(display)){if(Object.hasOwn(original,key))result[key]=copy(original[key]);else delete result[key];}}}return result;});
  const groupSheet=book.Sheets['產品類別'],categoryGroups=groupSheet?XLSX.utils.sheet_to_json(groupSheet,{defval:'',raw:true}).filter(row=>clean(row['產品類別'])).map(row=>({...objectJSON(row['其他資料JSON']),line:clean(row['線別']).toUpperCase(),name:clean(row['產品類別'])})):[];
  return{products,categoryGroups};
 }
 function parse(buffer,page,part='AB'){
  if(!['AB','C','LINES'].includes(page)||!['AB','C'].includes(part))throw Error('SCOPE_INVALID');
  const book=XLSX.read(buffer,{type:'array'}),info=metadata(book);
  if(info['格式識別']===FORMAT){if(Number(info['格式版本'])!==VERSION||info['草稿所有權']!==owner(page))throw Error('IMPORT_OWNER_MISMATCH');
   if(page==='LINES'){const content={},activationEdits={AB:[],C:[]};for(const scope of ['AB','C']){const sheet=book.Sheets[scope+' 線別與工段'];if(!sheet)throw Error('IMPORT_SHEETS_REQUIRED');content[scope]={lines:ownedLines(sheet,activationEdits[scope])};}return{complete:true,content,activationEdits};}
   if(!book.Sheets['產品資料']||!book.Sheets['產品類別'])throw Error('IMPORT_SHEETS_REQUIRED');const rows=XLSX.utils.sheet_to_json(book.Sheets['產品資料'],{header:1,defval:'',raw:true});return{complete:true,content:rows.length?parseCatalog(book,page):{products:[],categoryGroups:XLSX.utils.sheet_to_json(book.Sheets['產品類別'],{defval:'',raw:true}).filter(row=>clean(row['產品類別'])).map(row=>({...objectJSON(row['其他資料JSON']),line:clean(row['線別']).toUpperCase(),name:clean(row['產品類別'])}))}};
  }
  if(info['草稿所有權']||info['格式識別']&&![host.MasterPageExcel.FORMAT,host.LineStageExcel.FORMAT].includes(info['格式識別']))throw Error('IMPORT_OWNER_MISMATCH');
  if(info['匯出範圍']&&info['匯出範圍']!==(page==='LINES'?part:page))throw Error('IMPORT_OWNER_MISMATCH');
  if(page==='LINES'){if(info['格式識別']===host.MasterPageExcel.FORMAT)throw Error('IMPORT_OWNER_MISMATCH');const sheet=book.Sheets['線別與工段']||book.Sheets[book.SheetNames[0]],rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true});return{complete:info['格式識別']===host.LineStageExcel.FORMAT,partition:part,content:{[part]:{lines:host.LineStageExcel.parseRows(rows)}}};}
  if(info['格式識別']===host.LineStageExcel.FORMAT)throw Error('IMPORT_OWNER_MISMATCH');return{complete:info['格式識別']===host.MasterPageExcel.FORMAT,content:parseCatalog(book,page),legacyCombined:info['格式識別']===host.MasterPageExcel.FORMAT};
 }
 const productFields=['code','name','nameVi','category','line','unit','specification','stages','routeMode'],groupFields=['line','name','defaultStages'],lineFields=['code','name','stages'],stageFields=['code','name','machine','assetNumber','operators','active'];
 function identities(incoming,old,key,fields,merge=false){
  const byId=new Map(old.map(row=>[row.id,row])),byKey=new Map(old.map(row=>[key(row),row])),used=new Set();const result=incoming.map(row=>{
   const before=(typeof row.id==='string'&&byId.get(row.id))||byKey.get(key(row)),id=before?.id||crypto.randomUUID();if(used.has(id))throw Error('IMPORT_DUPLICATE_ID');used.add(id);
   const next={...copy(before||{}),...copy(row),id};if(before)for(const name of Object.keys(row))if(name!=='id'&&!fields.includes(name)&&!same(row[name],before[name]))throw Error('IMPORT_READONLY_FIELD');return next;
  });if(merge)return old.map(row=>result.find(next=>next.id===row.id)||copy(row)).concat(result.filter(row=>!byId.has(row.id)));return result;
 }
 function validate(page,value,references=[]){
  const ids=new Set(),check=(rows,key)=>{const keys=new Set();for(const row of rows){if(typeof row.id!=='string'||!row.id||ids.has(row.id)||!key(row)||keys.has(key(row)))throw Error('IMPORT_DUPLICATE_OR_INVALID_IDENTITY');ids.add(row.id);keys.add(key(row));}};
  if(page==='LINES'){const codes=new Set(),stages=new Set();for(const part of ['AB','C']){check(value[part].lines,row=>row.code);for(const line of value[part].lines){if(!/^[A-Za-z0-9_-]+$/.test(line.code)||!clean(line.name)||codes.has(line.code))throw Error('IMPORT_LINE_INVALID');codes.add(line.code);check(line.stages,row=>row.code);for(const stage of line.stages){if(!/^[A-Za-z0-9_-]+$/.test(stage.code)||!clean(stage.name)||stages.has(stage.code)||Object.hasOwn(stage,'active')&&typeof stage.active!=='boolean')throw Error('IMPORT_STAGE_INVALID');stages.add(stage.code);}}}return;}
  check(value.products,row=>row.code);check(value.categoryGroups,row=>JSON.stringify([row.line,row.name]));for(const product of value.products){const line=references.find(row=>row.code===product.line);if(!clean(product.code)||!clean(product.name)||!line||!Array.isArray(product.stages)||new Set(product.stages).size!==product.stages.length||product.stages.some(code=>!line.stages.some(row=>row.code===code)))throw Error('IMPORT_APPROVED_ROUTE_REQUIRED');const group=value.categoryGroups.find(row=>row.line===product.line&&row.name===product.category);if(product.routeMode==='group'&&(!Array.isArray(group?.defaultStages)||!same(product.stages,group.defaultStages)))throw Error('IMPORT_GROUP_ROUTE_MISMATCH');}
  for(const group of value.categoryGroups){const line=references.find(row=>row.code===group.line);if(!line||!clean(group.name)||group.defaultStages!==undefined&&group.defaultStages!==null&&(!Array.isArray(group.defaultStages)||new Set(group.defaultStages).size!==group.defaultStages.length||group.defaultStages.some(code=>!line.stages.some(row=>row.code===code))))throw Error('IMPORT_APPROVED_ROUTE_REQUIRED');}
 }
 function stage(before,parsed,page,references=[]){
  const next=copy(before);if(page==='LINES'){for(const part of parsed.partition?[parsed.partition]:['AB','C']){
   const source=parsed.content[part].lines,prior=before[part].lines,rows=identities(source,prior,row=>row.code,lineFields,!parsed.complete);for(const line of rows){const incoming=source.find(row=>row.id===line.id||row.code===line.code);if(!incoming)continue;const old=prior.find(row=>row.id===line.id);
    const edited=new Set(parsed.activationEdits?.[part]||[]);
    const stages=incoming.stages.map(stage=>{
     if(edited.has(stage.code))return stage;
     // Older workbooks and untouched exported cells may predate an approval. They cannot reactivate an existing row.
     const previous=old?.stages.find(row=>row.id===stage.id||row.code===stage.code);
     if(!previous)return stage;
     const next={...stage};delete next.active;return next;
    });
    line.stages=identities(stages,old?.stages||[],row=>row.code,stageFields,!parsed.complete);}next[part].lines=rows;
  }}else{next.products=identities(parsed.content.products,before.products,row=>row.code,productFields,!parsed.complete);next.categoryGroups=parsed.complete?identities(parsed.content.categoryGroups,before.categoryGroups,row=>JSON.stringify([row.line,row.name]),groupFields):copy(before.categoryGroups);}
  validate(page,next,references);return next;
 }
 function requirements(before,after,page){let create=false,remove=false;function rows(a,b,child){const old=new Map(a.map(row=>[row.id,row])),next=new Map(b.map(row=>[row.id,row]));for(const row of a)if(!next.has(row.id))remove=true;for(const row of b){const prior=old.get(row.id);if(!prior)create=true;else if(child)rows(prior.stages,row.stages);else for(const key of ['stages','defaultStages'])if(Array.isArray(prior[key])&&(!Array.isArray(row[key])||prior[key].some(value=>!row[key].includes(value))))remove=true;}}
  if(page==='LINES')for(const part of ['AB','C'])rows(before[part].lines,after[part].lines,true);else{rows(before.products,after.products);rows(before.categoryGroups,after.categoryGroups);}return{create,delete:remove};
 }
 host.MasterPageTransfer={FORMAT,VERSION,workbook,parse,stage,validate,requirements};
})(window);
