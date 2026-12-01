import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

const source=fileURLToPath(new URL('..',import.meta.url));
const tool='scripts/mold-preview-main-push-guard.mjs';
const setup='scripts/collaboration-setup.mjs';
const baseline='scripts/main-push-guard.mjs';
const wrapper='.githooks/pre-push';
const roots=[];
after(()=>{for(const root of roots)fs.rmSync(root,{recursive:true,force:true});});
const api='https://api.github.com/repos/franktsai0421/process-os-sites';
const branch='review/v68-reset-base-20261123';
const owner='franktsai0421';
const project='appgprj_'+'e'.repeat(32);
const remote='https://git.chatgpt-team.site/'+'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee/'+project+'.git';
const canonicalMerge='a'.repeat(40), review=106000, commentId=106001;
const receiptRelative='.sites-runtime/mold-preview-source-approval.json';
const digest=value=>createHash('sha256').update(value).digest('hex');
const iso=ms=>new Date(ms).toISOString();
const zero='0'.repeat(40);
const historyPattern='refs/heads/main';

function fixture({install=false,approval=false,projectOverride=project}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'mold-push-guard-'));
  roots.push(root);
  const work=path.join(root,'checkout');
  fs.mkdirSync(work);
  const globals=path.join(root,'git-config');
  const fakeApi=path.join(root,'fake-api.json');
  const calls=path.join(root,'http.jsonl');
  const preload=path.join(root,'assert-network-free.mjs');
  fs.writeFileSync(globals,'');
  fs.writeFileSync(preload,`import fs from 'node:fs';
globalThis.fetch=async (url,options)=>{
const values=JSON.parse(fs.readFileSync(${JSON.stringify(fakeApi)},'utf8'));
fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(url)+'\\n');
if(!url.startsWith(${JSON.stringify(api+'/')})||options.redirect!=='error'||options.headers.Authorization||!options.signal)throw Error('FIXTURE_UNEXPECTED_NETWORK');
const result=values[url];
return new Response(result===undefined?null:JSON.stringify(result),{status:result===undefined?404:200});
};`);
  const env={...process.env,GIT_CONFIG_GLOBAL:globals,GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',NODE_OPTIONS:'--import='+pathToFileURL(preload).href};
  const run=(command,args=[],input,extra={})=>spawnSync(command,args,{cwd:work,env:{...env,...extra},input,encoding:'utf8',windowsHide:true});
  const git=args=>execFileSync('git',args,{cwd:work,env,encoding:'utf8',windowsHide:true}).trim();
  const node=(args)=>run(process.execPath,args);
  const write=(relative,content)=>{const file=path.join(work,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);};
  const commit=label=>{git(['add','--all']);git(['commit','-m',label]);return git(['rev-parse','HEAD']);};
  const provenance={};
  const saveApi=()=>fs.writeFileSync(fakeApi,JSON.stringify(provenance));
  const getCalls=()=>fs.existsSync(calls)?fs.readFileSync(calls,'utf8').trim().split('\n').map(JSON.parse):[];
  const receipt=()=>JSON.parse(fs.readFileSync(path.join(work,receiptRelative)));
  const saveReceipt=value=>write(receiptRelative,JSON.stringify(value));
  const installedPath=path.join(work,'.git/hooks/process-main-push-guard.mjs');
  const args0=['sh',['.git/hooks/pre-push',remote,remote]];
  const record=(local=git(['rev-parse','HEAD']),previous=parent,from=local,to=historyPattern)=>`${from} ${local} ${to} ${previous}\n`;
  const invoke=(target=remote,input=record(),name=target,extra)=>run('sh',['.git/hooks/pre-push',name,target],input,extra);
  const update=()=>node([setup,'--upgrade-private-preview-gate',String(review),remote]);
  const mkApproval=()=>{
    const r=node([tool,'--prepare',iso(Date.now()+600_000),remote]);
    assert.equal(r.status,0,r.stderr);
    const {reviewUrl,exactOwnerComment,expiresAt}=JSON.parse(r.stdout);
    assert.equal(reviewUrl,'https://github.com/franktsai0421/process-os-sites/pull/'+review);
    assert.match(exactOwnerComment,/^Approve private mold preview source [0-9a-f]{64}$/);
    assert(Date.parse(expiresAt)>Date.now());
    const created=iso(Date.now()).replace(/\.\d{3}Z$/,'Z');
    provenance[api+'/issues/comments/'+commentId]={id:commentId,issue_url:api+'/issues/'+review,user:{login:owner,type:'User'},author_association:'OWNER',performed_via_github_app:null,created_at:created,updated_at:created,body:exactOwnerComment};
    saveReceipt({...receipt(),reviewCommentId:commentId});
    saveApi();
  };

  git(['init','-b','main']);
  git(['config','user.name','Synthetic mold guard']);
  git(['config','user.email','fixture@example.invalid']);
  write('.gitignore','.sites-runtime/\n');
  write('.openai/hosting.json',JSON.stringify({project_id:projectOverride,d1:'DB',r2:'STATE_ARCHIVE'}));
  for(const file of [baseline,wrapper])write(file,fs.readFileSync(path.join(source,file)));
  // The real old copied hook is installed here; no current hook is removed.
  write(setup,fs.readFileSync(path.join(source,setup)));
  const parent=commit('Synthetic published private preview');
  assert.equal(node([setup,'--install']).status,0);
  assert.equal(digest(fs.readFileSync(installedPath)),digest(fs.readFileSync(path.join(source,baseline))));
  const toolSource=fs.readFileSync(path.join(source,tool),'utf8')
    .replace(/^const targetPin='[a-f0-9]{64}';$/m,`const targetPin='${digest(remote+'\n'+project)}';`)
    .replace(/^const projectPin='[a-f0-9]{64}';$/m,`const projectPin='${digest(project)}';`);
  write(tool,toolSource);
  write(setup,fs.readFileSync(path.join(source,setup)));
  const head=commit('Synthetic descendant with reviewed gate');
  provenance[api+'/pulls/'+review]={number:review,state:'closed',merged:true,merged_by:{login:owner},merge_commit_sha:canonicalMerge,base:{repo:{full_name:'franktsai0421/process-os-sites'},ref:branch}};
  for(const [file,refs] of [[tool,[canonicalMerge,branch]],[setup,[canonicalMerge]],[baseline,[canonicalMerge]],[wrapper,[canonicalMerge]]]){
    const content=execFileSync('git',['show','HEAD:'+file],{cwd:work}).toString('base64');
    for(const ref of refs)provenance[api+'/contents/'+file+'?ref='+encodeURIComponent(ref)]={path:file,type:'file',encoding:'base64',content};
  }
  saveApi();
  if(install||approval){
    const r=update();
    assert.equal(r.status,0,r.stderr);
    assert.equal(digest(fs.readFileSync(installedPath)),digest(toolSource));
  }
  if(approval)mkApproval();
  return {work,run,git,node,write,commit,head,parent,installedPath,update,provenance,saveApi,invoke,record,receipt,saveReceipt,args0,env,getCalls,mkApproval};
}
const refuses=(r,code)=>{assert.notEqual(r.status,0,r.stdout);if(code)assert.match(r.stderr,new RegExp('code='+code+'\\b'));};
const ownerComment=api+'/issues/comments/'+commentId;

