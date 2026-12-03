import {isLinesOnlyMaster} from './master-layout.mjs';
// Storage-format-independent, read-only delivery. Apply before immutable body
// hydration and again at the delivery boundary for legacy inline/chunk formats.
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const fingerprint=value=>object(value)&&object(value.__immutableBody)
  ? 'ref:'+value.__immutableBody.key+':'+value.__immutableBody.sha256
  : JSON.stringify(value);
export function effectiveDeliveryValue(value,ownerKey){
  const mixed = ownerKey === 'masterDataControl' && isLinesOnlyMaster(value);
  const owners = mixed ? new Set(['LINES','AB','C','PROCESS'])
    : ownerKey === 'masterDataControl' && value?.pageDraftLayout === 'page-v1'
      ? new Set(['LINES','AB.catalog','C.catalog','PROCESS']) : null;
  function visit(current){
    if(Array.isArray(current))return current.map(visit);
    if(!object(current))return current;
    let versions=current.versions;
    if(Array.isArray(versions)){
      if(typeof current.activeVersionId==='string')versions=versions.filter(row=>row?.id===current.activeVersionId);
      else if(object(current.active)){
        const active=new Map(Object.entries(current.active).map(([scope,body])=>[scope,fingerprint(body)]));
        const selected=versions.filter(row=>{
          if(!object(row)||row.status!=='approved'||!active.has(row.scope))return false;
          if(mixed&&current===value&&owners.has(row.scope)){
            // An original catalog can store equal content under different JSON
            // key orders or immutable refs. Resolve the selected approved body
            // after hydration, when semantic equality can be verified.
            const flows=current.workflowScopes;
            return !flows||!Object.hasOwn(flows,row.scope)||row.id===flows[row.scope]?.active?.id;
          }
          return fingerprint(row.snapshot)===active.get(row.scope);
        });
        if(owners&&current===value){
          // An omitted historical row can still collide with an approved owner's ID.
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
        const pageOwners=current===value&&owners;
        next.workflowScopes=object(child)?Object.fromEntries(Object.entries(child).map(([scope,flow])=>[scope,
          pageOwners&&pageOwners.has(scope)&&object(flow)&&object(flow.active)
            ?{...(mixed&&Object.hasOwn(flow,'scope')?{scope:flow.scope}:{}),active:Object.fromEntries(['id','content'].filter(key=>Object.hasOwn(flow.active,key)).map(key=>[key,visit(flow.active[key])]))}:{}])):{};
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
