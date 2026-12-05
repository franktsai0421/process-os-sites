// Matched workloads. Rotate order across trials; never use a Site URL.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const profiles=['legacy','admitted','admitted-census'],groups={};
for(let trial=0;trial<3;trial++){
  for(const profile of [...profiles.slice(trial),...profiles.slice(0,trial)]){
    const out=execFileSync(process.execPath,['scripts/test-integrated-workflow-cycles.cjs'],{
      encoding:'utf8',env:{...process.env,V3_MODULES:'fqc,routine-equipment',BACKUP_COST_PROFILE:profile},maxBuffer:4*1024**2
    });
    const rows=out.trim().split('\n').filter(s=>s.startsWith('{')).map(s=>JSON.parse(s));
    assert.equal(rows.at(-1).result,'PASS_ALL_ISOLATED_HANDLER_CYCLES');
    for(const {backupCosts} of rows.filter(r=>r.backupCosts)){
      for(const [action,samples] of Object.entries(backupCosts.samples)){
        if(!samples.length)continue;
        (groups[[profile,action].join('/') ]??=[]).push(...samples);
      }
    }
  }
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(groups).map(([key,ms])=>{
  ms.sort((a,b)=>a-b);const n=ms.length,mid=Math.floor(n/2);
  return [key,{n,medianMs:+((n%2?ms[mid]:(ms[mid-1]+ms[mid])/2)).toFixed(1),p95Ms:+ms[Math.ceil(n*.95)-1].toFixed(1)}];
}))));