test('reviewed installer upgrades only a pre-existing known active hook; standard installer remains idempotent',()=>{
  const f=fixture();
  refuses(f.invoke(),'MAIN_REFUSED');
  assert.equal(f.getCalls().length,0);
  assert.equal(f.update().status,0);
  assert.equal(f.node([setup,'--install']).status,0);
  assert.equal(f.update().status,0);
  assert.equal(f.git(['config','--get-all','core.hooksPath']),'.git/hooks');
  assert.equal(f.git(['remote']), ''); // Exact native provider mode has no persisted remote.
  assert(f.getCalls().every(x=>x.startsWith(api+'/')));
  refuses(f.invoke(),'MOLD_GUARD_UNAVAILABLE');
});

test('bootstrap fails closed for unmerged, wrong branch/owner/commit or revoked/nonreviewed gate bytes',()=>{
  const f=fixture();
  const url=api+'/pulls/'+review, valid=f.provenance[url];
  for(const value of [
    {...valid,merged:false},{...valid,base:{...valid.base,ref:'main'}},{...valid,merged_by:{login:'not-owner'}},{...valid,merge_commit_sha:zero}
  ]){
    f.provenance[url]=value; f.saveApi(); refuses(f.update());
  }
  f.provenance[url]=valid;
  for(const ref of [branch,canonicalMerge]){
    const blob=api+'/contents/'+tool+'?ref='+encodeURIComponent(ref), saved=f.provenance[blob];
    f.provenance[blob]={...saved,content:Buffer.from('wrong reviewed bytes').toString('base64')};
    f.saveApi(); refuses(f.update()); f.provenance[blob]=saved;
  }
  assert(fs.readFileSync(f.installedPath).equals(fs.readFileSync(path.join(source,baseline))));
  assert(!fs.existsSync(path.join(f.work,'.git/process-mold-preview-gate')));
});

