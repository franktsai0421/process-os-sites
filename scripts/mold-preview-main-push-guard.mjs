import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// This canonical digest binds both exact native source URL and hosting project.
// Neither the private project metadata nor credential can be passed to GitHub.
const targetPin='f05c326ec70d3ba346dcd4237a4a44f64eabd1bbdf47faa7406ec5df401bdfc5';
const projectPin='1f40d36dc4b79b9f00c2e13cd9475630a5441aa8fe017e1d5d8e04ff3de7cecb';
const api='https://api.github.com/repos/franktsai0421/process-os-sites';
const reviewBranch='review/v68-reset-base-20261123';
const owner='franktsai0421';
const registry='process-mold-preview-gate';
const privateGuard='scripts/mold-preview-main-push-guard.mjs';
const baselineGuard='scripts/main-push-guard.mjs';
const installer='scripts/collaboration-setup.mjs';
const hookWrapper='.githooks/pre-push';
const reviewedPaths=[privateGuard,baselineGuard,installer,hookWrapper];
const installedGuard='hooks/process-main-push-guard.mjs';
const installedWrapper='hooks/pre-push';
const knownPredecessor='cef5e1c52be81a0ec0b6cdf245a5cd76aac484276ad0faccb06ba6c4be1719ab';
const format='PROCESS_OS_PRIVATE_MOLD_SOURCE_APPROVAL_V1';
const maxAge=5*60*1000;
const sha=v=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v)&&!/^[0]+$/.test(v);
const digest=v=>createHash('sha256').update(v).digest('hex');
const reviewId=v=>Number.isSafeInteger(v)&&v>0;
const fail=(v,code)=>{if(!v)throw new Error(code);};
const normalize=bytes=>Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n'));
const same=(a,b)=>normalize(a).equals(normalize(b));
function git(args,encoding='utf8'){
  const r=spawnSync('git',args,{encoding,windowsHide:true,maxBuffer:512*1024});
  fail(r.status===0,'MOLD_GIT_CHECK');
  return encoding?r.stdout.trim():r.stdout;
}
function file(filePath,max=256*1024) {
  const stat=fs.lstatSync(filePath);
  fail(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=max,'MOLD_FILE_PATH');
  return fs.readFileSync(filePath);
}
function directory(dir) {
  const stat=fs.lstatSync(dir);
  fail(stat.isDirectory()&&!stat.isSymbolicLink(),'MOLD_FILE_PATH');
}
const json=(p,max=4096)=>JSON.parse(file(p,max));
const committed=(rev,relative)=>git(['show',rev+':'+relative],null);
function localConfig() {
  fail(!['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR'].some(k=>process.env[k]),'MOLD_GIT_OVERRIDE');
  const root=fs.realpathSync(git(['rev-parse','--show-toplevel']));
  const meta=fs.realpathSync(git(['rev-parse','--absolute-git-dir']));
  fail(root===fs.realpathSync(process.cwd())&&meta===path.join(root,'.git'),'MOLD_CHECKOUT');
  directory(path.join(meta,'hooks'));
  fail(git(['config','--get-all','core.hooksPath'])==='.git/hooks','MOLD_HOOK_CONFIG');
  return {root,meta,registryPath:path.join(meta,registry)};
}
function sourceState(config,remote) {
  fail(git(['symbolic-ref','--quiet','--short','HEAD'])==='main'&&!git(['status','--porcelain']),'MOLD_CLEAN_MAIN_REQUIRED');
  const [head,parent,...other]=git(['rev-list','--parents','-n','1','HEAD']).split(' ');
  const tree=git(['rev-parse','HEAD^{tree}']);
  fail(sha(head)&&sha(tree)&&sha(parent)&&other.length===0&&head!==parent&&git(['cat-file','-t',parent])==='commit','MOLD_SINGLE_PARENT');
  const manifest=committed(head,'.openai/hosting.json'), hosting=JSON.parse(manifest);
  fail(manifest.equals(committed(parent,'.openai/hosting.json'))&&hosting?.d1==='DB'&&hosting.r2==='STATE_ARCHIVE'&&!Object.hasOwn(hosting,'static'),'MOLD_HOSTING_CHANGED');
  const project=hosting.project_id;
  fail(typeof project==='string'&&/^appgprj_[0-9a-f]{32}$/.test(project)&&digest(project)===projectPin,'MOLD_DESTINATION');
  if(remote!==undefined){
    fail(/^https:\/\/git\.chatgpt-team\.site\/[0-9a-f-]{36}\/appgprj_[0-9a-f]{32}\.git$/.test(remote)&&remote.endsWith('/'+project+'.git')&&digest(remote+'\n'+project)===targetPin,'MOLD_DESTINATION');
    fail(git(['ls-remote','--get-url',remote])===remote,'MOLD_URL_REWRITE');
    const rewrites=spawnSync('git',['config','--get-regexp','^url\\..*\\.(pushinsteadof|insteadof)$'],{encoding:'utf8',windowsHide:true});
    fail([0,1].includes(rewrites.status)&&!rewrites.stdout.split(/\r?\n/).some(line=>{const prefix=line.match(/^\S+\s+(.+)$/)?.[1];return prefix&&remote.startsWith(prefix);}), 'MOLD_URL_REWRITE');
  }
  for(const relative of reviewedPaths) {
    fail(same(file(path.join(config.root,relative)),committed(head,relative)),'MOLD_TOOL_SOURCE_CHANGED');
  }
  fail(same(file(path.join(config.meta,installedWrapper)),committed(head,hookWrapper)),'MOLD_HOOK_CHANGED');
  return {head,tree,parent,remote};
}
function registered(config) {
  directory(config.registryPath);
  const state=json(path.join(config.registryPath,'install.json'));
  fail(state?.format===format&&Object.keys(state).sort().join()==='format,installationId,merge,pullRequest'&&sha(state.merge)&&reviewId(state.pullRequest)&&typeof state.installationId==='string'&&/^[0-9a-f]{64}$/.test(state.installationId),'MOLD_INSTALLATION');
  return state;
}
function checkInstalled(config,head) {
  fail(same(file(path.join(config.meta,installedGuard)),committed(head,privateGuard)),'MOLD_HOOK_CHANGED');
}
async function github(route) {
  // No authenticated API calls, user-supplied URLs, redirect, or private input.
  const response=await fetch(api+route,{redirect:'error',signal:AbortSignal.timeout(10_000),headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}});
  fail(response.status===200&&response.body,'MOLD_REVIEW_UNAVAILABLE');
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.length;
    fail(size<=384*1024,'MOLD_REVIEW_RESPONSE');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function verifyCanonicalReview(head,prNumber,expectedMerge) {
  fail(reviewId(prNumber),'MOLD_GATE_PR');
  const pr=await github('/pulls/'+prNumber);
  const merge=pr?.merge_commit_sha;
  fail(pr?.number===prNumber&&pr.state==='closed'&&pr.merged===true&&pr.merged_by?.login===owner&&pr.base?.repo?.full_name==='franktsai0421/process-os-sites'&&pr.base?.ref===reviewBranch&&sha(merge)&&(!expectedMerge||merge===expectedMerge),'MOLD_GATE_REVIEW');
  // Exact files must exist in the immutable reviewed merge. The gate itself
  // also has to remain on the current review branch; a revert revokes it.
  await Promise.all([...reviewedPaths.map(relative=>[relative,merge]),[privateGuard,reviewBranch]].map(async ([relative,ref])=>{
    const blob=await github('/contents/'+relative+'?ref='+encodeURIComponent(ref));
    fail(blob?.type==='file'&&blob.path===relative&&blob.encoding==='base64'&&typeof blob.content==='string'&&Buffer.from(blob.content,'base64').equals(committed(head,relative)),'MOLD_GATE_PROVENANCE');
  }));
  return merge;
}
export async function installReviewedMoldGate(prNumber,remote){
  const config=localConfig(),source=sourceState(config,remote);
  const target=path.join(config.meta,installedGuard);
  const old=file(target);
  const upgrading=digest(normalize(old))===knownPredecessor;
  if(!upgrading)checkInstalled(config,source.head);
  const merge=await verifyCanonicalReview(source.head,prNumber);
  fail(sourceState(config,remote).head===source.head,'MOLD_SOURCE_CHANGED');
  if(!fs.existsSync(config.registryPath))fs.mkdirSync(config.registryPath,{mode:0o700});
  directory(config.registryPath);
  const statePath=path.join(config.registryPath,'install.json');
  if(!fs.existsSync(statePath)){
    fail(upgrading,'MOLD_INSTALLATION');
    fs.writeFileSync(statePath,JSON.stringify({format,installationId:randomBytes(32).toString('hex'),pullRequest:prNumber,merge}),{flag:'wx',mode:0o600});
  }
  const state=registered(config);
  fail(state.pullRequest===prNumber&&state.merge===merge,'MOLD_INSTALLATION');
  if(upgrading){
    const staged=path.join(config.registryPath,'pending-'+randomBytes(16).toString('hex'));
    fs.writeFileSync(staged,committed(source.head,privateGuard),{flag:'wx',mode:0o755});
    try {
      fail(file(target).equals(old),'MOLD_HOOK_CHANGED');
      // One atomic transition from the known still-active guard to the
      // reviewed mold-specific guard. The launcher and hook path never move.
      fs.renameSync(staged,target);
    } finally {
      if(fs.existsSync(staged))fs.unlinkSync(staged);
    }
  }
  checkInstalled(config,source.head);
}
export function verifyExistingMoldGate(){
  const config=localConfig(), source=sourceState(config);
  registered(config);
  checkInstalled(config,source.head);
}
const toDate=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v?Date.parse(v):NaN;
const receiptPin=(r,state)=>digest(JSON.stringify([format,targetPin,state.installationId,state.pullRequest,state.merge,r.sourceCommit,r.sourceTree,r.parentCommit,r.issuedAt,r.expiresAt,r.credentialExpiresAt]));
const approvalText=pin=>'Approve private mold preview source '+pin;
const runtimePath=root=>path.join(root,'.sites-runtime');
const receiptName='mold-preview-source-approval.json';
function prepare(credentialExpiresAt,remote) {
  const config=localConfig(), source=sourceState(config,remote), state=registered(config);
  checkInstalled(config,source.head);
  const credentialExpiry=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(credentialExpiresAt)?Date.parse(credentialExpiresAt):NaN;
  const now=Date.now(), expiry=Math.min(now+maxAge,credentialExpiry);
  fail(expiry>now,'MOLD_CREDENTIAL_EXPIRED');
  const receipt={format,sourceCommit:source.head,sourceTree:source.tree,parentCommit:source.parent,issuedAt:new Date(now).toISOString(),expiresAt:new Date(expiry).toISOString(),credentialExpiresAt:new Date(credentialExpiry).toISOString(),reviewCommentId:null};
  const runtime=runtimePath(config.root);
  if(!fs.existsSync(runtime))fs.mkdirSync(runtime,{mode:0o700});
  directory(runtime);
  git(['check-ignore',path.join('.sites-runtime',receiptName)]);
  fs.writeFileSync(path.join(runtime,receiptName),JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({reviewUrl:'https://github.com/franktsai0421/process-os-sites/pull/'+state.pullRequest,exactOwnerComment:approvalText(receiptPin(receipt,state)),expiresAt:receipt.expiresAt}));
}
async function guard() {
  const remote=process.argv[3];
  // The official Sites helper passes a literal HTTPS URL, not a Git remote
  // name. An arbitrary local alias therefore cannot enter this path.
  fail(process.argv.length===4&&process.argv[2]===remote,'MOLD_DESTINATION');
  const config=localConfig(), source=sourceState(config,remote), state=registered(config);
  checkInstalled(config,source.head);
  const input=fs.readFileSync(0,'utf8').trim();
  if(input){
    const rows=input.split(/\r?\n/);
    const [localRef,local,ref,previous,...other]=rows[0].split(/\s+/);
    fail(rows.length===1&&other.length===0&&(localRef==='refs/heads/main'||localRef===source.head)&&local===source.head&&ref==='refs/heads/main'&&previous===source.parent,'MOLD_EXPECT_DIRECT_PARENT');
  }
  const runtime=runtimePath(config.root);
  directory(runtime);
  git(['check-ignore',path.join('.sites-runtime',receiptName)]);
  const r=json(path.join(runtime,receiptName));
  fail(r?.format===format&&Object.keys(r).sort().join()==='credentialExpiresAt,expiresAt,format,issuedAt,parentCommit,reviewCommentId,sourceCommit,sourceTree'&&reviewId(r.reviewCommentId)&&r.sourceCommit===source.head&&r.sourceTree===source.tree&&r.parentCommit===source.parent,'MOLD_RECEIPT_PIN');
  const issued=toDate(r.issuedAt), expires=toDate(r.expiresAt), credentialExpiry=toDate(r.credentialExpiresAt);
  const pin=receiptPin(r,state);
  const used=path.join(config.registryPath,'used');
  const usedPath=path.join(used,pin+'.json');
  if(fs.existsSync(used))directory(used);
  if(!input){
    // Git sends no update for an already-synchronized ref. A retained, used
    // receipt permits only this no-op so the official helper can read back and
    // re-package the exact commit after an interrupted packaging step.
    fail(fs.existsSync(usedPath)&&json(usedPath)?.reviewCommentId===r.reviewCommentId,'MOLD_EXPECT_DIRECT_PARENT');
    return;
  }
  const checkTime=()=>fail(issued<=Date.now()&&expires>Date.now()&&expires-issued<=maxAge&&expires<=credentialExpiry,'MOLD_RECEIPT_EXPIRED');
  checkTime();
  fail(!fs.existsSync(usedPath),'MOLD_APPROVAL_ALREADY_USED');
  const [,comment]=await Promise.all([
    verifyCanonicalReview(source.head,state.pullRequest,state.merge),
    github('/issues/comments/'+r.reviewCommentId)
  ]);
  const created=Date.parse(comment?.created_at);
  fail(comment?.id===r.reviewCommentId&&comment.issue_url===api+'/issues/'+state.pullRequest&&comment.user?.login===owner&&comment.user.type==='User'&&comment.author_association==='OWNER'&&comment.performed_via_github_app==null&&comment.created_at===comment.updated_at&&created>=Math.floor(issued/1000)*1000&&created<=Date.now()&&created<expires&&comment.body===approvalText(pin),'MOLD_OWNER_APPROVAL');
  checkTime();
  const latest=sourceState(config,remote);
  fail(latest.head===source.head&&latest.remote===source.remote,'MOLD_SOURCE_CHANGED');
  checkInstalled(config,source.head);
  if(!fs.existsSync(used))fs.mkdirSync(used,{recursive:true,mode:0o700});
  directory(used);
  checkTime();
  // Reserve before Git sends anything. A failed/uncertain outcome still uses
  // the attempt. A new independent approval and remote read-back are required.
  try {
    fs.writeFileSync(usedPath,JSON.stringify({reviewCommentId:r.reviewCommentId}),{flag:'wx',mode:0o600});
  } catch(error) {
    if(error?.code==='EEXIST')throw new Error('MOLD_APPROVAL_ALREADY_USED');
    throw error;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try {
    if(process.argv[2]==='--prepare'&&process.argv.length===5)prepare(process.argv[3],process.argv[4]);
    else await guard();
  } catch(error) {
    console.error('GUARD_REFUSED code='+(/^[A-Z_]+$/.test(error?.message)?error.message:'MOLD_GUARD_UNAVAILABLE'));
    process.exitCode=1;
  }
}
