import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/process/iqc-master.js', import.meta.url),'utf8');
const start = source.indexOf('    let equipmentRead = null;');
const end = source.indexOf('    function openEquipmentPicker()',start);
assert(start>=0 && end>start);
const actual = source.slice(start,end);
function editor(fetch) {
  const box={fetch};
  vm.runInNewContext(actual+'this.read=readEffectiveEquipment;',box);
  return box.read;
}
test('IQC selected card and picker share only their overlapping read', async () => {
  const pending=[];
  const read=editor((url,options)=>{
    assert.equal(url,'/api/routine-equipment?catalog=iqc-effective');
    assert.equal(options.cache,'no-store');
    return new Promise(resolve=>pending.push(resolve));
  });
  const selectedCard=read(),picker=read();
  assert.equal(selectedCard,picker);
  assert.equal(pending.length,1);
  const first={revision:4,control:{versions:[]}};
  pending[0]({ok:true,json:async()=>first});
  assert.equal(await picker,first);
  const later=read();
  assert.equal(pending.length,2);
  const second={revision:5,control:{versions:[]}};
  pending[1]({ok:true,json:async()=>second});
  assert.equal(await later,second);
});
test('IQC denied or malformed read cannot be treated as an empty catalog and can retry',async()=>{
  let n=0;
  const read=editor(async()=>{
    if(++n===1)return {ok:false,status:403,json:async()=>({error:'FORBIDDEN'})};
    if(n===2)return {ok:true,json:async()=>{throw Error('INVALID_JSON');}};
    return {ok:true,json:async()=>({revision:9})};
  });
  await assert.rejects(read(),/FORBIDDEN/);
  await assert.rejects(read(),/INVALID_JSON/);
  assert.equal((await read()).revision,9);
});
