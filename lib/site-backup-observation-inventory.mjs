// Failure-only, single-request inventory. All selectors are compile-time
// constants. Nothing in the returned matrix is used to admit archive content.
import {Buffer} from 'node:buffer';
import {decode,privateField,sameKeys,sha} from './site-backup-format.mjs';
import {portableJson,recordPath} from './site-backup-graph.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

const groups=['values','legacySources','allocations'];
const tables={current:'shared_state',history:'state_backups'};
const maxHistory=7,maxKeys=256,maxRoots=4,byteBudget=256*1024;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const flags=complete=>({conversion:false,editor:false,other:false,complete});
const matrix=complete=>Object.fromEntries(Object.keys(tables).map(area=>[area,Object.fromEntries(groups.map(g=>[g,flags(complete)]))]));
const miss=area=>{for(const entry of Object.values(area))entry.complete=false;};
export function refusedCategory(name){
  if(name==='processAuthoringRecovery')return 'conversion';
  return name.startsWith('processEditor:')?'editor':'other';
}
function classify(entry,names,allowed,group){
  if(!Array.isArray(names)){entry.complete=false;return;}
  if(names.length>maxKeys)entry.complete=false;
  const seen=new Set();
  for(const name of names.slice(0,maxKeys)){
    if(typeof name!=='string'||Buffer.byteLength(name)>512||seen.has(name)){entry.complete=false;continue;}
    seen.add(name);
    if(!privateField(name)&&!allowed(name,group))entry[refusedCategory(name)]=true;
  }
}

