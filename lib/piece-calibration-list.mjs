import {listFacts,catalog,archivedPieces} from './piece-calibration.mjs';

import {addEquipmentReferences} from './piece-calibration-reference.mjs';

// The record decoder verifies the aggregate before applying this read-only projection.
// Keep every matching approved version so effective() still rejects an ambiguous master.
export function listMaster(raw,scope='list'){
 const c=JSON.parse(raw);
 if(c?.schemaVersion!==1||!Array.isArray(c.versions))return raw;
 return JSON.stringify({schemaVersion:1,activeVersionId:c.activeVersionId,
   ...((scope==='edit'||scope==='form')&&{calibrationApprovedDates:c.calibrationApprovedDates,calibrationUnavailable:c.calibrationUnavailable}),
   versions:c.versions.filter(v=>v.id===c.activeVersionId&&v.status==='approved')
    .map(({id,status,equipment,groups})=>({id,status,equipment,...((scope==='list'||scope==='form')&&{groups})}))});
}

// Preserve ledger order for legacy retest pairing and latest-round reset diagnostics.
export function workStages(docs){
 const scrapped=new Map();
 for(const d of docs)if(d.kind==='scrap'){
   if(!scrapped.has(d.plan))scrapped.set(d.plan,new Set());
   for(const id of d.ids)scrapped.get(d.plan).add(id);
 }
 const stageByDoc=new Map(),counts={plan:0,initial:0,failure:0,review:0};
 for(const d of docs){
   if(d.status==='pending')counts.review++;
   const open=['draft','pending'].includes(d.status);
   let stage;
   if(open&&d.kind==='plan')stage='plan';
   else if(open&&['initial','retest'].includes(d.kind))stage='initial';
   else if(open&&['failure','retestRequest','scrapRequest','handling','scrap'].includes(d.kind))stage='failure';
   else if(d.kind==='handling'&&d.status==='approved'&&!scrapped.get(d.plan)?.has(d.ids[0]))stage='failure';
   if(stage){stageByDoc.set(d.id,stage);counts[stage]++;}
 }
 return {stageByDoc,counts};
}

// Count saved attachments in open reports without expanding any photo objects.
function reportSummary(d){
 if(!['initial','retest'].includes(d.kind)||!['draft','pending'].includes(d.status))return {};
 return {photoCount:(d.rows||[]).reduce((total,row)=>total+(row.photos?.length||0),0)};
}

export function listDocuments(docs,{document,piece,review,verify,stage,stageByDoc}){
 const selected=document&&docs.find(d=>d.id===document);
 const plans=new Set(piece?docs.filter(d=>d.kind==='plan'&&d.ids.includes(piece)).flatMap(d=>d.ids):[]);
 return docs.flatMap(d=>{
   if(d===selected)return [detailedDocument(d)];
   const forPiece=piece&&d.ids.includes(piece);
   if(forPiece&&(d.status==='approved'||d.kind==='plan')){
     const {rows,events,...header}=detailedDocument(d);
     return [{...header,rows:rows.filter(r=>r.id===piece)}];
   }
   const parent=selected&&selected.plan===d.plan;
   const plan=d.kind==='plan'&&(parent||d.ids.some(id=>plans.has(id)));
   const timing=parent&&selected.kind==='retest'&&!selected.retestWindow&&d.ids.includes(selected.ids[0]);
   const queue=review?d.status==='pending':stage?stageByDoc.get(d.id)===stage||stage==='items'&&d.status==='approved'&&!d.ids.length:['pending','draft'].includes(d.status)||d.status==='approved'&&(d.kind==='handling'||!d.ids.length)||d.kind==='scrap';
   if(!queue&&!plan&&!timing&&!verify.has(d.id))return [];
   const {id,kind,status,ids}=d;
   return [{id,kind,status,ids,plan:d.plan,...(d.photoCount===undefined?reportSummary(d):{photoCount:d.photoCount}),...(status==='pending'&&{submitter:d.submitter}),
     ...(plan&&parent&&{start:d.start,end:d.end}),...(timing&&d.kind==='retestRequest'&&{scheduled:d.scheduled,scheduledEnd:d.scheduledEnd})}];
 });
}

function detailedDocument(d){
 const {id,flow,kind,plan,ids,status,saved,start,end,scheduled,scheduledEnd,retestWindow,reason,submitter,review}=d;
 const events=d.events?.map(({id,name,at,action,reason})=>({id,name,at,action,reason}));
 const rows=(d.rows||[]).map(({id,date,expiresAt,outcome,photos,retestTiming,equipmentReference})=>({id,date,expiresAt,outcome,photos,retestTiming,...(equipmentReference&&{equipmentReference})}));
 return {id,flow,kind,plan,ids,status,saved,start,end,scheduled,scheduledEnd,retestWindow,reason,submitter,review,events,rows};
}

