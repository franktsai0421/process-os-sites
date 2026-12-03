// Signed interaction helpers for the compiled SPA. Every mutation targets one
// test's disposable loopback D1/R2 and an ordinary synthetic platform session.
import assert from 'node:assert/strict';
import {startupCase} from '../lib/startup-assets.mjs';
export const entry='/process/?system=process&view=data&dataTab=';
export const letters=['A','B','C'];
const names={
  begin:['開啟草稿','Mở bản nháp'],save:['存取草稿','Lưu bản nháp'],withdraw:['撤回','Rút lại'],approve:['核准','Duyệt'],
  filter:['篩選線別','Lọc chuyền'],
};

export function nativeUI({fixture,password,width,lang,browser,localTestOrigin=false}){
  assert.equal(fixture.url.hostname,'127.0.0.1');
  const origin=localTestOrigin?startupCase.origin:fixture.url.origin, errors=[], external=[], writes=[], reads=[], deletionPrompts=[];
  const text=key=>names[key][lang==='vi'?1:0];
  const button=(p,key)=>p.locator('#data-content').getByRole('button',{name:key==='begin'?(lang==='vi'?/^(Mở bản nháp|Bắt đầu chỉnh sửa)$/:/^(開啟草稿|開始修改草稿)$/):text(key),exact:true});
  const idle=(p,scope='LINES')=>p.locator('[data-master-page="'+scope+'"][aria-busy="false"] [data-page-dirty]').waitFor({state:'attached'});
  async function login(id,tab){
    const c=await browser.newContext({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,serviceWorkers:'block'});
    await c.addInitScript(({lang,origin})=>{if(location.origin===origin)localStorage.setItem('processUILanguage',lang);},{lang,origin});
    await c.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin){external.push(url.origin);return route.abort();}
      if(url.pathname.startsWith('/api/'))(req.method()==='GET'?reads:writes).push({actor:id,path:url.pathname,query:url.search});
      if(!localTestOrigin)return route.continue();
      // dispatchFetch calls this disposable worker directly. No HTTP client sends
      // a request to the public URL. Miniflare blocks worker egress as well.
      const headers=await req.allHeaders();
      for(const key of ['host','content-length','connection','transfer-encoding','accept-encoding'])delete headers[key];
      const body=req.postDataBuffer();
      let response=await fixture.mf.dispatchFetch(url.href,{method:req.method(),headers,redirect:'manual',...(body?{body}:{})});
      if(req.isNavigationRequest()&&[301,302,307,308].includes(response.status)){
        // Chromium can bypass Playwright routing on redirect. Resolve only the
        // native asset server's canonical index redirect in the isolated worker.
        const next=new URL(response.headers.get('location'),url);
        assert.equal(req.method(),'GET');assert.equal(url.pathname,'/process/index.html');
        assert.equal(next.origin,origin);assert.equal(next.pathname,'/process/');assert.equal(next.search,url.search);
        response=await fixture.mf.dispatchFetch(next.href,{headers,redirect:'manual'});
        assert.equal(response.status,200);
      }
      const output=Object.fromEntries(response.headers);
      for(const key of ['content-length','content-encoding','connection','transfer-encoding'])delete output[key];
      const cookies=response.headers.getSetCookie();
      if(cookies.length)output['set-cookie']=cookies.join('\n');
      return route.fulfill({status:response.status,headers:output,body:Buffer.from(await response.arrayBuffer())});
    });
    const p=await c.newPage();p.setDefaultTimeout(16000);
    p.on('pageerror',err=>errors.push(err.message));
    p.on('dialog',d=>{
      const m=d.message();
      if(m.startsWith('第一次確認')||m.startsWith('第二次確認'))deletionPrompts.push({id,lang:'zh',step:m.startsWith('第一次')?1:2});
      if(m.startsWith('Xác nhận lần 1')||m.startsWith('Xác nhận lần 2'))deletionPrompts.push({id,lang:'vi',step:m.startsWith('Xác nhận lần 1')?1:2});
      return d.accept(d.type()==='prompt'?'Synthetic signed review':undefined);
    });
    await p.goto(origin+'/login?system=process&view=data&dataTab='+tab);
    await p.locator('#id').fill(id);await p.locator('#password').fill(password);
    const authenticated=p.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/platform-login');
    await p.locator('.site-entry-submit').click();assert.equal((await authenticated).status(),200);
    // The login POST completes before login-client navigates to the approved
    // original destination. Wait for that document and its own readiness receipt.
    await p.waitForURL(url=>url.origin===origin&&['/process/index.html','/process/'].includes(url.pathname)&&
      url.searchParams.get('system')==='process'&&url.searchParams.get('view')==='data'&&url.searchParams.get('dataTab')===tab);
    await p.waitForFunction(expected=>document.documentElement.dataset.processNavigationStatus==='ready'&&
      window.ProcessSync?.destination?.dataTab===expected&&!document.querySelector('#process-boot'),tab);
    return p;
  }
  async function navigate(p,tab){await p.goto(origin+entry+tab);}
  async function get(p,path,expected=200){
    if(localTestOrigin){
      const response=await p.evaluate(async path=>{
        const res=await fetch('/api/'+path,{credentials:'same-origin',cache:'no-store'});
        return {status:res.status,body:await res.json()};
      },path);
      assert.equal(response.status,expected,path+' '+(response.body.error||''));return response.body;
    }
    const res=await p.request.get(origin+'/api/'+path);
    const body=await res.json();assert.equal(res.status(),expected,path+' '+(body.error||''));return body;
  }
  const owner=async p=>(await get(p,'master/pages?scope=LINES&caseMetadata=1')).control;
  async function operation(p,what){
    const target=what==='submit'?p.locator('[data-page-submit]'):button(p,what);
    await target.click();await idle(p);
    const alert=p.locator('#data-content [role=alert]');assert.equal((await alert.allTextContents()).join(''),'');
  }
  const select=async(p,line)=>{const picker=p.locator('[data-lines-select]');if(await picker.inputValue()!==line)await picker.selectOption(line);await idle(p);};
  const rows=p=>p.locator('[data-lines-stage-id]');
  async function stage(p,line,code){
    await select(p,line);
    for(const row of await rows(p).all())if(await row.locator('[data-lines-stage-code]').inputValue()===code)return row;
    assert.fail('Missing line '+line+' stage '+code);
  }
  async function queue(p,id,action,scope='LINES'){
    await p.goto(origin+'/process/?system=process&view=approval&approvalTab=master');
    const row=p.locator('#master-unified-review [data-master-review="'+scope+':'+id+'"]');
    await row.click();await p.locator('#master-case-diff').click();
    await p.locator('.master-diff-scroll').waitFor();
    if(!action)return;
    await p.locator('[data-review-action="'+action+'"]').click();
    const dialog=p.locator('.vd-confirm');
    await dialog.locator('textarea').fill('Independent synthetic review '+action);
    for(const box of await dialog.locator('input[type=checkbox]').all())await box.check();
    await dialog.locator('[type=submit]').click();
    await row.waitFor({state:'detached'});
  }
  function assertNoHistory(start,id,what){
    const paths=reads.slice(start).filter(r=>r.actor===id);
    assert.deepEqual(paths.filter(r=>['uiHistory','approvedOnly','legacyVersionId','restoreSaveId','caseId','reviewMetadata'].some(k=>new URLSearchParams(r.query).has(k))),[],what+' fetched unrelated history');
  }
  return {fixture,origin,errors,external,writes,reads,deletionPrompts,text,button,login,navigate,get,owner,operation,select,stage,rows,queue,idle,assertNoHistory};
}

