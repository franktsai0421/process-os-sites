// One dispatcher owns a single candidate job in this experiment. The durable
// pack cursor remains the authority on retries. No cross-isolate lease is implied.
export function foregroundFirst({quietMs=35,maxDeferralMs=250}={}){
  if(!Number.isFinite(quietMs)||quietMs<0||!Number.isFinite(maxDeferralMs)||maxDeferralMs<quietMs||maxDeferralMs>1000)throw Error('CUT_SCHEDULE_LIMIT');
  let employees=0,last=-Infinity,packing=false;
  async function foreground(work){
    employees++;
    try{return await work();}finally{employees--;last=performance.now();}
  }
  async function batch(work){
    if(packing)throw Error('CUT_PACK_BUSY');
    packing=true;
    try{
      const deadline=performance.now()+maxDeferralMs;
      while(employees||performance.now()-last<quietMs){
        const remaining=deadline-performance.now();if(remaining<=0)break;
        await new Promise(resolve=>setTimeout(resolve,Math.min(remaining,employees?10:Math.max(1,quietMs-(performance.now()-last)))));
      }
      return await work();
    }finally{packing=false;}
  }
  return {foreground,batch};
}
