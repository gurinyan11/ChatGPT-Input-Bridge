"use strict";
if(window.top===window&&/^http:\/\/127\.0\.0\.1:18765\/launch\.html#bridge-job-[a-f0-9]{64}$/.test(location.href)){
  const host=document.createElement("main");
  host.id="bridge-select";
  const shadow=host.attachShadow({mode:"closed"});
  const style=document.createElement("style");style.textContent=`
    :host{display:block;color-scheme:dark light;font:16px system-ui,sans-serif}
    main{box-sizing:border-box;max-width:520px;margin:20px auto;padding:16px;color:CanvasText;background:Canvas}
    h1{font-size:22px;margin:0 0 16px}p,li{overflow-wrap:anywhere}ul{padding-left:24px}
    button{display:block;width:100%;text-align:left;font:inherit;padding:14px;margin:9px 0;box-sizing:border-box;min-height:48px;border:1px solid GrayText;border-radius:8px;color:CanvasText;background:Canvas}
    button small{display:block;opacity:.7;margin-top:3px}button:disabled{opacity:.5}
    #cancel{margin-top:20px;text-align:center}#status{white-space:pre-wrap}
  `;
  const box=document.createElement("main");const head=document.createElement("h1");head.textContent="スレッドを選択";
  const status=document.createElement("p");status.id="status";status.textContent="共有データを確認中…";status.setAttribute("role","status");
  box.append(head,status);shadow.append(style,box);document.body.replaceChildren(host);
  let locked=false;
  function disable(value){locked=value;for(const b of box.querySelectorAll("button"))b.disabled=value;}
  async function perform(type,target){
    if(locked)return;
    disable(true);status.textContent=type==="bridge-job-cancel"?"キャンセル中…":"選択したスレッドを開いています…";
    try {
      const r=await browser.runtime.sendMessage({type,target});
      status.textContent=r?.message||"Bridge: 応答なし";
      if(!r?.ok)status.textContent+="。再共有前に最終処理と入力欄を確認してください。";
    } catch(e){status.textContent=String(e.message||e);}
  }
  (async()=>{
    try{
      const r=await browser.runtime.sendMessage({type:"bridge-job-preview"});
      if(!r?.ok){head.textContent="Bridge";status.textContent=r?.message||"応答なし";return;}
      if(r.mode==="fixed"){head.textContent="Bridge";await perform("bridge-job");return;}
      const info=document.createElement("ul");
      for(const name of r.names){const li=document.createElement("li");li.textContent=name;info.appendChild(li);}
      if(r.hasText){const li=document.createElement("li");li.textContent="共有テキスト";info.appendChild(li);}
      status.textContent=r.threads.length?"投入先を選択してください。送信は手動です。":"登録済みスレッドがありません。キャンセルして目的の会話を開き、拡張のメニューで登録してください。";
      if(r.splitBytes)status.textContent+=` 合計 ${(r.splitBytes/1048576).toFixed(1)} MiB。添付が表示されるまで対象タブのままお待ちください。`;
      box.appendChild(info);
      for(const t of r.threads){
        const btn=document.createElement("button");btn.textContent=t.name;const suffix=document.createElement("small");suffix.textContent=t.url.slice(-8);btn.appendChild(suffix);
        btn.addEventListener("click",()=>perform("bridge-job",t.url));box.appendChild(btn);
      }
      const cancel=document.createElement("button");cancel.id="cancel";cancel.textContent="キャンセル";cancel.addEventListener("click",()=>perform("bridge-job-cancel"));box.appendChild(cancel);
    }catch(e){status.textContent=String(e.message||e);}
  })();
}