export async function catalogChoices(ui,p,mixed,expected){
  const result={};let checked=0;
  for(const [scope,lines] of [['AB',['A','B']],['C',['C']]]){
    await ui.navigate(p,scope);
    if(!mixed){
      await ui.idle(p,scope);
      for(const line of lines){
        await p.getByLabel(ui.text('filter'),{exact:true}).selectOption(line);
        const picker=p.locator('#data-content select[aria-label*="'+line+'1"]');
        assert.deepEqual(await picker.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(Boolean)),expected(line));
        checked++;
      }
    }else{
      await p.locator('#master-product-search').waitFor();
      const status=(await ui.get(p,'master/workflow?scope='+scope+'&caseMetadata=1')).control;
      if(!status.versions.some(v=>v.status==='draft'))await p.locator('#master-new-draft').click();
      for(const line of lines){
        const edit=p.locator('[data-product-edit="'+line+'1"]');await edit.waitFor();const initialReads=ui.reads.length,initialWrites=ui.writes.length;await edit.click();
        const dialog=p.locator('#master-edit-dialog');
        const pick=dialog.locator('[name=stage-choice]');
        const options=await pick.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(Boolean));
        assert.deepEqual(options,expected(line));result[line]=options;
        assert.ok((await dialog.locator('[data-route-list]').innerText()).includes(line+'-CUT'));
        await dialog.locator('[data-cancel]').first().click();await dialog.waitFor({state:'detached'});checked++;
        ui.assertNoHistory(initialReads,'staff','opening one '+line+' catalog product');
        assert.deepEqual(ui.writes.slice(initialWrites).filter(item=>item.path.startsWith('/api/master/')),[],'opening or cancelling a product form wrote to master');
      }
    }
  }
  assert.equal(checked,3);
  return result;
}

