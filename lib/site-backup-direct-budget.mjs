// Per real HTTP request; expire/deny without spill. Counts DB.batch members
// separately. The indirect authentication SELECTs use the platform env and
// are reserved, not reissued, here. Never share counters across visitors.
import {Buffer} from 'node:buffer';
const M=1048576, maxSQL=28, maxR2=64, maxCombined=80;
const stages=new Set(['SCHEMA','INVENTORY','ROW','SLOT','BODIES','MEMBERS','VERIFY','RECHECK','AUTH']);
const counters=new Set(['SQL_CALLS','R2_CALLS','TOTAL_CALLS','LIST_CALLS','SQL_BYTES','R2_BYTES','META_BYTES']);
export const identityReadLimit=8;
export class DirectBudgetError extends Error {}
const budgetCodes=new Set(['DIRECT_BUDGET']);
for(const stage of stages)for(const counter of counters)budgetCodes.add('DIRECT_BUDGET_'+stage+'_'+counter);
export const directBudgetCode=code=>budgetCodes.has(code);
export function directBudget(env){
 let sql=0,r2=0,list=0,input=0,rows=0,metadata=0;
 let stage,refusal;
 const fail=counter=>{refusal=new DirectBudgetError(stage&&counters.has(counter)?'DIRECT_BUDGET_'+stage+'_'+counter:'DIRECT_BUDGET');throw refusal;};
 function count(n){
   sql+=n;if(sql>maxSQL)fail('SQL_CALLS');if(sql+r2>maxCombined)fail('TOTAL_CALLS');
 }
 const refs=new WeakMap();
 function wrap(st){
   const wrapper={bind:(...args)=>wrap(st.bind(...args))};
   for(const op of ['all','first','raw'])wrapper[op]=async(...args)=>{
     count(1);const result=await st[op](...args);rows+=Buffer.byteLength(JSON.stringify(result));if(rows>12*M)fail('SQL_BYTES');return result;
   };
   refs.set(wrapper,st);return wrapper;
 }
 const DB={prepare:s=>{if(!/^(SELECT |PRAGMA table_info\()/i.test(s.trim())||s.includes(';'))fail();return wrap(env.DB.prepare(s));},
   batch:async ss=>{count(ss.length);const originals=ss.map(s=>refs.get(s));if(originals.some(v=>!v))fail();
     const result=await env.DB.batch(originals);rows+=Buffer.byteLength(JSON.stringify(result));if(rows>12*M)fail('SQL_BYTES');return result;}};
 const STATE_ARCHIVE={};
 for(const op of ['list','head','get'])STATE_ARCHIVE[op]=async(...args)=>{
   if(++r2>maxR2)fail('R2_CALLS');if(r2+sql>maxCombined)fail('TOTAL_CALLS');if(op==='list'&&++list>4)fail('LIST_CALLS');
   const v=await env.STATE_ARCHIVE[op](...args);
   if(op==='get'&&v?.body){const n=v.range?.length??v.size;
     if(!Number.isSafeInteger(n)||n<0){await v.body.cancel();fail();}
     if((input+=n)>40*M){await v.body.cancel();fail('R2_BYTES');}}
   if(op!=='get'&&v){metadata+=Buffer.byteLength(JSON.stringify(v));if(metadata>2*M)fail('META_BYTES');}
   return v;
 };
 // Admission through the surrounding middleware is outside this wrapper.
 // Reserve one revocation lookup there and two per in-handler authorize()
 // (verifiedSession, then identity). Business reads use the wrapped bindings.
 count(1);
 return {env:new Proxy(env,{get:(obj,k)=>k==='DB'?DB:k==='STATE_ARCHIVE'?STATE_ARCHIVE:obj[k]}),auth:()=>count(2),
   get refusal(){return refusal;},
   stage(name){stage=stages.has(name)?name:undefined;},
   // PLAN and the attachment replay must use the same slice. Reserve the
   // longer GET tail: three live owner checks, each <=8 identity GETs and
   // one wrapped identity SELECT plus two reserved session/identity SELECTs.
   rowGraphCalls:()=>Math.max(0,Math.min(maxR2-r2-3*identityReadLimit,maxCombined-r2-sql-3*(identityReadLimit+3)))};
}