// D1 returns only structural discriminators, group names and a bounded root
// pointer. No inline account, business value or child ref crosses the binding.
// Require each reserved selector to agree with its path lookup (including when
// an escaped or duplicate selector would be ambiguous in SQLite JSON1).
const manifest='$.__processRecords',wrapper='$.__processR2';
function selector(path,key){
  return `(SELECT count(*) FROM json_each(doc,'${path}') WHERE key='${key}')=(json_type(doc,'${path}.${key}') IS NOT NULL)`;
}
function names(group){
  const path=manifest+'.'+group;
  return `CASE WHEN json_type(doc,'${path}')='object' AND ${selector(manifest,group)}
    THEN (SELECT json_group_array(name) FROM (SELECT CASE WHEN length(CAST(key AS BLOB))<=512 THEN key END AS name
      FROM json_each(doc,'${path}') LIMIT ${maxKeys+1}))
    WHEN '${group}'<>'values' AND ${selector(manifest,group)} AND json_type(doc,'${path}') IS NULL THEN '[]' END AS "${group}"`;
}
function projection(table){
  return `SELECT * FROM (WITH bounded AS MATERIALIZED (SELECT CASE WHEN revision=?2 AND octet_length("values")=?3
      THEN "values" END AS body FROM ${table} WHERE id=?1),
    parsed AS MATERIALIZED (SELECT CASE WHEN json_valid(body) AND instr(body,'\\u0000')=0 THEN body END AS doc FROM bounded)
    SELECT CASE WHEN json_type(doc)='object' AND ${selector('$','__processRecords')} AND ${selector('$','__processR2')}
      AND NOT EXISTS(SELECT 1 FROM json_each(doc) WHERE key='__processChunks') THEN 1 ELSE 0 END AS rootOk,
    json_type(doc,'${manifest}') IS NOT NULL AS hasRecords,
    json_type(doc,'${manifest}')='object' AND json_type(doc,'${manifest}.version') IN ('real','integer')
      AND json_extract(doc,'${manifest}.version') IS 1 AND ${selector(manifest,'version')}
      AND NOT EXISTS(SELECT 1 FROM json_each(doc,'${manifest}') WHERE key NOT IN ('version','values','legacySources','allocations')) AS recordsOk,
    ${groups.map(names).join(',')},
    json_type(doc,'${wrapper}') IS NOT NULL AS hasWrapper,
    CASE WHEN json_type(doc,'${wrapper}')='object' AND (SELECT count(*) FROM json_each(doc,'${wrapper}'))=2
      AND ${selector(wrapper,'key')} AND ${selector(wrapper,'sha256')}
      AND json_type(doc,'${wrapper}.key')='text' AND json_type(doc,'${wrapper}.sha256')='text'
      AND length(CAST(json_extract(doc,'${wrapper}.key') AS BLOB))<=96 AND length(CAST(json_extract(doc,'${wrapper}.sha256') AS BLOB))=64
      THEN json_array(json_extract(doc,'${wrapper}.key'),json_extract(doc,'${wrapper}.sha256')) END AS pointer
    FROM parsed)`;
}
const queries=Object.fromEntries(Object.values(tables).map(table=>[table,projection(table)]));
async function listing(db,area){
  const table=tables[area],limit=area==='current'?2:maxHistory+1;
  const rows=await db.prepare(`SELECT CASE WHEN length(CAST(id AS BLOB))<=256 THEN id END AS id, CASE WHEN typeof(revision)='integer' THEN revision END AS revision,
    octet_length("values") AS bytes FROM ${table} ORDER BY id LIMIT ${limit}`).all();
  if(!rows.success||!Array.isArray(rows.results)||rows.results.length>limit)throw Error();
  return rows.results;
}
function samePin(a,b){
  return b&&a.key===b.key&&a.etag===b.etag&&a.version===b.version&&a.size===b.size;
}
export async function inventoryRecordNames(db,bucket,allowed){
  const result=matrix(true),pins=new Map(),observations=[];
  let remaining=byteBudget,rootAttempts=0;
  async function visitWrapper(ref,area,depth){
    if(depth>4||!object(ref)||!sameKeys(ref,['key','sha256'])||typeof ref.key!=='string'||
       recordPath.exec(ref.key)?.[2]!==ref.sha256||typeof ref.sha256!=='string'){miss(area);return;}
    let root;
    if(pins.has(ref.key))root=pins.get(ref.key).root;
    else{
      if(rootAttempts>=maxRoots){miss(area);return;}
      rootAttempts++;
      try{
        const head=await bucket.head(ref.key);
        if(!head||head.key!==ref.key||!head.etag||!head.version||!Number.isSafeInteger(head.size)||head.size<=0||head.size>remaining){miss(area);return;}
        remaining-=head.size;
        const obj=await bucket.get(ref.key,{onlyIf:{etagMatches:head.etag}});
        if(!samePin(head,obj)||!obj.body){await obj?.body?.cancel();miss(area);return;}
        const bytes=await readBoundedBody(obj.body,head.size);
        if(bytes.length!==head.size||sha(bytes)!==ref.sha256){miss(area);return;}
        const text=decode(bytes);root=JSON.parse(text);
        // Conservative for duplicate fields or noncanonical token spellings.
        if(!object(root)||portableJson(text,root)!==text){miss(area);return;}
        pins.set(ref.key,{head,root});
      }catch{miss(area);return;}
    }
    if(Object.hasOwn(root,'__processChunks')){miss(area);return;}
    if(Object.hasOwn(root,'__processRecords')){
      const m=root.__processRecords;
      if(!object(m)||m.version!==1||Object.keys(m).some(k=>k!=='version'&&!groups.includes(k)))miss(area);
      else for(const g of groups){
        const names=object(m[g])?Object.keys(m[g]):g!=='values'&&!Object.hasOwn(m,g)?[]:null;
        classify(area[g],names,allowed,g);
      }
    }
    if(Object.hasOwn(root,'__processR2'))await visitWrapper(root.__processR2,area,depth+1);
  }
  try{
    for(const area of Object.keys(tables)){
      const table=tables[area],rows=await listing(db,area),part=result[area];
      const sampled=area==='current'?rows.filter(row=>row.id===1):rows.slice(0,maxHistory);
      if(area==='current'&&!rows.length||sampled.length<rows.length)miss(part);
      const reads=[];
      observations.push({area,rows,reads});
      for(const {id,revision,bytes} of sampled){
        if(id===null||!Number.isSafeInteger(revision)||!Number.isSafeInteger(bytes)||bytes<=0||bytes>remaining){miss(part);continue;}
        remaining-=bytes;
        const stmt=db.prepare(queries[table]).bind(id,revision,bytes);
        const row=await stmt.first();reads.push({stmt,row});
        if(!row?.rootOk){miss(part);continue;}
        if(row.hasRecords){
          if(!row.recordsOk)miss(part);
          else for(const g of groups)classify(part[g],row[g]===null?null:JSON.parse(row[g]),allowed,g);
        }
        if(row.hasWrapper){
          const [key,sha256]=row.pointer?JSON.parse(row.pointer):[];
          await visitWrapper({key,sha256},part,1);
        }
      }
    }
    // A changed version, directory of selected rows, or name/pointer projection
    // invalidates the sample. This fence is not a transaction across D1 and R2.
    for(const {head} of pins.values())if(!samePin(head,await bucket.head(head.key)))return matrix(false);
    for(const {area,rows,reads} of observations){
      for(const {stmt,row} of reads)if(JSON.stringify(await stmt.first())!==JSON.stringify(row))return matrix(false);
      if(JSON.stringify(await listing(db,area))!==JSON.stringify(rows))return matrix(false);
    }
    return result;
  }catch{return matrix(false);}
}
