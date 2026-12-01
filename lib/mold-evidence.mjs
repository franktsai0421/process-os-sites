// Validate every distinct retained photo (including previously saved evidence) before CAS.
// Per-request concurrency stays below the Worker's external connection limit.
export async function allMoldEvidencePresent(rows,revoked,head){
 const ids=[...new Set(rows.flatMap(r=>r.photos))];
 const blocked=new Set(revoked||[]);
 if(ids.some(id=>blocked.has(id)))return false;
 for(let i=0;i<ids.length;i+=4){
  const present=await Promise.all(ids.slice(i,i+4).map(id=>head(id)));
  if(!present.every(Boolean))return false;
 }
 return true;
}
