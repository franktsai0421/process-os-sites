// Request-local view for bounded, immutable maintenance objects. The business
// CAS publishes all observed paths at the sequence captured by the caller.
import {check,decode,hex,sameKeys,sha} from './site-backup-format.mjs';
import {attachmentMetadata,verifyAttachment} from './site-backup-attachments.mjs';
import {createGraph,portableJson} from './site-backup-graph.mjs';
import {checkpointPhotoKeys} from './piece-calibration-checkpoint.mjs';

const prefix='piece-calibration/recovery/v1/';
const original=/^(?:piece-calibration|routine-equipment)\/photos\/[a-f0-9]{64}$/;
const inverse=/^piece-calibration\/recovery\/v1\/([a-f0-9]{64})\.json$/;
const canonical=/^canonical-images\/([a-f0-9]{64})\/([a-f0-9]{64})\.webp$/;
export const maintenancePath=k=>inverse.test(k)||canonical.test(k);
export function maintenanceView({kind,sequence,lookup,readVersion,originalAt,publish}){
  check(['reset','recover','canonical'].includes(kind),'CUT_MAINTENANCE_KIND');
  const observed=new Map(),staged=new Map();
  const bound=kind==='canonical'?8:17;
  const sizes=new Map();let bodyBytes=0,manifestPath=null,closed=false;
  function account(d){
    if(!sizes.has(d.sha256)){sizes.set(d.sha256,d.size);bodyBytes+=d.size;}
    check(sizes.get(d.sha256)===d.size&&d.size>0&&bodyBytes<=1024*1024,'CUT_MAINTENANCE_SIZE');
  }
  function allowed(path){
    return kind==='canonical'?canonical.test(path):original.test(path)||inverse.test(path)||path.startsWith(prefix+'media/')&&original.test(path.slice((prefix+'media/').length));
  }
  async function entry(path){
    check(!closed&&allowed(path),'CUT_MAINTENANCE_PATH');
    if(!observed.has(path)){
      check(observed.size<bound,'CUT_MAINTENANCE_COUNT');
      // Reserve the slot before awaiting concurrent calibration metadata reads.
      observed.set(path,lookup(path));
    }
    const prior=await observed.get(path);
    const item=staged.get(path)??(prior?.descriptor?{descriptor:JSON.parse(prior.descriptor),version:String(prior.seq)}:null);
    if(item)account(item.descriptor);
    return item;
  }
  function metadata(item){
    const d=item.descriptor;
    return {etag:d.sha256,version:item.version,size:d.size,httpMetadata:{contentType:d.type},customMetadata:d.metadata};
  }
  const bucket={
    async head(path){const item=await entry(path);return item?metadata(item):null;},
    async get(path,options){
      const item=await entry(path);if(!item)return null;
      const meta=metadata(item);
      if(options?.onlyIf?.etagMatches&&options.onlyIf.etagMatches!==meta.etag)return meta;
      const raw=item.raw??await readVersion(item.descriptor);
      return {...meta,body:new Response(raw).body,arrayBuffer:async()=>Uint8Array.from(raw).buffer};
    },
    async put(path,input,options){
      const prior=await entry(path);
      check(!prior&&input instanceof Uint8Array&&(kind==='recover'?original.test(path):!original.test(path)),'CUT_MAINTENANCE_PUT');
      check(input.byteLength<=1024*1024,'CUT_MAINTENANCE_SIZE');
      const raw=Uint8Array.from(input),size=raw.length,type=options?.httpMetadata?.contentType;
      const metadata=attachmentMetadata({customMetadata:options?.customMetadata});
      const digest=sha(raw),m=inverse.exec(path),image=canonical.exec(path);
      if(kind!=='canonical')check(options?.onlyIf?.etagDoesNotMatch==='*'&&!Object.keys(metadata).length,'CUT_MAINTENANCE_PUT');
      if(m){
        check(!manifestPath&&type==='application/json'&&m[1]===digest,'CUT_CHECKPOINT_MANIFEST');
        manifestPath=path;
      }else{
        if(image)check(type==='image/webp'&&metadata.sourceSha256===image[1]&&metadata.webSha256===image[2]&&Object.keys(metadata).length===2,'CUT_CANONICAL_IMAGE');
        await verifyAttachment({key:path,size,type},raw,{});
      }
      const descriptor={size,type,metadata,sha256:digest};account(descriptor);
      staged.set(path,{raw,descriptor,version:digest});
    }
  };
  async function commit(mutation,receipt){
    check(!closed,'CUT_MAINTENANCE_CLOSED');
    if(kind!=='canonical'){
      const checkpoint=receipt;
      const path=prefix+checkpoint+'.json',item=await entry(path);
      check(inverse.test(path)&&item&&(!manifestPath||manifestPath===path),'CUT_CHECKPOINT_MANIFEST');
      const text=decode(item.raw??await readVersion(item.descriptor)),data=JSON.parse(text);
      const originals=checkpointPhotoKeys(data.delta,data.support);
      check(sha(text)===checkpoint&&data.schema===1&&originals.length<=8&&JSON.stringify(originals)===JSON.stringify(data.media.map(m=>m.key)),'CUT_CHECKPOINT_MANIFEST');
      const paths=new Set([path]);
      for(const m of data.media){
        const copy=prefix+'media/'+m.key;paths.add(copy);paths.add(m.key);
        const source=await entry(m.key),archive=await entry(copy);
        if(kind==='recover'&&staged.has(m.key)){
          const previous=await observed.get(m.key),birth=Number(m.version);
          check(previous?.descriptor===null&&Number.isSafeInteger(birth)&&birth>=1&&String(birth)===m.version&&birth<previous.seq,'CUT_RECOVERY_LINEAGE');
          const version=await originalAt(m.key,previous.seq);
          check(version?.seq===birth&&version.descriptor,'CUT_RECOVERY_LINEAGE');
          const d=JSON.parse(version.descriptor);
          check(d.sha256===m.etag&&d.sha256===source.descriptor.sha256&&d.size===m.size&&d.type===m.mime,'CUT_RECOVERY_LINEAGE');
          source.descriptor=d;
        }else if(kind==='recover'){
          check(source?.version===m.version&&source.descriptor.sha256===m.etag,'CUT_RECOVERY_LINEAGE');
        }
        check(source&&archive&&source.descriptor.sha256===archive.descriptor.sha256&&archive.descriptor.size===m.size&&source.descriptor.size===m.size&&source.descriptor.type===m.mime&&archive.descriptor.type===m.mime,'CUT_CHECKPOINT_MEDIA');
      }
      check(paths.size===observed.size&&[...observed.keys()].every(k=>paths.has(k)),'CUT_CHECKPOINT_MEDIA');
      const graph=createGraph({keys:paths,records:{portableStrings:true},read:()=>{throw Error('CUT_CHECKPOINT_REFERENCE');}});
      check(portableJson(text,await graph.visit(data))===text,'CUT_CHECKPOINT_UNSAFE');
    }else{
      check(sameKeys(receipt,['packageSha','previousBase','nextBase','domainSha'])&&Object.values(receipt).every(v=>typeof v==='string'&&hex.test(v)),'CUT_CANONICAL_RECEIPT');
    }
    closed=true;
    return publish(mutation,{sequence,staged,paths:[...observed.keys()],localReceipt:kind==='canonical'?receipt:null});
  }
  return {bucket,commit,get changes(){return staged.size;}};
}
