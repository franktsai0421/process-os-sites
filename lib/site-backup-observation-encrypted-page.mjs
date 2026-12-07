import {captureBatches,batchControls} from './site-backup-observation-batches.mjs';
// Only the approved route emits this shell. OPFS and managed downloads receive
// encrypted records. The grant and original session bind every server cursor.
export function encryptedObservationPage(destination,nonce,kid,expires,privateJob=false,stagePanel='',directPanel=''){
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>加密擷取 / Thu thập mã hóa</title><main><h1>加密擷取 / Thu thập mã hóa</h1>
${directPanel}${privateJob?'<details><summary>Dot 接收資訊 / Thông tin nhận của Dot</summary>':''}<p>核准位置 / Nơi đã duyệt: ${destination}<br>收件公鑰 SHA-256 / Khóa nhận: <code>${kid}</code></p>${privateJob?'</details>':''}
${expires===null&&!privateJob?'<p><label><input type="checkbox" id="inventory">若範圍檢查失敗，一併盤點目前及歷史群組 / Nếu bị từ chối phạm vi, kiểm tra thêm các nhóm hiện tại và lịch sử</label></p>':''}
<section ${privateJob?'hidden':''}><button id="start">準備或繼續 / Chuẩn bị hoặc tiếp tục</button>
<button id="download" disabled>核對下載檔 / Kiểm tra tệp tải</button>
<a id="save" hidden>儲存密文 / Lưu tệp mã hóa</a>
<button id="clear">清除本機擷取暫存 / Xóa bản tạm cục bộ</button>
</section>
${expires===null?batchControls:''}
${privateJob?'<button id="deliverycheck">重新確認本次交付 / Xác nhận lại trước khi giao</button><p id="deliverystatus" role="status"></p>':''}
<p id="status" role="status"></p><p id="proof"></p>${stagePanel}</main>
<script nonce="${nonce}">(${captureCiphertext.toString()})(${JSON.stringify(destination)},${JSON.stringify(kid)},${expires},${expires===null?captureBatches.toString():'null'})</script></html>`;
}

function captureCiphertext(destination,kid,expires,installBatches){
  const button=id=>document.getElementById(id);
  const start=button('start'),download=button('download'),clear=button('clear'),status=button('status'),proof=button('proof');
  const save=button('save'),inventoryOption=button('inventory');
  const ns='process-observation-cipher-v1',encoder=new TextEncoder();
  const maxFrame=12*1024**2,maxFile=1500*1024**2;
  const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const fold=async(chain,bytes)=>hash(encoder.encode(chain+await hash(bytes)));
  const fail=code=>{throw Error(code);};
  const check=(v,code)=>{if(!v)fail(code);};
  const write=async(handle,raw)=>{
    const w=await handle.createWritable();
    try{await w.write(raw);await w.close();}catch(e){await w.abort().catch(()=>{});throw e;}
  };
  let active=false,expiryTimer,linkUntil=0;
  const scope=location.pathname+'/transfer/';
  function disarm(){
    clearTimeout(expiryTimer);save.hidden=true;save.removeAttribute('href');
  }
  window.addEventListener('pagehide',disarm);
  save.onclick=event=>{
    if(!event.isTrusted||Date.now()>=linkUntil){event.preventDefault();disarm();return;}
    status.textContent='已交給瀏覽器下載，待核對落地檔 / Đã chuyển cho trình duyệt, chờ kiểm tra tệp';
  };
  async function request(cursor,retry=true){
    const headers={'X-Observation-Destination':destination,'X-Observation-Scope':'v150-portable-business-v2'};
    if(cursor)headers['X-Observation-Continuation']=cursor;
    const inventory=inventoryOption?.checked===true;
    if(inventory)headers['X-Observation-Inventory']='manifest-names';
    for(let attempt=0;attempt<3;attempt++){
      let response,part;
      try{
        response=await fetch(location.pathname,{method:'POST',credentials:'same-origin',mode:'same-origin',referrerPolicy:location.pathname.endsWith('/private-file')?'same-origin':'',redirect:'error',cache:'no-store',headers});
        // Read one bounded response even if a proxy supplies an invalid body.
        const reader=response.body.getReader(),decoder=new TextDecoder();let text='',size=0;
        try{for(;;){
          const {value,done}=await reader.read();if(done)break;
          size+=value.byteLength;if(size>maxFrame+16384){await reader.cancel();fail('OBS_PAGE_LIMIT');}
          text+=decoder.decode(value,{stream:true});
        }}finally{reader.releaseLock();}
        part=JSON.parse(text+decoder.decode());
      }catch(e){if(!retry||inventory||attempt===2||e.message==='OBS_PAGE_LIMIT')throw e;continue;}
      if(!response.ok&&part.error==='OBS_SCOPE_RECORD_VALUES'){
        const c=part.classification;
        if(c&&['conversion','editor','other','complete'].every(k=>typeof c[k]==='boolean')){
          const labels=[];
          if(c.conversion)labels.push('舊轉換 / Chuyển đổi cũ');
          if(c.editor)labels.push('編輯器 / Trình biên tập');
          if(c.other)labels.push('其他 / Khác');
          labels.push(c.complete?'此群組已查完 / Đã xét hết nhóm này':'此群組未查完 / Chưa xét hết nhóm này');
          proof.textContent=labels.join(' · ');
        }
      }
      if(!response.ok&&inventory&&part.inventory&&['OBS_SCOPE_RECORD_VALUES','OBS_SCOPE_LEGACY_SOURCES','OBS_SCOPE_ALLOCATIONS'].includes(part.error)){
        for(const [area,title] of [['current','目前 / Hiện tại'],['history','歷史 / Lịch sử']]){
          for(const [group,label] of [['values','模組 / Mô-đun'],['legacySources','舊來源 / Nguồn cũ'],['allocations','分配 / Phân bổ']]){
            const f=part.inventory[area]?.[group];
            if(!f||!['conversion','editor','other','complete'].every(k=>typeof f[k]==='boolean'))continue;
            const line=document.createElement('span');
            line.textContent=title+' · '+label+' · '+[f.conversion&&'舊轉換 / Chuyển đổi cũ',f.editor&&'編輯器 / Trình biên tập',
              f.other&&'其他 / Khác',f.complete?'名稱已查完 / Đã xét hết tên':'名稱未查完 / Chưa xét hết tên'].filter(Boolean).join(' · ');
            proof.append(document.createElement('br'),line);
          }
        }
      }
      if(!response.ok&&part.error==='OBS_GRAPH_READ_CALLS'){
        const g=part.graph;
        if(['rows','members'].includes(part.phase)&&['row','immutable-bodies','wrapped-slot','inline-slot','resource','asset-index','attachment'].includes(g?.stage)&&
          ['head','get','list'].every(k=>Number.isInteger(g[k])&&g[k]>=0&&g[k]<=64)&&g.head+g.get+g.list===64){
          proof.textContent=part.phase+' / '+g.stage+' · HEAD '+g.head+' · GET '+g.get+' · LIST '+g.list;
        }
      }
      if(!response.ok)fail(/^(OBS_|BACKUP_)[A-Z_]{1,60}$/.test(part.error)?part.error:'OBS_READ_FAILED');
      check(part&&Object.keys(part).sort().join(',')==='complete,frame,id,next'&&/^[a-f0-9]{32}$/.test(part.id)&&
        typeof part.complete==='boolean'&&(part.complete?part.next===null:typeof part.next==='string'&&part.next.length<=6300)&&
        (part.frame===null?!part.complete:typeof part.frame==='string'&&part.frame.length<=maxFrame&&/^[A-Za-z0-9_.-]+$/.test(part.frame)),'OBS_DELIVERY');
      return part;
    }
  }
  async function originEstimate(){
    try{
      const {usage,quota}=await navigator.storage.estimate();
      if(Number.isFinite(usage)&&Number.isFinite(quota))return ' · 網站估計用量／配額 / Trang dùng／hạn mức ước tính: '+Math.round(usage/1048576)+' / '+Math.round(quota/1048576)+' MiB';
    }catch{}
    return '';
  }
  async function action(mode){
    if(active)return;
    if(inventoryOption)inventoryOption.disabled=true;
    active=true;disarm();start.disabled=download.disabled=clear.disabled=true;proof.textContent='';
    try{
      check(navigator.locks&&typeof navigator.storage?.getDirectory==='function','LOCAL_STORAGE_UNAVAILABLE');
      await navigator.locks.request(ns,{ifAvailable:true},async lock=>{
        check(lock,'LOCAL_CAPTURE_BUSY');
        const root=await navigator.storage.getDirectory();
        if(mode==='clear'){
          await root.removeEntry(ns,{recursive:true}).catch(e=>{if(e.name!=='NotFoundError')throw e;});
          const reg=await navigator.serviceWorker?.getRegistration(scope);
          if(reg?.scope===location.origin+scope)await reg.unregister();
          status.textContent='本機暫存已清除 / Đã xóa bản tạm';return;
        }
        check(expires===null||Date.now()<expires,'OBS_DISABLED');
        const dir=await root.getDirectoryHandle(ns,{create:true});
        const file=key=>dir.getFileHandle(key,{create:true});
        const stateFile=await file('checkpoint');
        const cp=await stateFile.getFile();
        check(cp.size<=16384,'LOCAL_CHECKPOINT');
        const s=cp.size?JSON.parse(await cp.text()):{kid,destination,expires,id:null,cursor:null,count:0,steps:0,bytes:0,chain:'',complete:false};
        check(s.kid===kid&&s.destination===destination&&s.expires===expires&&Number.isSafeInteger(s.count)&&s.count>=0&&s.count<=100000&&
          Number.isSafeInteger(s.steps)&&s.steps>=s.count&&s.steps<=100000&&Number.isSafeInteger(s.bytes)&&s.bytes>=0&&s.bytes<=maxFile&&
          (s.count===0?s.chain==='':/^[a-f0-9]{64}$/.test(s.chain)),'LOCAL_CHECKPOINT');
        if(mode==='download')check(s.complete,'LOCAL_NOT_READY');
        // Keep the last authorized finish cursor. It must succeed under the
        // current owner session on every assembly or repeat download.
        if(s.complete){
          const final=await request(s.cursor);
          check(final.complete&&final.id===s.id,'OBS_CONTINUATION');
        }
        while(!s.complete){
          check(++s.steps<=100000,'OBS_LOCAL_LIMIT');
          const part=await request(s.cursor);
          check(!s.id||part.id===s.id,'OBS_JOB_MISMATCH');s.id=part.id;
          if(part.frame){
            const bytes=encoder.encode(part.frame+'\n');
            s.bytes+=bytes.length;check(s.bytes<=maxFile,'OBS_LOCAL_LIMIT');
            await write(await file('part-'+s.count),bytes);
            s.chain=await fold(s.chain,bytes);s.count++;
          }
          if(part.complete){check(s.cursor&&part.frame,'OBS_INCOMPLETE');s.complete=true;}
          else s.cursor=part.next;
          await write(stateFile,JSON.stringify(s));
          status.textContent='已加密 / Đã mã hóa: '+s.count;
        }
        if(mode==='download'){
          const hashes=new Uint8Array(32*s.count);let chain='',bytes=0;
          for(let i=0;i<s.count;i++){
            const f=await(await dir.getFileHandle('part-'+i)).getFile();
            check(f.size>0&&f.size<=maxFrame+1,'LOCAL_CHECKPOINT');
            const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()));
            hashes.set(digest,32*i);
            const hex=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
            chain=await hash(encoder.encode(chain+hex));bytes+=f.size;
          }
          check(chain===s.chain&&bytes===s.bytes,'LOCAL_CHECKPOINT');
          await write(await file('delivery-index'),hashes);
          const indexHash=await hash(hashes);
          // Reauthorize after a long assembly before creating any download.
          const final=await request(s.cursor);check(final.complete&&final.id===s.id,'OBS_CONTINUATION');
          check(navigator.serviceWorker,'LOCAL_DOWNLOAD_UNAVAILABLE');
          const reg=await navigator.serviceWorker.register(scope+'worker.js',{scope,updateViaCache:'none'});
          const worker=reg.installing||reg.waiting||reg.active;
          check(worker&&reg.scope===location.origin+scope,'LOCAL_DOWNLOAD_UNAVAILABLE');
          const deadline=Date.now()+15000;
          while(worker.state!=='activated'){
            check(worker.state!=='redundant'&&Date.now()<deadline,'LOCAL_DOWNLOAD_UNAVAILABLE');await new Promise(resolve=>setTimeout(resolve,50));
          }
          const token=crypto.randomUUID();
          linkUntil=Math.min(Date.now()+45000,expires??Infinity);
          await write(await file('ticket'),JSON.stringify({token,id:s.id,chain:s.chain,indexHash,until:linkUntil}));
          save.referrerPolicy='same-origin';save.href=scope+'file/'+token;
          expiryTimer=setTimeout(disarm,Math.max(0,linkUntil-Date.now()));
          save.hidden=false;status.textContent='請點「儲存密文」 / Chọn “Lưu tệp mã hóa”';
        }else status.textContent='密文已備妥 / Tệp mã hóa đã sẵn sàng';
        proof.textContent='ID '+s.id+' · '+s.bytes+' bytes · SHA-256 chain '+s.chain;
        download.disabled=false;
      });
    }catch(e){
      const code=/^(?:OBS_|BACKUP_|LOCAL_)[A-Z_]+$/.test(e.message)?e.message:
        e.name==='QuotaExceededError'?'LOCAL_DISK_FULL':'LOCAL_CAPTURE_FAILED';
      status.textContent='未完成 / Chưa hoàn tất: '+code;
      if(code==='LOCAL_DISK_FULL')status.textContent+=await originEstimate();
    }finally{active=false;start.disabled=clear.disabled=false;if(inventoryOption)inventoryOption.disabled=false;}
  }
  installBatches?.({destination,kid,request,scope,hash,fold,check,originEstimate});
  start.onclick=()=>action('prepare');download.onclick=()=>action('download');clear.onclick=()=>action('clear');
}
