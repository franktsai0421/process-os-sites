const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const c={crypto:webcrypto};c.window=c;vm.createContext(c);for(const file of ['vendor/xlsx.full.min.js','line-stage-excel.js','master-page-excel.js','master-page-transfer.js'])vm.runInContext(fs.readFileSync('public/process/'+file,'utf8'),c,{filename:file});
const api=c.MasterPageTransfer,copy=value=>JSON.parse(JSON.stringify(value)),checks=[],run=(name,fn)=>{fn();checks.push(name);},bytes=book=>c.XLSX.write(book,{type:'array',bookType:'xlsx'});
const lines=[{id:'line-a',code:'A',name:'A',memo:'Preserved',stages:[{id:'s1',code:'A-1',name:'First',machine:'M1',assetNumber:'FA1',operators:2},{id:'s2',code:'A-2',name:'Second'}]}],before={products:[{id:'p1',code:'P1',name:'Product',nameVi:'Sản phẩm',line:'A',category:'Group',stages:['A-1'],specification:'10 mm',unit:'PCS',custom:'Preserved'}],categoryGroups:[{id:'g1',line:'A',name:'Group',defaultStages:['A-1']},{id:'g2',line:'A',name:'Empty',color:'blue'}]},topology={AB:{lines},C:{lines:[{id:'line-c',code:'C',name:'C',stages:[]}]}};
run('catalog owner workbook preserves complete current content and only exports approved lines as reference',()=>{const book=api.workbook(before,'AB',lines),parsed=api.parse(bytes(book),'AB');assert(!book.Sheets['線別與工段']);assert(book.Sheets['已核准線別參考']);assert.deepEqual(copy(api.stage(before,parsed,'AB',lines)),before);assert.throws(()=>api.parse(bytes(book),'C'),/OWNER_MISMATCH/);assert.throws(()=>api.parse(bytes(book),'LINES'),/OWNER_MISMATCH/);});
run('new catalog workbook retains omitted, null and blank optional product fields exactly',()=>{for(const product of [{id:'p',code:'P',name:'Name',category:'G',line:'A',stages:[]},{id:'p',code:'P',name:'Name',category:'G',line:'A',stages:[],specification:null,unit:''}]){const source={products:[product],categoryGroups:[]};assert.deepEqual(copy(api.stage(source,api.parse(bytes(api.workbook(source,'AB',lines)),'AB'),'AB',lines)),source);}});
run('one LINES workbook roundtrips both partitions, stable identities, metadata and order',()=>{const parsed=api.parse(bytes(api.workbook(topology,'LINES')),'LINES');assert.deepEqual(copy(api.stage(topology,parsed,'LINES')),topology);assert.throws(()=>api.parse(bytes(api.workbook(topology,'LINES')),'AB'),/OWNER_MISMATCH/);});
run('stage activation roundtrips exactly and only a deliberate XLSX cell change can re-enable an existing stage',()=>{
  const current=copy(topology),stages=current.AB.lines[0].stages;
  stages[0].active=false;
  stages.push({id:'s3',code:'A-3',name:'Third',active:true});
  function importWorkbook(book){return copy(api.stage(current,api.parse(bytes(book),'LINES'),'LINES'));}
  function editRows(book,change){
    const key='AB 線別與工段';
    const records=c.XLSX.utils.sheet_to_json(book.Sheets[key],{defval:'',raw:true});
    change(records);
    book.Sheets[key]=c.XLSX.utils.json_to_sheet(records);
    return book;
  }
  assert.deepEqual(importWorkbook(api.workbook(current,'LINES')),current);
  const stale=copy(current);stale.AB.lines[0].stages[0].active=true;
  assert.deepEqual(importWorkbook(api.workbook(stale,'LINES')),current);
  const withoutColumn=editRows(api.workbook(stale,'LINES'),rows=>{for(const row of rows)delete row['工段啟用'];rows[0]['工段名稱']='Renamed';});
  const oldResult=importWorkbook(withoutColumn);
  assert.equal(oldResult.AB.lines[0].stages[0].active,false);
  assert.equal(oldResult.AB.lines[0].stages[0].name,'Renamed');
  const legacy=importWorkbook(c.LineStageExcel.workbook(stale.AB.lines,'AB'));
  assert.deepEqual(legacy.C,current.C);
  const identities=rows=>rows.map(({id,code,active})=>({id,code,active}));
  assert.deepEqual(identities(legacy.AB.lines[0].stages),identities(stages));
  const deliberate=editRows(api.workbook(current,'LINES'),rows=>{rows[0]['工段啟用']=true;rows[1]['工段啟用']=false;});
  const expected=copy(current);expected.AB.lines[0].stages[0].active=true;expected.AB.lines[0].stages[1].active=false;
  assert.deepEqual(importWorkbook(deliberate),expected);
  const blank=editRows(api.workbook(current,'LINES'),rows=>{rows[0]['工段啟用']='';});
  assert.deepEqual(importWorkbook(blank),current);
  const malformed=editRows(api.workbook(current,'LINES'),rows=>{rows[0]['工段啟用']='maybe';});
  assert.throws(()=>importWorkbook(malformed),/IMPORT_STAGE_INVALID/);
});
run('legacy combined catalog file cannot write its line topology into catalog owner',()=>{const book=c.MasterPageExcel.workbook({...before,lines:[{code:'WRONG',name:'Unapproved',stages:[]}]},'AB'),parsed=api.parse(bytes(book),'AB');const next=api.stage(before,parsed,'AB',lines);assert.deepEqual(copy(next),before);assert.equal(Object.hasOwn(next,'lines'),false);assert.equal(parsed.legacyCombined,true);});
run('external Vietnamese product sheets merge by business code and preserve stable identity and absent metadata',()=>{const book=c.XLSX.utils.book_new();c.XLSX.utils.book_append_sheet(book,c.XLSX.utils.aoa_to_sheet([['MÃ SẢN PHẨM','TÊN SẢN PHẨM','NHÓM SẢN PHẨM','LINE','MÃ QUY TRÌNH'],['P1','New name','Group','A','A-1']]),'SKU BTP');const next=api.stage(before,api.parse(bytes(book),'AB'),'AB',lines);assert.equal(next.products[0].id,'p1');assert.equal(next.products[0].name,'New name');assert.equal(next.products[0].custom,'Preserved');assert.equal(next.products[0].specification,'10 mm');assert.equal(next.categoryGroups.length,2);});
run('legacy line file affects the selected partition but stays in the single LINES owner',()=>{const incoming=copy(lines);incoming[0].name='Imported A';const parsed=api.parse(bytes(c.LineStageExcel.workbook(incoming,'AB')),'LINES','AB'),next=api.stage(topology,parsed,'LINES');assert.equal(next.AB.lines[0].name,'Imported A');assert.deepEqual(copy(next.C),topology.C);assert.throws(()=>api.parse(bytes(c.LineStageExcel.workbook(incoming,'C')),'LINES','AB'),/OWNER_MISMATCH/);});
run('invalid or unapproved routes reject without mutating local source',()=>{const initial=JSON.stringify(before),parsed={complete:true,content:copy(before)};parsed.content.products[0].stages=['A-NOT-APPROVED'];assert.throws(()=>api.stage(before,parsed,'AB',lines),/APPROVED_ROUTE/);assert.equal(JSON.stringify(before),initial);});
run('duplicate product codes and cross-partition stage codes reject atomically',()=>{let parsed={complete:true,content:copy(before)};parsed.content.products.push({...parsed.content.products[0],id:'foreign'});assert.throws(()=>api.stage(before,parsed,'AB',lines),/DUPLICATE/);parsed={complete:true,content:copy(topology)};parsed.content.C.lines[0].stages=[{id:'foreign',code:'A-1',name:'Duplicate'}];assert.throws(()=>api.stage(topology,parsed,'LINES'),/STAGE_INVALID/);});
run('foreign file IDs never replace current business identities or restore unrelated historical entities',()=>{const parsed={complete:true,content:copy(before)};parsed.content.products[0].id='other-environment';let next=api.stage(before,parsed,'AB',lines);assert.equal(next.products[0].id,'p1');parsed.content.products[0].id='foreign-new';parsed.content.products[0].code='NEW';next=api.stage(before,parsed,'AB',lines);assert.notEqual(next.products[0].id,'foreign-new');assert.match(next.products[0].id,/^[0-9a-f-]{36}$/);});
run('supported field edits preserve unknown original fields and reject unsupported field rewrites',()=>{const parsed={complete:true,content:copy(before)};parsed.content.products[0].name='Updated';assert.equal(api.stage(before,parsed,'AB',lines).products[0].custom,'Preserved');parsed.content.products[0].custom='Rewrite';assert.throws(()=>api.stage(before,parsed,'AB',lines),/READONLY_FIELD/);});
run('empty complete owner files can explicitly clear local content; required delete/create capabilities are derived',()=>{const blank={products:[],categoryGroups:[]},next=api.stage(before,api.parse(bytes(api.workbook(blank,'AB',lines)),'AB'),'AB',lines);assert.deepEqual(copy(next),blank);assert.deepEqual(copy(api.requirements(before,next,'AB')),{create:false,delete:true});const added=copy(before);added.products.push({...copy(before.products[0]),id:'new',code:'NEW'});assert.deepEqual(copy(api.requirements(before,added,'AB')),{create:true,delete:false});});
run('group mode must match its imported default route',()=>{const parsed={complete:true,content:copy(before)};parsed.content.products[0].routeMode='group';parsed.content.categoryGroups[0].defaultStages=['A-2'];assert.throws(()=>api.stage(before,parsed,'AB',lines),/GROUP_ROUTE_MISMATCH/);});
console.log(JSON.stringify({status:'PASS',checks,scope:'real XLSX and pure owner transforms; no IO, persistence, browser or true data'},null,2));
