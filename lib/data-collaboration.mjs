import {maintenanceRowLimit} from './site-backup-maintenance-values.mjs';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {CanonicalError,sha256,stable,serialize,readPackage,writePackage,projectValues,materialize,differences,mergeThreeWay} from './canonical-data.mjs';
import {assertDevStopped,openLocalData,readLocalState,writeLocalState,createLocalBackup,restoreLocalBackup} from './local-data.mjs';
import {loadTypeScript} from '../scripts/local-init.mjs';
import {prepareWebImages,importWebImages,hydrateWebImages,imageKey,readWebImage} from './canonical-images.mjs';
const hash=domains=>sha256(stable(domains));
export const baseFile=root=>path.join(root,'.wrangler/local-only/canonical-base.json');
export function recordBase(root,pkg){fs.mkdirSync(path.dirname(baseFile(root)),{recursive:true});fs.writeFileSync(baseFile(root),serialize({bootstrapVersion:pkg.manifest.bootstrapVersion,dataVersion:pkg.manifest.dataVersion,baseDomains:pkg.domains,lastExportAssets:pkg.domains.assets,lastExportHash:hash(pkg.domains)}));}
export const readBase=root=>fs.existsSync(baseFile(root))?JSON.parse(fs.readFileSync(baseFile(root))):null;
export function project(root,values,previous,{assetSink}={}){return projectValues(values,{root,assetSink,roleDefaults:loadTypeScript(root,'lib/user-access.ts').roleDefaults,previous});}
async function withLock(root,fn){assertDevStopped(root);const directory=path.join(root,'.wrangler/local-only');fs.mkdirSync(directory,{recursive:true});const lock=path.join(directory,'data-operation.lock');try{fs.mkdirSync(lock);}catch{throw new CanonicalError('LOCAL_DATA_OPERATION_ALREADY_RUNNING');}try{return await fn();}finally{fs.rmdirSync(lock);}}
export async function inspectLocal(root){assertDevStopped(root);const pkg=readPackage(root),base=readBase(root);let context;try{context=await openLocalData(root);const state=await readLocalState(context),domains=project(root,state.values,{...base?.baseDomains,assets:base?.lastExportAssets||base?.baseDomains?.assets||pkg.domains.assets});return {storage:state.storage,revision:state.row.revision,domains,hasUnexportedChanges:hash(domains)!==(base?.lastExportHash||hash(pkg.domains)),bootstrapVersion:base?.bootstrapVersion||null,dataVersion:base?.dataVersion||null};}finally{await context?.proxy.dispose();}}
export async function exportData(root){return withLock(root,async()=>{
  const old=readPackage(root);let context;
  try{
    context=await openLocalData(root);const state=await readLocalState(context),contents=new Map();
    const domains=project(root,state.values,old.domains,{assetSink:(r,b)=>{contents.set(r.id,b);}});
    const diff=differences(old.domains,domains);if(diff.conflicts.length)throw new CanonicalError('MISSING_EXPLICIT_TOMBSTONE');
    const images=await prepareWebImages(root,domains,contents);
    const manifest=writePackage(root,domains,{previousManifest:old.manifest});
    const base=readBase(root)||{bootstrapVersion:manifest.bootstrapVersion,dataVersion:old.manifest.dataVersion,baseDomains:old.domains};
    base.lastExportHash=hash(domains);base.lastExportAssets=domains.assets;fs.writeFileSync(baseFile(root),serialize(base));
    return {...differences(old.domains,domains),conflicts:0,dataVersion:manifest.dataVersion,storage:state.storage,
      images:{count:images.images.filter(r=>!r.deletedAt).length,bytes:images.bytes,version:images.packageVersion,tombstones:images.images.filter(r=>r.deletedAt).length}};
  }finally{await context?.proxy.dispose();}
});}

