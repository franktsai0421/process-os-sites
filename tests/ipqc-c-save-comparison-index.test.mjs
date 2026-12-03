import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/process/ipqc-c.js',import.meta.url),'utf8');
const start=source.indexOf('  function compareLocalSave(');
const end=source.indexOf('  function chooseSaveConflicts(',start);
assert(start>=0&&end>start);
const compare=vm.runInNewContext(source.slice(start,end)+';compareLocalSave');

const error={id:'parent',code:'C-1',name:'Example',deleted:false};
const item=(id,note)=>({id,errorId:error.id,code:id,note,mediaItems:[],deleted:false});
const library=items=>({errors:[{...error}],items});

test('child intent uses the first matching base item when a peer deletes the parent',()=>{
  const first=item('old-id','first'),last=item('old-id','last');
  const base=library([first,last]);
  const peer=structuredClone(base);
  peer.errors[0].deleted=true;
  for(const row of peer.items)row.deleted=true;

  const unchanged=compare(base,library([first]),peer);
  assert.deepEqual(Array.from(unchanged.clashes,row=>row.key),['items:old-id:revive']);
  const changed=compare(base,library([last]),peer);
  assert.deepEqual(Array.from(changed.clashes,row=>row.key),['errors:parent:revive']);
  assert.deepEqual(Array.from(changed.changes),[]);
});

test('changes keep local row order and guard the first matching peer row',()=>{
  const base=library([item('a','saved'),item('b','saved')]);
  const mine=library([item('b','my B'),item('a','my A')]);
  const peer=library([item('a','first peer'),item('a','later peer'),item('b','saved')]);
  const before=JSON.stringify([base,mine,peer]);
  const pending=compare(base,mine,peer);
  assert.deepEqual(Array.from(pending.clashes,c=>[c.key,c.theirs]),[['items:a:note','first peer']]);
  const chosen=compare(base,mine,peer,{'items:a:note':'mine'});
  assert.deepEqual(Array.from(chosen.changes,({patches,guards})=>[
    patches[0].path[1].id,patches[0].value,guards[0].value,
  ]),[['b','my B','saved'],['a','my A','first peer']]);
  assert.equal(JSON.stringify([base,mine,peer]),before);
});
