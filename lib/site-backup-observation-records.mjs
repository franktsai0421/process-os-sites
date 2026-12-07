// Only the native records-v1 envelope can be split at these boundaries. The
// caller authenticates the entire projected D1 row on every continuation.
import {check,decode,privateField,sameKeys,sha} from './site-backup-format.mjs';
import {checkAuthoringRoot,portableJson,recordPath} from './site-backup-graph.mjs';
import {authoringGroup,authoringGroups,legacyEditor} from './site-backup-legacy-authoring.mjs';
import {checkGraphOutput,pageGraph} from './site-backup-observation-storage.mjs';
import {bodyWindow} from './site-backup-observation-bodies.mjs';
import {Buffer} from 'node:buffer';

const groups=['values','legacySources','allocations'];
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);

export function recordSlots(row,table,verifyModules){
  if(table!=='shared_state'&&table!=='state_backups')return null;
  let state;try{state=JSON.parse(row.values);}catch{return null;}
  if(!object(state)||!object(state.__processRecords)||Object.keys(state).some(k=>
    k!=='__processRecords'&&(!['platformUsers','maintenanceMode'].includes(k)||typeof state[k]!=='string')))return null;
  const manifest=state.__processRecords;
  if(manifest.version!==1||!object(manifest.values)||Object.keys(manifest).some(k=>k!=='version'&&!groups.includes(k)))return null;
  checkAuthoringRoot(row.values,state);authoringGroups(manifest);
  const slots=[];
  for(const group of Object.keys(manifest).filter(k=>groups.includes(k))){
    if(!object(manifest[group]))return null;
    if(group!=='allocations')authoringGroup(manifest[group]);
    for(const [name,ref] of Object.entries(manifest[group])){
      if(!sameKeys(ref,['key','sha256'])||typeof ref.key!=='string'||!recordPath.test(ref.key)||
         ref.sha256!==recordPath.exec(ref.key)[2]||['__proto__','constructor','prototype'].includes(name))return null;
      // Normal graph redaction drops these fields before dereferencing them.
      if(privateField(name)){delete manifest[group][name];continue;}
      slots.push({group,name,ref});
    }
  }
  if(!slots.length)return null;
  // Check every retained module name before any independently emitted document.
  const scope={__processRecords:manifest};verifyModules(JSON.stringify(scope),new Map());
  return {state,slots};
}

// Only the exact native single wrapper can be reopened as an independent
// records root. Its original D1 row is MAC-pinned by the caller.
export function wrapperRef(row,table){
  if(table!=='state_backups'&&table!=='shared_state')return null;
  let root;try{root=JSON.parse(row.values);}catch{return null;}
  const ref=root?.__processR2;
  if(!object(root)||Object.keys(root).some(k=>k!=='__processR2'&&(!['platformUsers','maintenanceMode'].includes(k)||typeof root[k]!=='string'))||!sameKeys(ref,['key','sha256'])||
    recordPath.exec(ref.key)?.[2]!==ref.sha256||typeof ref.sha256!=='string')return null;
  return ref;
}

export async function visitRecordSlice(bucket,outer,table,progress,verifyModules,callLimit){
  const window=progress.bodies&&bodyWindow(progress.bodies);
  const ctx=pageGraph(bucket,null,window,callLimit),wrapper=wrapperRef(outer,table);
  let row=outer;
  if(wrapper){
    const pin=await ctx.lookup(wrapper.key),binding=sha(JSON.stringify([pin.version,pin.etag,pin.size]));
    check(!progress.wrapperPin||progress.wrapperPin===binding,'OBS_SOURCE_CHANGED');
    progress.wrapperPin=binding;
    const raw=await ctx.read(wrapper.key);
    check(sha(raw)===wrapper.sha256,'BACKUP_SOURCE_HASH');
    row={values:decode(raw)};
  }
  let plan=recordSlots(row,table,verifyModules);
  if(!plan&&wrapper){
    const state=JSON.parse(row.values);
    check(object(state)&&Object.values(state).every(v=>typeof v==='string')&&!Object.keys(state).some(k=>k.startsWith('__process')),'OBS_GRAPH_WRAPPER_LAYOUT');
    // A native R2 snapshot can also hold the original string-valued map.
    // Keep the complete map in the graph so scope and redaction are checked.
    plan={state,slots:[]};
  }
  check(plan,'OBS_SOURCE_CHANGED');
  const {state,slots}=plan;
  const slot=slots[progress.index];
  let work;
  if(slot){
    // Traverse via the same row -> JSON -> manifest -> group -> module path.
    // Account layout, depth, media namespaces and redaction stay contextual.
    const group={[slot.name]:slot.ref};
    if(slot.group!=='allocations'&&legacyEditor(slot.name))group.processAuthoringRecovery=state.__processRecords[slot.group].processAuthoringRecovery;
    work={values:JSON.stringify({__processRecords:{version:1,values:{},[slot.group]:group}})};
  }else{
    for(const {group,name} of slots)delete state.__processRecords[group][name];
    work=slots.length?{...row,values:JSON.stringify(state)}:row;
  }
  // A wrapped manifest sits two graph levels deeper than an inline one.
  const clean=await ctx.graph.visit(work,'',table,wrapper?4:2);
  verifyModules(clean.values,ctx.documents);
  let outerFields,projectedOuter;
  if(!slot&&wrapper){
    outerFields=await ctx.graph.visit({...outer,values:null},'',table,2);
    const root=JSON.parse(outer.values),overrides={...root};delete overrides.__processR2;
    const safe=await ctx.graph.visit(overrides,'','',4);
    projectedOuter=Object.create(null);
    for(const name of Object.keys(root)){
      if(name==='__processR2')projectedOuter[name]=null;
      else if(Object.hasOwn(safe,name))projectedOuter[name]=safe[name];
    }
  }
  progress.references=await ctx.verifySlice(progress.references);
  if(progress.references)return {complete:false,page:null};
  if(window){
    const next=window.advance(ctx.documents);
    if(next)return next;
    delete progress.bodies;
  }
  const projected=JSON.parse(clean.values);
  if(slot){
    const ref=projected.__processRecords[slot.group][slot.name];
    if(ref.sha256!==slot.ref.sha256)progress.rewrites[progress.index]=ref.sha256;
    progress.index++;
    return {complete:false,page:{kind:'resource',documents:[...ctx.documents]}};
  }
  // Keep only digests changed by redaction in the sealed continuation.
  // Original digests come from the same authenticated row, including on retry.
  for(const [i,{group,name,ref}] of slots.entries()){
    const digest=progress.rewrites[i]??ref.sha256;
    projected.__processRecords[group][name]={key:ref.key.replace(ref.sha256,digest),sha256:digest};
  }
  clean.values=portableJson(row.values,projected);
  if(!wrapper)return {complete:true,page:{kind:'row',table,row:clean,documents:[...ctx.documents]}};
  const text=clean.values,digest=sha(text),key=wrapper.key.replace(wrapper.sha256,digest);
  // The remaining D1 columns must pass the ordinary graph too. The only
  // reference installed after projection is this verified manifest.
  const result=outerFields;
  projectedOuter.__processR2={key,sha256:digest};
  result.values=portableJson(outer.values,projectedOuter);
  ctx.documents.set(key,text);
  checkGraphOutput(ctx.documents.size-1,[...ctx.documents.values()].reduce((n,v)=>n+Buffer.byteLength(v),0));
  verifyModules(result.values,ctx.documents);
  return {complete:true,page:{kind:'row',table,row:result,documents:[...ctx.documents]}};
}
