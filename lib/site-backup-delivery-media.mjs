import {check,hex,sha} from './site-backup-format.mjs';
import {readBoundedBody} from './snapshot-redaction.mjs';

// Candidate binding for state-media.ts and the authorized delivery reader.
// Never trust an earlier generation's cached URL map. Only the original row
// and the committed media versions participate in a cut.
export function projectedDeliveryMedia({catalog,sequence,lookup,open}){
  const cache=/^delivery\/v1\/[a-f0-9]{64}\.json$/;
  const media=/^delivery\/media\/[a-f0-9]{64}$/;
  const observed=new Set(),images=new Map();
  let fence,pendingBytes=0,headBytes=0;
  async function locate(key,allowMissingBody=false){
    check(media.test(key),'CUT_DELIVERY_PATH');
    const d=await lookup(key);
    if(!d)return null;
    check(hex.test(d.sha256)&&Number.isSafeInteger(d.size)&&d.size>0&&d.size<=32*1024**2,'CUT_DELIVERY_SIZE');
    if(allowMissingBody){headBytes+=d.size;check(headBytes<=1024*1024,'CUT_DELIVERY_SIZE');}
    const obj=await open(d.sha256);
    if(!obj&&allowMissingBody)return null;
    check(obj?.size===d.size,'CUT_DELIVERY_MISSING');
    const raw=await readBoundedBody(obj.body,d.size);
    check(raw.length===d.size&&sha(raw)===d.sha256,'CUT_DELIVERY_HASH');
    return {size:d.size,body:new Response(raw).body,arrayBuffer:async()=>raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),httpMetadata:{contentType:d.type}};
  }
  return {
    async head(key){
      fence??=await sequence();
      observed.add(key);check(observed.size<=24,'CUT_DELIVERY_COUNT');
      const obj=await locate(key,true);
      if(obj)await obj.body.cancel();
      return obj&&{size:obj.size,httpMetadata:obj.httpMetadata};
    },
    get:key=>cache.test(key)?null:locate(key),
    async put(key,raw,options){
      if(cache.test(key)){
        if(images.size)await catalog.deliveryImages({expectedSequence:fence,images,observed});
        return;
      }
      check(media.test(key)&&observed.has(key)&&!images.has(key),'CUT_DELIVERY_PATH');
      pendingBytes+=raw.length;check(pendingBytes<=1024*1024,'CUT_DELIVERY_SIZE');
      images.set(key,{raw,type:options.httpMetadata.contentType});
    },
  };
}
