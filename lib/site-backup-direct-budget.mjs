// Per real HTTP request; expire/deny without spill. Counts DB.batch members
// separately. The indirect authentication SELECTs use the platform env and
// are reserved, not reissued, here. Never share counters across visitors.
import {Buffer} from 'node:buffer';
const M=1048576;
export function directBudget(env){
 let sql=0,r2=0,list=0,input=0,rows=0,metadata=0;
 const fail=()=>{throw Error('DIRECT_BUDGET');};
 function count(n){
   sql+=n;if(sql>28||sql+r2>80)fail();
 }
 const refs=new WeakMap();
 function wrap(st){
   const wrapper={bind:(...args)=>wrap(st.bind(...args))};
   for(const op of ['all','first','raw'])wrapper[op]=async(...args)=>{
     count(1);const result=await st[op](...args);rows+=Buffer.byteLength(JSON.stringify(result));if(rows>12*M)fail();return result;
   };
   refs.set(wrapper,st);return wrapper;
 }
 const DB={prepare:s=>{if(!/^(SELECT |PRAGMA table_info\()/i.test(s.trim())||s.includes(';'))fail();return wrap(env.DB.prepare(s));},
   batch:async ss=>{count(ss.length);const originals=ss.map(s=>refs.get(s));if(originals.some(v=>!v))fail();
     const result=await env.DB.batch(originals);rows+=Buffer.byteLength(JSON.stringify(result));if(rows>12*M)fail();return result;}};
 const STATE_ARCHIVE={};
 for(const op of ['list','head','get'])STATE_ARCHIVE[op]=async(...args)=>{
   if(++r2>64||r2+sql>80||op==='list'&&++list>4)fail();
   const v=await env.STATE_ARCHIVE[op](...args);
   if(op==='get'&&v?.body){const n=v.range?.length??v.size;
     if(!Number.isSafeInteger(n)||n<0||(input+=n)>40*M){await v.body.cancel();fail();}}
   if(op!=='get'&&v){metadata+=Buffer.byteLength(JSON.stringify(v));if(metadata>2*M)fail();}
   return v;
 };
 // Admission through the surrounding middleware is outside this wrapper.
 // Reserve one revocation lookup there and two per in-handler authorize()
 // (verifiedSession, then identity). Business reads use the wrapped bindings.
 count(1);
 return {env:new Proxy(env,{get:(obj,k)=>k==='DB'?DB:k==='STATE_ARCHIVE'?STATE_ARCHIVE:obj[k]}),auth:()=>count(2)};
}
