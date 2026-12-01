import {DraftConflict} from './shared-draft';
import {toolingPieceKey, toolingPieceId, checkToolingPieceData, same, type Tool, type ToolingSnapshot, type ToolPiece} from './tooling';

type RoundPiece = {id:string;stage:string};
type MoldLedger = {schema:number;plans:{pieces:RoundPiece[]}[];docs:unknown[];retired:{id:string}[]};
export function toolingPieceGuards(raw?:string,enabled=true) {
 const locks=new Set<string>(),lockedTools=new Set<string>();
 if(raw!==undefined){
  try {
   const l=JSON.parse(raw) as MoldLedger;
   if(l?.schema!==1||!Array.isArray(l.plans)||!Array.isArray(l.docs)||!Array.isArray(l.retired))throw Error();
   const lock=(id:string)=>{
    if(typeof id!=='string'||id.lastIndexOf(':')<1)throw Error();
    locks.add(id);lockedTools.add(id.slice(0,id.lastIndexOf(':')));
   };
   for(const r of l.retired)lock(r?.id);
   for(const p of l.plans){
    if(!Array.isArray(p?.pieces))throw Error();
    for(const piece of p.pieces)lock(piece?.id);
   }
  }catch{throw new DraftConflict('MOLD_LEDGER_INVALID',409);}
 }
 return (active:ToolingSnapshot,proposed:ToolingSnapshot)=>{
  const byId=new Map(proposed.tools.map(t=>[t.id,t]));
  for(const source of active.tools){
   const target=byId.get(source.id);
   if(!target)throw new DraftConflict('TOOLING_HISTORY_DELETE_FORBIDDEN',422);
   const samePieces=same(source.pieces,target.pieces);
   if(!enabled&&!samePieces)throw new DraftConflict('TOOLING_MOLD_DISABLED',409);
   // Disabled/rollback retains every durable piece and round, but does not
   // change the old group-level edit path for genuinely legacy unseen rows.
   if(!enabled&&source.pieces===undefined&&!lockedTools.has(source.id))continue;
   if(source.enabled!==target.enabled||source.archived!==target.archived)throw new DraftConflict('TOOLING_USE_INSPECTION',409);
   if(samePieces&&source.quantity===target.quantity)continue;
   checkToolingPieceData(target,source);
   if(source.pieces!==undefined)checkToolingPieceData(source);
   const original=basePieces(source), next=new Map(basePieces(target).map((p,i)=>[toolingPieceKey(p,i),p]));
   if(source.pieces?.some(p=>p.pieceId)&&!target.pieces?.every(p=>!!p.pieceId))throw new DraftConflict('TOOLING_PIECE_ID',422);
   const originalKeys=new Set(original.map((p,i)=>toolingPieceKey(p,i)));
   for(const key of next.keys())if(!originalKeys.has(key)&&key.startsWith('legacy-'))throw new DraftConflict('TOOLING_PIECE_ID',422);
   for(const [index,old] of original.entries()){
    const key=toolingPieceKey(old,index),id=toolingPieceId(source.id,key),p=next.get(key);
    if(!p)throw new DraftConflict('TOOLING_APPROVED_PIECE_MUST_REMAIN',422);
    if(Boolean(p.inactive)!==Boolean(old.inactive))throw new DraftConflict('TOOLING_USE_INSPECTION',409);
    if(locks.has(id)&&(p.lastCalibrationDate!==old.lastCalibrationDate||p.validUntil!==old.validUntil))throw new DraftConflict('TOOLING_PIECE_DATES_LOCKED',409);
   }
   for(const [key,p] of next)if(!originalKeys.has(key)&&p.inactive)throw new DraftConflict('TOOLING_USE_INSPECTION',409);
  }
  const known=new Set(active.tools.map(t=>t.id));
  for(const t of proposed.tools)if(!known.has(t.id)){
   if(!enabled&&t.pieces!==undefined)throw new DraftConflict('TOOLING_MOLD_DISABLED',409);
   if(enabled){checkToolingPieceData(t);if(!t.enabled||t.archived||t.pieces?.some(p=>p.inactive))throw new DraftConflict('TOOLING_USE_INSPECTION',409);}
  }
 };
}
function basePieces(tool:Tool):ToolPiece[] {
 // A group without detail rows is the original representation, not an empty group.
 if(tool.pieces)return tool.pieces;
 if(tool.quantity>500)throw new DraftConflict('TOOLING_PIECE_COUNT',422);
 return Array.from({length:tool.quantity},()=>({pieceCode:'',inboundDate:'',lastCalibrationDate:'',validUntil:''}));
}
