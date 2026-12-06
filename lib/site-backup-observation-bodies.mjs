// Replay the same content-addressed parent each time. Only native immutable
// body edges are intercepted; a selected body goes through the full renderer.
// A contextual duplicate in the same pass reuses its validated projection.
import {check,sha} from './site-backup-format.mjs';

export function bodyWindow(progress){
  const edges=new Map(),emitted=new Set(),changed={};
  let inside=false;
  return {
    async visit(ref,module,depth,render){
      if(inside)return render();
      const identity=JSON.stringify([ref.key,module,depth]);
      if(edges.has(identity))return edges.get(identity);
      const i=edges.size;
      check(i<4096,'OBS_GRAPH_BODY_COUNT');
      let result=ref;
      if(i>=progress.offset&&i<progress.offset+progress.batch){
        inside=true;
        try{result=await render();}finally{inside=false;}
        if(result.sha256!==ref.sha256)changed[i]=result.sha256;
      }else if(Object.hasOwn(progress.rewrites,i)){
        const digest=progress.rewrites[i];
        result={key:ref.key.replace(ref.sha256,digest),sha256:digest};
      }
      edges.set(identity,result);return result;
    },
    // A child previously inspected only in the projected parent still has to
    // emit its own descendants before this batch can release it.
    cacheLane:()=>inside?'\0body':'\0parent',
    saved(key){if(inside)emitted.add(key);},
    advance(documents){
      const digest=sha(JSON.stringify([...edges.keys()]));
      check(!progress.digest||progress.digest===digest,'OBS_SOURCE_CHANGED');
      if(progress.offset===edges.size)return null;
      progress.digest=digest;
      Object.assign(progress.rewrites,changed);
      progress.offset=Math.min(edges.size,progress.offset+progress.batch);
      return {complete:false,page:emitted.size?{kind:'resource',documents:[...documents].filter(([key])=>emitted.has(key))}:null};
    }
  };
}
