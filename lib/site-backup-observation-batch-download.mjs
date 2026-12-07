// Single-use download from bounded tab memory. No API paths or storage keys
// are supplied by callers. A worker restart drops the ticket.
export function serveCipherBatch(api,destination,kid){
  const origin=self.location.origin,route=api+'/transfer/batch/';
  const header=btoa(JSON.stringify({alg:'RSA-OAEP-256',enc:'A256GCM',kid})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  function isEnvelope(data){
    if(!(data instanceof Uint8Array)||data.length<header.length+1||data.length>12*1024**2+1||data.at(-1)!==10)return false;
    for(let i=0;i<header.length;i++)if(data[i]!==header.charCodeAt(i))return false;
    if(data[header.length]!==46)return false;
    const lengths=[];let start=header.length+1;
    for(let i=start;i<data.length-1;i++){
      const b=data[i];
      if(b===46){if(lengths.length>=3)return false;lengths.push(i-start);start=i+1;}
      else if(!(b>=65&&b<=90||b>=97&&b<=122||b>=48&&b<=57||b===45||b===95))return false;
    }
    lengths.push(data.length-1-start);
    return lengths.length===4&&[512,683].includes(lengths[0])&&lengths[1]===16&&lengths[2]>0&&lengths[3]===22;
  }
  let current;
  self.addEventListener('message',e=>{
    const m=e.data,port=e.ports[0];
    if(e.source?.type!=='window'||e.source.url!==origin+api||!port||m?.op!=='cipher-batch-v1'||m.kid!==kid||
      !/^[a-f0-9-]{36}$/.test(m.token)||!/^[a-f0-9]{32}$/.test(m.id)||!/^[-\w]{40,6300}$/.test(m.cursor)||
      !new RegExp('^observation-'+m.id+'-[0-9]{1,6}-[a-f0-9-]{36}\\.jwel-part$').test(m.name)||
      !Number.isSafeInteger(m.count)||m.count<1||m.count>128||!Number.isSafeInteger(m.bytes)||m.bytes<1||m.bytes>28*1024**2+1)return;
    current?.release();
    let finish;
    const lifetime=new Promise(resolve=>{finish=resolve;});
    const ticket={...m,port,until:Date.now()+45000,release(){
      clearTimeout(timer);
      if(current===ticket){current=null;port.close();}
      finish();
    }};
    const timer=setTimeout(ticket.release,45000);
    current=ticket;
    // Registration survives idle shutdown; a ticket and its MessagePort do not.
    // Hold only this message event until the original one-use deadline or claim.
    e.waitUntil(lifetime);
    port.postMessage('ready');
  });
  return async(req,url)=>{
    const refused=()=>new Response('LOCAL_DOWNLOAD_REFUSED',{status:403,headers:{'Cache-Control':'no-store'}});
    const t=current;
    if(!t||Date.now()>=t.until||url.pathname!==route+t.token)return refused();
    if(req.method!=='GET'||req.mode!=='navigate'||url.search||req.headers.has('Range')||
      req.referrer!==origin+api||![null,'same-origin'].includes(req.headers.get('Sec-Fetch-Site'))){
      t.port.postMessage({stage:'request-refused'});return refused();
    }
    current=null;t.release();
    t.port.postMessage({stage:'claimed'});
    const authorized=async()=>{
      const r=await fetch(api,{method:'POST',mode:'same-origin',referrerPolicy:api.endsWith('/private-file')?'same-origin':'',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{
        'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination,
        'X-Observation-Continuation':t.cursor,'X-Observation-Batch-Check':'1'}});
      if(!r.ok||(await r.json()).id!==t.id)throw Error('OBS_CONTINUATION');
    };
    try{await authorized();}catch{t.port.postMessage({stage:'refused'});t.port.close();return refused();}
    t.port.postMessage({stage:'accepted'});
    let index=0,bytes=0;
    const stream=new ReadableStream({async pull(controller){
      try{
        const data=await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error('LOCAL_CAPTURE_LOST')),15000);
          t.port.onmessage=e=>{clearTimeout(timer);resolve(e.data);};
          t.port.postMessage({index});
        });
        if(!isEnvelope(data))throw Error('LOCAL_CHECKPOINT');
        bytes+=data.length;index++;
        if(bytes>t.bytes||(index===t.count)!==(bytes===t.bytes))throw Error('LOCAL_CHECKPOINT');
        await authorized();controller.enqueue(data);
        if(index===t.count){controller.close();t.port.postMessage({stage:'streamed'});t.port.close();}
      }catch(e){t.port.postMessage({stage:'failed'});t.port.close();controller.error(e);}
    },cancel(){t.port.postMessage({stage:'failed'});t.port.close();}},{highWaterMark:0});
    return new Response(stream,{headers:{'Content-Disposition':'attachment; filename="'+t.name+'"','Content-Type':'application/octet-stream',
      'Content-Length':String(t.bytes),'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
  };
}
