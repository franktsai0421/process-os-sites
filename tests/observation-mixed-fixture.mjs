// Used only by the isolated standing-owner browser fixture. Method arguments
// are its disposable D1/R2 bindings; no remote credentials or service clients.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const hash=body=>createHash('sha256').update(body).digest('hex');
const MiB=1024**2;

function catalogGif(size){
  // A valid one-pixel GIF with a comment extension sitting before the trailer.
  const pixel=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');
  const parts=[pixel.subarray(0,-1),Buffer.from([0x21,0xfe])];
  for(let n=size;n>0;n-=255){
    const length=Math.min(n,255);parts.push(Buffer.from([length]),Buffer.alloc(length,65));
  }
  return Buffer.concat([...parts,Buffer.from([0,0x3b])]);
}

export async function addMixedFixture(source,jpeg,scale){
  const assets=[],gif=catalogGif(6*MiB+1);
  const store=async(value,prefix='state-records/v1')=>{
    const raw=JSON.stringify(value),digest=hash(raw),key=prefix+'/'+digest+'.json';
    await source.bucket.put(key,raw,{httpMetadata:{contentType:'application/json'}});return {key,sha256:digest};
  };
  const asset=async(raw,mime,i)=>{
    const digest=hash(raw),key='company-assets/objects/'+digest;
    await source.bucket.put(key,raw,{httpMetadata:{contentType:mime},customMetadata:{sha256:digest}});
    return {path:'/process/iqc-media/synthetic-'+i+(mime==='image/gif'?'.gif':'.jpeg'),sha256:digest,key,bytes:raw.length,
      permissions:['equipment.view'],contentType:mime};
  };
  assets.push(await asset(gif,'image/gif',0));
  const count=scale?512:4;
  for(let i=0;i<count;i+=16){
    assets.push(...await Promise.all(Array.from({length:Math.min(16,count-i)},(_,j)=>
      asset(Buffer.concat([jpeg,Buffer.from('catalog-'+(i+j))]),'image/jpeg',1+i+j))));
  }
  if(scale){
    for(let i=0;i<768;i+=16)await Promise.all(Array.from({length:16},(_,j)=>store({unreferencedStorageRecord:i+j})));
  }
  const index={format:'PROCESS_OS_COMPANY_ASSETS_V1',assets};
  await source.bucket.put('company-assets/index.json',JSON.stringify(index),{httpMetadata:{contentType:'application/json'}});
  const canvasKey='process-authoring/photos/LINE_1/'+hash(jpeg);
  await source.bucket.put(canvasKey,jpeg,{httpMetadata:{contentType:'image/jpeg'}});
  const leaf={notes:'synthetic',media:'/api/process-authoring/photo?line=LINE_1&id='+hash(jpeg),catalog:assets[0].key};
  const child=await store(leaf);
  const editor={category:'AB',line:'LINE_1',stages:{fixture:[{snapshot:{__immutableBody:child}}]}};
  const values={bomMasterControl:{working:{__immutableBody:child}},processAuthoringControl:{working:{__immutableBody:child}},
    'processEditor:AB:LINE_1':editor,routineFqcEnabled:1};
  const inline=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,JSON.stringify(v)]));
  const current=JSON.parse((await source.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first()).payload);
  const refs={};
  for(const [k,v] of Object.entries(values))refs[k]=await store(v);
  for(const group of ['values','legacySources'])Object.assign(current.__processRecords[group],refs);
  await source.db.prepare('UPDATE shared_state SET "values"=? WHERE id=1').bind(JSON.stringify(current)).run();
  const chunked=await(await source.send('/synthetic/chunked',{method:'POST',body:inline})).text();
  const histories={inline:JSON.stringify(inline),wrapper:JSON.stringify({__processR2:await store(inline,'snapshots')}),chunked};
  for(const [id,raw] of Object.entries(histories))await source.db.prepare('INSERT INTO state_backups VALUES(?,?,?,?,?,?)')
    .bind('scope-'+id,4,raw,'synthetic','employee','2025-12-31').run();
  return async(target,receipt)=>{
    assert.equal(receipt.assetIndexEntries,assets.length);if(scale)assert(receipt.sourceObjects>=1277&&receipt.fileBytes>=141000000);
    const restored=JSON.parse((await target.db.prepare('SELECT "values" AS payload FROM shared_state WHERE id=1').first()).payload);
    for(const group of ['values','legacySources'])for(const [name,ref] of Object.entries(refs)){
      assert.deepEqual(restored.__processRecords[group][name],ref);
      assert.deepEqual(await(await target.bucket.get(ref.key)).json(),values[name]);
    }
    for(const [id,raw] of Object.entries(histories)){
      const data=JSON.parse((await target.db.prepare('SELECT "values" AS payload FROM state_backups WHERE id=?').bind('scope-'+id).first()).payload);
      assert.deepEqual(data,id==='chunked'?inline:JSON.parse(raw));
      if(id==='wrapper')assert.deepEqual(await(await target.bucket.get(data.__processR2.key)).json(),inline);
    }
    assert.deepEqual(await(await target.bucket.get(child.key)).json(),leaf);
    assert.equal(hash(Buffer.from(await(await target.bucket.get(canvasKey)).arrayBuffer())),hash(jpeg));
    assert.deepEqual(await(await target.bucket.get('company-assets/index.json')).json(),index);
    for(const a of assets){
      const object=await target.bucket.get(a.key);
      assert.equal(object.size,a.bytes);assert.equal(object.httpMetadata.contentType,a.contentType);assert.equal(object.customMetadata.sha256,a.sha256);
      assert.equal(hash(Buffer.from(await object.arrayBuffer())),a.sha256);
    }
  };
}
