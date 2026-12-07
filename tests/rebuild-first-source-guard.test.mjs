import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {emptyStartupSourceCommit,initialSourceCommit,ownerSetupSourceCommit,project,remote,validate,validateOwnerSetupDelta,validateEmptyStartupDelta,validateRebuildLinesDelta,validateRebuildABDelta,firstLinesSourceCommit,firstABSourceCommit,validateRebuildCDelta,firstCSourceCommit,validateRebuildProcessDelta,validateRebuildProcessIntakeDelta,validateRebuildProcessResumeDelta,processIntakeSourceCommit,validateRebuildProcessSealDelta,processResumeSourceCommit,validateRebuildProcessTransportDelta,processSealSourceCommit,validateRebuildProcessCompactDelta,processTransportSourceCommit,validateRebuildProcessReceiptOnlyDelta,isReviewedRebuildParent,processCompactSourceCommit,firstProcessSourceCommit} from '../scripts/rebuild-first-source-guard.mjs';

test('one pinned bootstrap is accepted only for the exact fresh private site',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rebuild-source-fixture-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const work=path.join(root,'target');fs.mkdirSync(work);
 const global=path.join(root,'gitconfig');fs.writeFileSync(global,'');
 const env={...process.env,GIT_CONFIG_GLOBAL:global,GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'};
 const call=(bin,args,input)=>spawnSync(bin,args,{cwd:work,env,encoding:'utf8',input});
 const git=(...args)=>{const r=call('git',args);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 const script='scripts/rebuild-first-source-guard.mjs',p=x=>path.join(work,x);
 git('init','-b','main');git('config','user.name','Synthetic Fixture');git('config','user.email','fixture@example.invalid');
 fs.mkdirSync(p('scripts'));fs.copyFileSync(new URL('../'+script,import.meta.url),p(script));fs.mkdirSync(p('.openai'));
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:true,sourceProgramCommit:'1'.repeat(40),sourceTree:'2'.repeat(40),sourceProjectionSha256:'3'.repeat(64)},hosting={project_id:project,d1:'DB',r2:'STATE_ARCHIVE'};
 fs.writeFileSync(p('.openai/hosting.json'),JSON.stringify(hosting));fs.writeFileSync(p('SOURCE-PROFILE.json'),JSON.stringify(profile));fs.writeFileSync(p('.gitignore'),'.sites-runtime/\n');
 git('add','.');git('commit','-m','Synthetic clean project');fs.mkdirSync(p('.sites-runtime'));
 const head=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}'),zero='0'.repeat(40);
 const permit=()=>({format:'PROCESS_OS_REBUILD_FIRST_SOURCE_APPROVAL_V1',projectId:project,approvalId:randomUUID().replaceAll('-',''),issuedAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+60_000).toISOString(),credentialExpiresAt:new Date(Date.now()+120_000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:zero,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256});
 const save=x=>fs.writeFileSync(p('.sites-runtime/rebuild-first-source-approval.json'),JSON.stringify(x));
 const input=`refs/heads/main ${head} refs/heads/main ${zero}\n`, hook=p('.git/hooks/pre-push');
 const install=()=>call(process.execPath,[script,'--install']);
 const invoke=(destination=remote,stdin=input)=>call(hook,['site-source',destination],stdin);
 fs.writeFileSync(hook,'#!/bin/sh\nexit 1\n',{mode:0o755});assert.notEqual(install().status,0);assert.match(fs.readFileSync(hook,'utf8'),/exit 1/);fs.unlinkSync(hook);
 const installed=install();assert.equal(installed.status,0,installed.stderr);assert.equal(install().status,0);
 assert.notEqual(invoke().status,0);
 save(permit());
 for(const destination of ['https://github.com/franktsai0421/process-os-sites.git',remote.replace(project,'appgprj_6ad9abaff47c8191846eb9821034696b'),remote+'?extra=1',remote.replace(project,'appgprj_other')])assert.notEqual(invoke(destination).status,0);
 for(const stdin of [input+input,input.replace('refs/heads/main '+zero,'refs/heads/other '+zero),input.replace(zero,head),`(delete) ${zero} refs/heads/main ${head}\n`])assert.notEqual(invoke(remote,stdin).status,0);
 const context={head,tree,previous:zero,profile,hosting};
 assert.doesNotThrow(()=>validate(permit(),context));
 for(const change of [{profile:{...profile,requiresEmptyUnmigratedTarget:false}},{tree:'8'.repeat(40)},{previous:head},{hosting:{...hosting,project_id:'appgprj_wrong'}},{now:Date.now()+65_000}])assert.throws(()=>validate(permit(),{...context,...change}));
 save({...permit(),format:'PROCESS_OS_SITE_SOURCE_APPROVAL_V1'});assert.notEqual(invoke().status,0);
 save(permit());
 git('config','url.https://other.invalid/.insteadOf','https://git.chatgpt-team.site/');assert.notEqual(invoke().status,0);git('config','--unset','url.https://other.invalid/.insteadOf');
 fs.appendFileSync(p(script),'\n// dirty');assert.notEqual(invoke().status,0);git('restore',script);
 const installedCopy=p('.git/hooks/process-rebuild-first-source-guard.mjs'),before=fs.readFileSync(installedCopy);fs.appendFileSync(installedCopy,'\n// changed');assert.notEqual(invoke().status,0);fs.writeFileSync(installedCopy,before);
 const first=invoke();assert.equal(first.status,0,first.stderr);assert.notEqual(invoke().status,0);
});