test('bootstrap fails for foreign installed hook and does not change it',()=>{
  const f=fixture();
  fs.appendFileSync(f.installedPath,'\n// unknown hook');
  const old=fs.readFileSync(f.installedPath);
  refuses(f.update());
  assert(fs.readFileSync(f.installedPath).equals(old));
  assert.equal(f.getCalls().length,0);
});

test('unmodified existing main protection; exact TEST destination remains old guard',()=>{
  const f=fixture();
  const mainGuard=fs.readFileSync(f.installedPath);
  assert(mainGuard.equals(fs.readFileSync(path.join(source,baseline))));
  refuses(f.invoke('https://github.com/franktsai0421/process-os-sites.git'),'MAIN_REFUSED');
  const testRemote=mainGuard.toString('utf8').match(/const sitesSourceProject='([^']+)'/)?.[1];
  assert(testRemote&&testRemote!==project);
  const before=f.provenance[api+'/pulls/'+review];
  assert(before&&f.getCalls().length===0);
});

test('exact owner-approved candidate succeeds once through normal installed pre-push launcher',()=>{
  const f=fixture({approval:true});
  const r=f.invoke();
  assert.equal(r.status,0,r.stderr);
  refuses(f.invoke(),'MOLD_APPROVAL_ALREADY_USED');
  const apiCalls=f.getCalls().length;
  assert.equal(f.invoke(remote,'').status,0); // Zero proposed ref updates; official read-back follows.
  assert.equal(f.getCalls().length,apiCalls);
  assert(f.getCalls().includes(ownerComment));
  assert.equal(fs.readdirSync(path.join(f.work,'.git/process-mold-preview-gate/used')).length,1);
});

test('parallel replays reserve exactly one attempt',async()=>{
  const f=fixture({approval:true});
  const invoke=()=>new Promise((resolve,reject)=>{
    const proc=spawn(f.args0[0],f.args0[1],{cwd:f.work,env:f.env,stdio:['pipe','ignore','pipe']});
    proc.on('error',reject);
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data',()=>{});
    proc.on('close',resolve);
    proc.stdin.end(f.record());
  });
  assert.deepEqual((await Promise.all([invoke(),invoke()])).sort(),[0,1]);
});

test('reject GitHub main, wrong host/project/workspace, formal, extra path and alias',()=>{
  const f=fixture({approval:true});
  for(const target of [
    'https://github.com/franktsai0421/process-os-sites.git',
    remote.replace('git.chatgpt-team.site','github.com'),
    remote.replace('eeeeeeee-eeee','dddddddd-eeee'),
    remote.replace(project,'appgprj_'+'f'.repeat(32)),
    'https://git.chatgpt-team.site/'+'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee/formal.git',
    remote+'?extra=1',remote+'/',remote.replace('https://','https://user@')
  ])refuses(f.invoke(target),'MOLD_DESTINATION');
  refuses(f.invoke(remote,f.record(),'origin'),'MOLD_DESTINATION');
  assert.equal(f.getCalls().filter(x=>x===ownerComment).length,0);
});

test('reject wrong parent/commit/ref, nonfast-forward, deletes, mixed refs, no changes and nonliteral args',()=>{
  const f=fixture({approval:true});
  for(const input of [
    f.record(f.head,f.head),f.record(f.head,zero),f.record(f.head,'a'.repeat(40)),
    f.record(zero),f.record(f.head,f.parent,'refs/heads/work'),
    f.record(f.head,f.parent,f.head,'refs/heads/work'),
    f.record()+f.record(),'',f.record().trim()+' extra\n'
  ])refuses(f.invoke(remote,input),'MOLD_EXPECT_DIRECT_PARENT');
});

