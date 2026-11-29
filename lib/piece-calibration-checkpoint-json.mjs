// Checkpoint hashes use JSON.stringify's property order and UTF-8 wire format.
// Flush small chunks so the preflight never allocates an unchecked manifest.
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';

function emitJson(root,consume){
 let pending='';
 const flush=()=>{if(pending){consume(pending);pending='';}};
 const add=text=>{pending+=text;if(pending.length>=8192)flush();};
 function string(value){
  add('"');
  for(let start=0;start<value.length;){
   let end=Math.min(start+8192,value.length);
   const last=value.charCodeAt(end-1);
   if(end<value.length&&last>=0xd800&&last<=0xdbff)end--;
   add(JSON.stringify(value.slice(start,end)).slice(1,-1));
   start=end;
  }
  add('"');
 }
 function visit(value){
  if(typeof value==='string')return string(value);
  if(value===null||typeof value!=='object')return add(JSON.stringify(value)??'null');
  if(Array.isArray(value)){
   add('[');
   for(let i=0;i<value.length;i++){if(i)add(',');visit(value[i]);}
   add(']');return;
  }
  add('{');let first=true;
  for(const key of Object.keys(value)){
   if(value[key]===undefined)continue;
   if(!first)add(',');
   first=false;string(key);add(':');visit(value[key]);
  }
  add('}');
 }
 visit(root);flush();
}

export function checkpointJsonHash(value){
 const hash=createHash('sha256');
 emitJson(value,part=>hash.update(part,'utf8'));
 return hash.digest('hex');
}

export function boundedCheckpointJson(value,limit){
 let size=0;
 emitJson(value,part=>{
  size+=Buffer.byteLength(part,'utf8');
  if(size>limit)throw Error('RESET_CHECKPOINT_UNVERIFIED');
 });
 const output=Buffer.allocUnsafe(size);let offset=0;
 emitJson(value,part=>{offset+=output.write(part,offset,undefined,'utf8');});
 if(offset!==size)throw Error('RESET_CHECKPOINT_UNVERIFIED');
 return output;
}
