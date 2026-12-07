// Opt-in hook for the private rebuild Site. The standard hook is untouched.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const project='appgprj_6b16816098548191bf5668048ff40a69';
export const remote='https://git.chatgpt-team.site/40678213-b558-4c8e-ac51-cedecb775cec/'+project+'.git';
export const initialSourceCommit='3bfeb909eef1b4e7bf74437c68a165fa553cef10';
export const ownerSetupSourceCommit='4446e244dd45f50f942e1d0cc4b2b3e6faed2ce8';
export const emptyStartupSourceCommit='55d2df36114270fd7c7039491b16ad8b5a83fddd';
export const firstLinesSourceCommit='3bad536c735e4295bf579224794dd527911d0ac8';
const abFormat='PROCESS_OS_REBUILD_FIRST_AB_DRAFT_SOURCE_APPROVAL_V1';
export const firstABSourceCommit='7471cf6bbe53ca1fe01f8e5ab0d13bfb753a76c5';
const cFormat='PROCESS_OS_REBUILD_FIRST_C_DRAFT_SOURCE_APPROVAL_V1';
export const firstCSourceCommit='c6996323e9794d69f4b3e7fda0f0493f7eddf511';
export const firstProcessSourceCommit='e1a6fa912f8b09a4736120ed2db24871cc255475';
export const processIntakeSourceCommit='c39864ee2a836f6a4afdb57618f674128c0e1908';
export const processResumeSourceCommit='ceb8753c035f22dc7219ea7e56bfc808cd400aca';
export const processSealSourceCommit='ef3194515eecbba9ed92107e6feed17bdb6dd571';
export const processTransportSourceCommit='1671ce50e680c7736265de77206ab195461baa28';
export const processCompactSourceCommit='772d8b5c2355e05b64a6a1c7b011219e796d9d0c';
const processReceiptOnlyFormat='PROCESS_OS_REBUILD_PROCESS_V10_RECEIPT_ONLY_SOURCE_APPROVAL_V1';
const processCompactFormat='PROCESS_OS_REBUILD_PROCESS_V10_COMPACT_SOURCE_APPROVAL_V1';
const processTransportFormat='PROCESS_OS_REBUILD_PROCESS_V10_TRANSPORT_SOURCE_APPROVAL_V1';
const processSealFormat='PROCESS_OS_REBUILD_PROCESS_V10_SEAL_SOURCE_APPROVAL_V1';
const processResumeFormat='PROCESS_OS_REBUILD_PROCESS_V10_RESUME_SOURCE_APPROVAL_V1';
const processIntakeFormat='PROCESS_OS_REBUILD_PROCESS_V10_INTAKE_SOURCE_APPROVAL_V1';
const processFormat='PROCESS_OS_REBUILD_FIRST_PROCESS_DRAFT_SOURCE_APPROVAL_V1';
const linesFormat='PROCESS_OS_REBUILD_FIRST_LINES_DRAFT_SOURCE_APPROVAL_V1';
const startupFormat='PROCESS_OS_REBUILD_EMPTY_STARTUP_SOURCE_APPROVAL_V1';
const firstFormat='PROCESS_OS_REBUILD_FIRST_SOURCE_APPROVAL_V1', setupFormat='PROCESS_OS_REBUILD_OWNER_SETUP_SOURCE_APPROVAL_V1';
const setupChanges=new Set(['.github/workflows/private-rebuild-owner-setup-review.yml','SOURCE-PROFILE.json','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','app/api/setup/rebuild-owner/route.ts','app/setup/rebuild-owner/page.tsx','app/setup/rebuild-owner/setup-form.tsx','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/sites-rebuild-owner.mjs','tests/sites-rebuild-owner.test.mjs']);
export function validateOwnerSetupDelta(changes){
 fail(changes.length===setupChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>setupChanges.has(name)),'REBUILD_SETUP_PATHS');
}
const startupChanges=new Set(['.github/workflows/private-rebuild-owner-setup-review.yml','SOURCE-PROFILE.json','app/api/process-bootstrap/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/process-bootstrap.mjs','lib/sites-rebuild-owner.mjs','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-empty-catalog.test.mjs']);
export function validateEmptyStartupDelta(changes){
 fail(changes.length===startupChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>startupChanges.has(name)),'REBUILD_STARTUP_PATHS');
}
const rebuildLinesChanges=new Set(['.github/workflows/private-rebuild-lines-first-draft-review.yml','SOURCE-PROFILE.json','app/api/master/pages/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-page-workflow.ts','public/process/master-data.js','public/process/master-page-editor.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-lines-first-draft.test.cjs']);
export function validateRebuildLinesDelta(changes){
 fail(changes.length===rebuildLinesChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildLinesChanges.has(name)),'REBUILD_LINES_PATHS');
}
const rebuildABChanges=new Set(['.github/workflows/private-rebuild-first-ab-draft-review.yml','SOURCE-PROFILE.json','app/api/master/workflow/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-ab.ts','lib/master-workflow.ts','public/process/master-admin-ui.js','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildABDelta(changes){
 fail(changes.length===rebuildABChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildABChanges.has(name)),'REBUILD_AB_PATHS');
}
const rebuildCChanges=new Set(['.github/workflows/private-rebuild-first-c-draft-review.yml','SOURCE-PROFILE.json','app/api/master/workflow/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-ab.ts','lib/master-workflow.ts','public/process/master-admin-ui.js','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildCDelta(changes){
 fail(changes.length===rebuildCChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildCChanges.has(name)),'REBUILD_C_PATHS');
}
const rebuildProcessChanges=new Set(['.github/workflows/private-rebuild-first-process-draft-review.yml','SOURCE-PROFILE.json','app/api/master/workflow/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-workflow.ts','public/process/app.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildProcessDelta(changes){
 fail(changes.length===rebuildProcessChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildProcessChanges.has(name)),'REBUILD_PROCESS_PATHS');
}
const rebuildProcessIntakeChanges=new Set(['.github/workflows/private-rebuild-first-process-draft-review.yml','SOURCE-PROFILE.json','app/api/master/rebuild-process-photo/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-process.ts','lib/master-workflow.ts','public/process/rebuild-process-v10-intake.mjs','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildProcessIntakeDelta(changes){
 fail(changes.length===rebuildProcessIntakeChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildProcessIntakeChanges.has(name)),'REBUILD_PROCESS_INTAKE_PATHS');
}
const rebuildProcessResumeChanges=new Set(['.github/workflows/private-rebuild-first-process-draft-review.yml','SOURCE-PROFILE.json','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-process.ts','lib/master-workflow.ts','public/process/rebuild-process-v10-intake.mjs','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/master-rebuild-process-intake-ui.test.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildProcessResumeDelta(changes){
 fail(changes.length===rebuildProcessResumeChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildProcessResumeChanges.has(name)),'REBUILD_PROCESS_RESUME_PATHS');
}
const rebuildProcessSealChanges=new Set(['.github/workflows/private-rebuild-first-process-draft-review.yml', 'SOURCE-PROFILE.json', 'app/api/master/rebuild-process-receipt/route.ts', 'docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md', 'lib/master-workflow.ts', 'public/process/rebuild-process-v10-intake.mjs', 'public/process/master-shared-client.js', 'public/process/shared-draft-client.js', 'scripts/rebuild-first-source-guard.mjs', 'tests/master-rebuild-process-intake-ui.test.mjs', 'tests/rebuild-first-source-guard.test.mjs', 'tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildProcessSealDelta(changes){
 fail(changes.length===rebuildProcessSealChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildProcessSealChanges.has(name)),'REBUILD_PROCESS_SEAL_PATHS');
}
const rebuildProcessTransportChanges=new Set(['SOURCE-PROFILE.json', 'app/api/master/rebuild-process-receipt/route.ts', 'docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md', 'scripts/rebuild-first-source-guard.mjs', 'tests/rebuild-first-source-guard.test.mjs', 'tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildProcessTransportDelta(changes){
 fail(changes.length===rebuildProcessTransportChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildProcessTransportChanges.has(name)),'REBUILD_PROCESS_TRANSPORT_PATHS');
}
const rebuildProcessCompactChanges=new Set(['SOURCE-PROFILE.json', 'docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md', 'lib/master-rebuild-process.ts', 'lib/master-workflow.ts', 'lib/state-records.ts', 'public/process/rebuild-process-v10-intake.mjs', 'scripts/rebuild-first-source-guard.mjs', 'tests/rebuild-first-source-guard.test.mjs', 'tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildProcessCompactDelta(changes){
 fail(changes.length===rebuildProcessCompactChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildProcessCompactChanges.has(name)),'REBUILD_PROCESS_COMPACT_PATHS');
}
const rebuildProcessReceiptOnlyChanges=new Set(['SOURCE-PROFILE.json','app/api/master/workflow/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-workflow.ts','lib/state-records.ts','lib/versioned-shared-workflow.ts','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs']);
export function validateRebuildProcessReceiptOnlyDelta(changes){
 fail(changes.length===rebuildProcessReceiptOnlyChanges.size&&new Set(changes).size===changes.length&&changes.every(name=>rebuildProcessReceiptOnlyChanges.has(name)),'REBUILD_PROCESS_RECEIPT_ONLY_PATHS');
}
const ownPath='scripts/rebuild-first-source-guard.mjs';
const launcher='#!/bin/sh\ngit_dir=$(git rev-parse --absolute-git-dir) || exit 1\nexec node "$git_dir/hooks/process-rebuild-first-source-guard.mjs" "$@"\n';
const zero='0'.repeat(40), sha=/^[0-9a-f]{40}$/, hash=/^[0-9a-f]{64}$/;
const fail=(ok,code)=>{if(!ok)throw Error(code);};
const get=(args)=>spawnSync('git',args,{encoding:'utf8',maxBuffer:4*1024*1024,windowsHide:true});
const git=(args)=>{const r=get(args);fail(r.status===0,'REBUILD_GIT');return r.stdout.trim();};
const regular=(p)=>{const stat=fs.lstatSync(p);return stat.isFile()&&!stat.isSymbolicLink();};
const directory=(p)=>{const stat=fs.lstatSync(p);return stat.isDirectory()&&!stat.isSymbolicLink();};
const same=(a,b)=>a.replace(/\r\n/g,'\n').trim()===b.replace(/\r\n/g,'\n').trim();