test('wrong hosting project/bindings, changed worktree and incorrect known metadata cannot enter approval gate',()=>{
  const foreign=fixture({projectOverride:'appgprj_'+'f'.repeat(32)});
  refuses(foreign.update());
  assert.equal(foreign.getCalls().length,0);
  const f=fixture({approval:true});
  f.write('not-committed.txt','synthetic change');
  refuses(f.invoke(),'MOLD_CLEAN_MAIN_REQUIRED');
  fs.unlinkSync(path.join(f.work,'not-committed.txt'));
  f.write('.openai/hosting.json',JSON.stringify({project_id:project,d1:'OTHER',r2:'STATE_ARCHIVE'}));
  f.commit('Synthetic change to hosting');
  refuses(f.invoke(),'MOLD_HOSTING_CHANGED');
});

test('reject wrong source/tree/parent, acceptance-field edits and missing per-release receipt',()=>{
  const f=fixture({approval:true});
  const saved=f.receipt();
  for(const fields of [{sourceCommit:'b'.repeat(40)},{sourceTree:'b'.repeat(40)},{parentCommit:'b'.repeat(40)},{reviewCommentId:null},{extra:true}]){
    f.saveReceipt({...saved,...fields}); refuses(f.invoke(),'MOLD_RECEIPT_PIN');
  }
  fs.unlinkSync(path.join(f.work,receiptRelative));
  refuses(f.invoke());
});

test('reject old/oversized/future and credential-expired approvals without contacting GitHub',()=>{
  const f=fixture({approval:true});
  const now=Date.now(), saved=f.receipt();
  for(const fields of [
    {issuedAt:iso(now-2_000),expiresAt:iso(now-1_000)},
    {issuedAt:iso(now-700_000),expiresAt:iso(now+60_000)},
    {issuedAt:iso(now+1_000)},
    {credentialExpiresAt:iso(now-1_000)},
    {expiresAt:iso(now+301_000)}
  ]){
    f.saveReceipt({...saved,...fields}); refuses(f.invoke(),'MOLD_RECEIPT_EXPIRED');
  }
  assert(!f.getCalls().includes(ownerComment));
});

test('fail closed for unverified owner review, moved/revoked PR, edited/wrong/old comment, or unavailable GitHub',()=>{
  const f=fixture({approval:true});
  const existing=f.provenance[ownerComment];
  for(const x of [
    null,{...existing,user:{...existing.user,login:'another-account'}},
    {...existing,author_association:'COLLABORATOR'},
    {...existing,issue_url:api+'/issues/101'},
    {...existing,performed_via_github_app:{id:42}},
    {...existing,updated_at:iso(Date.now()+3_000)},
    {...existing,created_at:iso(Date.now()-600_000),updated_at:iso(Date.now()-600_000)},
    {...existing,body:existing.body+' '},
  ]){
    if(x)f.provenance[ownerComment]=x; else delete f.provenance[ownerComment];
    f.saveApi();refuses(f.invoke());
  }
  f.provenance[ownerComment]=existing;
  delete f.provenance[api+'/pulls/'+review];
  f.saveApi();refuses(f.invoke(),'MOLD_REVIEW_UNAVAILABLE');
  assert(!fs.existsSync(path.join(f.work,'.git/process-mold-preview-gate/used')));
});

test('tampering only a timestamp cannot extend an already approved candidate',()=>{
  const f=fixture({approval:true});
  const saved=f.receipt();
  f.saveReceipt({...saved,expiresAt:iso(Date.parse(saved.expiresAt)-2_000)});
  refuses(f.invoke(),'MOLD_OWNER_APPROVAL');
});

test('URL rewrite, altered guard or hook, Git overrides never reach a ready receipt',()=>{
  const f=fixture({approval:true});
  f.git(['config','url.https://other.invalid/.pushInsteadOf','https://git.chatgpt-team.site/']);
  refuses(f.invoke(),'MOLD_URL_REWRITE');
  f.git(['config','--unset','url.https://other.invalid/.pushInsteadOf']);
  refuses(f.invoke(remote,f.record(),remote,{GIT_INDEX_FILE:'other-index'}),'MOLD_GIT_OVERRIDE');
  fs.appendFileSync(f.installedPath,'\n// malicious mutation');
  refuses(f.invoke(),'MOLD_HOOK_CHANGED');
  assert(!f.getCalls().includes(ownerComment));
});