test('owner setup successor is separate from first-push approval and fixed to V1',()=>{
 const now=Date.now(),head='a'.repeat(40),tree='b'.repeat(40),previous=initialSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'owner-setup',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const hosting={project_id:project,d1:'DB',r2:'STATE_ARCHIVE'};
 const permit={format:'PROCESS_OS_REBUILD_OWNER_SETUP_SOURCE_APPROVAL_V1',projectId:project,approvalId:'1'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 assert.doesNotThrow(()=>validate(permit,{head,tree,previous,profile,hosting,now}));
 assert.throws(()=>validate(permit,{head,tree,previous:'f'.repeat(40),profile,hosting,now}));
 assert.throws(()=>validate({...permit,format:'PROCESS_OS_REBUILD_FIRST_SOURCE_APPROVAL_V1'},{head,tree,previous,profile,hosting,now}));
 const paths=['.github/workflows/private-rebuild-owner-setup-review.yml','SOURCE-PROFILE.json','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','app/api/setup/rebuild-owner/route.ts','app/setup/rebuild-owner/page.tsx','app/setup/rebuild-owner/setup-form.tsx','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/sites-rebuild-owner.mjs','tests/sites-rebuild-owner.test.mjs'];
 assert.doesNotThrow(()=>validateOwnerSetupDelta(paths));
 assert.throws(()=>validateOwnerSetupDelta([...paths,'drizzle/forbidden.sql']));
 assert.throws(()=>validateOwnerSetupDelta([...paths.slice(0,-1),paths[0]]));
});


test('empty-startup successor accepts only the exact V2 base and a different scoped receipt',()=>{
 const now=Date.now(),head='f'.repeat(40),tree='8'.repeat(40),previous=ownerSetupSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'empty-startup',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const hosting={project_id:project,d1:'DB',r2:'STATE_ARCHIVE'};
 const permit={format:'PROCESS_OS_REBUILD_EMPTY_STARTUP_SOURCE_APPROVAL_V1',projectId:project,approvalId:'1'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting,now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:initialSourceCommit}));
 assert.throws(()=>validate({...permit,format:'PROCESS_OS_REBUILD_OWNER_SETUP_SOURCE_APPROVAL_V1'},context));
 assert.throws(()=>validate(permit,{...context,profile:{...profile,rebuildReleasePurpose:'owner-setup'}}));
 const paths=['.github/workflows/private-rebuild-owner-setup-review.yml','SOURCE-PROFILE.json','app/api/process-bootstrap/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/process-bootstrap.mjs','lib/sites-rebuild-owner.mjs','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-empty-catalog.test.mjs'];
 assert.doesNotThrow(()=>validateEmptyStartupDelta(paths));
 assert.throws(()=>validateEmptyStartupDelta([...paths,'app/api/platform-login/route.ts']));
 assert.throws(()=>validateEmptyStartupDelta([...paths.slice(0,-1),paths[0]]));
});

