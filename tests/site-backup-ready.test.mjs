import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {receiveReady} from '../public/process/site-backup-ready.mjs';
import {archivePrefix,bytes,end,sha} from '../lib/site-backup-format.mjs';

const cutAt='2026-12-05T01:01:00.000Z',cutId=randomUUID(),job=randomUUID();
const header=bytes(JSON.stringify({createdAt:cutAt})),prefix=archivePrefix(header.length);
const file=Buffer.concat([prefix,header,bytes(end(2))]);
const frames=[file.subarray(0,19),file.subarray(19)];
const info={protocol:'process-backup-ready/1',job,cutId,cutAt,bytes:file.length,manifestSha:sha(header),fileSha:sha(file),parts:frames.map(raw=>({bytes:raw.length,sha:sha(raw)}))};
const receive=(options={})=>receiveReady({...info,...options.info},async(j,i)=>{
  assert.equal(j,job);
  const b=options.frames?.[i]??frames[i],h={'X-Backup-Cut':cutId,'X-Backup-Manifest':info.manifestSha,'Content-Length':String(b.length),...options.headers};
  return new Response(b,{headers:h});
},()=>{});
test('bounded desktop ready protocol binds every response, header, cut time and exact footer',async()=>{
  assert.equal(sha(new Uint8Array(await (await receive()).arrayBuffer())),info.fileSha);
  for(const o of [
    {headers:{'X-Backup-Cut':randomUUID()}},{headers:{'X-Backup-Manifest':'0'.repeat(64)}},
    {frames:[Buffer.alloc(frames[0].length)]},{frames:[frames[0].subarray(1)]},
    {info:{parts:[{sha:info.fileSha,bytes:5*1024**2}]}},{info:{cutAt:'2026-12-05T01:01:00.001Z'}},{info:{fileSha:'0'.repeat(64)}}
  ])await assert.rejects(receive(o),/BACKUP_/);
  const wrong=Buffer.from(frames[1]);wrong[wrong.length-2]=0;
  await assert.rejects(receive({frames:[frames[0],wrong],info:{parts:[info.parts[0],{bytes:wrong.length,sha:sha(wrong)}]}}),/BACKUP_TRUNCATED/);
});
