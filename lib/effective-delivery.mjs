// Storage-format-independent, read-only delivery. Apply before immutable body
// hydration and again at the delivery boundary for legacy inline/chunk formats.
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const fingerprint=value=>object(value)&&object(value.__immutableBody)
  ? 'ref:'+value.__immutableBody.key+':'+value.__immutableBody.sha256
  : JSON.stringify(value);
export function effectiveDeliveryValue(value,ownerKey){
  function visit(current){
    if(Array.isArray(current))return current.map(visit);
    if(!object(current))return current;
    let versions=current.versions;
    if(Array.isArray(versions)){
      if(typeof current.activeVersionId==='string')versions=versions.filter(row=>row?.id===current.activeVersionId);
      else if(object(current.active)){
        const active=new Map(Object.entries(current.active).map(([scope,body])=>[scope,fingerprint(body)]));
        const selected=versions.filter(row=>object(row)&&row.status==='approved'&&active.has(row.scope)&&fingerprint(row.snapshot)===active.get(row.scope));
        if(ownerKey==='masterDataControl'&&current===value&&current.pageDraftLayout==='page-v1'){
          // An omitted historical row can still collide with an approved owner's ID.
          const owners=new Set(['LINES','AB.catalog','C.catalog','PROCESS']);
          const approvedIds=new Set(selected.filter(row=>owners.has(row.scope)).map(row=>row.id));
          const seen=new Set();
          for(const row of versions)if(approvedIds.has(row?.id)){
            if(seen.has(row.id))throw Error('MASTER_EFFECTIVE_BASELINE_CONFLICT');
            seen.add(row.id);
          }
        }
        versions=selected;
      }else versions=[];
    }
    const next={};
    for(const [key,child]of Object.entries(current)){
      if(key==='workflow'){next.workflow={};continue;}
      if(key==='workflowScopes'){
        // Only this trusted stored master layout needs the original approved
        // owner proof until companyState validates it. Retain no working body,
        // saves, cases or receipts; never synthesize proof from active mirrors.
        const pageOwners=ownerKey==='masterDataControl'&&current===value&&current.pageDraftLayout==='page-v1';
        next.workflowScopes=object(child)?Object.fromEntries(Object.entries(child).map(([scope,flow])=>[scope,
          pageOwners&&['AB.catalog','C.catalog','LINES','PROCESS'].includes(scope)&&object(flow)&&object(flow.active)
            ?{active:Object.fromEntries(['id','content'].filter(key=>Object.hasOwn(flow.active,key)).map(key=>[key,visit(flow.active[key])]))}:{}])):{};
        continue;
      }
      if(key==='moduleDraft')continue;
      next[key]=visit(key==='versions'&&Array.isArray(versions)?versions:child);
    }
    return next;
  }
  return visit(value);
}
export function effectiveDeliveryValues(values){
  return Object.fromEntries(Object.entries(values).map(([key,raw])=>[key,JSON.stringify(effectiveDeliveryValue(JSON.parse(raw),key))]));
}
