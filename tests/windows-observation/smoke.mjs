// Run from the pinned project checkout. This loopback fixture accepts no source URL, path or business data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const hash = value => createHash('sha256').update(value).digest('hex');
const pageModule = path.resolve('lib/site-backup-observation-page.mjs');
assert.equal(hash((await readFile(pageModule,'utf8')).replace(/\r\n/g,'\n')), '251e081a507058623d190bcc913180aae401a2a67f341e3efd33cca4464ca08a');
const { observationPage } = await import(pathToFileURL(pageModule).href);
const id = '20261205000000000000000000000001';
const program = '7'.repeat(40);
const site = {project:'appgprj_synthetic_windows', origin:'https://windows.synthetic.invalid'};
const scope = 'v150-portable-business-v2', destination = 'private-offline-synthetic';
const ts = '2026-12-05T00:00:00.000Z';
const state = {platformUsers:JSON.stringify([{id:'frank',role:'admin',enabled:true}]), publishedProcess:JSON.stringify({message:'synthetic / 合成 / thử'})};
const row = (table, row) => ({kind:'row',table,row,documents:[]});
const pages = [row('shared_state',{id:1,revision:1,values:JSON.stringify(state),updated_at:ts})];
for (let i=1;i<=9;i++) pages.push(row('state_backups',{
  id:'synthetic-'+i,revision:i,values:JSON.stringify({publishedProcess:JSON.stringify({sample:i})}),reason:'smoke',actor:'frank',created_at:ts
}));
const body = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3p8AAAAASUVORK5CYII=','base64');
const digest = hash(body);
pages.push({kind:'media',item:{key:'routine-equipment/photos/'+digest,type:'image/png',size:body.length,sha256:digest,customMetadata:{}},body:body.toString('base64')});
const coverage = pages.reduce((s,p)=>hash(JSON.stringify([s,hash(JSON.stringify(p))])),hash(''));
const receipt = {protocol:'v150-observation/2',id,site,program,scope,destination,sourceObjects:1,assetIndexEntries:0,started:ts,finished:ts,pages:pages.length,coverage,cutCertified:false,archiveValidated:false,observation:'synthetic-only',unverified:['common-cut','in-flight-legacy-writers','destination-disk-landing']};
const replies = [...pages.map((page,i)=>({id,page,next:String(i+1),receipt:null})),{id,page:null,next:null,receipt}];
const capture = replies.map(({id,page,receipt})=>JSON.stringify({id,page,receipt})+'\n').join('');
const mode=process.argv[2]||'serve';
if(mode==='fixture') process.stdout.write(capture);
else if(mode==='info') console.log(JSON.stringify({captureBytes:Buffer.byteLength(capture),captureSHA256:hash(capture),...site,program,destination}));
else if(mode==='serve'||mode==='interrupt'){
  const endpoint='/synthetic-picker', origin='http://127.0.0.1:39427';
  let failed=0, posts=0;
  const server=createServer((req,res)=>{
    const end=(code,body='',type='text/plain')=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'nonce-synthetic'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"});res.end(body);};
    if(req.headers.host!=='127.0.0.1:39427'||req.url!==endpoint)return end(404);
    if(req.method==='GET') {console.log('GET; POST count',posts);return end(200,observationPage(destination,'synthetic'),'text/html');}
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-observation-scope']!==scope||req.headers['x-observation-destination']!==destination)return end(403);
    const index=req.headers['x-observation-continuation']||'0';
    if(!/^\d+$/.test(index)||!replies[Number(index)])return end(400);
    posts++;
    if(mode==='interrupt'&&index==='8'&&failed++<3){
      console.log('Synthetic response truncated',failed);
      return end(200,'{"id":','application/json');
    }
    return end(200,JSON.stringify(replies[Number(index)]),'application/json');
  });
  server.listen(39427,'127.0.0.1',()=>console.log('Synthetic pages only. Open '+origin+endpoint+' in the local browser. Ctrl+C stops the server.'));
}else throw Error('Use info, fixture, serve or interrupt');