export function validate(permit,{head,tree,previous,profile,hosting,now=Date.now()}){
 const keys='approvalId,credentialExpiresAt,expiresAt,format,issuedAt,previousRemoteCommit,projectId,projectionSha256,reviewedGitHubCommit,reviewedGitHubTree,sourceCommit,sourceTree';
 const first=previous===zero, startup=previous===ownerSetupSourceCommit, lines=previous===emptyStartupSourceCommit, ab=previous===firstLinesSourceCommit, c=previous===firstABSourceCommit, proc=previous===firstCSourceCommit, intake=previous===firstProcessSourceCommit, resume=previous===processIntakeSourceCommit, seal=previous===processResumeSourceCommit, transport=previous===processSealSourceCommit, compact=previous===processTransportSourceCommit, receiptOnly=previous===processCompactSourceCommit;
 fail(first||startup||lines||ab||c||proc||intake||resume||seal||transport||compact||receiptOnly||previous===initialSourceCommit,'REBUILD_PREVIOUS_RELEASE');
 fail(permit&&Object.keys(permit).sort().join()===keys&&permit.format===(first?firstFormat:startup?startupFormat:lines?linesFormat:ab?abFormat:c?cFormat:proc?processFormat:intake?processIntakeFormat:resume?processResumeFormat:seal?processSealFormat:transport?processTransportFormat:compact?processCompactFormat:receiptOnly?processReceiptOnlyFormat:setupFormat)&&permit.projectId===project&&/^[a-f0-9]{32}$/.test(permit.approvalId),'REBUILD_APPROVAL');
 fail(permit.previousRemoteCommit===previous&&sha.test(head)&&head!==zero&&sha.test(tree)&&permit.sourceCommit===head&&permit.sourceTree===tree,'REBUILD_PIN');
 const [issued,expires,credential]=[permit.issuedAt,permit.expiresAt,permit.credentialExpiresAt].map(Date.parse);
 fail([issued,expires,credential].every(Number.isFinite)&&issued<=now&&now<expires&&expires<=credential,'REBUILD_EXPIRY');
 fail(hosting?.project_id===project&&hosting.d1==='DB'&&hosting.r2==='STATE_ARCHIVE'&&!hosting.static,'REBUILD_HOSTING');
 const pins=[permit.reviewedGitHubCommit,permit.reviewedGitHubTree,permit.projectionSha256];
 fail(sha.test(pins[0])&&sha.test(pins[1])&&hash.test(pins[2])&&pins.every(x=>!/^0+$/.test(x)),'REBUILD_PROVENANCE');
 fail(profile?.format==='PROCESS_OS_FRESH_SITE_SOURCE_V1'&&profile.project_id===project&&(first?profile.requiresEmptyUnmigratedTarget===true&&!profile.rebuildReleasePurpose:profile.requiresEmptyUnmigratedTarget===false&&profile.rebuildReleasePurpose===(startup?'empty-startup':lines?'first-lines-draft':ab?'first-ab-draft':c?'first-c-draft':proc?'first-process-draft':intake?'process-v10-intake':resume?'process-v10-resume':seal?'process-v10-seal':transport?'process-v10-transport':compact?'process-v10-compact':receiptOnly?'process-v10-receipt-only':'owner-setup'))&&profile.migrationProfile==='schema-only-fresh-target'&&profile.sourceProgramCommit===pins[0]&&profile.sourceTree===pins[1]&&profile.sourceProjectionSha256===pins[2],'REBUILD_PROVENANCE');
}