// The ledger aggregate is one integrity-protected object. Its bytes must be read in
// full. Drop non-display fields before expanding any nested immutable body handles.
export function solePendingPlan(docs){
 let plan=null;
 for(const doc of docs)if(doc.status==='pending'){
   if(plan||doc.kind!=='plan')return null;
   plan=doc.id;
 }
 return plan;
}
export function listLedger(raw,document,piece,labelsOnly=false,reportQueue='all',prepareCatalog=false){
 const ledger=JSON.parse(raw);
 if(ledger?.schema!==1||!['plans','docs','retired','audit'].every(k=>Array.isArray(ledger[k])))return raw;
 // Other steps only need their counts and labels. Never walk report rows for those headers.
 if(prepareCatalog)document=solePendingPlan(ledger.docs);
 const summary=d=>reportQueue==='all'||reportQueue==='pending'&&d.status==='pending'?reportSummary(d):{};
 if(labelsOnly&&!document&&!piece){
   const docs=ledger.docs.map(d=>({id:d.id,plan:d.plan,kind:d.kind,status:d.status,ids:d.ids,...summary(d),...(d.status==='pending'&&{submitter:d.submitter})}));
   return JSON.stringify({schema:1,plans:[],docs,retired:ledger.retired.map(({id})=>({id})),audit:[]});
 }
 const result=r=>({id:r.id,outcome:r.outcome,date:r.date,expiresAt:r.expiresAt});
 const selected=document&&ledger.docs.find(d=>d.id===document);
 const docs=ledger.docs.map(d=>{
   if(d===selected)return detailedDocument(d);
   if(piece&&d.ids.includes(piece)&&(d.status==='approved'||d.kind==='plan')){
     const detail=detailedDocument(d);
     delete detail.events;
     return {...detail,rows:detail.rows.map(r=>r.id===piece?r:result(r))};
   }
   const parent=selected&&selected.plan===d.plan;
   return {id:d.id,kind:d.kind,flow:d.flow,ids:d.ids,status:d.status,plan:d.plan,
     ...summary(d),rows:d.status==='approved'?(d.rows||[]).map(result):[],
     ...(d.status==='pending'&&{submitter:d.submitter}),
     ...(parent&&d.kind==='plan'&&{start:d.start,end:d.end}),
     ...(parent&&selected.kind==='retest'&&d.kind==='retestRequest'&&{scheduled:d.scheduled,scheduledEnd:d.scheduledEnd})};
 });
 const plans=ledger.plans.map(p=>({pieces:p.pieces.map(({id,stage})=>({id,stage}))}));
 const retired=ledger.retired.map(({id,date,reason,reviewer,history})=>({id,date,reason,reviewer,
   history:piece===id?history:history?.map(e=>({id:e.id,kind:e.kind,reviewedFlow:e.reviewedFlow,result:e.result&&result(e.result)}))}));
 return JSON.stringify({schema:1,plans,docs,retired,audit:[]});
}

export function reviewCatalog(items,archive,docs,document){
 const needed=new Set(docs.flatMap(d=>d.ids));
 const detailed=new Set(docs.find(d=>d.id===document)?.ids||[]);
 const labels=new Map();
 const key=r=>JSON.stringify([r.assetCode,r.mark].map(v=>String(v||'').trim().toUpperCase()));
 for(const r of [...items,...archive])labels.set(key(r),(labels.get(key(r))||0)+1);
 function project(rows){
   return rows.filter(r=>needed.has(r.id)).map(r=>{
     const {id,assetCode,mark,name,nameVi,missingMaster}=r;
     return {...(detailed.has(id)?r:{id,assetCode,mark,name,nameVi,missingMaster}),ambiguous:labels.get(key(r))>1};
   });
 }
 return {items:project(items),archive:project(archive)};
}

// Queue rows display piece labels. Only an open document shows eligibility and dates.
export function reviewFacts(ledger,docs,document,today){
 const detailed=new Set(docs.find(d=>d.id===document)?.ids||[]);
 const retired=new Set(ledger.retired.map(r=>r.id));
 const details=detailed.size?listFacts(ledger,today,detailed):null;
 return r=>detailed.has(r.id)?details(r):{retirement:retired.has(r.id)};
}

// Both normal reads and the verified post-commit readback use the same projection.
export function calibrationView({ledger,master,today,list,review,stage,document,piece,docs,stages,revision,actions}){
 const work=!!stage&&stage!=='items';
 const facts=review||work?reviewFacts(ledger,docs,document,today):list?listFacts(ledger,today):undefined;
 const items=catalog(ledger,master,today,facts),archive=archivedPieces(ledger,master,items);
 if(list){
   const selected=piece&&items.find(r=>r.id===piece);
   if(selected&&!docs.some(d=>d.status==='approved'&&d.ids.includes(piece))){
     selected.history=ledger.retired.find(r=>r.id===piece)?.history;
   }
   for(const item of archive)if(item.id!==piece)delete item.history;
   if(piece)for(const item of [...items,...archive])if(item.id===piece&&item.history){
     item.history=item.history.filter(event=>!event.result||event.result.id===piece);
   }
 }
 const catalogView=review||work?reviewCatalog(items,archive,docs,document):{items,archive};
 if(!review&&!work)addEquipmentReferences(catalogView,master);
 else if(document)addEquipmentReferences(catalogView,master,new Set(docs.find(d=>d.id===document)?.ids||[]));
 return {revision,actions,...catalogView,...(stages&&{stage,counts:{...stages.counts,items:items.length}}),docs,today,photoUploadAllowed:actions.includes('save')};
}
