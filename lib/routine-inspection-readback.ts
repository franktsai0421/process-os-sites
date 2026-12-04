import {readSharedStateRow} from './process-state';

// The CAS succeeded. Only reuse its request-local catalog and grants if a new D1
// read still names those exact bytes. The caller reads the committed R2 ledger
// and rechecks the session before it can include a view in the receipt.
export async function inspectionReadback<T>(revision:number,encoded:string,read:(row:{revision:number;values:string})=>Promise<T>){
 const start=Date.now();
 try{
  const row=await readSharedStateRow();
  if(row?.revision===revision&&row.values===encoded){
   const view=await read(row);
   if(view)return {view,duration:Date.now()-start};
  }
 }catch{
  // Deliver only the original receipt. The browser then performs its normal
  // authorized GET, including the original document ID, without replaying a write.
 }
 return null;
}
