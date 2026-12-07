// Registration carries only a session-bound public challenge and Dot's public
// reply. The receiving key never enters the browser or the source site.
import {Buffer} from 'node:buffer';
import {approvedRecipient} from './site-backup-observation-seal.mjs';
import {check} from './site-backup-format.mjs';

export const grantCookie='__Secure-process_observation_job';
export function oneCookie(request,name){
  const prefix=name+'=',values=(request.headers.get('Cookie')||'').split(';')
    .map(v=>v.trim()).filter(v=>v.startsWith(prefix));
  check(values.length<=1,'OBS_APPROVAL');
  return values[0]?.slice(prefix.length)||'';
}

export async function verifyJobProof(challenge,spki,signature){
  const recipient=approvedRecipient(spki);
  check(typeof signature==='string'&&/^[\w-]{512,683}$/.test(signature),'OBS_APPROVAL');
  const key=await crypto.subtle.importKey('spki',recipient.der,{name:'RSA-PSS',hash:'SHA-256'},false,['verify']);
  const data=Buffer.from(JSON.stringify(['process-dot-export-v1',challenge,spki]));
  check(await crypto.subtle.verify({name:'RSA-PSS',saltLength:32},key,Buffer.from(signature,'base64url'),data),'OBS_APPROVAL');
}

export function setupPage(nonce,challenge,destination,stagePanel=''){
  return `<!DOCTYPE html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dot 備份 / Sao lưu Dot</title><h1>Dot 備份 / Sao lưu Dot</h1><p>由 Dot 自動準備本次接收。 / Dot chuẩn bị nhận bản sao lưu này.</p>
${stagePanel}<details id="dot-setup"><summary>Dot 接收操作 / Điều khiển nhận của Dot</summary><code id="challenge">${challenge}</code><p><label>Dot 公開回覆 / Phản hồi công khai của Dot <input id="reply" maxlength="2400" autocomplete="off" spellcheck="false"></label></p>
<button id="bind">開始 / Bắt đầu</button></details><p role="status"></p><script nonce="${nonce}">(${enroll.toString()})(${JSON.stringify(destination)})</script></html>`;
}
async function enroll(destination){
  const button=document.querySelector('#bind'),input=document.querySelector('#reply');
  button.onclick=async()=>{
    button.disabled=true;
    try{
      const [spki,proof,...extra]=input.value.trim().split('.');
      if(extra.length||!/^[-\w]{500,850}$/.test(spki)||!/^[-\w]{512,683}$/.test(proof))throw Error();
      const res=await fetch(location.pathname,{method:'POST',credentials:'same-origin',mode:'same-origin',referrerPolicy:'same-origin',redirect:'error',cache:'no-store',headers:{
        'X-Observation-Scope':'v150-portable-business-v2','X-Observation-Destination':destination,
        'X-Job-Challenge':document.querySelector('#challenge').textContent,'X-Job-Recipient':spki,'X-Job-Proof':proof}});
      if(!res.ok||(await res.json()).bound!==true)throw Error();
      input.value='';location.reload();
    }catch{document.querySelector('[role=status]').textContent='接收驗證失敗 / Xác minh không thành công';button.disabled=false;}
  };
}
