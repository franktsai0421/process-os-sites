import {serveCipherBatch} from './site-backup-observation-batch-download.mjs';
// This script's natural maximum scope is the otherwise empty transfer/
// subtree. It cannot control the observation page, API, or employee routes.
export const workerPath='/api/site-backup-observation/transfer/worker.js';
export function observationDownloadWorker(destination,kid,expires,privateJob=false){
  return '('+transfer.toString()+')('+JSON.stringify(destination)+','+JSON.stringify(kid)+','+expires+','+JSON.stringify(privateJob?'/api/site-backup-observation/private-file':'/api/site-backup-observation')+','+(expires===null?serveCipherBatch.toString():'null')+')';
}
function transfer(destination,kid,expires,api,installBatch){
  const ns='process-observation-cipher-v1';
  self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
  const batch=installBatch?.(api,destination,kid);
  self.addEventListener('fetch',event=>{
    const req=event.request,url=new URL(req.url);
    if(url.origin!==self.location.origin||!url.pathname.startsWith(api+'/transfer/'))return;
    if(batch&&url.pathname.startsWith(api+'/transfer/batch/')){event.respondWith(batch(req,url));return;}
    if(api.endsWith('/private-file')){event.respondWith(new Response(null,{status:403,headers:{'Cache-Control':'no-store'}}));return;}
    event.respondWith((async()=>{
      try{
        const route=api+'/transfer/file/';
        if(req.method!=='GET'||req.mode!=='navigate'||req.referrer!==self.location.origin+api||
          ![null,'same-origin'].includes(req.headers.get('Sec-Fetch-Site'))||url.search||!url.pathname.startsWith(route)||
          !/^[a-f0-9-]{36}$/.test(url.pathname.slice(route.length))||(expires!==null&&Date.now()>=expires))throw Error();
        return await navigator.locks.request(ns,{ifAvailable:true},async lock=>{
          if(!lock)throw Error();
          const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle(ns);
          const read=async name=>{
            const f=await(await dir.getFileHandle(name)).getFile();if(f.size>16384)throw Error();return JSON.parse(await f.text());
          };
          const ticket=await read('ticket'),s=await read('checkpoint');
          if(ticket.token!==url.pathname.slice(route.length)||ticket.until<=Date.now()||!Number.isSafeInteger(ticket.until)||ticket.until>Math.min(Date.now()+45000,expires??Infinity)||
            ticket.id!==s.id||ticket.chain!==s.chain||!s.complete||s.kid!==kid||s.destination!==destination||s.expires!==expires||
            !/^[a-f0-9]{32}$/.test(s.id)||!/^[-\w]{40,6300}$/.test(s.cursor))throw Error();
          await dir.removeEntry('ticket');
          const response=await fetch(api,{method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{
            'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination,'X-Observation-Continuation':s.cursor}});
          if(!response.ok)throw Error();
          const last=await response.json();
          if(!last.complete||last.next!==null||last.id!==s.id||typeof last.frame!=='string'||(expires!==null&&Date.now()>=expires))throw Error();
          if(!Number.isSafeInteger(s.count)||s.count<1||s.count>100000||!Number.isSafeInteger(s.bytes)||s.bytes<1||s.bytes>1500*1024**2)throw Error();
          const indexFile=await(await dir.getFileHandle('delivery-index')).getFile();
          if(indexFile.size!==s.count*32)throw Error();
          const index=new Uint8Array(await indexFile.arrayBuffer());
          const digest=await crypto.subtle.digest('SHA-256',index);
          if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==ticket.indexHash)throw Error();
          const verifySession=async()=>{
            if(expires!==null)return;
            const check=await fetch(api,{method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{
              'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination,
              'X-Observation-Continuation':s.cursor,'X-Observation-Transfer-Check':'1'}});
            if(!check.ok||(await check.json()).id!==s.id)throw Error('OBS_CONTINUATION');
          };
          let ordinal=0,bytes=0;
          const stream=new ReadableStream({async pull(controller){
            if(ordinal===s.count){
              if(bytes!==s.bytes)throw Error('LOCAL_CHECKPOINT');
              await verifySession();controller.close();return;
            }
            const file=await(await dir.getFileHandle('part-'+ordinal)).getFile();
            if(file.size<1||file.size>12*1024**2+1||bytes+file.size>s.bytes)throw Error('LOCAL_CHECKPOINT');
            const raw=new Uint8Array(await file.arrayBuffer());
            const actual=new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),offset=32*ordinal;
            if(!actual.every((value,i)=>value===index[offset+i]))throw Error('LOCAL_CHECKPOINT');
            await verifySession();ordinal++;bytes+=raw.length;controller.enqueue(raw);
          }},{highWaterMark:0});
          return new Response(stream,{headers:{'Content-Disposition':'attachment; filename="observation-'+s.id+'.jwel"',
            'Content-Type':'application/octet-stream','Content-Length':String(s.bytes),'Cache-Control':'no-store',
            'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
        });
      }catch{return new Response('LOCAL_DOWNLOAD_REFUSED',{status:403,headers:{'Cache-Control':'no-store','Content-Type':'text/plain'}});}
    })());
  });
}
