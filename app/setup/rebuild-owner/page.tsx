import {env} from 'cloudflare:workers';
import {headers} from 'next/headers';
import {notFound} from 'next/navigation';
import hosting from '../../../.openai/hosting.json';
import {assertRebuildOwnerIdentity,rebuildOwnerConfig} from '@/lib/sites-rebuild-owner.mjs';
import {createOwnerBootstrapStore} from '@/lib/sites-owner-bootstrap-store.mjs';
import SetupForm from './setup-form';

export const dynamic='force-dynamic';

export default async function RebuildOwnerPage(){
 try{
  const config=rebuildOwnerConfig(env as unknown as Record<string,unknown>,hosting);
  assertRebuildOwnerIdentity(await headers(),config);
 }catch{notFound();}
 let available=false;
 try{await createOwnerBootstrapStore(env.DB,env.STATE_ARCHIVE).assertEmpty();available=true;}catch{}
 return <main style={{maxWidth:520,margin:'2rem auto',padding:'1rem',fontFamily:'system-ui',lineHeight:1.55}}>
  <h1 style={{fontSize:24}}>設定 Frank 的新站帳號</h1>
  <p lang="vi">Thiết lập tài khoản Frank trên trang mới</p>
  <p>這只會建立私有新站的 Frank 帳號。舊站與舊密碼不會變動。</p>
  {available?<SetupForm/>:<p>設定入口已關閉或帳號已建立，請先確認，不要重設。 / Không thể khởi tạo lại tài khoản.</p>}
  <p><a href="/login">前往登入 / Đăng nhập</a></p>
 </main>;
}
