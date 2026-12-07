/** Optional, owner-private control; the server independently gates every write. */
export function observeProcessV10Intake({eligible,save,repaint,message}){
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
  const input=element('textarea');input.maxLength=1770000;input.id='process-v10-stage-json';
  label.append(element('span',tr('單一工段或單張照片的資料','Dữ liệu của một công đoạn hoặc một ảnh')),input);
  const button=element('button',tr('儲存至草稿','Lưu vào bản nháp'));
  button.type='button';button.className='button signal';button.id='process-v10-stage-save';
  const notice=element('p',last);notice.id='process-v10-stage-status';notice.setAttribute('role','status');
  if(last)box.open=true;
  box.append(element('summary',tr('重建 V10 工段資料','Khôi phục dữ liệu công đoạn V10')),
   element('p',tr('只寫入此站的共用草稿，不會送審。','Chỉ lưu vào bản nháp chung của trang này, không gửi duyệt.')),
   label,button,notice);
  button.onclick=async()=>{
   if(!eligible()||!input.value||button.disabled)return;
   button.disabled=true;
   try{
    const value=JSON.parse(input.value),photo=value?.format==='process-rebuild-photo-v1';
    const result=await save(value,photo);
    if(!result?.receipt?.savedId||!Object.hasOwn(result.control?.workflow?.saved?.content||{},value.stage))throw Error('SAVE_READBACK_REQUIRED');
    if(!box.isConnected||!eligible())return;
    last=(photo?tr('已儲存照片：','Đã lưu ảnh: '):tr('已儲存工段：','Đã lưu công đoạn: '))+value.stage;
    input.value='';notice.textContent=last;repaint();sync();
   }catch(error){if(box.isConnected)notice.textContent=message(error);}
   finally{button.disabled=false;}
  };
  footer.after(box);
 }
 const observer=new MutationObserver(sync);
 observer.observe(document.body,{childList:true,subtree:true});
 sync();
 return {sync,stop(){observer.disconnect();document.getElementById(id)?.remove();}};
}
