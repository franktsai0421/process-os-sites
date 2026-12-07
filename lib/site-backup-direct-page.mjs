export function directPage(nonce,destination,job){
 return '<section id="direct-panel"><h2>普通附件分批下載 / Tải từng tệp đính kèm</h2>'+
 '<button id="direct-prepare">準備或繼續 / Chuẩn bị hoặc tiếp tục</button><p><a hidden id="direct-file" referrerpolicy="same-origin" href="'+
 '/api/site-backup-observation/private-file/direct">下載本批密文 / Tải phần này</a></p><button id="direct-status">讀回附件收據 / Đọc biên nhận</button>'+
 '<details><summary>Dot 磁碟核對 / Kiểm tra tệp Dot</summary><pre id="direct-enrollment"></pre><pre id="direct-info"></pre><pre id="direct-confirmed"></pre><textarea id="direct-proof" aria-label="Dot"></textarea>'+
 '<button id="direct-check">核對磁碟檔案 / Kiểm tra tệp</button><button id="direct-approve">驗證候選 / Xác minh tệp</button><button id="direct-ack">確認 / Xác nhận</button></details><p role="status" id="direct-msg"></p>'+
 '<script nonce="'+nonce+'">('+ui.toString()+')('+JSON.stringify(destination)+','+JSON.stringify(job)+')</script></section>';
}
function ui(destination,job){
 const el=id=>document.getElementById('direct-'+id),key='dot-direct-v1-'+job;
 let state=JSON.parse(sessionStorage.getItem(key)||'null'),busy=false;
 const save=s=>{sessionStorage.setItem(key,JSON.stringify(s));state=s;};
 async function post(action,fields){
   const r=await fetch(location.pathname+'/direct',{method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',referrerPolicy:'same-origin',cache:'no-store',headers:{
    'Content-Type':'application/json','X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination},body:JSON.stringify({...fields,action})});
   const v=await r.json();if(!r.ok)throw Error(v.error||'DIRECT_REFUSED');return v;
 }
 function click(id,fn){el(id).onclick=async()=>{if(busy)return;busy=true;try{await fn();}catch(e){el('msg').textContent=e.message;}finally{busy=false;}};}
 click('prepare',async()=>{
   el('file').hidden=true;el('info').textContent='';if(!state){const start=await post('start',{});save({...start,enrollment:start});}
   el('enrollment').textContent=JSON.stringify(state.enrollment);
   if(state.complete){el('msg').textContent='已確認全部批次 / Đã xác nhận tất cả';return;}
   // Bound one interaction; a further click continues from the sealed cursor.
   for(let i=0;i<16;i++){
     const v=await post('plan',{base:state.base});if(v.advance){save({...state,base:v.advance,attempt:null});continue;}
     if(v.run!==state.run||v.id!==state.id||v.ordinal!==state.ordinal)throw Error('DIRECT_STATE');
     save({...state,attempt:v.attempt});el('file').hidden=false;el('msg').textContent='批次可下載 / Có thể tải';return;
   }el('msg').textContent='盤點已前進，請繼續 / Hãy tiếp tục';
 });
 click('status',async()=>{const info=await post('status',{base:state.base,attempt:state.attempt});el('info').textContent=JSON.stringify(info);el('msg').textContent='已讀收據，待磁碟核對 / Đã đọc biên nhận';});
 click('check',async()=>{const m=JSON.parse(el('proof').value),info=JSON.parse(el('info').textContent);
   el('info').textContent=JSON.stringify({...await post('check',{base:state.base,attempt:state.attempt,landing:info.landing,bytes:m.bytes,sha256:m.sha256}),base:state.base});
 });
 click('approve',async()=>{const p=JSON.parse(el('proof').value);
   if(p.run!==state.run||p.ordinal!==state.ordinal||p.base!==state.base)throw Error('DIRECT_STATE');
   el('info').textContent=JSON.stringify(await post('approve',p));
 });
 click('ack',async()=>{const proof=JSON.parse(el('proof').value);
   // A canonical local winner can be retried after an HTTP reply is lost or
   // a different landing replaces the attachment cookie. It cannot rewind UI.
   if(!state||proof.run!==state.run||proof.id!==state.id)throw Error('DIRECT_STATE');
   const replay=state.lastAck&&proof.ordinal+1===state.ordinal&&state.lastAck.base.startsWith(proof.voucher+'.');
   if(!replay&&(proof.ordinal!==state.ordinal||proof.base!==state.base))throw Error('DIRECT_STATE');
   const next=await post('ack',proof);
   if(next.id!==state.id||next.run!==state.run||next.ordinal!==proof.ordinal+1||replay&&next.base!==state.lastAck.base)throw Error('DIRECT_STATE');
   if(!replay)save({...state,...next,lastAck:next,attempt:null});el('confirmed').textContent=JSON.stringify(next);el('file').hidden=true;el('info').textContent='';el('proof').value='';
   el('msg').textContent=next.complete?'已確認全部批次 / Đã xác nhận tất cả':'磁碟已確認 / Đã xác nhận tệp';
 });
}
