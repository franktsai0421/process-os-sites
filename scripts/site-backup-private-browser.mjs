// Operates only its own private browser over Playwright's local pipe. No CDP address,
// existing browser profile, exported cookie, password or remote output argument.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {receiveObservation} from './site-backup-observation-receiver.mjs';

const project='appgprj_6ad9abaff47c8191846eb9821034696b';
const origin='https://process-os-test.franktsai0421.chatgpt.site';
export const endpoint=origin+'/api/site-backup-observation/private-file';
const destination='private-offline-dot-receiver';

export async function collectPrivateFile(page,privateDirectory,program){
  if(!/^[a-f0-9]{40}$/.test(program)||/^0+$/.test(program))throw Error('PROGRAM_PIN');
  const dir=await fs.lstat(privateDirectory);
  if(await fs.realpath(privateDirectory)!==privateDirectory||!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077)!==0)throw Error('PRIVATE_DIRECTORY');
  await page.waitForURL(endpoint,{timeout:0});
  const start=page.locator('#private-receiver-start');
  await start.waitFor({timeout:15000});
  const clicked=await start.evaluate(button=>new Promise(resolve=>{
    button.disabled=false;
    button.addEventListener('click',event=>{
      if(!event.isTrusted)return;
      button.disabled=true;
      document.querySelector('#private-receiver-status').textContent='讀取及驗證中 / Đang đọc và kiểm tra';
      resolve(true);
    });
  }));
  if(!clicked)throw Error('START');
  let terminalCursor;
  async function read(cursor,confirm=false){
    if(page.url()!==endpoint)throw Error('ORIGIN_CHANGED');
    const value=await page.evaluate(async({endpoint,destination,cursor,confirm})=>{
      if(location.href!==endpoint||!isSecureContext||window.top!==window)throw Error('ORIGIN_CHANGED');
      const headers={'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination};
      if(cursor)headers['X-Observation-Continuation']=cursor;
      if(confirm)headers['X-Observation-Transfer-Check']='1';
      const res=await fetch(endpoint,{method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',headers});
      if(!res.ok)return {refused:res.status};
      if(!res.headers.get('Cache-Control')?.split(',').some(v=>v.trim()==='no-store')||!res.headers.get('Content-Type')?.startsWith('application/json'))throw Error('RESPONSE_HEADERS');
      const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),parts=[];
      let bytes=0;
      try{
        for(;;){
          const {done,value}=await reader.read();if(done)break;
          bytes+=value.length;
          if(bytes>8*1024**2+16384)throw Error('PAGE_SIZE');
          parts.push(decoder.decode(value,{stream:true}));
        }
        parts.push(decoder.decode());return JSON.parse(parts.join(''));
      }finally{await reader.cancel();reader.releaseLock();}
    },{endpoint,destination,cursor,confirm});
    if(value.refused)throw Error('OWNER_READ_HTTP_'+value.refused);
    return value;
  }
  return receiveObservation({project,origin,destination,program,privateDirectory,
    async requestPage(cursor){
      const part=await read(cursor);
      if(part.receipt)terminalCursor=cursor;
      return part;
    },
    async beforePublish(id){
      if(!terminalCursor||(await read(terminalCursor,true)).id!==id)throw Error('OWNER_RECHECK');
    }});
}

async function main(program){
  const preflight=program==='--check-private-browser';
  if(process.platform!=='linux'||process.getuid()===0||(!preflight&&!/^[a-f0-9]{40}$/.test(program))||
      ['DEBUG','PWDEBUG','NODE_DEBUG','SSLKEYLOGFILE','PLAYWRIGHT_DEBUG_LOG','CHROME_LOG_FILE','NODE_OPTIONS'].some(k=>process.env[k]))throw Error('PRIVATE_RUNTIME');
  process.umask(0o077);
  const root=await fs.mkdtemp('/tmp/process-backup-private-'),profile=await fs.mkdtemp(path.join(root,'.browser-'));
  let browser,success=false;
  try{
    const privateEnv={};
    for(const k of ['PATH','DISPLAY','XAUTHORITY','LANG','WAYLAND_DISPLAY','XDG_RUNTIME_DIR'])if(process.env[k])privateEnv[k]=process.env[k];
    const hasBundled=await fs.access(chromium.executablePath()).then(()=>true,()=>false);
    browser=await chromium.launchPersistentContext(profile,{headless:false,executablePath:hasBundled?chromium.executablePath():'/usr/bin/chromium',chromiumSandbox:true,
      env:{...privateEnv,HOME:profile,TMPDIR:profile,XDG_CACHE_HOME:profile,XDG_CONFIG_HOME:profile},
      acceptDownloads:false,serviceWorkers:'block',args:['--disable-breakpad','--disable-crash-reporter','--disable-background-networking','--disable-sync']})
      .catch(()=>{throw Error('PRIVATE_BROWSER_START_FAILED');});
    const page=browser.pages()[0]??await browser.newPage();
    if(preflight){
      await browser.setOffline(true);
      await page.goto('about:blank');
      const probe=await fs.open(path.join(root,'.private-probe'),'wx',0o600);
      try{await probe.writeFile('synthetic');await probe.sync();}finally{await probe.close();}
      console.log('PRIVATE_BROWSER_START_OK');
      return;
    }
    // The fixed next destination is independently authorized by the route.
    // The receiver never reads or fills the original login form.
    console.log('在此私人視窗正常登入 TEST，再按開始。');
    await page.goto(origin+'/login?next='+encodeURIComponent(new URL(endpoint).pathname),{waitUntil:'domcontentloaded'});
    const result=await collectPrivateFile(page,root,program);
    success=true;
    console.log(JSON.stringify({directory:result.directory,bytes:result.receipt.fileBytes,sha256:result.receipt.fileSha256,cutCertified:false}));
  }finally{
    try{if(browser)await browser.close();}finally{
      await fs.rm(profile,{recursive:true,force:true});
      if(!success)await fs.rm(root,{recursive:true,force:true});
    }
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  main(process.argv[2]).catch(error=>{
    const safe=/^(?:PRIVATE_BROWSER_START_FAILED|PRIVATE_RUNTIME|PRIVATE_DIRECTORY|PROGRAM_PIN|OWNER_RECHECK|OWNER_READ_HTTP_(?:401|403|404|409|413|422|500|503))$/.test(error.message);
    console.error(safe?error.message:'PRIVATE_CAPTURE_STOPPED');process.exitCode=1;
  });
}
