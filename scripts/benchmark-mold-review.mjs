// Use an isolated native Worker. The hostname selects its local feature flag.
// Every browser request is fulfilled locally or aborted, including static assets.
import {measureInspectionClick} from './benchmark/inspection-browser-click.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixture,origin,path,session} from '../tests/mold-inspection-native-fixture.mjs';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{
 for(let sample=0;sample<Number(process.env.MOLD_TRIALS||7);sample++){
  const f=await fixture({toolCount:120});
  const ctx=await browser.newContext({viewport:{width:1280,height:844},serviceWorkers:'block'});
  try{
   await ctx.addInitScript(()=>performance.setResourceTimingBufferSize(2000));
   const page=await ctx.newPage();
   page.setDefaultTimeout(15000);
   await page.route('**/*',async route=>{
    const req=route.request();
    if(new URL(req.url()).origin!==origin)return route.abort();
    const reply=await f.mf.dispatchFetch(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postDataBuffer()??undefined});
    const headers=Object.fromEntries(reply.headers);
    delete headers['content-length'];delete headers['content-encoding'];
    await route.fulfill({status:reply.status,headers,body:Buffer.from(await reply.arrayBuffer())});
   });
   const open=async(actor,view)=>{
    await ctx.clearCookies();
    await ctx.addCookies([{name:'process_demo',value:session(actor),url:origin}]);
    await page.goto(origin+'/process/?system=quality&view='+view+'&rfModule=mold');
   };
   // The writer edits. An independent admin account uses the real review entry.
   await open('writer','quality-inspections');
   const app=page.locator('.mold-inspection'),group=app.locator('.mold-master').filter({hasText:f.first.code}).first();
   await group.locator('summary').first().click();
   for(const suffix of ['legacy-1','legacy-2'])await group.locator('[data-id="'+f.first.id+':'+suffix+'"]').check();
   await app.locator('[data-create]').click();
   const form=app.locator('[data-doc]');
   await form.locator('[name=start]').fill(f.day);await form.locator('[name=end]').fill(f.day);
   const id=await form.getAttribute('data-doc');
   const result={sample,toolCount:120,pieces:2};
   const measure=(button,selector)=>measureInspectionClick(page,button,'.mold-inspection '+selector,path);
   result.save=await measure(form.locator('[data-act=save]'),'[data-act=submit]:not([disabled])');
   result.submit=await measure(form.locator('[data-act=submit]'),'[data-act=withdraw]');
   await open('frank','approval&approvalTab=routine');
   await app.locator('[data-open="'+id+'"]').waitFor();
   result.reviewDetail=await measure(app.locator('[data-open="'+id+'"]'),'[data-act=approve]:not([disabled])');
   await app.locator('[data-act=approve]').click();
   result.confirm=await measure(app.locator('[data-confirm-approve]'),'[data-review-feedback][data-tone=success]');
   assert.equal(await app.locator('[data-open="'+id+'"]').count(),0);
   const read=await (await f.api('?view=list&document='+encodeURIComponent(id),{id:'reader'})).json();
   assert.equal(read.document.status,'approved');assert.equal(read.document.ids.length,2);
   console.log('MOLD_REVIEW '+JSON.stringify(result));
  }finally{await ctx.close();await f.close();}
 }
}finally{await browser.close();}