function location(){
 fail(!['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR'].some(k=>process.env[k]),'REBUILD_GIT_OVERRIDE');
 const root=fs.realpathSync(git(['rev-parse','--show-toplevel']));
 const metadata=fs.realpathSync(git(['rev-parse','--absolute-git-dir']));
 fail(fs.realpathSync('.')===root&&metadata===path.join(root,'.git')&&directory(metadata),'REBUILD_CHECKOUT');
 fail(git(['symbolic-ref','--quiet','--short','HEAD'])==='main'&&!git(['status','--porcelain']),'REBUILD_SOURCE_CHANGED');
 const head=git(['rev-parse','HEAD']);
 fail(regular(ownPath)&&same(fs.readFileSync(ownPath,'utf8'),git(['show',head+':'+ownPath])),'REBUILD_HOOK_CHANGED');
 return {head,metadata};
}

function run(){
 const {head,metadata}=location();
 const config=get(['config','--get','core.hooksPath']);
 const configLocal=get(['config','--local','--get','core.hooksPath']);
 const hooks=path.join(metadata,'hooks'),hook=path.join(hooks,'pre-push');
 const installedGuard=path.join(hooks,'process-rebuild-first-source-guard.mjs');
 const profile=JSON.parse(git(['show',head+':SOURCE-PROFILE.json']));
 const hosting=JSON.parse(git(['show',head+':.openai/hosting.json']));
 fail(profile.project_id===project&&(profile.requiresEmptyUnmigratedTarget===true||['owner-setup','empty-startup','first-lines-draft','first-ab-draft','first-c-draft','first-process-draft','process-v10-intake','process-v10-resume','process-v10-seal','process-v10-transport','process-v10-compact','process-v10-receipt-only'].includes(profile.rebuildReleasePurpose))&&hosting.project_id===project,'REBUILD_HOSTING');
 if(process.argv.length===3&&process.argv[2]==='--install'){
   fail(config.status===1||(config.status===0&&configLocal.status===0&&config.stdout.trim()==='.git/hooks'&&configLocal.stdout.trim()==='.git/hooks'),'REBUILD_HOOK_CONFIG');
   if(!fs.existsSync(hooks))fs.mkdirSync(hooks);
   fail(directory(hooks),'REBUILD_HOOK_CHANGED');
   if(fs.existsSync(hook))fail(regular(hook)&&same(fs.readFileSync(hook,'utf8'),launcher),'REBUILD_HOOK_CHANGED');
   if(fs.existsSync(installedGuard))fail(regular(installedGuard)&&fs.readFileSync(installedGuard).equals(fs.readFileSync(ownPath)),'REBUILD_HOOK_CHANGED');
   else fs.copyFileSync(ownPath,installedGuard,fs.constants.COPYFILE_EXCL);
   if(!fs.existsSync(hook))fs.writeFileSync(hook,launcher,{flag:'wx',mode:0o755});
   git(['config','--local','core.hooksPath','.git/hooks']);return;
 }
 fail(process.argv.length===4&&process.argv[3]===remote,'REBUILD_REMOTE');
 fail(config.status===0&&configLocal.status===0&&config.stdout.trim()==='.git/hooks'&&configLocal.stdout.trim()==='.git/hooks'&&directory(hooks)&&regular(hook)&&same(fs.readFileSync(hook,'utf8'),launcher)&&fileURLToPath(import.meta.url)===installedGuard&&regular(installedGuard)&&fs.readFileSync(installedGuard).equals(fs.readFileSync(ownPath)),'REBUILD_HOOK_CHANGED');
 fail(git(['ls-remote','--get-url',remote])===remote,'REBUILD_REMOTE_REWRITE');
 const rewrites=get(['config','--get-regexp','^url\\..*\\.(pushinsteadof|insteadof)$']);
 fail([0,1].includes(rewrites.status)&&!rewrites.stdout.split(/\r?\n/).some(line=>{const prefix=line.match(/^\S+\s+(.+)$/)?.[1];return prefix&&remote.startsWith(prefix); }),'REBUILD_REMOTE_REWRITE');
 const refs=fs.readFileSync(0,'utf8').trim().split(/\r?\n/);
 const [localRef,local,target,previous,...extra]=refs[0].trim().split(/\s+/);
 fail(refs.length===1&&extra.length===0&&(localRef==='refs/heads/main'||localRef===head)&&local===head&&target==='refs/heads/main'&&(previous===zero||previous===initialSourceCommit||previous===ownerSetupSourceCommit||previous===emptyStartupSourceCommit||previous===firstLinesSourceCommit||previous===firstABSourceCommit||previous===firstCSourceCommit||previous===firstProcessSourceCommit||previous===processIntakeSourceCommit||previous===processResumeSourceCommit||previous===processSealSourceCommit||previous===processTransportSourceCommit),'REBUILD_PIN');
 if(previous===initialSourceCommit){
   fail(git(['rev-parse',head+'^'])===initialSourceCommit,'REBUILD_SETUP_PARENT');
   validateOwnerSetupDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===ownerSetupSourceCommit){
   fail(git(['rev-parse',head+'^'])===ownerSetupSourceCommit,'REBUILD_STARTUP_PARENT');
   validateEmptyStartupDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===emptyStartupSourceCommit){
   fail(git(['rev-parse',head+'^'])===emptyStartupSourceCommit,'REBUILD_LINES_PARENT');
   validateRebuildLinesDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===firstLinesSourceCommit){
   fail(git(['rev-parse',head+'^'])===firstLinesSourceCommit,'REBUILD_AB_PARENT');
   validateRebuildABDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===firstABSourceCommit){
   fail(git(['rev-parse',head+'^'])===firstABSourceCommit,'REBUILD_C_PARENT');
   validateRebuildCDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===firstCSourceCommit){
   fail(git(['rev-parse',head+'^'])===firstCSourceCommit,'REBUILD_PROCESS_PARENT');
   validateRebuildProcessDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===firstProcessSourceCommit){
   fail(git(['rev-parse',head+'^'])===firstProcessSourceCommit,'REBUILD_PROCESS_INTAKE_PARENT');
   validateRebuildProcessIntakeDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===processIntakeSourceCommit){
   fail(git(['rev-parse',head+'^'])===processIntakeSourceCommit,'REBUILD_PROCESS_RESUME_PARENT');
   validateRebuildProcessResumeDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===processResumeSourceCommit){
   fail(git(['rev-parse',head+'^'])===processResumeSourceCommit,'REBUILD_PROCESS_SEAL_PARENT');
   validateRebuildProcessSealDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===processSealSourceCommit){
   fail(git(['rev-parse',head+'^'])===processSealSourceCommit,'REBUILD_PROCESS_TRANSPORT_PARENT');
   validateRebuildProcessTransportDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===processTransportSourceCommit){
   fail(git(['rev-parse',head+'^'])===processTransportSourceCommit,'REBUILD_PROCESS_COMPACT_PARENT');
   validateRebuildProcessCompactDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 if(previous===processCompactSourceCommit){
   fail(git(['rev-parse',head+'^'])===processCompactSourceCommit,'REBUILD_PROCESS_RECEIPT_ONLY_PARENT');
   validateRebuildProcessReceiptOnlyDelta(git(['diff','--no-renames','--name-only',previous,head]).split(/\r?\n/));
 }
 const runtime=path.resolve('.sites-runtime'),permitPath=path.join(runtime,previous===zero?'rebuild-first-source-approval.json':previous===ownerSetupSourceCommit?'rebuild-empty-startup-source-approval.json':previous===emptyStartupSourceCommit?'rebuild-first-lines-draft-source-approval.json':previous===firstLinesSourceCommit?'rebuild-first-ab-draft-source-approval.json':previous===firstABSourceCommit?'rebuild-first-c-draft-source-approval.json':previous===firstCSourceCommit?'rebuild-first-process-draft-source-approval.json':previous===firstProcessSourceCommit?'rebuild-process-v10-intake-source-approval.json':previous===processIntakeSourceCommit?'rebuild-process-v10-resume-source-approval.json':previous===processResumeSourceCommit?'rebuild-process-v10-seal-source-approval.json':previous===processSealSourceCommit?'rebuild-process-v10-transport-source-approval.json':previous===processTransportSourceCommit?'rebuild-process-v10-compact-source-approval.json':previous===processCompactSourceCommit?'rebuild-process-v10-receipt-only-source-approval.json':'rebuild-owner-setup-source-approval.json');
 fail(directory(runtime)&&regular(permitPath)&&fs.statSync(permitPath).size<=16384,'REBUILD_APPROVAL_PATH');
 const permit=JSON.parse(fs.readFileSync(permitPath,'utf8')),tree=git(['rev-parse','HEAD^{tree}']);
 validate(permit,{head,tree,previous,profile,hosting});
 const used=path.join(runtime,'rebuild-first-source-approvals-used');
 try{fs.mkdirSync(used);}catch(error){if(error.code!=='EEXIST')throw error;}
 fail(directory(used),'REBUILD_APPROVAL_PATH');
 fs.writeFileSync(path.join(used,permit.approvalId+'.json'),JSON.stringify({project,head,tree,previous}),{flag:'wx'});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{run();}catch(error){console.error('REBUILD_PUBLISH_REFUSED '+(/^[A-Z_]+$/.test(error.message)?error.message:'REBUILD_UNAVAILABLE'));process.exitCode=1;}
}
