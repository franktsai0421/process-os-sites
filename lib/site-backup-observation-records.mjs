// Only the native records-v1 envelope can be split at these boundaries. The
// caller authenticates the entire projected D1 row on every continuation.
import {check,privateField,sameKeys} from './site-backup-format.mjs';
import {checkAuthoringRoot,portableJson,recordPath} from './site-backup-graph.mjs';
import {authoringGroup,authoringGroups,legacyEditor} from './site-backup-legacy-authoring.mjs';
import {pageGraph} from './site-backup-observation-storage.mjs';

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
  if(slots.length<2)return null;
  // Check every retained module name before any independently emitted document.
  const scope={__processRecords:manifest};verifyModules(JSON.stringify(scope),new Map());
  return {state,slots};
}

export async function visitRecordSlice(bucket,row,table,plan,progress,verifyModules){
  const ctx=pageGraph(bucket),{state,slots}=plan;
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
    work={...row,values:JSON.stringify(state)};
  }
  const clean=await ctx.graph.visit(work,'',table,2);
  verifyModules(clean.values,ctx.documents);
  progress.references=await ctx.verifySlice(progress.references);
  if(progress.references)return {complete:false,page:null};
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
  return {complete:true,page:{kind:'row',table,row:clean,documents:[...ctx.documents]}};
}
