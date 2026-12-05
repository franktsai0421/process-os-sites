// Service binding in the isolated capability experiment. No public route or
// source URL. Only the broker and the old deployment have the old bucket.
import {hex} from '../lib/site-backup-format.mjs';

export default {async fetch(request,env){
  if(request.method!=='GET')return new Response(null,{status:405});
  const id=new URL(request.url).searchParams.get('id');
  if(!hex.test(id))return new Response(null,{status:400});
  const etag=request.headers.get('If-Match');
  if(!etag)return new Response(null,{status:428});
  const object=await env.SOURCE.get('routine-equipment/photos/'+id,{onlyIf:{etagMatches:etag}});
  if(!object?.body)return new Response(null,{status:412});
  if(Object.keys(object.customMetadata||{}).length||Object.entries(object.httpMetadata||{}).some(([key,value])=>value!=null&&key!=='contentType')){
    await object.body.cancel();return new Response(null,{status:422});
  }
  return new Response(object.body,{headers:{'Content-Type':object.httpMetadata.contentType,'X-Source-Etag':object.etag,'X-Source-Version':object.version,'X-Source-Size':String(object.size)}});
}};

export function legacyPhotoReader(service){
  return async(path,options)=>{
    const match=/^routine-equipment\/photos\/([a-f0-9]{64})$/.exec(path);
    if(!match)throw Error('CUT_LEGACY_LOCATION');
    const r=await service.fetch('https://reader.invalid/?id='+match[1],{headers:{'If-Match':options.onlyIf.etagMatches}});
    if(r.status===422)throw Error('CUT_LEGACY_METADATA');
    if(!r.ok)return null;
    return {body:r.body,size:Number(r.headers.get('X-Source-Size')),etag:r.headers.get('X-Source-Etag'),version:r.headers.get('X-Source-Version'),
      httpMetadata:{contentType:r.headers.get('Content-Type')},customMetadata:{}};
  };
}
