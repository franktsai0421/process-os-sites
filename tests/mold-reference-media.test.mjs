import test from 'node:test';
import assert from 'node:assert/strict';
import {activeMolds,moldCatalog,moldTransition,readLedger} from '../lib/mold-inspection.mjs';
import {moldReadProjection,moldHeader} from '../lib/mold-inspection-projection.mjs';

const before='a'.repeat(64),after='b'.repeat(64),evidence='c'.repeat(64);
const today='2026-12-01', id='tool:legacy-1';
const master=(photo)=>activeMolds({schemaVersion:1,activeVersionId:'master',versions:[{
 id:'master',status:'approved',snapshot:{tools:[{id:'tool',code:'SYN',enabled:true,quantity:1,
 inspectionFrequency:'annual',photos:[{id:'https://example.invalid/private'},{id:photo}],
 pieces:[{pieceCode:'SYN-01',inboundDate:'2026-01-01',lastCalibrationDate:'2026-04-01',validUntil:'2027-04-01'}]}]}}]});
const ctx={actor:{id:'reviewer',name:'Reviewer',role:'admin'},now:today+'T00:00:00Z',today,uid:()=>crypto.randomUUID()};
test('approved tooling photo projection uses only valid group hash, or omits absent media',()=>{
 assert.equal(moldCatalog(readLedger(),master(before),today).items[0].referencePhotoId,before);
 assert.equal(moldCatalog(readLedger(),master(null),today).items[0].referencePhotoId,undefined);
});
for(const kind of ['initial','retest'])for(const original of [before,null]){
 test(kind+' pins approved reference separately from evidence, including missing image '+original,()=>{
  const ledger={...readLedger(),plans:[{id:'plan',flow:2,method:'internal',pieces:[{id,stage:kind,cycle:'yearly'}]}],
   docs:[{id:'report',plan:'plan',flow:2,kind,ids:[id],status:'pending',submitter:{id:'submitter'},
     rows:[{id,date:today,outcome:'pass',photos:[evidence]}]}]};
  const next=moldTransition(ledger,master(original),{action:'approve',doc:'report'},ctx);
  assert.equal(ledger.docs[0].rows[0].referencePhotoId,undefined);
  assert.equal(next.docs[0].rows[0].referencePhotoId,original);
  assert.deepEqual(next.docs[0].rows[0].photos,[evidence]);
  const read=moldReadProjection(next,master(after),today,{view:'list',piece:id});
  assert.equal(read.piece.referencePhotoId,after);
  assert.equal(read.docs[0].rows[0].referencePhotoId,original);
  assert.equal(moldHeader(next.docs[0]).photoCount,1);
  assert.equal(Object.hasOwn(moldHeader(next.docs[0]),'rows'),false);
 });
}
