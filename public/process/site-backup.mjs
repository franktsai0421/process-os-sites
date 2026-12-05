const api='/api/site-backup?action=',tail='\nPROCESS-OS-BACKUP-COMPLETE/2\n';
const t=(zh,vi)=>document.documentElement.lang.startsWith('vi')?vi:zh;
let instance;
const safeRun=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)?id:'';
function element(tag,text,cls){
  const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;
}
function button(text,click,secondary=false){
  const node=element('button',text,secondary?'sb-secondary':'sb-primary');node.type='button';node.onclick=click;return node;
}
async function request(action,options={}){
  const response=await fetch(api+action,{credentials:'same-origin',cache:'no-store',redirect:'error',...options});
  if(!response.ok){
    const info=await response.json().catch(()=>({})),error=Error(info.error||(action==='export'?'BACKUP_EXPORT_HTTP_'+response.status:String(response.status)));
    error.run=safeRun(response.headers.get('X-Backup-Run'));throw error;
  }
  return response;
}
export async function mountBackup(host){
  instance?.dispose();
  if(!document.querySelector('link[href="/process/site-backup.css"]')){
    const link=element('link');link.rel='stylesheet';link.href='/process/site-backup.css';document.head.append(link);
  }
  const lifetime=new AbortController(),root=element('section',undefined,'site-backup'),title=element('h1',t('資料備份與還原','Sao lưu và khôi phục dữ liệu'));
  root.dataset.i18nSkip='true';host.replaceChildren(root);root.append(title);
  const session=window.ProcessSync,owner=session?.captureDelivery?.();
  const current=()=>root.isConnected&&(!owner||session?.isCurrentDelivery?.(owner)!==false)&&!lifetime.signal.aborted;
  const dialog=element('dialog',undefined,'sb-dialog');
  const language=()=>{if(current()&&!busy)void mountBackup(host);};
  let busy=false,submitted=false,file=null,preview=null;
  instance={dispose(){lifetime.abort();dialog.remove();window.removeEventListener('process-language-change',language);}};
  window.addEventListener('process-language-change',language);
  const statusBox=element('p',t('正在讀取站點狀態…','Đang đọc trạng thái trang…'),'sb-message');statusBox.setAttribute('role','status');root.append(statusBox);
  let state;
  try{state=await (await request('status',{signal:lifetime.signal})).json();}catch{if(current())statusBox.textContent=t('無法驗證站點或擁有者，請重新登入。','Không thể xác minh trang hoặc chủ sở hữu. Hãy đăng nhập lại.');return;}
  if(!current())return;
  statusBox.remove();
  const details=element('dl',undefined,'sb-info');
  function fact(label,value){const box=element('div');box.append(element('dt',label),element('dd',value));details.append(box);return box.lastChild;}
  fact(t('目前站點','Trang hiện tại'),new URL(state.site).hostname);
  fact(t('程式版本 / 備份格式','Phiên bản / định dạng'),(state.program?.slice(0,12)||t('無法確認','Chưa xác minh'))+' / '+(state.format==='PROCESS_OS_SITE_BACKUP_V2'?'V2':'V1'));
  const statusKey='process-backup-received-v1:'+state.project;
  let last='';try{last=localStorage.getItem(statusKey)||'';}catch{}
  const receipt=fact(t('本瀏覽器最近完整接收','Lần nhận đủ gần nhất trên trình duyệt'),last||t('尚無紀錄','Chưa có bản ghi'));
  if(state.lastHistoricalSnapshot)fact(t('資料庫最近保留快照','Ảnh chụp CSDL gần nhất'),state.lastHistoricalSnapshot);
  if(state.freshPhase)fact(t('隔離站點還原狀態','Trạng thái khôi phục trang cô lập'),state.freshPhase==='active'?t('已啟用','Đã kích hoạt'):t('暫存中，尚未啟用','Đang chuẩn bị, chưa kích hoạt'));
  root.append(details);
  const grid=element('div',undefined,'sb-grid');root.append(grid);
  function card(name,description){
    const box=element('section',undefined,'sb-card');box.append(element('h2',name),element('p',description));grid.append(box);return box;
  }
  const ex=card(t('匯出備份','Xuất bản sao lưu'),t('將已儲存的資料、歷史紀錄與附件下載為一個檔案。請將公司資料存放於私人位置。','Tải dữ liệu đã lưu, lịch sử và tệp đính kèm vào một tệp. Hãy lưu dữ liệu công ty ở nơi riêng tư.'));
  const im=card(t('匯入備份','Nhập bản sao lưu'),t('選擇目標模式及備份檔，先檢查內容與相容性。','Chọn chế độ đích và tệp sao lưu để kiểm tra nội dung và khả năng tương thích.'));
  const exStatus=element('p','','sb-message'),imStatus=element('p','','sb-message');
  for(const s of [exStatus,imStatus])s.setAttribute('role','status');
  const fieldset=element('fieldset'),legend=element('legend',t('還原目標','Đích khôi phục'));fieldset.append(legend);im.append(fieldset);
  for(const [value,label] of [['fresh',t('空白的新隔離站點','Trang cô lập mới và trống')],['same-site',t('目前站點復原','Khôi phục trên trang hiện tại')]]){
    const line=element('label',undefined,'sb-choice'),radio=element('input');
    radio.type='radio';radio.name='sb-mode';radio.value=value;line.append(radio,document.createTextNode(label));fieldset.append(line);
  }
  const fileLabel=element('label',t('備份檔案','Tệp sao lưu'),'sb-file'),picker=element('input');picker.type='file';picker.accept='.backup,application/octet-stream';fileLabel.append(picker);im.append(fileLabel);
  const frozen=t('目前站點復原已停用。尚無涵蓋所有寫入的維護鎖，也無法驗證資料庫與附件能一併回復。','Khôi phục tại chỗ đang tắt. Chưa có khóa bảo trì cho mọi thao tác ghi và chưa thể xác minh hoàn tác cả CSDL lẫn tệp đính kèm.');
  const choose=()=>fieldset.querySelector('input:checked')?.value;
  const inspect=button(t('預覽備份','Xem trước'),()=>run('preview',imStatus));
  const review=button(t('檢視還原確認','Xem xác nhận khôi phục'),showConfirm,true);
  const output=button(t('下載備份檔','Tải bản sao lưu'),()=>run('export',exStatus));
  ex.append(output,exStatus);im.append(inspect,review,imStatus);
  function controls(){
    output.disabled=busy||!state.program;fieldset.disabled=picker.disabled=busy;
    inspect.disabled=busy||submitted||!file||!choose()||!state.program||choose()==='fresh'&&!state.freshConfigured;
    review.hidden=!preview;review.disabled=busy;
  }
  function reset(){
    preview=null;file=picker.files[0]||null;
    imStatus.textContent=choose()==='same-site'?frozen:choose()==='fresh'&&!state.freshConfigured?t('請在已初始化的空白隔離站點開啟此頁，再選取檔案。','Mở trang này tại trang cô lập trống đã khởi tạo rồi chọn tệp.'):'';
    if(file&&file.size>state.limits.total){file=null;imStatus.textContent=t('檔案超過此格式的容量上限。','Tệp vượt giới hạn dung lượng.');}
    controls();
  }
  fieldset.onchange=picker.onchange=reset;controls();
  function showConfirm(){
    if(!preview||!current())return;
    dialog.replaceChildren();dialog.setAttribute('aria-labelledby','backup-confirm-title');
    const h=element('h2',t('確認還原目標','Xác nhận đích khôi phục'));h.id='backup-confirm-title';
    const s=preview.summary;
    dialog.append(h,element('p',state.site),element('p',t('備份來源','Nguồn sao lưu')+' · '+s.source+' · '+s.createdAt),
      element('p',t('備份修訂 / 目前修訂','Bản sửa đổi sao lưu / hiện tại')+' · '+s.revision+' / '+preview.currentRevision));
    if(!preview.restorable)dialog.append(element('p',t('若執行復原，備份後的草稿、送審、核准和附件變更都會被取代。','Nếu khôi phục, các thay đổi sau bản sao lưu về bản nháp, trình duyệt, phê duyệt và tệp sẽ bị thay thế.')),element('p',frozen));
    const label=element('label',t('輸入完整站點網址','Nhập địa chỉ trang đầy đủ')),input=element('input');input.type='text';input.autocomplete='off';label.append(input);
    const second=element('label',undefined,'sb-choice'),ack=element('input');ack.type='checkbox';second.append(ack,document.createTextNode(t('我已核對備份與目標站點','Tôi đã kiểm tra bản sao lưu và trang đích')));
    const confirm=button(t('確認還原','Xác nhận khôi phục'),()=>{dialog.close();void run('restore',imStatus);});
    input.disabled=ack.disabled=!preview.restorable;confirm.disabled=true;const gate=()=>{confirm.disabled=!preview.restorable||input.value!==state.site||!ack.checked;};input.oninput=ack.onchange=gate;
    dialog.append(label,second,button(t('取消','Hủy'),()=>dialog.close(),true),confirm);root.append(dialog);dialog.showModal();
  }
  async function run(action,status){
    if(busy||!current())return;busy=true;controls();
    status.textContent=action==='restore'?t('正在驗證與還原，請保留此頁。','Đang kiểm tra và khôi phục, hãy giữ trang mở.'):t('正在檢查資料與附件…','Đang kiểm tra dữ liệu và tệp…');
    const signal=AbortSignal.any([lifetime.signal,AbortSignal.timeout(10*60*1000)]);
    let exportRun='',receiving=false;
    try{
      if(action==='export'){
        const readyJob=safeRun(state.readyJob);
        const response=await request(readyJob?'ready&job='+readyJob:'export',{method:'POST',signal});
        exportRun=safeRun(response.headers.get('X-Backup-Run'));receiving=true;
        if(current())status.textContent=t('正在接收備份檔案…','Đang nhận tệp sao lưu…');
        let blob,manifest=response.headers.get('X-Backup-Manifest'),cutAt='';
        if(response.headers.get('Content-Type')?.split(';')[0]==='application/json'){
          const info=await response.json();
          if(readyJob&&info.job!==readyJob)throw Error('BACKUP_READY_RECEIPT');
          const {receiveReady}=await import('./site-backup-ready.mjs');
          blob=await receiveReady(info,(job,i,partSignal)=>request('download-part&job='+job+'&part='+i,{signal:AbortSignal.any([signal,partSignal])}),(n,rate)=>{
            if(current())status.textContent=t('資料備份時間','Thời điểm sao lưu dữ liệu')+' '+info.cutAt+' · '+(n/1e6).toFixed(1)+' / '+(info.bytes/1e6).toFixed(1)+' MB · '+rate.toFixed(2)+' MB/s';
          });
          state.readyJob=info.job;manifest=info.manifestSha;cutAt=info.cutAt;
        }else{
          blob=await response.blob();
          if(String(blob.size)!==response.headers.get('X-Backup-Bytes')||await blob.slice(-tail.length).text()!==tail)throw Error('BACKUP_TRUNCATED');
        }
        if(!current())return;
        const link=element('a'),href=URL.createObjectURL(blob);link.href=href;link.download='ProcessOS-'+new URL(state.site).hostname+'-'+new Date().toISOString().slice(0,10)+'.backup';link.click();setTimeout(()=>URL.revokeObjectURL(href),60000);
        const now=new Date().toISOString();receipt.textContent=now;try{localStorage.setItem(statusKey,now);}catch{}
        status.textContent=(cutAt?t('資料備份時間','Thời điểm sao lưu dữ liệu')+' '+cutAt+' · '+t('傳輸驗證完成','Đã xác minh truyền tệp')+' '+now+' · ':'')+t('完整檔案已交給瀏覽器下載。','Đã chuyển tệp đầy đủ cho trình duyệt tải xuống.')+' '+t('清單 SHA-256','SHA-256 danh mục')+' '+manifest;
      }else{
        const headers={'Content-Type':'application/octet-stream','X-Backup-Mode':choose()};
        if(action==='restore'){headers['X-Backup-Confirmation']=preview.confirmation;headers['X-Backup-Confirm-Site']=state.site;submitted=true;}
        const response=await request(action,{method:'POST',body:file,headers,signal}),result=await response.json();
        if(!current())return;
        if(action==='preview'){
          preview=result;const s=result.summary;
          status.textContent=s.createdAt+' · '+t('修訂','Bản sửa đổi')+' '+s.revision+' · '+s.attachments+' '+t('個附件','tệp đính kèm')+' · '+s.history+' '+t('筆歷史快照','ảnh chụp lịch sử');
          showConfirm();
        }else{preview=null;submitted=false;state.freshConfigured=false;status.textContent=t('隔離站點已完成還原。','Đã khôi phục trang cô lập.');}
      }
    }catch(error){
      let code=/^[A-Z0-9_]+$/.test(error.message)?error.message:'';
      if(action==='export'){
        if(signal.reason?.name==='TimeoutError')code='BACKUP_EXPORT_TIMEOUT';
        else if(!code)code=receiving?'BACKUP_EXPORT_STREAM_INTERRUPTED':'BACKUP_EXPORT_REQUEST_INTERRUPTED';
        exportRun=exportRun||safeRun(error.run);
        if(exportRun)code+=' · '+t('追蹤碼','Mã tra cứu')+' '+exportRun;
      }
      if(current()&&code.startsWith('BACKUP_SOURCE_CUT_UNAVAILABLE')){status.textContent=t('目前無法固定全站資料與附件的同一備份時間。未產生備份檔。','Chưa thể cố định dữ liệu và tệp đính kèm toàn trang tại cùng một thời điểm. Chưa tạo tệp sao lưu.');return;}
      if(current())status.textContent=(submitted?t('還原結果尚待確認；請重新開啟站點核對，勿重送。','Chưa xác minh kết quả. Mở lại trang để kiểm tra trước khi thử lại.'):t('無法完成。','Không thể hoàn tất.'))+' '+code;
      if(action!=='export')preview=null;
    }finally{busy=false;if(current())controls();}
  }
}
const stand=document.getElementById('backup-root');
if(stand){void mountBackup(stand);document.getElementById('backup-language').onclick=()=>{document.documentElement.lang=document.documentElement.lang==='vi'?'zh-Hant':'vi';window.dispatchEvent(new Event('process-language-change'));};}
