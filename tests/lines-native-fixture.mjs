// Synthetic isolated D1/R2 fixture shared by browser acceptance and local preview.
import fs from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const {createRootEntryFixture}=await import(pathToFileURL(path.resolve('tests/root-entry-native-fixture.mjs')).href);
import {seedQualityVisibilityRows} from './lines-cutover-ipqc-controls.mjs';
import {accessKeys} from '../public/process/access-policy.mjs';
const require=createRequire(import.meta.url),load=require('../scripts/ipqc-ab-import-harness.cjs')();
export async function createLinesFixture({productsPerLine=1,stagesPerLine=1,emptyLines=false,historyVersions=0,adopted=false,linesV7=false,qualityControls=false,stageOverrides={}}={}){
 const password=randomBytes(24).toString('hex');let fixture;
 try{
 fs.mkdirSync('.sites-runtime',{recursive:true});
 fixture=await createRootEntryFixture({syntheticBindings:{PROCESS_IMPORT_ENABLED:'0',PROCESS_SESSION_SECRET:randomBytes(48).toString('hex'),DEMO_LOGIN_ENABLED:'false'}});
 const accounts=['frank','reviewer','reader','staff',...(linesV7?['lines-only']:[]),...(qualityControls?['quality']:[])];
 const authorScopes=['ab','c','lines',...(linesV7?['templates']:[])];
 function hasGrant(id,key){
   const [scope,action]=key.split('.');
   if(id==='reviewer')return true;
   if(id==='quality')return key==='lines.view'||['ipqc-ab','ipqc-c'].includes(scope)&&['view','create','edit'].includes(action);
   if(linesV7&&id==='staff'&&key==='approval.view')return true;
   if(id==='reader')return action==='view'&&authorScopes.includes(scope);
   if(id==='lines-only')return scope==='lines'&&!['approve','return'].includes(action);
   return id==='staff'&&authorScopes.includes(scope)&&!['approve','return'].includes(action);
 }
 const users=accounts.map(id=>({
   id,name:'Synthetic '+id,role:['frank','reviewer'].includes(id)?'admin':'staff',
   enabled:true,authMode:'platform',authEpoch:1,password,
   ...(linesV7?{inheritRole:false,views:['data','approval'],lines:['A','B','C']}:{}),
   accessOverrides:Object.fromEntries(accessKeys.map(key=>[key,hasGrant(id,key)])),
 }));
 const stageRows=line=>Array.from({length:typeof stagesPerLine==='number'?stagesPerLine:stagesPerLine[line]},(_,i)=>{
   const code=line+(i?'-S'+i:'-CUT');
   return {code,name:'切割 · Cắt '+i,...stageOverrides[code]};
 });
 const catalog=lines=>({products:lines.flatMap(line=>Array.from({length:productsPerLine},(_,i)=>({code:line+(i+1),name:'Synthetic '+line+' '+i,category:'G',line,unit:'pcs',stages:[line+'-CUT']}))),lines:lines.flatMap(line=>[{code:line,name:'Chuyền '+line,stages:stageRows(line)},...(emptyLines?[{code:line+'EMPTY',name:'Empty '+line,stages:[]}]:[])]),categoryGroups:lines.map(line=>({line,name:'G'}))});
 const active={AB:catalog(['A','B']),C:catalog(['C']),PROCESS:Object.fromEntries(['A','B','C'].flatMap(l=>stageRows(l).map(stage=>[stage.code,load('lib/master-stage-link.ts').stageDefaultTemplates(stage.code)])))};
 if(qualityControls)for(const scope of ['AB','C']){
   for(const product of active[scope].products){
     product.stages=stageRows(product.line).map(stage=>stage.code);product.routeMode='group';
   }
   for(const group of active[scope].categoryGroups)group.defaultStages=stageRows(group.line).map(stage=>stage.code);
 }
 // In v7 an explicitly present, empty PROCESS slot is a protected reference.
 if(linesV7&&stagesPerLine>1)active.PROCESS['B-S1']=[];
 const versions=Object.entries(active).map(([scope,snapshot])=>({id:'active-'+scope,scope,number:1,status:'approved',snapshot,revision:1,creatorId:'fixture',creatorName:'fixture',createdAt:'2026-10-30T00:00:00Z',updatedAt:'2026-10-30T00:00:00Z',history:[],warnings:[]}));
 for(const scope of ['AB','C'])for(let i=0;i<historyVersions;i++)versions.push({...structuredClone(versions.find(v=>v.scope===scope)),id:'legacy-'+scope+'-'+i,status:'superseded',number:-i,createdAt:new Date(Date.UTC(2026,9,1,0,i)).toISOString()});
 let root={active,versions};
 if(adopted){
   const kernel=load('lib/shared-draft.ts');
   root.workflowScopes={PROCESS:kernel.createSharedDraft('master:PROCESS',active.PROCESS,'active-PROCESS','original-process')};
   const pins={revision:1,rootDigest:createHash('sha256').update(kernel.stableDraftJSON(root)).digest('hex'),
     versions:{AB:'active-AB',C:'active-C',PROCESS:'active-PROCESS'}};
   const preparer=adopted==='lines-only'?'../scripts/prepare-lines-only-candidate.cjs':'../scripts/prepare-master-page-candidate.cjs';
   root=(await require(preparer).prepare({source:{revision:1,root},pins,outstandingOperations:[]})).root;
 }
 await fixture.db.prepare('INSERT INTO shared_state(id,revision,"values",updated_at) VALUES(1,1,?,?)').bind(JSON.stringify({...(qualityControls && seedQualityVisibilityRows()),platformUsers:JSON.stringify(users),backupSettings:'{"enabled":false}',masterDataControl:JSON.stringify(root),processMasterData:JSON.stringify(active.PROCESS),bomOverrides:'{"replaceAll":true,"data":{}}',dispatchBoard:'{"A":[],"B":[],"C":[]}'}),'fixture').run();
 return {fixture,password,users:users.map(({id,role})=>({id,role}))};
 }catch(error){await fixture?.close();throw error;}
}
