// Test-only observer on the actual export route. Native D1/R2 perform every
// operation. GET latency and faults are injected only into synthetic bindings.
export const exportProbe={name:'isolated-backup-export-observer',setup(build){
  build.onResolve({filter:/^@\/lib\/site-backup-handler\.mjs$/},()=>({path:'probe',namespace:'export-probe'}));
  build.onLoad({filter:/.*/,namespace:'export-probe'},()=>({resolveDir:process.cwd(),contents:
    'import {handleSiteBackup as handle} from "./lib/site-backup-handler.mjs";\n'+
    'export const handleSiteBackup=(...args)=>('+observe.toString()+')(handle,...args);'}));
}};

async function observe(handle,req,env,project){
  const make=()=>({gets:0,lists:0,listed:0,statements:0,batches:0});
  const stats=globalThis.backupProbe={pre:make(),stream:make(),peakGets:0,peakOverlappingBytes:0,largeReads:0,events:[]};
  // One synthetic export at a time per isolate. Capture only the test events.
  if(!globalThis.probeInstalled){
    const info=console.info.bind(console);
    console.info=(...args)=>{
      let event;try{event=JSON.parse(args[0]);}catch{}
      if(event?.event==='SITE_BACKUP_EXPORT')globalThis.backupProbe.events.push(event);
      else info(...args);
    };
    globalThis.probeInstalled=true;
  }
  let phase=stats.pre,pending=0,sizeSamples=0,liveBytes=0;
  const bucket={
    async list(opts){
      phase.lists++;
      if(env.PROBE_FAULT==='inventory'||(env.PROBE_FAULT==='completion'&&phase===stats.stream))throw Error('synthetic private provider detail');
      if(phase===stats.stream&&phase.lists===1&&env.PROBE_AT==='before'){
        await env.TEST_PAUSE.fetch('https://barrier.invalid/inventory');
      }
      const page=await env.STATE_ARCHIVE.list(opts);
      if(phase===stats.stream&&phase.lists===1&&env.PROBE_AT==='after'){
        if(!page.truncated||page.objects.at(-1).key<=env.PROBE_NEW_KEY)throw Error('bad synthetic ordering');
        await env.TEST_PAUSE.fetch('https://barrier.invalid/inventory');
      }
      phase.listed+=page.objects.length;return page;
    },
    async get(key,opts){
      phase.gets++;pending++;stats.peakGets=Math.max(stats.peakGets,pending);
      try{
        if(Number(env.PROBE_DELAY)>0)await new Promise(resolve=>setTimeout(resolve,Number(env.PROBE_DELAY)));
        if(env.PROBE_FAULT==='graph'&&key.startsWith('state-records/')||env.PROBE_FAULT==='media'&&key.startsWith('mold-inspection/photos/'))throw Error('synthetic private provider detail');
        if(env.PROBE_FAULT==='stream'&&phase===stats.stream)throw Error('synthetic private provider detail');
        const object=await env.STATE_ARCHIVE.get(key,opts);
        if(env.PROBE_BYTES&&object?.body){
          liveBytes+=object.size;sizeSamples++;
          if(sizeSamples>1)stats.peakOverlappingBytes=Math.max(stats.peakOverlappingBytes,liveBytes);
          if(object.size>2*1024**2)stats.largeReads++;
          await new Promise(resolve=>setTimeout(resolve,10));sizeSamples--;liveBytes-=object.size;
        }
        return object;
      }finally{pending--;}
    }
  };
  const db={
    prepare(sql){phase.statements++;return env.DB.prepare(sql);},
    async batch(statements){
      phase.batches++;
      if(phase===stats.pre&&phase.batches===2){
        if(env.PROBE_FAULT==='query')return statements.map(()=>({success:false,results:[]}));
        if(env.PROBE_FAULT==='shape')return statements.map(()=>({success:true,results:[{n:'private detail',bytes:0}]}));
      }
      // Change the table between admission counts and its guarded fetch.
      if(phase===stats.pre&&phase.batches===3&&env.PROBE_RACE){
        if(env.PROBE_RACE==='empty')await env.DB.prepare("INSERT INTO web_feedback_store VALUES (1,1,'{}')").run();
        if(env.PROBE_RACE==='bytes')await env.DB.prepare("UPDATE state_backups SET reason=reason||'x'").run();
      }
      return env.DB.batch(statements);
    }
  };
  const result=await handle(req,{...env,DB:db,STATE_ARCHIVE:bucket},project);
  phase=stats.stream;
  return result;
}
