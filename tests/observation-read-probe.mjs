// Test-only instrumentation surrounds the native bindings used by the route,
// owner/session readers and middleware. Synthetic fixture writes are separate.
export const observationReadProbe={name:'observation-native-read-probe',setup(b){
  b.onResolve({filter:/^\.\/site-backup-observation-approval\.mjs$/},()=>({path:'test-permit',namespace:'observation-permit'}));
  b.onLoad({filter:/.*/,namespace:'observation-permit'},()=>({contents:"import {env} from 'cloudflare:workers';export const observationApproval=()=>JSON.parse(env.OBS_TEST_APPROVAL||'null');"}));
  instrument(b);
}};
export const reviewedObservationProbe={name:'reviewed-observation-read-probe',setup:instrument};
function instrument(b){
  b.onResolve({filter:/^cloudflare:workers$/},args=>args.namespace==='native-observation'?{path:args.path,external:true}:{path:'env',namespace:'native-observation'});
  b.onLoad({filter:/.*/,namespace:'native-observation'},()=>({contents:`
    import {env as real} from 'cloudflare:workers';
    const track=()=>globalThis.observationStats;
    function deny(type){track().writes++;track()[type]++;throw Error('synthetic forbidden source mutation');}
    const cachePrototype=Object.getPrototypeOf(caches.default);
    for(const method of ['put','delete']){
      const original=cachePrototype[method];
      cachePrototype[method]=function(...args){if(track())return deny('cacheWrites');return original.apply(this,args);};
    }
    const db=new Proxy(real.DB,{get(target,prop){
      if(!track())return typeof target[prop]==='function'?target[prop].bind(target):target[prop];
      if(prop==='prepare')return sql=>{
        if(!/^(?:SELECT |PRAGMA table_info\\()/i.test(sql.trim())||sql.includes(';'))return deny('dbWrites');
        track().sql++;
        if(real.OBS_TEST_STAGE_AUTH_REF &&
          sql!=='SELECT expires_at FROM process_revoked_sessions WHERE token_digest=?' &&
          sql!=='SELECT CASE WHEN length(CAST("values" AS BLOB))<=? THEN "values" END AS payload FROM shared_state WHERE id=1')throw Error('unexpected source query during staged recovery');
        if(sql.includes(' AS hasRecords,'))track().manifestReads=(track().manifestReads||0)+1;
        if(real.OBS_TEST_OWNER_GONE_ON_RECHECK&&sql.includes('AS payload FROM shared_state WHERE id=1')){
          const s=track();s.ownerReads=(s.ownerReads||0)+1;
          if(s.ownerReads===(real.OBS_TEST_OWNER_GONE_ON_RECHECK==='after-inventory'?3:2))return {bind:()=>({first:async()=>({payload:'{"platformUsers":"[]"}'})})};
        }
        return target.prepare(sql);
      };
      if(prop==='batch')return target.batch.bind(target);
      return ()=>deny('dbWrites');
    }});
    const bucket=new Proxy(real.STATE_ARCHIVE,{get(target,prop){
      if(!track())return typeof target[prop]==='function'?target[prop].bind(target):target[prop];
      if(prop==='list'||prop==='get'||prop==='head')return (...args)=>{
        track()[prop]=(track()[prop]||0)+1;
        if(real.OBS_TEST_STAGE_AUTH_REF && !(prop==='get' && args[0]===real.OBS_TEST_STAGE_AUTH_REF))throw Error('unexpected source object during staged recovery');
        if(prop==='list'&&real.OBS_TEST_DIRECTORY_FAULT){
          if(real.OBS_TEST_DIRECTORY_FAULT==='api')throw Error('sensitive provider detail');
          return target.list(...args).then(page=>{
            const [first,...rest]=page.objects;
            const objects=real.OBS_TEST_DIRECTORY_FAULT==='duplicate'?[first,first,...rest]:
              [{key:first.key,etag:first.etag,size:first.size,version:''},...rest];
            return {...page,objects};
          });
        }
        if(prop==='list'&&real.OBS_TEST_DIRECTORY_SHUFFLE&&!args[0].prefix){
          return target.list({...args[0],limit:11}).then(page=>({...page,objects:page.objects.slice().reverse()}));
        }
        if(prop==='get'&&real.OBS_TEST_FAULT&&args[0]===real.OBS_TEST_FAULT)throw Error('synthetic private storage detail');
        return target[prop](...args);
      };
      return ()=>deny('objectWrites');
    }});
    globalThis.observationControl=async()=>{
      for(const f of [()=>db.exec('unused'),()=>bucket.delete('unused'),()=>caches.default.delete('https://synthetic.invalid/unused')]){
        try{await f();}catch{}
      }
    };
    export const env=new Proxy(real,{get:(obj,prop)=>prop==='DB'?db:prop==='STATE_ARCHIVE'?bucket:obj[prop]});
  `}));
}
