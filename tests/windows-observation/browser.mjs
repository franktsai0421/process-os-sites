import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn,execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {chromium} from 'playwright';

assert.equal(process.platform,'win32');
const channel=process.env.SMOKE_CHANNEL;
assert(['chrome','msedge'].includes(channel));
const dir=path.join(process.env.SMOKE_ROOT,'capture');
assert.deepEqual(await fs.readdir(dir),[]);
const addr='http://127.0.0.1:39427/synthetic-picker';
const server=spawn(process.execPath,['tests/windows-observation/smoke.mjs','interrupt'],{stdio:['ignore','pipe','inherit']});
let context,locker;
try{
  await new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('Loopback fixture did not start')),10000);server.stdout.once('data',()=>{clearTimeout(timer);yes()});server.once('exit',()=>{clearTimeout(timer);no(Error('Loopback fixture exited'))});});
  server.stdout.on('data',b=>console.log(b.toString().trim()));
  const args=['--disable-background-networking','--force-renderer-accessibility','--lang=en-US'];
  const profile=path.join(process.env.SMOKE_ROOT,'synthetic-profile');
  context=await chromium.launchPersistentContext(profile,{channel,headless:false,args,serviceWorkers:'block'});
  const browser=context.browser();
  const session=await browser.newBrowserCDPSession();
  const info=await session.send('SystemInfo.getProcessInfo');
  const browserPid=info.processInfo.find(p=>p.type.toLowerCase()==='browser').id;
  await session.detach();
  const page=await context.newPage();let posts=0;
  page.on('request',r=>{if(r.url()===addr&&r.method()==='POST')posts++});
  await context.route('**/*',r=>r.request().url()===addr?r.continue():r.abort());
  await page.goto(addr);
  console.log(JSON.stringify({channel,version:browser.version(),actualSystemPicker:await page.evaluate(()=>isSecureContext&&typeof showDirectoryPicker==='function')}));
  async function picker(mode){
    const ps=promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-File',path.resolve('tests/windows-observation/native-picker.ps1'),'-BrowserPid',String(browserPid),'-Mode',mode],{timeout:40000});
    try {
      const [out]=await Promise.all([ps,page.locator('#start').click()]);
      console.log(out.stdout.trim());
    } catch(e) {
      console.log(JSON.stringify({channel,mode,posts,pageStatus:await page.locator('#status').textContent()}));
      throw e;
    }
  }
  async function waitStatus(fragment){
    try {await page.waitForFunction(v=>document.querySelector('#status').textContent.includes(v),fragment,{timeout:18000});}
    catch(e){
      console.log(JSON.stringify({channel,expected:fragment,pageStatus:await page.locator('#status').textContent(),posts,selectedDirectoryEntries:(await fs.readdir(dir)).length}));
      throw e;
    }
  }
  await picker('cancel');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('PICKER_CANCELLED'));
  assert.equal(posts,0);assert.deepEqual(await fs.readdir(dir),[]);
  await picker('select');
  await waitStatus('未完成');
  assert(posts>=8);
  const staged=(await fs.readdir(dir)).find(n=>n.startsWith('.process-observation-'));
  const checkpoint=JSON.parse(await fs.readFile(path.join(dir,staged,'checkpoint')));
  assert.equal(checkpoint.steps,8);assert.equal(checkpoint.id,'20261205000000000000000000000001');
  locker=spawn('powershell.exe',['-NoProfile','-NonInteractive','-File',path.resolve('tests/windows-observation/lock-checkpoint.ps1')],{stdio:['pipe','pipe','inherit']});
  const unlocked=new Promise(resolve=>locker.once('exit',resolve));
  await new Promise((yes,no)=>{
    const timer=setTimeout(()=>no(Error('Windows sharing-lock setup timeout')),10000);
    locker.stdout.once('data',b=>{clearTimeout(timer);b.toString().includes('SYNTHETIC_CHECKPOINT_READ_ONLY')?yes():no(Error('Unexpected lock result'));});
    locker.once('exit',()=>{clearTimeout(timer);no(Error('Sharing-lock probe exited'));});
  });
  const beforeDisk=posts;
  await page.reload();await picker('select');
  await waitStatus('未完成');
  const failure=await page.locator('#status').textContent();
  assert.match(failure,/LOCAL_WRITE_DENIED|LOCAL_OR_NETWORK_FAILURE/);
  assert(posts>beforeDisk);assert(!(await fs.readdir(dir)).some(n=>n.endsWith('.capture')));
  assert.equal(JSON.parse(await fs.readFile(path.join(dir,staged,'checkpoint'))).steps,8);
  locker.stdin.end('release\n');await unlocked;locker=null;
  await page.reload();await picker('select');
  await waitStatus('待離線驗證');
  const list=(await fs.readdir(dir)).filter(f=>f.endsWith('.capture'));assert.equal(list.length,1);
  const bytes=await fs.readFile(path.join(dir,list[0]));
  const sha=createHash('sha256').update(bytes).digest('hex');
  assert.equal(bytes.length,4106);assert.equal(sha,'8c55d5940fbd1aad06af56c9f8753407337c34a939fe71373498de55b36a8f62');
  console.log(JSON.stringify({channel,posts,verifiedWindowsSharingFailure:true,checkpointSteps:checkpoint.steps,bytes:bytes.length,diskSHA256:sha}));
}finally{locker?.stdin.end();await context?.close();server.kill();}