test('first-LINES release accepts only the V3 parent, an exact delta and its own receipt',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=emptyStartupSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'first-lines-draft',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const hosting={project_id:project,d1:'DB',r2:'STATE_ARCHIVE'};
 const permit={format:'PROCESS_OS_REBUILD_FIRST_LINES_DRAFT_SOURCE_APPROVAL_V1',projectId:project,approvalId:'2'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting,now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:ownerSetupSourceCommit}));
 assert.throws(()=>validate({...permit,format:'PROCESS_OS_REBUILD_EMPTY_STARTUP_SOURCE_APPROVAL_V1'},context));
 const paths=['.github/workflows/private-rebuild-lines-first-draft-review.yml','SOURCE-PROFILE.json','app/api/master/pages/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-page-workflow.ts','public/process/master-data.js','public/process/master-page-editor.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-lines-first-draft.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildLinesDelta(paths));
 assert.throws(()=>validateRebuildLinesDelta([...paths,'drizzle/new.sql']));
 assert.throws(()=>validateRebuildLinesDelta([...paths.slice(0,-1),paths[0]]));
});

test('AB release only accepts the exact V4 parent and no production files',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=firstLinesSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'first-ab-draft',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_FIRST_AB_DRAFT_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:emptyStartupSourceCommit}));
 const paths=['.github/workflows/private-rebuild-first-ab-draft-review.yml','SOURCE-PROFILE.json','app/api/master/workflow/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-ab.ts','lib/master-workflow.ts','public/process/master-admin-ui.js','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildABDelta(paths));
 assert.throws(()=>validateRebuildABDelta([...paths,'drizzle/new.sql']));
 assert.throws(()=>validateRebuildABDelta([...paths.slice(0,-1),paths[0]]));
});

test('C release only accepts the exact V5 parent and no production files',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=firstABSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'first-c-draft',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_FIRST_C_DRAFT_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:emptyStartupSourceCommit}));
 const paths=['.github/workflows/private-rebuild-first-c-draft-review.yml','SOURCE-PROFILE.json','app/api/master/workflow/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-ab.ts','lib/master-workflow.ts','public/process/master-admin-ui.js','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildCDelta(paths));
 assert.throws(()=>validateRebuildCDelta([...paths,'drizzle/new.sql']));
 assert.throws(()=>validateRebuildCDelta([...paths.slice(0,-1),paths[0]]));
});

test('PROCESS release only accepts the exact V6 parent and no production files',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=firstCSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'first-process-draft',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_FIRST_PROCESS_DRAFT_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:emptyStartupSourceCommit}));
 const paths=['.github/workflows/private-rebuild-first-process-draft-review.yml','SOURCE-PROFILE.json','app/api/master/workflow/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-workflow.ts','public/process/app.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildProcessDelta(paths));
 assert.throws(()=>validateRebuildProcessDelta([...paths,'drizzle/new.sql']));
 assert.throws(()=>validateRebuildProcessDelta([...paths.slice(0,-1),paths[0]]));
});


test('V10 intake release is restricted to native V7 and the reviewed photo and draft route files',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=firstProcessSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'process-v10-intake',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_PROCESS_V10_INTAKE_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:firstCSourceCommit}));
 assert.throws(()=>validate(permit,{...context,hosting:{...context.hosting,project_id:'unrelated'}}));
 const paths=['.github/workflows/private-rebuild-first-process-draft-review.yml','SOURCE-PROFILE.json','app/api/master/rebuild-process-photo/route.ts','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-process.ts','lib/master-workflow.ts','public/process/rebuild-process-v10-intake.mjs','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildProcessIntakeDelta(paths));
 assert.throws(()=>validateRebuildProcessIntakeDelta([...paths,'drizzle/new.sql']));
 assert.throws(()=>validateRebuildProcessIntakeDelta([...paths.slice(0,-1),paths[0]]));
});


test('PROCESS photo resume does not weaken native V8 release boundaries',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=processIntakeSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'process-v10-resume',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_PROCESS_V10_RESUME_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:firstProcessSourceCommit}));
 const paths=['.github/workflows/private-rebuild-first-process-draft-review.yml','SOURCE-PROFILE.json','docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md','lib/master-rebuild-process.ts','lib/master-workflow.ts','public/process/rebuild-process-v10-intake.mjs','public/process/master-shared-client.js','scripts/rebuild-first-source-guard.mjs','tests/master-rebuild-process-intake-ui.test.mjs','tests/rebuild-first-source-guard.test.mjs','tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildProcessResumeDelta(paths));
 assert.throws(()=>validateRebuildProcessResumeDelta([...paths.slice(0,-1),'app/api/elsewhere/route.ts']));
});


