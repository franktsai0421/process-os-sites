import {createHmac} from 'node:crypto';
import {createRequire} from 'node:module';
import {createRootEntryFixture} from './root-entry-native-fixture.mjs';
import {toolingIsolatedSnapshot} from '../scripts/tooling-isolated-fixture.mjs';
import {accessKeys} from '../public/process/access-policy.mjs';

export const origin='https://process-os-test.franktsai0421.chatgpt.site',path='/api/mold-inspection';
const testKey='synthetic-workspace-signing-key-only';
const vietnamDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
export const move=(iso,n)=>{
 const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);
 return d.toISOString().slice(0,10);
};
const auth=(id,rights)=>({id,name:'Synthetic '+id,role:'staff',enabled:true,authMode:'platform',authEpoch:1,
 accessOverrides:Object.fromEntries(accessKeys.map(key=>[key,rights.includes(key)]))});
export const session=id=>{
 const raw=Buffer.from(JSON.stringify({version:2,id,sessionType:'platform',authEpoch:1,expires:Date.now()+3600000,nonce:'synthetic-fixture'})).toString('base64');
 return raw+'.'+createHmac('sha256',testKey).update(raw).digest('hex');
};
export async function fixture({toolCount=4,enabled='1',reset='1',plain=false}={}){
 const native=await createRootEntryFixture({syntheticBindings:{MOLD_INSPECTION_ENABLED:enabled,MOLD_INSPECTION_RESET_ENABLED:reset,PROCESS_SESSION_SECRET:testKey,PROCESS_IMPORT_ENABLED:'0'}});
 const r2=await native.mf.getR2Bucket('STATE_ARCHIVE');
 const esbuild=createRequire(import.meta.url)('../scripts/ipqc-ab-import-harness.cjs')({STATE_ARCHIVE:r2});
 const snapshot=toolingIsolatedSnapshot(toolCount),day=vietnamDay(),prior=move(day,-30),future=move(day,9);
 snapshot.transfers=[];
 const [first,old,noFrequency,unknownDate]=snapshot.tools;
 for(const tool of snapshot.tools)Object.assign(tool,{enabled:true,archived:false,frequencyMonths:1,inspectionFrequency:'monthly'});
 first.quantity=2;
 first.pieces=[prior,future].map((validUntil,i)=>({pieceId:'legacy-'+(i+1),inactive:false,pieceCode:'SYN-PLATE-'+(i+1),inboundDate:move(prior,-30),lastCalibrationDate:prior,validUntil}));
 old.quantity=2;delete old.pieces;
 noFrequency.inspectionFrequency=null;noFrequency.frequencyMonths=null;
 unknownDate.quantity=1;
 unknownDate.pieces=[{pieceId:'legacy-1',inactive:false,pieceCode:'SYN-MISSING-DATE',inboundDate:prior,lastCalibrationDate:prior,validUntil:''}];
 if(snapshot.custodians[0])snapshot.custodians[0].nameVi='Kho Kiểm Thử';
 const v={id:'test-active',status:'approved',number:1,snapshot,at:day+'T00:00:00Z'};
 const a=['tooling.view','routine.view'],b=['tooling.view','approval.view','routine.approve','routine.return'];
 const users=[{id:'frank',name:'Synthetic owner',role:'admin',primary:true,enabled:true,authMode:'platform',authEpoch:1},
  auth('reader',a),auth('tooling',['tooling.view']),auth('reviewer',b),
  auth('writer',[...a,'routine.create','routine.edit','routine.save','routine.submit','routine.withdraw']),auth('outsider',['routine.view'])];
 const empty=()=>({products:[],lines:[],categoryGroups:[]});
 const values={platformUsers:JSON.stringify(users),maintenanceMode:'0',
  masterDataControl:JSON.stringify({active:{AB:empty(),C:empty(),PROCESS:{}},versions:[]}),
  toolingMasterControl:JSON.stringify({schemaVersion:1,activeVersionId:v.id,reservedCodes:{},versions:[v]}),
  routineFqcControl:JSON.stringify({unrelated:'FQC'}),routineIqcControl:JSON.stringify({unrelated:'IQC'}),
  pieceCalibrationLedger:JSON.stringify({unrelated:'calibration'})};
 const storage=plain?JSON.stringify(values):await esbuild('lib/state-records.ts').encodeRecordValues(r2,values);
 await native.db.prepare('INSERT INTO shared_state(id,revision,"values",updated_at) VALUES(1,1,?,?)').bind(storage,day+'T00:00:00Z').run();
 const stored=()=>native.db.prepare('SELECT revision,"values" FROM shared_state WHERE id=1').first();
 const api=(suffix='',{method='GET',id='frank',body,contentType,at=origin,from=at}={})=>{
  const request=new Headers({origin:from});
  if(id)request.set('cookie','process_demo='+session(id));
  if(body!==undefined)request.set('content-type',contentType||'application/json');
  return native.mf.dispatchFetch(at+path+suffix,{method,headers:request,body:body===undefined?undefined:Buffer.isBuffer(body)?body:JSON.stringify(body)});
 };
 return {...native,api,stored,storage,day,prior,first,old,noFrequency,unknownDate};
}
