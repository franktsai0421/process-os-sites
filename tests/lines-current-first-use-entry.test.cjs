const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('public/process/master-data.js','utf8');
const body=source.slice(source.indexOf('  function approvedLinesOnly('),source.indexOf('  function bindTabButtons('));
const target='https://process-os-test.franktsai0421.chatgpt.site';
function route(origin,allowed=true){
 const mounts=[],content={dataset:{},innerHTML:''},identity={id:'current',enabled:true,cells:{'lines.view':allowed}};
 const catalog={format:'PROCESS_RUNTIME_CATALOG_V1',loadedScopes:['AB','C'],routing:{lines:[{code:'C',name:'C',stages:[]}]}};
 const location={origin,href:origin+'/process/?system=process&view=data&dataTab=line-admin'};
 const box={control:{},state:{dataTab:'line-admin'},currentUser:identity,location,URL,document:{documentElement:{lang:'zh'},querySelector:()=>content},safe:v=>v,bindTabButtons(){},dataError:null,dataReady:null,window:{location,ProcessMasterPages:{mount(el,options){mounts.push(options);assert.equal(el,content);}},ProcessSync:{protected:true,identity,catalog,deliveryProjection:true,destination:{view:'data',dataTab:'line-admin',module:'lines',key:'data:line-admin'}}}};
 vm.runInNewContext(body,box);box.selectDataTab('line-admin',false);
 return {box,mounts,content};
}
test('legacy TEST LINES mounts only the existing owner through a verified approved delivery',()=>{
 const {mounts,content}=route(target);assert.equal(mounts.length,1);assert.equal(mounts[0].page,'LINES');
 mounts[0].approvedFallback(content,'ineligible');assert.match(content.innerHTML,/目前無法從已核准資料開啟獨立草稿/);
 mounts[0].approvedFallback(content,'viewer');assert.match(content.innerHTML,/此帳號可查看已核准/);
 for(const origin of ['http://127.0.0.1:9999',target+'.invalid','https://elsewhere.invalid']){
  const instance=route(origin);assert.equal(instance.mounts.length,0);assert.match(instance.content.innerHTML,/data-lines-readonly/);
 }
 const denied=route(target,false);assert.equal(denied.mounts.length,0);assert(!denied.content.innerHTML.includes('data-lines-readonly'));
});