test('PROCESS receipt fencing release permits only the exact native V9 parent and private target',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=processResumeSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'process-v10-seal',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_PROCESS_V10_SEAL_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:processIntakeSourceCommit}));
 const paths=['.github/workflows/private-rebuild-first-process-draft-review.yml', 'SOURCE-PROFILE.json', 'app/api/master/rebuild-process-receipt/route.ts', 'docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md', 'lib/master-workflow.ts', 'public/process/rebuild-process-v10-intake.mjs', 'public/process/master-shared-client.js', 'public/process/shared-draft-client.js', 'scripts/rebuild-first-source-guard.mjs', 'tests/master-rebuild-process-intake-ui.test.mjs', 'tests/rebuild-first-source-guard.test.mjs', 'tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildProcessSealDelta(paths));
 assert.throws(()=>validateRebuildProcessSealDelta([...paths,'drizzle/unknown.sql']));
});


test('Receipt transport fix accepts only exact native V10 and its reviewed file delta',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=processSealSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'process-v10-transport',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_PROCESS_V10_TRANSPORT_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:processResumeSourceCommit}));
 const paths=['SOURCE-PROFILE.json', 'app/api/master/rebuild-process-receipt/route.ts', 'docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md', 'scripts/rebuild-first-source-guard.mjs', 'tests/rebuild-first-source-guard.test.mjs', 'tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildProcessTransportDelta(paths));
 assert.throws(()=>validateRebuildProcessTransportDelta([...paths,'drizzle/unknown.sql']));
});


test('Compact first-use PROCESS write only releases from exact native V11 to the private audience',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=processTransportSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'process-v10-compact',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_PROCESS_V10_COMPACT_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:processSealSourceCommit}));
 const paths=['SOURCE-PROFILE.json', 'docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md', 'lib/master-rebuild-process.ts', 'lib/master-workflow.ts', 'lib/state-records.ts', 'public/process/rebuild-process-v10-intake.mjs', 'scripts/rebuild-first-source-guard.mjs', 'tests/rebuild-first-source-guard.test.mjs', 'tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildProcessCompactDelta(paths));
 assert.throws(()=>validateRebuildProcessCompactDelta([...paths,'drizzle/unknown.sql']));
});

test('Low-memory receipt recovery only releases from exact native V12 to the private audience',()=>{
 const now=Date.now(),head='8'.repeat(40),tree='9'.repeat(40),previous=processCompactSourceCommit;
 const profile={format:'PROCESS_OS_FRESH_SITE_SOURCE_V1',project_id:project,migrationProfile:'schema-only-fresh-target',requiresEmptyUnmigratedTarget:false,rebuildReleasePurpose:'process-v10-receipt-only',sourceProgramCommit:'c'.repeat(40),sourceTree:'d'.repeat(40),sourceProjectionSha256:'e'.repeat(64)};
 const permit={format:'PROCESS_OS_REBUILD_PROCESS_V10_RECEIPT_ONLY_SOURCE_APPROVAL_V1',projectId:project,approvalId:'3'.repeat(32),issuedAt:new Date(now-500).toISOString(),expiresAt:new Date(now+60000).toISOString(),credentialExpiresAt:new Date(now+90000).toISOString(),sourceCommit:head,sourceTree:tree,previousRemoteCommit:previous,reviewedGitHubCommit:profile.sourceProgramCommit,reviewedGitHubTree:profile.sourceTree,projectionSha256:profile.sourceProjectionSha256};
 const context={head,tree,previous,profile,hosting:{project_id:project,d1:'DB',r2:'STATE_ARCHIVE'},now};
 assert.equal(isReviewedRebuildParent(processCompactSourceCommit),true);
 assert.equal(isReviewedRebuildParent('a'.repeat(40)),false);
 assert.doesNotThrow(()=>validate(permit,context));
 assert.throws(()=>validate(permit,{...context,previous:processTransportSourceCommit}));
 const paths=['SOURCE-PROFILE.json', 'docs/sites/PRIVATE_REBUILD_SOURCE_GATE.md', 'app/api/master/workflow/route.ts', 'lib/master-workflow.ts', 'lib/state-records.ts', 'lib/versioned-shared-workflow.ts', 'scripts/rebuild-first-source-guard.mjs', 'tests/rebuild-first-source-guard.test.mjs', 'tests/sites-rebuild-master-first-use.test.cjs'];
 assert.doesNotThrow(()=>validateRebuildProcessReceiptOnlyDelta(paths));
 assert.throws(()=>validateRebuildProcessReceiptOnlyDelta([...paths,'drizzle/unknown.sql']));
});
