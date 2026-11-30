// Overlap only independent metadata operations. Consume outcomes in input order;
// a later error cannot mask an earlier missing photo, and no body is buffered.
export async function* calibrationMetadata(items,inspect) {
 for(let start=0;start<items.length;start+=4){
  const batch=await Promise.allSettled(items.slice(start,start+4).map(async item=>inspect(item)));
  for(const result of batch){
   if(result.status==='rejected')throw result.reason;
   yield result.value;
  }
 }
}