export async function processChoices(ui,p,{changed=false,create=false}={}){
  await ui.navigate(p,'process-master');
  const begin=p.locator('#process-master-new-draft');
  await p.locator('.process-master-version,#process-master-new-draft,#process-master-line').first().waitFor();
  const current=(await ui.get(p,'master/workflow?scope=PROCESS&caseMetadata=1')).control;
  if(!current.versions.some(v=>v.status==='draft'))await begin.click();
  const lines=p.locator('#process-master-line'),stages=p.locator('#process-master-stage'),add=p.locator('#add-master-template');
  await lines.waitFor();await add.waitFor();
  const options=selector=>selector.locator('option').evaluateAll(items=>items.map(n=>n.value).filter(Boolean));
  assert.deepEqual(await options(lines),letters);
  for(const line of letters){
    await lines.selectOption(line);
    assert.deepEqual(await options(stages),[line+'-CUT',line+(changed?'-NEW':'-S1')]);
    assert.equal(await stages.inputValue(),'');
    assert.equal(await add.isDisabled(),true);
  }
  if(!create)return;
  const read=async()=>(await ui.get(p,'master/workflow?scope=PROCESS&caseMetadata=1')).control.workflow;
  const before=await read();
  await lines.selectOption('A');await stages.selectOption('A-CUT');
  const cards=await p.locator('[data-template-key]').count();
  await add.click();await p.waitForFunction(n=>document.querySelectorAll('[data-template-key]').length===n+1,cards);
  const saved=p.waitForResponse(resp=>{const q=new URL(resp.url());return q.pathname==='/api/master/workflow'&&q.searchParams.get('scope')==='PROCESS'&&resp.request().method()==='POST'&&resp.request().postDataJSON()?.command?.action==='save';});
  await p.locator('#save-master-data').click();assert.equal((await saved).status(),200);
  const after=await read();
  assert.ok(after.saved?.id);
  const original=new Set(before.working['A-CUT'].map(row=>row.id));
  const additions=after.saved.content['A-CUT'].filter(row=>!original.has(row.id));
  assert.equal(additions.length,1);
  assert.deepEqual(after.saved.content['A-CUT'].filter(row=>original.has(row.id)),before.working['A-CUT']);
  const other=contents=>Object.fromEntries(Object.entries(contents).filter(([key])=>key!=='A-CUT'));
  assert.deepEqual(other(after.saved.content),other(before.working));
  assert.equal(after.active.id,before.active.id);
}
