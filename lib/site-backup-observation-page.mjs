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
<p role="status" id="status"></p></main><script nonce="${nonce}">
const start=document.querySelector('#start'),status=document.querySelector('#status');
start.addEventListener('click',async()=>{
  let writer;
  start.disabled=true;
  try{
    if(!window.showDirectoryPicker)throw Error('LOCAL_DIRECTORY_UNAVAILABLE');
    const dir=await window.showDirectoryPicker({mode:'readwrite'});
    const name='observed-'+crypto.randomUUID()+'.capture';
    const file=await dir.getFileHandle(name,{create:true});
    writer=await file.createWritable();
    let cursor=null,id,count=0,step=0;
    do{
      if(++step>4200)throw Error('OBS_LOCAL_LIMIT');
      const h={'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':'${destination}'};
      if(cursor)h['X-Observation-Continuation']=cursor;
      const resp=await fetch(location.pathname,{method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',headers:h});
      const part=await resp.json();
      if(!resp.ok)throw Error(part.error+' / '+part.phase);
      if(id&&part.id!==id)throw Error('OBS_JOB_MISMATCH');
      id=part.id;
      if(part.page||part.receipt)await writer.write(JSON.stringify({id,page:part.page,receipt:part.receipt})+'\\n');
      if(part.page)count++;
      status.textContent='已擷取資料頁 / Trang đã thu thập: '+count;
      cursor=part.next;
      if(!cursor&&!part.receipt)throw Error('OBS_INCOMPLETE');
    }while(cursor);
    await writer.close();writer=null;
    status.textContent='擷取已存入選定目錄，待離線驗證 / Đã lưu để kiểm tra ngoại tuyến: '+name;
  }catch(e){
    if(writer)await writer.abort().catch(()=>{});
    status.textContent='擷取未完成 / Chưa hoàn tất: '+(/^[A-Z_0-9]+(?: \\/ [a-z]+)?$/.test(e.message)?e.message:'LOCAL_OR_NETWORK_FAILURE');
  }finally{start.disabled=false;}
});</script></html>`;
}
