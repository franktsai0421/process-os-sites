// This probe has no source URL or path input and accepts only fixed synthetic bytes.
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,lstatSync,constants,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=process.env.SMOKE_ROOT,output=join(root,'output');
assert.equal(process.platform,'win32');
const options=['appgprj_synthetic_windows','https://windows.synthetic.invalid','7'.repeat(40),'private-offline-synthetic'];
const names=readdirSync(join(root,'capture')).filter(s=>s.endsWith('.capture'));
assert(names.length<=1);
const path=names.length?join(root,'capture',names[0]):join(root,'fixture.capture');
if(!names.length)writeFileSync(path,execFileSync(process.execPath,['tests/windows-observation/smoke.mjs','fixture']),{flag:'wx'});
assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),'8c55d5940fbd1aad06af56c9f8753407337c34a939fe71373498de55b36a8f62');
const result=spawnSync(process.execPath,[resolve(root,'receiver.mjs'),path,output,...options],{encoding:'utf8',timeout:15000});
if(result.error)throw result.error;
console.log(JSON.stringify({platform:process.platform,node:process.version,source:names.length?'browser-selected directory':'fixed synthetic reference',outputMode:(lstatSync(output).mode&0o777).toString(8),O_NOFOLLOW:constants.O_NOFOLLOW??null,exit:result.status,guard:result.stderr.includes('OBS_PRIVATE_DIRECTORY'),outputEntries:readdirSync(output).length}));
assert.notEqual(result.status,0);assert.match(result.stderr,/OBS_PRIVATE_DIRECTORY/);assert.deepEqual(readdirSync(output),[]);
