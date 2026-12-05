import {projectedCalibrationReset,projectedResetSource,recoverProjectedCalibration} from '../lib/calibration-reset-write.mjs';
import {projectedDeliveryMedia} from '../lib/site-backup-delivery-media.mjs';
import {projectedModuleStatement} from '../lib/site-backup-module-write.mjs';
import {replaceProjectedRelease,replaceProjectedHandoff} from '../lib/site-backup-replacement.mjs';
// Bundled exclusively into the disposable workerd fixture. No production route.
import {env} from 'cloudflare:workers';
import {legacyPhotoReader} from './site-backup-legacy-reader.mjs';
import {feedbackStatement} from '../lib/site-backup-feedback-write.mjs';
import {accessEventUpdate} from '../lib/access-event-update.mjs';
import {enrollEquipmentPhoto} from '../lib/site-backup-enroll-photo.mjs';
import {cutCatalog} from '../lib/site-backup-cut.mjs';
import {readState,identity} from '../lib/process-state';
import {problemZip} from '../lib/problem-export';
import {sha} from '../lib/site-backup-format.mjs';

const sequence=async()=>(await env.DB.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM backup_cut_commit').first()).seq;
function catalog(req,privateBucket=env.PRIVATE_VERSIONS){
  return cutCatalog({db:env.DB,privateBucket,project:env.CUT_PROJECT,program:env.PROCESS_PROGRAM_COMMIT,getAuthority:async()=>{
    const state=await readState({aggregateReadAhead:true,keys:['platformUsers','processCustomRoles','processRoleTemplateOverrides','maintenanceMode']});
    return {actor:await identity(req,state),accounts:state.values.platformUsers,boundOwner:env.PROCESS_IMPORT_OWNER_ID};
  }});
}
async function readRowSource(key,options){
  const result=await env.STATE_ARCHIVE.get(key,options);
  if(env.ROW_PROBE)await env.ROW_PROBE.fetch('https://internal.invalid',{method:'POST',body:key});
  return result;
}
// The compiled real handlers still build, bind and issue their statements.
export function coordinatedResetSource(row,action,bucket){return projectedResetSource(row,action,bucket,catalog(null).maintenanceState);}
export function coordinatedCalibrationReset(input,stored,preparedJob){
  const original=env.PRIVATE_VERSIONS;
  const privateBucket={get:(...args)=>original.get(...args),delete:(...args)=>original.delete(...args),async put(key,...args){
    const result=await original.put(key,...args);
    const signal=await env.ROW_PROBE.fetch('https://internal.invalid',{method:'POST',body:key});
    if(!signal.ok)throw Error('SYNTHETIC_PRIVATE_ACK_LOST');
    return result;
  }};
  return projectedCalibrationReset(input,stored,{preparedJob,catalog:catalog(null,privateBucket),db:env.DB,readSource:readRowSource,stageBucket:bucket=>({...bucket,async put(path,...args){
    const result=await bucket.put(path,...args);
    const signal=await env.ROW_PROBE.fetch('https://internal.invalid',{method:'POST',body:path});
    if(!signal.ok)throw Error('SYNTHETIC_UPLOAD_ACK_LOST');
    return result;
  }})});
}
export function projectedDatabase(db){
  return new Proxy(db,{get(target,key){
    if(key==='prepare')return sql=>projectedModuleStatement({db,sql,catalog:catalog(null),readSource:readRowSource});
    if(['exec','batch','withSession'].includes(key))throw Error('CUT_MODULE_STATEMENT');
    const value=target[key];return typeof value==='function'?value.bind(target):value;
  }});
}
export const coordinatedHandoff=(db,history,prepare)=>replaceProjectedHandoff(db,history,prepare,catalog(null),readRowSource);
export const coordinatedReplacement=(db,input)=>replaceProjectedRelease(db,input,catalog(null),readRowSource);
export async function coordinatedFeedback(db,revision,payload,authRevision){
  try{
    await catalog(null).writeProjectedRow({table:'web_feedback_store',row:{id:1,revision:revision+1,payload},
      statement:feedbackStatement(db,revision,payload,authRevision),readSource:readRowSource});
    return {meta:{changes:1}};
  }catch(e){
    const actual=await db.prepare('SELECT revision FROM web_feedback_store WHERE id=1').first();
    if(actual?.revision!==revision)return {meta:{changes:0}};
    throw e;
  }
}
export async function coordinatedEventUpdate(db,next,expectedVersion,revision){
  if(expectedVersion+1!==next.version)return {meta:{changes:0}};
  try{
    await catalog(null).writeProjectedRow({table:'access_events',row:next,statement:accessEventUpdate(db,next,expectedVersion,revision)});
    return {meta:{changes:1}};
  }catch(error){
    const fresh=await db.prepare('SELECT version FROM access_events WHERE id=? AND EXISTS(SELECT 1 FROM shared_state WHERE id=1 AND revision=?)').bind(next.id,revision).first();
    if(fresh?.version!==expectedVersion)return {meta:{changes:0}};
    throw error;
  }
}
async function current(path){
  const row=await env.DB.prepare('SELECT descriptor FROM backup_cut_entry WHERE path=? ORDER BY seq DESC LIMIT 1').bind(path).first();
  return row?.descriptor?JSON.parse(row.descriptor):null;
}
export const canonicalStore={async get(path){return catalog(null).maintenanceObject(path);}};
export function generationMedia(){
  const bucket=env.PRIVATE_VERSIONS;
  const probed={get:(...args)=>bucket.get(...args),put:async(key,...args)=>{
    const result=await bucket.put(key,...args);
    if(env.ROW_PROBE){
      const signal=await env.ROW_PROBE.fetch('https://internal.invalid',{method:'POST',body:key});
      if(!signal.ok)throw Error('SYNTHETIC_ACK_LOST');
    }
    return result;
  }};
  return projectedDeliveryMedia({catalog:catalog(null,probed),sequence,lookup:current,open:digest=>env.PRIVATE_VERSIONS.get('versions/'+env.CUT_PROJECT+'/'+digest)});
}
// The real equipment route still performs its authentication, permissions,
// bounded upload read, content-addressing and response. Only its storage changes.
export const equipmentStore={
  head:current,
  get:path=>catalog(null).maintenanceObject(path),
  async put(path,input,options){
    return catalog(null).photo({operation:crypto.randomUUID(),expectedSequence:await sequence(),path,raw:new Uint8Array(input),type:options.httpMetadata.contentType});
  }
};
export async function exercise(req){
  const args=await req.json(),c=catalog(req);
  try{
    let result;
    switch(args.action){
      case 'recover-calibration':result=await recoverProjectedCalibration({catalog:c,db:env.DB,sourceBucket:env.STATE_ARCHIVE,checkpoint:args.checkpoint,revision:args.revision});break;
      case 'pin':result=await c.pin(args.job);break;
      case 'progress':result=await c.progress(args.job);break;
      case 'advance':result=await c.advance(args.job,args.page);break;
      case 'cancel':await c.cancel(args.job);result=true;break;
      case 'pack-begin':result=await c.pack.begin(args.job,args.digest);break;
      case 'pack-index':result=await c.pack.index(args.job,args.offset);break;
      case 'pack-advance':{
        if(!args.observeRange){result=await c.pack.advance(args.job,args.part);break;}
        let opened=false;
        const notify=start=>env.PACK_ACTIVITY.fetch('https://internal.invalid',{method:'POST',body:JSON.stringify({job:args.job,part:args.part,start})});
        const bucket={put:(...a)=>env.PRIVATE_VERSIONS.put(...a),get:async(key,opts)=>{
          const object=await env.PRIVATE_VERSIONS.get(key,opts);
          if(opts?.range&&!opened){opened=true;await notify(true);}
          return object;
        }};
        try{result=await catalog(req,bucket).pack.advance(args.job,args.part);}finally{if(opened)await notify(false);}
        break;
      }
      case 'packed':result=await c.pack.packed(args.job);break;
      case 'sweep':result=await c.delivery.sweepOne(args.job);break;
      case 'ready':result=await c.ready(args.job);break;
      case 'part':return await c.part(args.job,args.index);
      case 'page':result=await c.page(args.job,args.after);break;
      case 'read':return new Response(await c.read(args.job,args.path));
      case 'inline-shared':{
        const row=args.row;
        const statement=env.DB.prepare('UPDATE shared_state SET revision=?, "values"=?,updated_at=? WHERE id=1 AND revision=?')
          .bind(row.revision,row.values,row.updated_at,args.baseRevision);
        result=await c.writeProjectedRow({table:'shared_state',row:args.expected??row,statement,readSource:readRowSource,dependencies:args.dependencies,checkpointMedia:args.checkpointMedia});break;
      }
      case 'inline-history':{
        const r=args.row;
        const statement=env.DB.prepare('INSERT INTO state_backups(id,revision,"values",reason,actor,created_at) SELECT ?,revision,"values",?,?,? FROM shared_state WHERE id=1 AND revision=?')
          .bind(r.id,r.reason,r.actor,r.created_at,r.revision);
        result=await c.writeProjectedRow({table:'state_backups',row:r,statement,readSource:readRowSource,dependencies:args.dependencies,checkpointMedia:args.checkpointMedia});break;
      }
      case 'enroll-equipment':
        result=await enrollEquipmentPhoto({catalog:c,readLegacy:legacyPhotoReader(env.LEGACY_READER),
          operation:args.operation,id:args.id,version:args.version,etag:args.etag});break;
      case 'photo':result=await c.photo({...args,raw:new Uint8Array(args.raw)});break;
      case 'report':{
        const raw=new Uint8Array(args.raw);result=await c.report({...args,raw});break;
      }
      case 'report-bytes':{
        const item={id:args.event,version:1,images:[],data:{id:args.event}};
        const z=await problemZip([item],'access',new Set(),()=>{throw Error('unexpected image')});
        result={raw:Array.from(z.bytes),sha256:sha(z.bytes),generatedAt:z.generatedAt};break;
      }
      case 'image-index':result=await c.imageIndex({...args,images:args.images.map(v=>new Uint8Array(v))});break;
      case 'retire':result=await c.retire(args);break;
      default:throw Error('TEST_ACTION');
    }
    return Response.json(result);
  }catch(e){return Response.json({error:/^CUT_[A-Z_]+$/.test(e.message)?e.message:'TEST_REFUSED'},{status:409});}
}

export async function stageFixturePart(req){
  try{
    return Response.json(await catalog(req).delivery.stage(new URL(req.url).searchParams.get('job'),new Uint8Array(await req.arrayBuffer())));
  }catch(e){return Response.json({error:e.message},{status:409});}
}
export async function readyRoute(req,normalStatus){
  const url=new URL(req.url),action=url.searchParams.get('action'),c=catalog(req);
  if(action==='status'){
    const response=await normalStatus(req);if(!response.ok)return response;
    const status=await response.json();
    const job=await env.DB.prepare('SELECT r.job FROM backup_cut_ready r JOIN backup_cut_pin p USING(job) WHERE canceled=0 LIMIT 1').first();
    if(job){await c.ready(job.job);status.readyJob=job.job;}
    return Response.json(status);
  }
  const job=url.searchParams.get('job');
  if(action==='ready'&&req.method==='POST'&&req.headers.get('origin')===url.origin)return Response.json(await c.ready(job));
  if(action==='download-part'&&req.method==='GET'){
    const started=performance.now(),response=await c.part(job,Number(url.searchParams.get('part')));
    response.headers.set('Server-Timing','part;dur='+(performance.now()-started).toFixed(1));return response;
  }
  return new Response(null,{status:405});
}
