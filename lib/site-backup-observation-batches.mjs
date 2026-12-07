// Embedded only in the standing owner shell.
export const batchControls='<section><h2>分批下載密文 / Tải từng phần mã hóa</h2><p>逐批核對磁碟檔案的 SHA-256，再合成一份備份。 / Kiểm tra SHA-256 từng tệp trên đĩa rồi ghép thành một bản sao lưu.</p><button id="batch">開始新的分批擷取 / Bắt đầu lượt thu thập mới</button> <a id="batchsave" hidden>下載這批密文 / Tải phần mã hóa</a> <label>磁碟檔案 SHA-256 / SHA-256 của tệp trên đĩa <input id="diskhash" maxlength="64" autocomplete="off" spellcheck="false"></label> <button id="ack">核對已下載檔案 / Kiểm tra tệp đã tải</button> <button id="newbatch">重新開始分批擷取 / Bắt đầu lại</button><p id="batchstatus" role="status"></p><p id="batchproof"></p></section>';
export function captureBatches({destination,kid,request,scope,hash,fold,check,originEstimate}){
  const el=id=>document.getElementById(id),prepare=el('batch'),save=el('batchsave'),ack=el('ack'),reset=el('newbatch');
  const status=el('batchstatus'),proof=el('batchproof'),input=el('diskhash');
  const delivery=el('deliverycheck'),deliveryStatus=el('deliverystatus');
  const ns='process-observation-batch-v1:'+kid+':'+destination,encoder=new TextEncoder(),MiB=1024**2;
  const blank=()=>({id:null,cursor:null,count:0,steps:0,bytes:0,chain:'',complete:false});
  let port,frames,residentCheckpoint,active=false,expiry,arrival;
  function unlink(){
    clearTimeout(arrival);clearTimeout(expiry);port?.close();port=null;save.hidden=true;save.removeAttribute('href');
  }
  function disarm(){unlink();frames=null;residentCheckpoint=null;}
  window.addEventListener('pagehide',disarm);
  function persist(state){
    const json=JSON.stringify(state);check(json.length<=18000,'LOCAL_CHECKPOINT');
    localStorage.setItem(ns,json);
  }
  function readState(){
    const raw=localStorage.getItem(ns);
    if(raw===null)return {base:blank(),pending:null};
    check(raw.length<=18000,'LOCAL_CHECKPOINT');
    let state;
    try{state=JSON.parse(raw);}catch{throw Error('LOCAL_CHECKPOINT');}
    const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
    function verify(s){
      check(s&&/^[a-f0-9]{32}$/.test(s.id)&&/^[-\w]{40,6300}$/.test(s.cursor)&&
        typeof s.complete==='boolean'&&integer(s.count,0,100000)&&integer(s.steps,Math.max(1,s.count),100000)&&
        integer(s.bytes,s.count,1500*MiB)&&(s.count>0?/^[a-f0-9]{64}$/.test(s.chain):s.chain===''&&s.bytes===0)&&
        (!s.complete||s.count>0),'LOCAL_CHECKPOINT');
    }
    verify(state?.base);
    if(state.pending!==null){
      const p=state.pending,s=state.base;verify(p?.next);
      check(!s.complete&&p.next.id===s.id&&integer(p.next.count-s.count,1,128)&&p.next.steps>s.steps&&
        integer(p.bytes,1,28*MiB+1)&&p.bytes===p.next.bytes-s.bytes&&/^[a-f0-9]{64}$/.test(p.digest)&&
        new RegExp('^observation-'+s.id+'-'+s.count+'-[a-f0-9-]{36}\\.jwel-part$').test(p.name),'LOCAL_CHECKPOINT');
    }
    return state;
  }
  async function authorize(s){
    const r=await fetch(location.pathname,{method:'POST',mode:'same-origin',referrerPolicy:location.pathname.endsWith('/private-file')?'same-origin':'',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{
      'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination,
      'X-Observation-Continuation':s.cursor,[s.complete?'X-Observation-Transfer-Check':'X-Observation-Batch-Check']:'1'}});
    check(r.ok&&(await r.json()).id===s.id,'OBS_CONTINUATION');
  }
  function label(s){
    prepare.textContent=s.id?'準備或繼續這次擷取 / Chuẩn bị hoặc tiếp tục lượt này':'開始新的分批擷取 / Bắt đầu lượt thu thập mới';
  }
  function show(s){
    label(s);
    if(s.complete)proof.textContent='ID '+s.id+' · '+s.bytes+' bytes · SHA-256 chain '+s.chain;
    status.textContent=s.complete?'各批磁碟雜湊已核對，待合併及還原驗證 / Đã kiểm tra các phần; chờ ghép và kiểm tra khôi phục':
      '已核對分段 / Khung đã kiểm tra: '+s.count;
  }
  async function arm(s,pending){
    unlink();
    const reg=await navigator.serviceWorker.register(scope+'worker.js',{scope,updateViaCache:'none'});
    const worker=reg.installing||reg.waiting||reg.active,until=Date.now()+15000;
    check(worker&&reg.scope===location.origin+scope,'LOCAL_DOWNLOAD_UNAVAILABLE');
    while(worker.state!=='activated'){
      check(worker.state!=='redundant'&&Date.now()<until,'LOCAL_DOWNLOAD_UNAVAILABLE');await new Promise(r=>setTimeout(r,50));
    }
    const channel=new MessageChannel(),token=crypto.randomUUID();port=channel.port1;
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('LOCAL_DOWNLOAD_UNAVAILABLE')),5000);
      channel.port1.onmessage=e=>{
        if(channel.port1!==port)return;
        if(e.data==='ready'){clearTimeout(timer);resolve();return;}
        const stage=e.data?.stage;
        if(stage){
          clearTimeout(arrival);
          if(stage==='claimed')status.textContent='下載服務已收到要求，正在驗證站主登入 / Đã nhận yêu cầu tải; đang xác thực chủ sở hữu';
          if(stage==='request-refused')status.textContent='下載要求未通過檢查；本批尚未核對 / Yêu cầu tải không hợp lệ; phần này chưa được đối chiếu';
          if(stage==='accepted')status.textContent='下載服務已驗證授權，正在傳送密文 / Đã xác thực; đang truyền dữ liệu mã hóa';
          if(stage==='streamed')status.textContent='密文已送出，請核對磁碟檔案 / Đã truyền dữ liệu mã hóa; hãy kiểm tra tệp trên đĩa';
          if(stage==='refused'||stage==='failed')status.textContent='本批下載未完成；請保留本批，尚未核對磁碟檔 / Chưa tải xong; giữ phần này để đối chiếu';
          return;
        }
        const i=e.data?.index;
        if(Number.isInteger(i)&&i>=0&&i<frames?.length)channel.port1.postMessage(frames[i]);
      };
      worker.postMessage({op:'cipher-batch-v1',token,kid,id:s.id,cursor:s.cursor,name:pending.name,
        count:frames.length,bytes:pending.bytes},[channel.port2]);
    });
    prepare.textContent='更新本批下載連結 / Làm mới liên kết tải phần này';
    status.textContent=pending.name+' · '+pending.bytes+' bytes';
    save.referrerPolicy='same-origin';save.href=scope+'batch/'+token;save.hidden=false;
    expiry=setTimeout(()=>{
      save.hidden=true;save.removeAttribute('href');
      status.textContent=pending.name+' · '+pending.bytes+' bytes · 連結已過期，可更新 / Liên kết đã hết hạn, có thể làm mới';
    },45000);
  }
  save.onclick=e=>{if(!e.isTrusted){e.preventDefault();return;}
    clearTimeout(expiry);setTimeout(()=>{save.hidden=true;save.removeAttribute('href');},0);
    status.textContent='已點選下載，等候下載服務回應 / Đã yêu cầu tải; đang chờ phản hồi';
    arrival=setTimeout(()=>{status.textContent='尚未收到下載服務回應；請檢查是否有檔案，保留本批 / Chưa nhận phản hồi; hãy kiểm tra tệp và giữ phần này';},15000);};
  async function action(mode){
    if(active)return;
    if(deliveryStatus)deliveryStatus.textContent='';
    active=true;prepare.disabled=ack.disabled=reset.disabled=true;
    try{
      await navigator.locks.request(ns,{ifAvailable:true},async lock=>{
        check(lock,'LOCAL_CAPTURE_BUSY');
        if(mode==='reset'){
          if(localStorage.getItem(ns)!==null&&confirm('開始新的分批擷取？保留所有磁碟檔案。 / Bắt đầu lại và giữ các tệp trên đĩa?')){
            disarm();localStorage.removeItem(ns);proof.textContent='';input.value='';show(blank());
          }
          return;
        }
        const state=readState(),s=state.base;
        if(residentCheckpoint&&residentCheckpoint!==JSON.stringify(state))disarm();
        if(mode==='handoff'){
          check(s.complete&&!state.pending,'OBS_INCOMPLETE');await authorize(s);
          deliveryStatus.textContent='ID '+s.id+' · '+s.chain;return;
        }
        if(s.id)await authorize(s);
        if(mode==='ack'){
          const p=state.pending;
          check(p&&/^[a-f0-9]{64}$/.test(input.value.trim().toLowerCase())&&input.value.trim().toLowerCase()===p.digest,'LOCAL_DISK_HASH_MISMATCH');
          await authorize(p.next);state.base=p.next;state.pending=null;persist(state);disarm();input.value='';show(state.base);return;
        }
        if(s.complete){show(s);return;}
        // A second tab may have acknowledged, replaced or reset this journal.
        // Only its exact still-pending encrypted batch can receive a fresh ticket.
        if(state.pending&&residentCheckpoint){
          await authorize(state.pending.next);
          await arm(state.pending.next,state.pending);
          return;
        }
        if(state.pending&&!confirm('重取尚未核對的一批？已有檔案可直接輸入雜湊。 / Tải lại phần chưa xác nhận? Nếu đã lưu, nhập SHA-256.'))return;
        disarm();proof.textContent='';frames=[];let bytes=0;
        if(!s.id){
          const first=await request(null,false);check(!first.frame&&!first.complete&&first.next,'OBS_CONTINUATION');
          Object.assign(s,{id:first.id,cursor:first.next,steps:1});persist(state);label(s);
        }
        const next={...s};
        do{
          check(++next.steps<=100000,'OBS_LOCAL_LIMIT');
          const part=await request(next.cursor);check(part.id===next.id,'OBS_JOB_MISMATCH');
          if(part.frame){
            const data=encoder.encode(part.frame+'\n');frames.push(data);bytes+=data.length;
            next.bytes+=data.length;check(next.bytes<=1500*MiB&&++next.count<=100000,'OBS_LOCAL_LIMIT');
            next.chain=await fold(next.chain,data);
          }
          if(part.complete){check(part.frame,'OBS_INCOMPLETE');next.complete=true;}else next.cursor=part.next;
          status.textContent='已加密 / Đã mã hóa: '+next.count;
        }while(!next.complete&&bytes<16*MiB&&frames.length<128);
        const name='observation-'+next.id+'-'+s.count+'-'+crypto.randomUUID()+'.jwel-part';
        const pending={next,digest:await hash(await new Blob(frames).arrayBuffer()),name,bytes};
        await authorize(next);state.pending=pending;persist(state);
        residentCheckpoint=JSON.stringify(state);await arm(next,pending);
      });
    }catch(e){
      status.textContent='未完成 / Chưa hoàn tất: '+(/^(OBS_|LOCAL_|BACKUP_)[A-Z_]+$/.test(e.message)?e.message:
        e.name==='QuotaExceededError'?'LOCAL_CHECKPOINT_QUOTA':'LOCAL_CAPTURE_FAILED');
      if(e.name==='QuotaExceededError')status.textContent+=await originEstimate();
      if(mode==='prepare'){
        if(residentCheckpoint&&e.message==='LOCAL_DOWNLOAD_UNAVAILABLE')unlink();else disarm();
      }
    }finally{active=false;prepare.disabled=ack.disabled=reset.disabled=false;}
  }
  if(delivery){
    delivery.onclick=()=>action('handoff');
    window.addEventListener('pagehide',()=>{deliveryStatus.textContent='';});
  }
  prepare.onclick=()=>action('prepare');ack.onclick=()=>action('ack');reset.onclick=()=>action('reset');
  (async()=>{try{const s=readState();if(!s.base.id)return;label(s.base);await authorize(s.base);show(s.base);
    if(s.pending)status.textContent=s.pending.name+' · '+s.pending.bytes+' bytes';
  }catch{status.textContent='請核對原登入及本機進度，再繼續或明確重新開始 / Kiểm tra phiên đăng nhập và tiến độ trước khi tiếp tục hoặc bắt đầu lại';}})();
}
