import {env} from 'cloudflare:workers';
import {approvedVersionEvidence} from './approved-history';
import {masterCatalogRowId} from './master-document-boundary';
import {DraftConflict,type SharedDraft} from './shared-draft';
import {isImmutableRecordBody,boundedImmutableRecords,type RecordStorage} from './state-records';
import type {NumericVersion,VersionedControl} from './versioned-shared-workflow';

type Row=Record<string,unknown>;
type Owner='AB'|'C';
type Root={versions:(NumericVersion<Row>&{scope:string})[];workflowScopes?:Record<string,SharedDraft<Row>>;legacyPageSources?:unknown};
type Codes=Map<string,Set<string>>;
const unavailable=():never=>{throw new DraftConflict('STAGE_HISTORY_UNAVAILABLE',409);};
const rows=(value:unknown):Row[]=>Array.isArray(value)&&value.every(x=>x&&typeof x==='object'&&!Array.isArray(x))?value:unavailable();
export const stageIdentity=(owner:Owner,line:Row,stage:Row)=>JSON.stringify([owner,masterCatalogRowId('lines',line),stage.id||'stage:'+stage.code]);

// Only strict formerly approved topologies can reserve an historical code.
// Original AB/C receipts and saved drafts are never imported or written back.
export function stageCodeHistory(root:Root,lines:VersionedControl<Row>,storage?:RecordStorage){
  let verified:Codes|undefined;
  // The synchronous workflow validator signals only when an actual identity
  // change reaches this check after permissions, revision and field guards.
  const needsBodies=Symbol('verified original stage history');
  const loaded=new Map<string,Row>();
  function sources(){
    const items:{part?:Owner;body:Row}[]=[];
    function collect(control:VersionedControl<Row>,part?:Owner){
      const cases=new Map((control.workflow?.cases||[]).map(c=>[c.id,c]));
      for(const version of control.versions){
        const proof=approvedVersionEvidence(control,version,true);
        if(!proof)continue;
        if(proof.kind==='approved-case'){
          const review=cases.get(version.id)!;
          items.push({part,body:review.before},{part,body:review.content});
        }else items.push({part,body:version.snapshot});
      }
    }
    collect(lines);
    for(const part of ['AB','C'] as const){
      const versions=root.versions.filter(v=>v.scope===part),workflow=root.workflowScopes?.[part];
      const pin=(root.legacyPageSources as Partial<Record<Owner,string>>|undefined)?.[part];
      const active=versions.filter(v=>v.status==='approved');
      collect({workflow,versions,activeVersionId:workflow?.active.id??pin??(active.length===1?active[0].id:null)},part);
    }
    return items;
  }
  function index(items:ReturnType<typeof sources>){
    const codes:Codes=new Map();
    function add(part:Owner,content:Row){
      for(const line of rows(content?.lines)){
        if(typeof line.code!=='string'||!line.code||line.id!==undefined&&typeof line.id!=='string')unavailable();
        for(const stage of rows(line.stages)){
          if(typeof stage.code!=='string'||!stage.code||stage.id!==undefined&&typeof stage.id!=='string')return unavailable();
          const key=stage.code.trim().toUpperCase(),owners=codes.get(key)??new Set<string>();
          owners.add(stageIdentity(part,line,stage));codes.set(key,owners);
        }
      }
    }
    for(const {part,body} of items){
      if(isImmutableRecordBody(body)&&!loaded.has(body.__immutableBody.sha256))throw needsBodies;
      const resolved=isImmutableRecordBody(body)?loaded.get(body.__immutableBody.sha256)!:body;
      if(part)add(part,resolved);
      else for(const owner of ['AB','C'] as const)add(owner,resolved[owner] as Row);
    }
    return verified=codes;
  }
  return {
    codes:()=>verified??index(sources()),
    needsBodies,
    async prepare(){
      const items=sources(),refs=new Map<string,{key:string;sha256:string}>();
      for(const {body} of items)if(isImmutableRecordBody(body)){
        const ref=body.__immutableBody;
        if(storage?.models.get('masterDataControl')!==root||!storage.known.has(ref.sha256))unavailable();
        refs.set(ref.sha256,ref);
      }
      try{
        const get=boundedImmutableRecords(env.STATE_ARCHIVE);
        for(const ref of refs.values())loaded.set(ref.sha256,JSON.parse(await get(ref)));
        index(items);
      }catch{return unavailable();}
    }
  };
}
