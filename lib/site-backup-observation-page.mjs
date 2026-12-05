// Standalone page. No SPA bootstrap, analytics, service workers, remote
// destinations or application event reporter. Navigation initiates no capture.
export function observationPage(destination,nonce){
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>唯讀資料擷取 / Thu thập chỉ đọc</title>
<main><h1>唯讀資料擷取 / Thu thập chỉ đọc</h1>
<p>核准範圍 / Phạm vi: v150-portable-business-v2<br>核准的私人目的地 / Nơi lưu riêng: <strong>${destination}</strong></p>
<p>請選擇此核准位置。擷取檔含私人業務資料，需離線驗證後才能產生還原檔。<br>
Chọn thư mục riêng đã duyệt. Tệp thu thập chứa dữ liệu nội bộ và cần được kiểm tra ngoại tuyến để tạo bản khôi phục.</p>
<button id="start">選擇私人目錄並擷取 / Chọn thư mục và thu thập</button>
<button id="restart" hidden>重新擷取 / Thu thập lại từ đầu</button>
<p role="status" id="status"></p></main><script nonce="${nonce}">(${localObservation.toString()})(${JSON.stringify(destination)})</script></html>`;
}

// A new random workspace per job, plus a tab-local pointer across reloads.
// Each closed segment precedes its atomic checkpoint. A dropped response or
// orphan segment is replayed from the previous checkpoint, never appended twice.
async function localObservation(destination){
  const start=document.querySelector('#start'),restart=document.querySelector('#restart'),status=document.querySelector('#status');
  const pointer='process-observation/2/'+destination;
  const encoder=new TextEncoder();
  const hash=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');
  const segmentName=i=>'page-'+String(i).padStart(6,'0');
  const fold=async(previous,bytes)=>hash(encoder.encode(previous+await hash(bytes)));
  const save=async(handle,data)=>{
    const writer=await handle.createWritable();
    try{await writer.write(data);await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}
  };
  restart.hidden=!sessionStorage.getItem(pointer);
  restart.onclick=()=>{sessionStorage.removeItem(pointer);restart.hidden=true;status.textContent='可開始新的擷取 / Có thể bắt đầu lại';};
  start.onclick=async()=>{
    start.disabled=true;restart.disabled=true;
    status.textContent='請選擇核准的私人目錄 / Chọn thư mục riêng đã duyệt';
    try{
      if(!window.showDirectoryPicker)throw Error('LOCAL_DIRECTORY_UNAVAILABLE');
      let root;
      try{root=await window.showDirectoryPicker({mode:'readwrite'});}
      catch(e){throw Error(e.name==='AbortError'?'PICKER_CANCELLED':'PICKER_UNAVAILABLE');}
      const previous=sessionStorage.getItem(pointer),job=previous||crypto.randomUUID();
      if(!/^[a-f0-9-]{36}$/.test(job))throw Error('LOCAL_CHECKPOINT');
      const directoryName='.process-observation-'+job;
      const dir=await root.getDirectoryHandle(directoryName,{create:!previous});
      const checkpoint=await dir.getFileHandle('checkpoint',{create:!previous});
      const fresh={job,origin:location.origin,destination,id:null,cursor:null,count:0,steps:0,segments:0,chain:'',done:false};
      if(!previous){
        await save(checkpoint,JSON.stringify(fresh));sessionStorage.setItem(pointer,job);
      }
      const cp=await checkpoint.getFile();
      if(cp.size>16384)throw Error('LOCAL_CHECKPOINT');
      const s=JSON.parse(await cp.text());
      if(s.job!==job||s.origin!==location.origin||s.destination!==destination||!Number.isSafeInteger(s.segments)||s.segments<0||s.segments>100000)throw Error('LOCAL_CHECKPOINT');
      restart.hidden=false;
      let parts=[],bytes=0,sinceCommit=0;
      while(!s.done){
        if(++s.steps>100000)throw Error('OBS_LOCAL_LIMIT');
        const h={'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination};
        if(s.cursor)h['X-Observation-Continuation']=s.cursor;
        let resp,part;
        for(let attempt=0;attempt<3;attempt++){
          try{
            resp=await fetch(location.pathname,{method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',headers:h});
            part=await resp.json();break;
          }catch(e){if(attempt===2)throw e;}
        }
        if(!resp.ok)throw Error(part.error+' / '+part.phase);
        if(s.id&&part.id!==s.id)throw Error('OBS_JOB_MISMATCH');
        s.id=part.id;s.cursor=part.next;s.done=!!part.receipt;sinceCommit++;
        if(!!s.cursor===s.done)throw Error('OBS_INCOMPLETE');
        if(part.page||part.receipt){
          const data=encoder.encode(JSON.stringify({id:s.id,page:part.page,receipt:part.receipt})+'\n');
          parts.push(data);bytes+=data.byteLength;
        }
        if(part.page)s.count++;
        if(bytes>=2*1024**2||sinceCommit>=8||s.done){
          if(bytes){
            const block=new Uint8Array(bytes);let at=0;
            for(const data of parts){block.set(data,at);at+=data.byteLength;}
            await save(await dir.getFileHandle(segmentName(s.segments),{create:true}),block);
            s.chain=await fold(s.chain,block);s.segments++;
          }
          await save(checkpoint,JSON.stringify(s));sinceCommit=0;parts=[];bytes=0;
        }
        status.textContent='已擷取資料頁 / Trang đã thu thập: '+s.count;
      }
      const name='observed-'+crypto.randomUUID()+'.capture';
      const output=await root.getFileHandle(name,{create:true});
      let writer,chain='';
      try{
        writer=await output.createWritable();
        for(let i=0;i<s.segments;i++){
          const file=await(await dir.getFileHandle(segmentName(i))).getFile();
          if(file.size>11*1024**2)throw Error('LOCAL_CHECKPOINT');
          const bytes=await file.arrayBuffer();chain=await fold(chain,bytes);await writer.write(bytes);
        }
        if(chain!==s.chain)throw Error('LOCAL_CHECKPOINT');
        await writer.close();
      }catch(e){
        if(writer)await writer.abort().catch(()=>{});
        await root.removeEntry(name).catch(()=>{});throw e;
      }
      sessionStorage.removeItem(pointer);restart.hidden=true;
      status.textContent='擷取已存入選定目錄，待離線驗證 / Đã lưu để kiểm tra ngoại tuyến: '+name;
      // Only names this job created are removed. No recursive directory delete.
      try{
        for(let i=0;i<s.segments;i++)await dir.removeEntry(segmentName(i));
        await dir.removeEntry('checkpoint');await root.removeEntry(directoryName);
      }catch{status.textContent+='（請檢查私人暫存 / Kiểm tra thư mục tạm riêng）';}
    }catch(e){
      const localError={QuotaExceededError:'LOCAL_DISK_FULL',NotAllowedError:'LOCAL_WRITE_DENIED',NotFoundError:'LOCAL_CHECKPOINT_MISSING',NoModificationAllowedError:'LOCAL_WRITE_DENIED'}[e.name];
      status.textContent='擷取未完成 / Chưa hoàn tất: '+(/^[A-Z_0-9]+(?: \/ [a-z]+)?$/.test(e.message)?e.message:(localError||'LOCAL_OR_NETWORK_FAILURE'));
      restart.hidden=!sessionStorage.getItem(pointer);
    }finally{start.disabled=false;restart.disabled=false;}
  };
}
