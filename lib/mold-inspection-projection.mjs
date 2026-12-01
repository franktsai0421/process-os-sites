import {moldCatalog} from './mold-inspection.mjs';

const masterView=(control,ids,pending)=>{
 if(control==null)return {schemaVersion:1,activeVersionId:null,versions:[]};
 if(control.schemaVersion!==1||!Array.isArray(control.versions))throw Error('MASTER');
 const needed=new Set([control.activeVersionId,...ids]);
 const workflow=pending&&control.workflow?{
  pendingId:control.workflow.pendingId,
  cases:(control.workflow.cases||[]).filter(c=>c.id===control.workflow.pendingId)
   .map(({id,status,before,content})=>({id,status,before,content})),
 }:undefined;
 return {
  schemaVersion:control.schemaVersion,activeVersionId:control.activeVersionId,
  versions:control.versions.filter(v=>v&&
     (needed.has(v.id)||pending&&v.status==='pending')).map(v=>({id:v.id,status:v.status,snapshot:v.snapshot})),
  ...(workflow&&{workflow}),
 };
};
export function moldMasterProjection(raw,ledger,mode,planId){
 const control=JSON.parse(raw);
 const selected=mode==='reset'?(ledger.plans||[]).filter(p=>planId===undefined||p.id===planId):[];
 const affected=new Set(selected.flatMap(p=>p.pieces.map(x=>x.id)));
 const ids=mode==='reset'?ledger.plans.flatMap(p=>p.pieces.filter(x=>affected.has(x.id)&&x.baseline?.version).map(x=>x.baseline.version)):[];
 return JSON.stringify(masterView(control,ids,mode==='reset'));
}
export const moldHeader=d=>{
 const {rows,events,reason,...header}=d;
 return {...header,photoCount:(rows||[]).reduce((n,r)=>n+(r.photos?.length||0),0)};
};
export function moldPendingCount(ledger){return ledger.docs.filter(d=>d.status==='pending').length;}
export function moldDocSelection(ledger,id,kind){
 if(!id)return null;
 const d=ledger.docs.find(doc=>doc.id===id);
 return d&& (kind!=='review'||d.status==='pending')?d:null;
}
/** @param {{view:string,toolId?:string|null,piece?:string|null,document?:string|null,focus?:string|null}} scope */
export function moldReadProjection(ledger,master,today,scope){
 const {view,toolId,piece,document,focus=null}=scope;
 if(view==='tooling'){
  const selected={...master,equipment:(master?.equipment||[]).filter(r=>!toolId||r.toolId===toolId)};
  return {masterVersionId:master?.id??null,items:moldCatalog(ledger,selected,today,{masterView:true,compact:true}).items.map(
   ({id,toolId:tool,mark,status,locked,open,dates,currentlyFailed,cycle,manualInactive})=>({id,toolId:tool,mark,status,locked,open,dates,currentlyFailed,cycle,manualInactive}))};
 }
 let selectedDoc=null, scopedDocs=null, ids=null;
 if(document){
  selectedDoc=moldDocSelection(ledger,document,view);
  if(!selectedDoc)return null;
  ids=new Set(selectedDoc.ids);
  scopedDocs=ledger.docs.filter(d=>d.plan===selectedDoc.plan&&d.kind==='plan'&&d.id!==document).map(moldHeader);
 }
 if(piece)ids=new Set([piece]);
 const basis=ids?{...master,equipment:(master?.equipment||[]).filter(r=>ids.has(r.id))}:master;
 const list=moldCatalog(ledger,basis,today,{compact:true});
 if(piece){
  const record=[...list.items,...list.archive].find(r=>r.id===piece);
  if(!record)return null;
  const docs=ledger.docs.filter(d=>d.ids.includes(piece)).map(d=>({...d,rows:(d.rows||[]).filter(r=>r.id===piece)}));
  const latestPlanByPiece={};
  for(const p of ledger.plans)for(const row of p.pieces)latestPlanByPiece[row.id]=p.id;
  return {...list,piece:record,docs,latestPlanByPiece};
 }
 if(document)return {...list,document:selectedDoc,docs:[...scopedDocs,selectedDoc]};
 const docs=ledger.docs.filter(d=>view==='review'?d.status==='pending':d.status==='draft'||d.status==='pending').map(moldHeader);
 // Routine writes read back just their selected document, plus its plan header,
 // from the same authorized snapshot as the compact catalog. Never attach other details.
 if(focus!==null){
  const selected=view==='list'&&moldDocSelection(ledger,focus,view);
  if(!selected)return null;
  const parents=ledger.docs.filter(d=>d.plan===selected.plan&&d.kind==='plan'&&d.id!==selected.id).map(moldHeader);
  return {...list,docs,focus:{document:selected,docs:parents}};
 }
 return {...list,docs};
}