// Installed coordinated generations publish the original shared-row CAS, every
// canonical image and this import's acknowledgement in one D1 transaction.
// The Local base file is a recoverable mirror. A failed acknowledgement never
// authorizes restoring the directory over an already committed generation.
function mirrorImportBase(root,next){
  const target=baseFile(root),temp=target+'.'+randomUUID()+'.tmp';
  const fd=fs.openSync(temp,'wx',0o600);
  try{
    try{fs.writeFileSync(fd,serialize(next));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    fs.renameSync(temp,target);
  }finally{fs.rmSync(temp,{force:true});}
}
function importBaseDigest({bootstrapVersion,dataVersion,baseDomains}){
  // Local exports refresh the projection and asset list while retaining their merge ancestor.
  return hash({bootstrapVersion,dataVersion,baseDomains});
}
async function importEnrolledImages(root,assets,operation){
  const live=assets.filter(r=>!r.deletedAt&&r.web);
  const sizes=new Map(live.map(r=>[r.web.sha256,r.web.bytes]));
  if(live.length>8||[...sizes.values()].reduce((sum,n)=>sum+n,0)>1024*1024)throw new CanonicalError('LOCAL_COORDINATED_IMAGE_LIMIT');
  return importWebImages(root,assets,operation.bucket);
}
function canonicalItems(root,assets){
  const active=assets.filter(r=>r.web&&!r.deletedAt);
  if(active.length>64)throw new CanonicalError('LOCAL_COORDINATED_IMAGE_LIMIT');
  return active.map(r=>({path:imageKey(r),descriptor:{
    size:r.web.bytes,type:'image/webp',metadata:{sourceSha256:r.sha256,webSha256:r.web.sha256},sha256:r.web.sha256
  },load:()=>readWebImage(root,r)}));
}
async function syncEnrolled(root,pkg,base,context,afterWrite){
  const {db,catalog}=context;
  if(!catalog)throw new CanonicalError('LOCAL_COORDINATED_BINDING_REQUIRED');
  const r=await db.prepare('SELECT revision,"values",updated_at FROM shared_state WHERE id=1 AND length(CAST("values" AS BLOB))<=?').bind(maintenanceRowLimit).first();
  if(!r)throw new CanonicalError('LOCAL_COORDINATED_INLINE_LIMIT');
  const before=await catalog.maintenanceState(r.values,context.bucket);
  const pkgSha=pkg.manifest.dataVersion,previousBase=base?importBaseDigest(base):null;
  const next={bootstrapVersion:pkg.manifest.bootstrapVersion,dataVersion:pkgSha,baseDomains:pkg.domains,lastExportAssets:pkg.domains.assets,lastExportHash:hash(pkg.domains)};
  const nextBase=importBaseDigest(next),ack=await db.prepare('SELECT * FROM backup_cut_local_import WHERE id=1').first();
  const replay=ack?.package_sha===pkgSha&&ack.revision===r.revision;
  if(!base&&!replay)throw new CanonicalError('NO_LOCAL_SYNC_BASE');
  if(ack?.package_sha===pkgSha&&!replay)throw new CanonicalError('LOCAL_IMPORT_HEAD_CHANGED');
  if(ack&&base&&ack.next_base!==previousBase&&!(replay&&ack.previous_base===previousBase))throw new CanonicalError('LOCAL_IMPORT_BASE_CHANGED');
  const local=project(root,before.values,{...(replay?pkg.domains:base.baseDomains),assets:replay?pkg.domains.assets:base.lastExportAssets||base.baseDomains.assets||[]});
  if(replay){
    if(ack.domain_sha!==hash(local)||ack.next_base!==nextBase)throw new CanonicalError('LOCAL_IMPORT_RECEIPT_CHANGED');
    const items=canonicalItems(root,pkg.domains.assets);
    const confirm=await catalog.verifyCanonical(items);
    const images={present:items.length,imported:0,tombstones:pkg.domains.assets.filter(r=>r.deletedAt).length};
    const stillCurrent=await db.prepare('SELECT 1 AS ok FROM backup_cut_local_import a JOIN shared_state s ON s.id=1 WHERE a.id=1 AND a.seq=? AND s.revision=? AND s."values"=?').bind(ack.seq,r.revision,r.values).first();
    await confirm();
    if(!stillCurrent)throw new CanonicalError('LOCAL_IMPORT_HEAD_CHANGED');
    if(previousBase!==nextBase)mirrorImportBase(root,next);
    return {...differences(local,local),conflicts:0,dataVersion:pkgSha,changed:false,replayed:true,images};
  }
  if(hash(local)!==base.lastExportHash)throw new CanonicalError('UNEXPORTED_LOCAL_CHANGES');
  const merged=mergeThreeWay(base.baseDomains,local,pkg.domains);
  if(merged.conflicts.length)throw new CanonicalError('THREE_WAY_CONFLICT');
  const domainSha=hash(merged.domains),changed=domainSha!==hash(local);
  const values=changed?materialize(hydrateWebImages(before.values,merged.domains.assets),merged.domains,{previousDomains:local,root}):before.values;
  if(values.platformUsers!==before.values.platformUsers||hash(project(root,values,merged.domains))!==domainSha)throw new CanonicalError('POST_SYNC_INTEGRITY_FAILED');
  const row={id:1,revision:r.revision+Number(changed),values:changed?JSON.stringify(values):r.values,updated_at:changed?new Date().toISOString():r.updated_at};
  const items=canonicalItems(root,merged.domains.assets);
  const large=before.encoded||items.length>8||items.reduce((n,i)=>n+i.descriptor.size,0)>1024*1024||Object.hasOwn(JSON.parse(r.values),'__processR2')||
    Buffer.byteLength(JSON.stringify(row))>128*1024;
  if(Buffer.byteLength(JSON.stringify(row))>maintenanceRowLimit)throw new CanonicalError('LOCAL_COORDINATED_INLINE_LIMIT');
  let op,images;
  if(large){
    op=await catalog.prepareMaintenance({intent:pkgSha,revision:r.revision,stored:r.values,items},db);
    let progress;
    do{progress=await op.advance();}while(!progress.done);
    const present=await op.present();
    images={present,imported:items.length-present,tombstones:merged.domains.assets.filter(r=>r.deletedAt).length};
  }else{
    op=await catalog.beginMaintenance('canonical',db);
    images=await importEnrolledImages(root,merged.domains.assets,op);
  }
  if(before.encoded){
    const current=await catalog.maintenanceState(r.values,context.bucket);
    row.values=changed?await current.encode(values):r.values;
  }
  const statement=db.prepare('UPDATE shared_state SET revision=?,"values"=?,updated_at=? WHERE id=1 AND revision=? AND "values"=?').bind(row.revision,row.values,row.updated_at,r.revision,r.values);
  await op.commit({table:'shared_state',row,statement,readSource:key=>context.bucket.get(key)},{packageSha:pkgSha,previousBase,nextBase,domainSha});
  await afterWrite?.();
  mirrorImportBase(root,next);
  return {...differences(local,merged.domains),conflicts:0,dataVersion:pkgSha,changed,images};
}

export async function syncData(root,{afterWrite,open=openLocalData}={}){
  return withLock(root,async()=>{
    const pkg=readPackage(root),base=readBase(root);
    if(base&&differences(base.baseDomains,pkg.domains).conflicts.length)throw new CanonicalError('MISSING_EXPLICIT_TOMBSTONE');
    let context,backup,written=false;
    try{
      context=await open(root);
      const marker=await context.db.prepare("SELECT 1 AS enrolled FROM sqlite_schema WHERE type='table' AND name='backup_cut_site'").first();
      if(marker)return await syncEnrolled(root,pkg,base,context,afterWrite);
      if(context.catalog)throw new CanonicalError('LOCAL_COORDINATED_BASELINE_REQUIRED');
      if(!base)throw new CanonicalError('NO_LOCAL_SYNC_BASE');
      const before=await readLocalState(context);
      const local=project(root,before.values,{...base.baseDomains,assets:base.lastExportAssets||base.baseDomains.assets||[]});
      if(hash(local)!==base.lastExportHash)throw new CanonicalError('UNEXPORTED_LOCAL_CHANGES');
      const merged=mergeThreeWay(base.baseDomains,local,pkg.domains);
      if(merged.conflicts.length){
        const error=new CanonicalError('THREE_WAY_CONFLICT');
        error.conflicts=merged.conflicts.map(r=>({domain:r.domain,idHash:sha256(r.id),kind:r.kind}));
        throw error;
      }
      const diff=differences(local,merged.domains);
      await context.proxy.dispose();context=undefined;
      backup=createLocalBackup(root);
      context=await open(root);
      if(hash(local)===hash(merged.domains)){
        written=true;
        const images=await importWebImages(root,merged.domains.assets,context.bucket);
        recordBase(root,pkg);
        return {...diff,conflicts:0,dataVersion:pkg.manifest.dataVersion,changed:false,backup,images};
      }
      const current=await readLocalState(context);
      if(current.row.revision!==before.row.revision||current.row.values!==before.row.values)throw new CanonicalError('LOCAL_REVISION_CHANGED');
      written=true;
      const images=await importWebImages(root,merged.domains.assets,context.bucket);
      const values=materialize(hydrateWebImages(current.values,merged.domains.assets),merged.domains,{previousDomains:local,root});
      await writeLocalState(context,current,values);
      await afterWrite?.();
      const verify=await readLocalState(context);
      if(hash(project(root,verify.values,merged.domains))!==hash(merged.domains))throw new CanonicalError('POST_SYNC_INTEGRITY_FAILED');
      if(verify.values.platformUsers!==before.values.platformUsers)throw new CanonicalError('LOCAL_ACCOUNT_CHANGED');
      recordBase(root,pkg);
      return {...diff,conflicts:0,dataVersion:pkg.manifest.dataVersion,changed:true,backup,images};
    }catch(error){
      await context?.proxy.dispose();context=undefined;
      if(written&&backup){
        try{restoreLocalBackup(root,backup);}catch{throw new CanonicalError('LOCAL_RESTORE_FAILED_STOP');}
        error.restored=true;
      }
      throw error;
    }finally{await context?.proxy.dispose();}
  });
}
