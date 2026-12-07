// Best-effort load control on THIS warm isolate. Repeatability and integrity
// do not depend on this state. Replacements/other isolates have fresh budgets.
export function directAdmission({burst=32,interval=125,parallel=2,clock=Date.now}={}){
  let tokens=burst,updated=clock(),active=0;
  return {enter(){
    const now=clock(),refill=Math.floor(Math.max(0,now-updated)/interval);
    if(refill){tokens=Math.min(burst,tokens+refill);updated+=refill*interval;}
    if(active>=parallel||!tokens)return null;
    tokens--;active++;let held=true;
    return ()=>{if(held){held=false;active--;}};
  }};
}
