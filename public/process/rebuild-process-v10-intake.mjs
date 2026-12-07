/** Optional, owner-private control; the server independently gates every write. */
export function observeProcessV10Intake({eligible,save,recover,seal,pending,repaint,message}){
 const id='process-v10-stage-intake';
 const tr=(zh,vi)=>document.documentElement.lang==='vi'?vi:zh;
 const element=(tag,words)=>{const n=document.createElement(tag);if(words)n.textContent=words;return n;};
 let last='';
 function sync(){
  const footer=document.querySelector('#data-content .master-version-bar #save-master-data')?.closest('.master-version-bar');
  const prior=document.getElementById(id);
  if(!eligible()||!footer){prior?.remove();return;}
  if(prior)return;
  const box=element('details');
  box.id=id;box.setAttribute('data-i18n-skip','true');
  const label=element('label');label.className='field';
  const input=element('textarea');input.maxLength=1750000;input.id='process-v10-stage-json';
  label.append(element('span',tr('工段或照片資料（支援相同照片多處引用）','Dữ liệu công đoạn hoặc ảnh (hỗ trợ ảnh lặp ở nhiều vị trí)')),input);
  const button=element('button',tr('儲存至草稿','Lưu vào bản nháp'));
  button.type='button';button.className='button signal';button.id='process-v10-stage-save';
  const review=element('button',tr('查看上次儲存結果','Kiểm tra kết quả lần lưu trước'));
  review.type='button';review.className='button ghost';review.id='process-v10-save-recover';
  const settle=element('button',tr('確認沒有寫入，再繼續','Xác nhận chưa lưu rồi tiếp tục'));
  settle.type='button';settle.className='button ghost';settle.id='process-v10-seal-uncommitted';settle.hidden=true;
  const notice=element('p',last);notice.id='process-v10-stage-status';notice.setAttribute('role','status');
  if(last||pending())box.open=true;
  let busy=false;
  function render(){
   const unknown=pending();
   button.disabled=busy||unknown;
   review.disabled=busy;settle.disabled=busy;
   if(!unknown)settle.hidden=true;
   review.hidden=!unknown;
  }
  box.append(element('summary',tr('重建 V10 工段資料','Khôi phục dữ liệu công đoạn V10')),
   element('p',tr('只寫入此站的共用草稿，不會送審。','Chỉ lưu vào bản nháp chung của trang này, không gửi duyệt.')),
   label,button,review,settle,notice);
  review.onclick=async()=>{
   if(!eligible()||busy||!pending())return;
   busy=true;render();
   try{
    const result=await recover();
    if(!result?.receipt||pending())throw Error('SAVE_READBACK_REQUIRED');
    if(!box.isConnected||!eligible())return;
    last=tr('已核對上次儲存結果。','Đã kiểm tra kết quả lần lưu trước.');
    input.value='';notice.textContent=last;repaint();sync();
   }catch(error){if(box.isConnected){notice.textContent=message(error);
    if(error.status===404&&error.message==='OPERATION_NOT_FOUND')settle.hidden=false;
   }}
   finally{busy=false;if(box.isConnected&&eligible())render();}
  };
  settle.onclick=async()=>{
   if(!eligible()||busy||!pending()||settle.hidden)return;
   busy=true;render();
   try{
    const result=await seal();
    if((!result?.receipt&&!result?.abandoned)||pending())throw Error('SAVE_READBACK_REQUIRED');
    if(!box.isConnected||!eligible())return;
    last=result.abandoned?tr('未寫入的批次已封存，可以繼續。','Chưa ghi dữ liệu; có thể tiếp tục.')
     :tr('已核對上次儲存結果。','Đã kiểm tra kết quả lần lưu trước.');
    input.value='';notice.textContent=last;repaint();sync();
   }catch(error){if(box.isConnected)notice.textContent=message(error);}
   finally{busy=false;if(box.isConnected&&eligible())render();}
  };
  button.onclick=async()=>{
   if(!eligible()||!input.value||busy||pending())return;
   busy=true;render();
   try{
    const value=JSON.parse(input.value),batch=['process-rebuild-photos-v1','process-rebuild-photo-assets-v1'].includes(value?.format);
    const photo=batch||value?.format==='process-rebuild-photo-v1';
    const placed=batch?value.photos:photo?[value]:[];
    const staged=batch?placed.map(p=>p.stage):[value.stage];
    const result=await save(value,photo);
    const saved=result?.control?.workflow?.saved?.content;
    if(!result?.receipt?.savedId||!staged.every(code=>Object.hasOwn(saved||{},code)))throw Error('SAVE_READBACK_REQUIRED');
    if(!box.isConnected||!eligible())return;
    last=batch?tr('已儲存照片：','Đã lưu ảnh: ')+placed.length:
     (photo?tr('已儲存照片：','Đã lưu ảnh: '):tr('已儲存工段：','Đã lưu công đoạn: '))+value.stage;
    input.value='';notice.textContent=last;repaint();sync();
   }catch(error){if(box.isConnected)notice.textContent=message(error);}
   finally{busy=false;if(box.isConnected&&eligible())render();}
  };
  render();footer.after(box);
 }
 const observer=new MutationObserver(sync);
 observer.observe(document.body,{childList:true,subtree:true});
 sync();
 return {sync,stop(){observer.disconnect();document.getElementById(id)?.remove();}};
}
