// Start at the browser's actual click and stop at the rendered business state.
// Playwright's actionability wait and Node polling are outside these durations.
export async function measureInspectionClick(page,button,complete,endpoint){
 const marker='data-inspection-benchmark-button';
 await button.evaluate((el,name)=>el.setAttribute(name,''),marker);
 await page.evaluate(({marker,complete})=>{
  const button=document.querySelector('['+marker+']');
  window.inspectionMeasurement=new Promise(resolve=>{
   button.addEventListener('click',()=>{
    const start=performance.now();
    const observer=new MutationObserver(()=>{
     if(!document.querySelector(complete))return;
     observer.disconnect();
     requestAnimationFrame(()=>resolve({start,end:performance.now()}));
    });
    observer.observe(document.body,{childList:true,subtree:true,attributes:true});
   },{capture:true,once:true});
  });
 },{marker,complete});
 await button.click();
 await page.waitForSelector(complete,{state:'visible'});
 const result=await page.evaluate(async endpoint=>{
  const {start,end}=await window.inspectionMeasurement;
  const requests=performance.getEntriesByType('resource').filter(r=>new URL(r.name).pathname===endpoint&&r.startTime>=start&&r.startTime<=end);
  const first=requests[0],firstEnd=first?.responseEnd;
  return {ms:Math.round(end-start),api:requests.length,responseMs:firstEnd?Math.round(firstEnd-start):null,
   afterResponseMs:firstEnd?Math.round(end-firstEnd):null,readbackMs:first?.serverTiming?.find(t=>t.name==='readback')?.duration??null};
 },endpoint);
 await page.locator('['+marker+']').evaluateAll((els,name)=>els.forEach(el=>el.removeAttribute(name)),marker);
 return result;
}
