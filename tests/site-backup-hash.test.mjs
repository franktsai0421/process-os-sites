import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {ArchiveHash} from '../public/process/site-backup-sha256.mjs';
test('resumable file digest matches independent SHA-256 at padding boundaries and across restarts',()=>{
  for(const bytes of [Buffer.alloc(0),Buffer.from('abc'),Buffer.alloc(1_000_000,97),...[1,54,55,56,57,63,64,65,119,120,127,128,4097,200_023].map(n=>randomBytes(n))]){
    let hash=new ArchiveHash(),ref=createHash('sha256'),i=0;
    while(i<bytes.length){
      const chunk=bytes.subarray(i,i+(i===0?1:8191));i+=chunk.length;hash.append(chunk);ref.update(chunk);
      hash=new ArchiveHash(JSON.parse(JSON.stringify(hash.checkpoint())));
      assert.equal(hash.digest(),ref.copy().digest('hex'));
    }
    assert.equal(hash.digest(),ref.digest('hex'));
  }
  assert.throws(()=>new ArchiveHash({state:[],count:0,tail:[]}),/CUT_HASH_STATE/);
});
