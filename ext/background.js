"use strict";
const BASE = "http://127.0.0.1:18765/";
const CHUNK=1024*1024, SMALL=8*CHUNK, MAX_BYTES=64*CHUNK, MAX_TEXT=32768, MAX_FILES=5, MAX_LINES=200;
let busy=false, transfer=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function relayToken(url){return typeof url==="string" ? /^http:\/\/127\.0\.0\.1:18765\/launch\.html#bridge-job-([a-f0-9]{64})$/.exec(url)?.[1]:null;}
async function sha(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");}
function b64(bytes){let s=""; for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);}
async function request(path,token,method="GET"){
  const r=await fetch(BASE+path,{method,headers:{Authorization:"Bearer "+token},cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!r.ok) throw Error("ローカル通信: HTTP "+r.status);
  return r;
}
async function readLimited(r,limit){
  const len=r.headers.get("Content-Length");
  if(len===null||!/^\d+$/.test(len)||Number(len)>limit)throw Error("レスポンスサイズが不正です");
  const b=new Uint8Array(await r.arrayBuffer());
  if(b.length!==Number(len)||b.length>limit)throw Error("レスポンスサイズ不一致");
  return b;
}
async function loadManifest(token){
  const j=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readLimited(await request("job",token),MAX_TEXT*6+8192)));
  const target=canonical(j.target);
  if(!((j.version===1&&target&&target===j.target)||((j.version===2||j.version===3)&&j.target===null))||typeof j.text!=="string"||new TextEncoder().encode(j.text).length>MAX_TEXT||j.text.split("\n").length>MAX_LINES||j.text.includes("\r")||!Array.isArray(j.files)||j.files.length>MAX_FILES||(!j.text.trim()&&!j.files.length))throw Error("ジョブ形式が不正です");
  const split=j.version===3;
  if(split&&(j.chunkSize!==CHUNK||j.text!==""||!j.files.length))throw Error("分割形式が不正です");
  let total=0;
  const seen=new Set();
  for(let i=0;i<j.files.length;i++){
    const f=j.files[i];
    if(!f||typeof f.name!=="string"||!f.name||f.name.length>255||/[\/\\\x00-\x1f\x7f]/.test(f.name)||seen.has(f.name)||typeof f.type!=="string"||!/^[a-z0-9.+_-]+\/[a-z0-9.+_-]+$/i.test(f.type)||!Number.isSafeInteger(f.size)||f.size<1||! /^[a-f0-9]{64}$/.test(f.sha256))throw Error("ファイル情報が不正です");
    seen.add(f.name);total+=f.size;
    if(total>(split?MAX_BYTES:SMALL))throw Error("合計サイズ上限を超えました");
    if(split&&(!Array.isArray(f.chunks)||f.chunks.length!==Math.ceil(f.size/CHUNK)||
      !f.chunks.every(h=>typeof h==="string"&&/^[a-f0-9]{64}$/.test(h))))throw Error("分割情報が不正です");
  }
  return j;
}
async function loadJob(token,selection){
  const j=await loadManifest(token);
  let target=j.target;
  if(j.version===2||j.version===3){
    if(!canonical(selection)||!(await registry()).some(t=>t.url===selection))throw Error('登録済みスレッドを選択してください');
    target=selection;
  }
  if(j.version===3){
    const files=j.files.map(({name,type,size,chunks})=>({name,type,size,chunks}));
    return {target,text:"",files,split:true};
  }
  const files=[];
  for(let i=0;i<j.files.length;i++){
    const f=j.files[i];const bytes=await readLimited(await request("file/"+i,token),f.size);
    if(bytes.length!==f.size||await sha(bytes)!==f.sha256)throw Error("ファイル照合失敗: "+f.name);
    files.push({name:f.name,type:f.type,base64:b64(bytes)});
  }
  return {target,text:j.text,files};
}
// Only the top frame of the selected active tab can request the *next* block.
// The loopback bearer token stays in the background script.
async function nextBlock(message,sender){
  const t=transfer;
  if(!t||message.key!==t.key||sender.frameId!==0||sender.tab?.id!==t.tabId||
     canonical(sender.url)!==t.target||message.index!==t.index||message.part!==t.part||
     t.pending||t.index>=t.files.length)return {error:"転送要求が無効です"};
  t.pending=true;
  try{
    const tab=await browser.tabs.get(t.tabId);
    if(!tab.active||tab.incognito||canonical(tab.url)!==t.target)throw Error("対象タブが変更されました");
    const file=t.files[t.index], size=Math.min(CHUNK,file.size-t.part*CHUNK);
    const bytes=await readLimited(await request("file/"+t.index+"/chunk/"+t.part,t.token),size);
    if(t!==transfer||bytes.length!==size)throw Error("分割サイズ不一致");
    t.sent+=size;
    if(++t.part===file.chunks.length){t.part=0;t.index++;}
    if(t.sent===t.total||t.sent-t.last>=8*CHUNK){
      t.last=t.sent;
      await t.report("running",`分割転送中 ${(t.sent/CHUNK).toFixed(1)} / ${(t.total/CHUNK).toFixed(1)} MiB`);
    }
    return {block:bytes.buffer};
  }catch(e){return {error:String(e.message||e)};}
  finally{t.pending=false;}
}
// Self-contained function executed in target page, using v0.2.0's tested input path.
async function insertJob(target,text,files,key){
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const editorSelector='div.ProseMirror[contenteditable="true"][role="textbox"]';
  const fileSelector='input[type="file"][aria-label="ファイルを添付"]';
  let edited=false,dispatched=false;
  function assertTarget(){if(location.origin+location.pathname.replace(/\/$/,"")!==target||document.visibilityState!=="visible")throw Error("対象スレッドまたは表示状態が変化しました");}
  try{
    let editor;
    for(let i=0;i<80;i++){
      assertTarget();const es=document.querySelectorAll(editorSelector),fs=document.querySelectorAll(fileSelector);
      if(es.length===1&&(!files.length||fs.length===1)){editor=es[0];break;}
      await sleep(250);
    }
    if(!editor)throw Error("入力欄またはファイル要素が見つかりません");
    if(!editor.isConnected||editor.textContent.trim()||editor.querySelector('img, [contenteditable="false"]')||[...document.querySelectorAll('input[type="file"]')].some(i=>i.files?.length))throw Error("入力欄が空ではないかファイル選択済みです");
    // Existing uploaded chips may not be represented by input.files. Run only on an empty draft.
    function assertEditor(){assertTarget();if(!editor.isConnected||document.querySelectorAll(editorSelector).length!==1||document.querySelector(editorSelector)!==editor||document.activeElement!==editor||!editor.contains(window.getSelection()?.anchorNode))throw Error("入力先またはフォーカスが変化しました");}
    if(text){
      editor.focus();const range=document.createRange();range.selectNodeContents(editor);range.collapse(false);const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
      const lines=text.split("\n");
      for(let i=0;i<lines.length;i++){
        if(i>0){assertEditor();edited=true;if(!document.execCommand("insertParagraph",false,null))throw Error("改行投入失敗");await sleep(150);}
        if(lines[i]){assertEditor();edited=true;if(!document.execCommand("insertText",false,lines[i]))throw Error("文字投入失敗");await sleep(150);}
      }
      assertEditor();if(editor.textContent!==lines.join(""))throw Error("投入文字列の照合に失敗しました");
    }
    if(files.length){
      const inputs=document.querySelectorAll(fileSelector);if(inputs.length!==1||inputs[0].files.length)throw Error("ファイル入力欄が変化しました");
      const dt=new DataTransfer();
      for(const [index,f] of files.entries()){
        if(key){
          const parts=[];
          for(const [part,expected] of f.chunks.entries()){
            assertTarget();
            const r=await browser.runtime.sendMessage({type:"bridge-next-block",key,index,part});
            assertTarget();
            if(!r?.block)throw Error(r?.error||"分割転送が停止しました");
            const block=new Uint8Array(r.block);
            if(block.length!==Math.min(1048576,f.size-part*1048576))throw Error("受信サイズ不一致");
            const hash=await crypto.subtle.digest("SHA-256",block);
            const actual=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
            if(actual!==expected)throw Error("分割データの照合に失敗しました");
            parts.push(new Blob([block]));
          }
          const file=new File(parts,f.name,{type:f.type});
          if(file.size!==f.size)throw Error("組み立てサイズ不一致");
          dt.items.add(file);
        }else{
          const s=atob(f.base64),b=new Uint8Array(s.length);
          for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);
          dt.items.add(new File([b],f.name,{type:f.type}));
        }
      }
      if(dt.files.length!==files.length)throw Error("添付件数不一致");
      if(key){
        const editors=document.querySelectorAll(editorSelector),now=document.querySelectorAll(fileSelector);
        if(editors.length!==1||editors[0]!==editor||!editor.isConnected||editor.textContent.trim()||
           editor.querySelector('img, [contenteditable="false"]')||now.length!==1||now[0]!==inputs[0]||
           [...document.querySelectorAll('input[type="file"]')].some(i=>i.files?.length)){
          throw Error("転送中に下書きまたは添付欄が変化しました");
        }
      }
      assertTarget();inputs[0].files=dt.files;dispatched=true;inputs[0].dispatchEvent(new Event("change",{bubbles:true}));
    }
    return {ok:true,edited,dispatched,message:`${text?"テキスト投入。":""}${files.length?files.length+"件の添付イベント発行。":""}未送信です。入力内容・添付結果を確認してください。`};
  }catch(e){return {ok:false,edited,dispatched,message:String(e.message||e)+(edited||dispatched?"。途中まで投入された可能性があります。再実行前に入力欄を確認してください。":"")};}
}
async function route(sender,selection){
  const relayId=sender.tab?.id,relayUrl=sender.url,token=relayToken(relayUrl);
  if(!Number.isInteger(relayId)||sender.frameId!==0||!token||busy)return {ok:false,message:"無効な中継または処理中"};
  busy=true;let matching=0,routeMode="none",authorized=false;
  async function report(mode,message){const r={ok:mode!=="error",mode,message,matching,time:new Date().toISOString()};await browser.storage.local.set({lastResult:r});return r;}
  try{
    const relay=await browser.tabs.get(relayId);if(relay.url!==relayUrl||relay.incognito||!relay.active)throw Error("中継タブが変更されました");
    const fingerprint=await sha(new TextEncoder().encode(token));const {recentJobs=[]}=await browser.storage.local.get("recentJobs");
    if(recentJobs.includes(fingerprint))return {ok:false,message:"実行済みジョブです。再投入しません。"};
    await report("running","ジョブを認証・取得中");
    const job=await loadJob(token,selection);authorized=true;
    // Do not automatically retry once a job can modify the target.
    await browser.storage.local.set({recentJobs:[...recentJobs.slice(-31),fingerprint]});
    const tabs=await browser.tabs.query({});const candidates=tabs.filter(t=>t.id!==relayId&&!t.incognito&&canonical(t.url)===job.target);matching=candidates.length;
    if(matching>1)throw Error("対象タブが複数あります。重複タブを閉じて再試験してください");
    const current=await browser.tabs.get(relayId);if(current.url!==relayUrl||!current.active)throw Error("中継タブが変更されました");
    let targetId;
    if(matching===1){routeMode="reuse";targetId=candidates[0].id;const t=await browser.tabs.get(targetId);if(t.incognito||canonical(t.url)!==job.target)throw Error("対象タブが変更されました");await browser.tabs.update(targetId,{active:true});const active=await browser.tabs.get(targetId);if(!active.active||canonical(active.url)!==job.target)throw Error("対象タブ切替失敗");const check=await browser.tabs.get(relayId);if(check.url!==relayUrl)throw Error("中継タブが変更されました");await browser.tabs.remove(relayId);}
    else{routeMode="open";targetId=relayId;await report("running","中継タブから対象スレッドを開いています");await browser.tabs.update(targetId,{url:job.target,active:true});}
    let ready=false;
    for(let i=0;i<120;i++){const t=await browser.tabs.get(targetId);if(!t.active||t.incognito)throw Error("対象タブが非アクティブになりました");if(canonical(t.url)===job.target&&t.status==="complete"){ready=true;break;}if(t.url&&t.url!==relayUrl&&canonical(t.url)!==job.target&&t.url!=="about:blank")throw Error("対象外ページへ遷移しました");await sleep(250);}
    if(!ready)throw Error("対象タブの読み込み待ちがタイムアウトしました");
    if(job.split){
      transfer={tabId:targetId,target:job.target,token,files:job.files,report,key:crypto.randomUUID(),
        part:0,index:0,pending:false,sent:0,last:0,total:job.files.reduce((n,f)=>n+f.size,0)};
      await report("running","分割転送を開始しました。対象タブを開いたままお待ちください");
    }
    const results=await browser.scripting.executeScript({target:{tabId:targetId},func:insertJob,args:[job.target,job.text,job.files,transfer?.key||null]});const r=results?.find(x=>x.frameId===0)?.result;if(!r?.ok)throw Error(r?.message||"結果取得失敗。再試験前に入力欄を確認してください");
    return await report(routeMode,r.message);
  }catch(e){return await report("error",(routeMode!=="none"?routeMode+": ":"")+String(e.message||e));}
  finally{transfer=null;if(authorized){try{await request("finish",token,"POST");}catch{/* server expires automatically */}}busy=false;}
}
async function checkRelay(sender) {
  const tabId=sender.tab?.id,token=relayToken(sender.url);
  if(!Number.isInteger(tabId)||sender.frameId!==0||!token)throw Error("無効な中継タブ");
  const tab=await browser.tabs.get(tabId);
  if(tab.url!==sender.url||tab.incognito||!tab.active)throw Error("中継タブが変更されました");
  return token;
}
async function preview(sender) {
  try {
    const token=await checkRelay(sender);
    const j=await loadManifest(token);
    if(j.version===1)return {ok:true,mode:"fixed"};
    return {ok:true,mode:"choose",threads:await registry(),names:j.files.map(f=>f.name),hasText:!!j.text,splitBytes:j.version===3?j.files.reduce((n,f)=>n+f.size,0):0};
  } catch(e) {return {ok:false,message:String(e.message||e)};}
}
async function cancel(sender) {
  if(busy)return {ok:false,message:"処理中です"};
  busy=true;
  try {
    const token=await checkRelay(sender);
    await request("finish",token,"POST");
    await browser.storage.local.set({lastResult:{ok:false,mode:"cancel",matching:0,time:new Date().toISOString(),message:"キャンセルしました"}});
    return {ok:true,message:"キャンセルしました。元ファイルは変更されていません。"};
  }catch(e){return {ok:false,message:String(e.message||e)};}finally{busy=false;}
}
browser.runtime.onMessage.addListener((message,sender)=>{
  if(message?.type==="bridge-next-block")return nextBlock(message,sender);
  if(message?.type==="bridge-job-preview")return preview(sender);
  if(message?.type==="bridge-job")return route(sender,message.target);
  if(message?.type==="bridge-job-cancel")return cancel(sender);
});
