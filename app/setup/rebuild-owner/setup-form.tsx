'use client';
import {useState,type SyntheticEvent} from 'react';

const field={display:'block',width:'100%',maxWidth:'100%',boxSizing:'border-box' as const,minHeight:44,border:'1px solid #64748b',borderRadius:6,padding:'8px 10px'};
export default function SetupForm(){
 const [status,setStatus]=useState(''),[pending,setPending]=useState(false),[done,setDone]=useState(false);
 async function submit(event:SyntheticEvent<HTMLFormElement>){
  event.preventDefault();
  if(pending||done)return;
  setPending(true);setStatus('');
  const form=event.currentTarget,fields=new FormData(form);
  try{
   const response=await fetch('/api/setup/rebuild-owner',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:fields.get('password'),confirmation:fields.get('confirmation')})});
   if(response.ok){setDone(true);setStatus('已建立。請用 frank 和新密碼登入。 / Đã tạo. Hãy đăng nhập bằng frank.');}
   else if(response.status===409){setDone(true);setStatus('新站已有帳號或資料，未覆寫。 / Không ghi đè tài khoản hoặc dữ liệu.');}
   else if(response.status===400)setStatus('請使用至少 8 個字元，並確認兩次相同。 / Nhập ít nhất 8 ký tự và xác nhận trùng khớp.');
   else if(response.status>=500){setDone(true);setStatus('尚未確認是否建立成功，請先檢查登入，勿重送。 / Chưa xác nhận, hãy kiểm tra đăng nhập trước.');}
   else setStatus('現在無法設定，請確認仍以站主身分開啟。 / Hãy kiểm tra quyền truy cập.');
  }catch{setDone(true);setStatus('連線中斷，請先檢查登入，勿重送。 / Mất kết nối. Hãy kiểm tra đăng nhập trước.');}
  finally{form.reset();setPending(false);}
 }
 return <>
  {!done&&<form onSubmit={submit} style={{display:'grid',gap:14}}>
   <label>新站密碼 / Mật khẩu mới<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} style={field}/></label>
   <label>確認新密碼 / Xác nhận mật khẩu<input name="confirmation" type="password" autoComplete="new-password" required minLength={8} maxLength={200} style={field}/></label>
   <button disabled={pending} type="submit" style={{minHeight:44,borderRadius:6,background:'#164e4b',color:'#fff'}}>{pending?'處理中 / Đang xử lý':'建立帳號 / Tạo tài khoản'}</button>
  </form>}
  <p role="status">{status}</p>
 </>;
}
