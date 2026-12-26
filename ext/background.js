"use strict";
const BASE = "http://127.0.0.1:18765/";
const CHUNK=1024*1024, SMALL=8*CHUNK, MAX_BYTES=64*CHUNK, MAX_TEXT=32768, MAX_FILES=5, MAX_LINES=200;
const JOB_MS=180000, TAB_MS=10000, FINISH_MS=4000;
let active=null;

// Deadlines must also be checked on return: Android can suspend a timer.
function live(run){
  return active===run&&!run.closed&&Date.now()<run.until;
}
function check(run){
  if(!live(run))throw Error("処理期限切れ");
}
async function bounded(end,fn){
  const remaining=end-Date.now();
  const expired=()=>Error("タイムアウト");
  if(remaining<=0)throw expired();
  let timer;
  try{
    const limit=new Promise((_,reject)=>{timer=setTimeout(()=>reject(expired()),remaining);});
    const result=await Promise.race([fn(),limit]);
    if(Date.now()>=end)throw expired();
    return result;
  }finally{clearTimeout(timer);}
}
async function step(run,fn,ms=TAB_MS){
  check(run);
  const result=await bounded(Math.min(run.until,Date.now()+ms),fn);
  check(run);
  return result;
}
function begin(ms){
  if(active&&Date.now()<active.until)return null;
  // A suspended timer may not have fired yet. Never let its cleanup own a new job.
  const run={until:Date.now()+ms,closed:false,stage:"中継タブ確認",trace:[],matching:0};
  active=run;
  return run;
}
function result(run,mode,message){
  const time=new Date().toISOString();
  return {ok:mode!=="error",mode,message,matching:run.matching,time,stage:run.stage,
          trace:[...run.trace],deadline:run.until};
}
async function progress(run,stage){
  check(run);
  run.stage=stage;
  run.trace.push({stage,time:new Date().toISOString()});
  await step(run,()=>browser.storage.local.set({lastResult:result(run,"running",stage)}));
}
async function complete(run,out){
  run.closed=true;
  run.transfer=null;
  try{
    if(active!==run)return out;
    // Cleanup has an independent, short budget even after the job expired.
    const end=Date.now()+FINISH_MS;
    if(run.finishToken){
      try{await bounded(end,()=>request("finish",run.finishToken,"POST",FINISH_MS));}
      catch{out.message+="。中継終了を確認できません。Termuxの期限まで再共有をお待ちください。";}
    }
    if(active===run){
      try{await bounded(Date.now()+2000,()=>browser.storage.local.set({lastResult:out}));}
      catch{/* A storage failure must not retain the lock. */}
    }
    return out;
  }finally{if(active===run)active=null;}
}

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function relayToken(url){return typeof url==="string" ? /^http:\/\/127\.0\.0\.1:18765\/launch\.html#bridge-job-([a-f0-9]{64})$/.exec(url)?.[1]:null;}
async function sha(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");}
function b64(bytes){let s=""; for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);}
async function request(path,token,method="GET",timeout=15000){
  const r=await fetch(BASE+path,{method,headers:{Authorization:"Bearer "+token},cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(timeout)});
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
async function loadJob(token,selection,run){
  const j=await loadManifest(token);
  check(run);
  let target=j.target;
  if(j.version===2||j.version===3){
    if(!canonical(selection)||!(await registry()).some(t=>t.url===selection))throw Error('登録済みスレッドを選択してください');
    target=selection;
  }
  check(run);
  if(j.version===3){
    const files=j.files.map(({name,type,size,chunks})=>({name,type,size,chunks}));
    return {target,text:"",files,split:true};
  }
  const files=[];
  for(let i=0;i<j.files.length;i++){
    check(run);
    const f=j.files[i];const bytes=await readLimited(await request("file/"+i,token),f.size);
    if(bytes.length!==f.size||await sha(bytes)!==f.sha256)throw Error("ファイル照合失敗");
    files.push({name:f.name,type:f.type,base64:b64(bytes)});
  }
  return {target,text:j.text,files};
}
// Only the top frame of the selected active tab can request the *next* block.
// The loopback bearer token stays in the background script.
async function nextBlock(message,sender){
  const run=active,t=run?.transfer;
  if(!t||!live(run)||message.key!==t.key||sender.frameId!==0||sender.tab?.id!==t.tabId||
     canonical(sender.url)!==t.target||message.index!==t.index||message.part!==t.part||
     t.pending||t.index>=t.files.length)return {error:"転送要求が無効です"};
  t.pending=true;
  try{
    const tab=await step(run,()=>browser.tabs.get(t.tabId));
    if(!tab.active||tab.incognito||canonical(tab.url)!==t.target)throw Error("対象タブが変更されました");
    const file=t.files[t.index], size=Math.min(CHUNK,file.size-t.part*CHUNK);
    const bytes=await readLimited(await request("file/"+t.index+"/chunk/"+t.part,t.token),size);
    if(!live(run)||t!==run.transfer||bytes.length!==size)throw Error("分割サイズ不一致");
    t.sent+=size;
    if(++t.part===file.chunks.length){t.part=0;t.index++;}
    if(t.sent===t.total||t.sent-t.last>=8*CHUNK){
      t.last=t.sent;
      await progress(run,`分割転送中 ${(t.sent/CHUNK).toFixed(1)} / ${(t.total/CHUNK).toFixed(1)} MiB`);
    }
    return {block:bytes.buffer};
  }catch(e){return {error:String(e.message||e)};}
  finally{t.pending=false;}
}
// Self-contained function executed in target page, using v0.2.0's tested input path.
async function insertJob(target,text,files,key,grant,until,opened){
  function fresh(){if(Date.now()>=until)throw Error("処理期限切れ");}
  async function permit(waiting=false){
    fresh();
    const reply=await browser.runtime.sendMessage({type:"bridge-permit",key:grant,waiting});
    fresh();
    if(!reply?.ok||!(Date.now()<reply.before))throw Error("中継の有効期限または投入先を確認できません");
  }
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const editorSelector='div.ProseMirror[contenteditable="true"][role="textbox"]';
  const fileSelector='input[type="file"][aria-label="ファイルを添付"]';
  let edited=false,dispatched=false;
  function assertTarget(){fresh();if(location.origin+location.pathname.replace(/\/$/,"")!==target||document.visibilityState!=="visible")throw Error("対象スレッドまたは表示状態が変化しました");}
  // Only the relay -> conversation navigation needs this settling period.
  // An initially hidden document is allowed to appear. Once visible, losing
  // visibility or changing the conversation aborts the job.
  async function waitForComposer(){
    const end=Math.min(until,Date.now()+60000);
    let shown=false,candidate=null,attachment=null,since=0,previous=0;
    let nextCheck=Date.now()+10000;
    const watch=new MutationObserver(()=>{since=Date.now();});
    try{
      while(Date.now()<end){
        if(location.origin+location.pathname.replace(/\/$/,"")!==target)
          throw Error("対象スレッドが変化しました");
        if(Date.now()>=nextCheck){
          await permit(true);
          nextCheck=Date.now()+10000;
          continue;
        }
        if(document.visibilityState==="visible")shown=true;
        else if(shown)throw Error("対象タブが非表示になりました");
        const es=document.querySelectorAll(editorSelector);
        const fs=files.length?document.querySelectorAll(fileSelector):[];
        const e=es.length===1?es[0]:null;
        const f=fs.length===1?fs[0]:null;
        const now=Date.now();
        const ready=shown&&document.readyState==="complete"&&e?.isConnected&&
          e.isContentEditable&&e.getClientRects().length>0&&
          !e.closest('[inert],[aria-busy="true"],[aria-disabled="true"],[aria-hidden="true"]')&&
          (!files.length||(f?.isConnected&&!f.disabled));
        if(!ready||candidate!==e||attachment!==f||now-previous>1000){
          watch.disconnect();
          candidate=ready?e:null;
          attachment=ready?f:null;
          since=now;
          if(candidate)watch.observe(candidate,{subtree:true,childList:true,characterData:true});
        }else if(now-since>=1500){
          return {editor:e,input:f};
        }
        previous=now;
        await sleep(250);
      }
      throw Error("入力欄が安定するまでの待ち時間を超えました");
    }finally{watch.disconnect();}
  }
  try{
    let editor,stableInput;
    if(opened){
      ({editor,input:stableInput}=await waitForComposer());
      assertTarget();
    }else{
      for(let i=0;i<80;i++){
        assertTarget();const es=document.querySelectorAll(editorSelector),fs=document.querySelectorAll(fileSelector);
        if(es.length===1&&(!files.length||fs.length===1)){editor=es[0];break;}
        await sleep(250);
      }
    }
    if(!editor)throw Error("入力欄またはファイル要素が見つかりません");
    if(!editor.isConnected||editor.textContent.trim()||editor.querySelector('img, [contenteditable="false"]')||[...document.querySelectorAll('input[type="file"]')].some(i=>i.files?.length))throw Error("入力欄が空ではないかファイル選択済みです");
    // Existing uploaded chips may not be represented by input.files. Run only on an empty draft.
    function assertEditor(){assertTarget();if(!editor.isConnected||document.querySelectorAll(editorSelector).length!==1||document.querySelector(editorSelector)!==editor||document.activeElement!==editor||!editor.contains(window.getSelection()?.anchorNode))throw Error("入力先またはフォーカスが変化しました");}
    if(text){
      fresh();
      editor.focus();const range=document.createRange();range.selectNodeContents(editor);range.collapse(false);const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
      const lines=text.split("\n");
      let expected="";
      async function write(command,value){
        await permit();
        assertEditor();
        if(editor.textContent!==expected||editor.querySelector('img, [contenteditable="false"]')||
            [...document.querySelectorAll('input[type="file"]')].some(i=>i.files?.length))
          throw Error("入力中に下書きが変化しました");
        edited=true;
        if(!document.execCommand(command,false,value))throw Error("文字投入失敗");
        expected+=value||"";
        await sleep(150);
      }
      for(let i=0;i<lines.length;i++){
        if(i>0)await write("insertParagraph",null);
        if(lines[i])await write("insertText",lines[i]);
      }
      assertEditor();if(editor.textContent!==lines.join(""))throw Error("投入文字列の照合に失敗しました");
    }
    if(files.length){
      const inputs=document.querySelectorAll(fileSelector);if(inputs.length!==1||inputs[0].files.length||(opened&&inputs[0]!==stableInput))throw Error("ファイル入力欄が変化しました");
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
      await permit();
      {
        const editors=document.querySelectorAll(editorSelector),now=document.querySelectorAll(fileSelector);
        if(editors.length!==1||editors[0]!==editor||!editor.isConnected||editor.textContent!==text.split("\n").join("")||
           editor.querySelector('img, [contenteditable="false"]')||now.length!==1||now[0]!==inputs[0]||
           [...document.querySelectorAll('input[type="file"]')].some(i=>i.files?.length)){
          throw Error("転送中に下書きまたは添付欄が変化しました");
        }
      }
      assertTarget();inputs[0].files=dt.files;dispatched=true;inputs[0].dispatchEvent(new Event("change",{bubbles:true}));
    }
    if(opened){
      // Never repeat the edit or change event, even if the page clears the draft.
      const expected=text.split("\n").join("");
      for(let i=0;i<6;i++){
        await sleep(250);
        assertTarget();
        const es=document.querySelectorAll(editorSelector);
        if(es.length!==1||es[0]!==editor||!editor.isConnected||
           (text&&editor.textContent!==expected))
          throw Error("投入後に入力欄が変化しました。内容の保持を確認できません");
      }
    }
    return {ok:true,edited,dispatched,message:`${text?"テキスト投入。":""}${files.length?files.length+"件の添付イベント発行。":""}未送信です。入力内容・添付結果を確認してください。`};
  }catch(e){return {ok:false,edited,dispatched,message:String(e.message||e)+(edited||dispatched?"。途中まで投入された可能性があります。再実行前に入力欄を確認してください。":"")};}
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
// Keep the HTTP token out of the target page. Revalidate immediately before
// each edit: the relay's 300 s lifetime began before the chooser was opened.
async function permit(message,sender){
  const run=active;
  if(!run?.grant||!live(run)||message.key!==run.grant||sender.frameId!==0||
     sender.tab?.id!==run.tabId||canonical(sender.url)!==run.target)return {ok:false};
  try{
    const tab=await step(run,()=>browser.tabs.get(run.tabId));
    if(!tab.active||tab.incognito||canonical(tab.url)!==run.target)return {ok:false};
    if(run.openStage&&!message.waiting){
      const stage=run.openStage;
      run.openStage=null;
      await progress(run,stage);
    }
    const before=Math.min(run.until,Date.now()+3000);
    await step(run,async()=>{
      const response=await request("job",run.finishToken,"GET",3000);
      await readLimited(response,MAX_TEXT*6+8192);
    },3000);
    return {ok:live(run)&&Date.now()<before,before};
  }catch{return {ok:false};}
}
function failure(run,e){
  const msg=String(e.message||e);
  const caution=run.grant&&!msg.includes("途中まで投入")?"。入力欄を確認してください。":"";
  return result(run,"error",run.stage+" — "+msg+caution);
}
async function route(sender,selection){
  const relayId=sender.tab?.id,relayUrl=sender.url,token=relayToken(relayUrl);
  if(!Number.isInteger(relayId)||sender.frameId!==0||!token)return {ok:false,message:"無効な中継"};
  const run=begin(JOB_MS);
  if(!run)return {ok:false,message:"処理中です"};
  const get=id=>step(run,()=>browser.tabs.get(id));
  let out;
  try{
    await step(run,()=>checkRelay(sender));
    const fingerprint=await step(run,()=>sha(new TextEncoder().encode(token)));
    const {recentJobs=[]}=await step(run,()=>browser.storage.local.get("recentJobs"));
    if(recentJobs.includes(fingerprint))throw Error("実行済みジョブです。再投入しません。");
    if(selection!==undefined&&!(await step(run,registry)).some(t=>t.url===selection))
      throw Error("登録済みスレッドを選択してください");
    run.finishToken=token;
    await progress(run,"ジョブを認証・取得中");
    const job=await step(run,()=>loadJob(token,selection,run),45000);
    await step(run,()=>browser.storage.local.set({recentJobs:[...recentJobs.slice(-31),fingerprint]}));
    await progress(run,"対象タブを検索中");
    const tabs=await step(run,()=>browser.tabs.query({}));
    const matches=tabs.filter(t=>t.id!==relayId&&!t.incognito&&canonical(t.url)===job.target);
    run.matching=matches.length;
    if(matches.length>1)throw Error("対象タブが複数あります。重複タブを閉じてください");
    const reuse=matches.length===1;
    const targetId=reuse?matches[0].id:relayId;
    await progress(run,reuse?"既存タブへ切替中":"中継タブから対象スレッドを開いています");
    await step(run,()=>checkRelay(sender));
    if(reuse){
      const t=await get(targetId);
      if(t.incognito||canonical(t.url)!==job.target)throw Error("対象タブが変更されました");
      await step(run,()=>browser.tabs.update(targetId,{active:true}));
      const tab=await get(targetId);
      if(!tab.active||tab.incognito||canonical(tab.url)!==job.target)throw Error("対象タブ切替失敗");
      await progress(run,"中継タブを閉じています");
      const relay=await get(relayId);
      if(relay.url!==relayUrl)throw Error("中継タブが変更されました");
      await step(run,()=>browser.tabs.remove(relayId));
    }else{
      await step(run,()=>browser.tabs.update(targetId,{url:job.target,active:true}));
    }
    await progress(run,"対象タブの読み込み待ち");
    const readyUntil=Math.min(run.until,Date.now()+(reuse?30000:60000));
    while(true){
      const t=await step(run,()=>browser.tabs.get(targetId),Math.min(TAB_MS,readyUntil-Date.now()));
      if(!t.active||t.incognito)throw Error("対象タブが非アクティブになりました");
      if(canonical(t.url)===job.target&&t.status==="complete")break;
      if(t.url&&t.url!==relayUrl&&canonical(t.url)!==job.target&&t.url!=="about:blank")
        throw Error("対象外ページへ遷移しました");
      await step(run,()=>sleep(250),readyUntil-Date.now());
    }
    // The injected script has the same absolute cutoff even if executeScript
    // settles long after our timer. A timed-out job is never retried.
    const lines=job.text.split("\n").length;
    if(!job.split)run.until=Math.min(run.until,Date.now()+(reuse?27000:72000)+(lines-1)*1000);
    const stage=job.split?"分割転送を開始しました":job.text?"入力欄を確認・テキスト投入中":"入力欄を確認・添付中";
    if(!reuse)run.openStage=job.text?"テキスト投入・保持確認中":"添付操作・入力欄の確認中";
    await progress(run,reuse?stage:"新しく開いた会話の入力欄が安定するまで待機中");
    run.tabId=targetId;
    run.target=job.target;
    run.grant=crypto.randomUUID();
    if(job.split){
      run.transfer={tabId:targetId,target:job.target,token,files:job.files,key:crypto.randomUUID(),
        part:0,index:0,pending:false,sent:0,last:0,total:job.files.reduce((n,f)=>n+f.size,0)};
    }
    const results=await step(run,()=>browser.scripting.executeScript({
      target:{tabId:targetId},func:insertJob,
      args:[job.target,job.text,job.files,run.transfer?.key||null,run.grant,run.until,!reuse]
    }),JOB_MS);
    const r=results?.find(x=>x.frameId===0)?.result;
    if(!r?.ok)throw Error(r?.message||"結果取得失敗");
    out=result(run,reuse?"reuse":"open",r.message);
  }catch(e){out=failure(run,e);}
  return complete(run,out);
}
async function cancel(sender){
  const run=begin(15000);
  if(!run)return {ok:false,message:"処理中です"};
  let out;
  try{
    const token=await step(run,()=>checkRelay(sender));
    await progress(run,"キャンセル中");
    await step(run,()=>request("finish",token,"POST",FINISH_MS),FINISH_MS);
    out=result(run,"cancel","キャンセルしました。元ファイルは変更されていません。");
  }catch(e){out=failure(run,e);}
  return complete(run,out);
}
browser.runtime.onMessage.addListener((message,sender)=>{
  if(message?.type==="bridge-permit")return permit(message,sender);
  if(message?.type==="bridge-next-block")return nextBlock(message,sender);
  if(message?.type==="bridge-job-preview")
    return bounded(Date.now()+20000,()=>preview(sender)).catch(e=>({ok:false,message:String(e.message||e)}));
  if(message?.type==="bridge-job")return route(sender,message.target);
  if(message?.type==="bridge-job-cancel")return cancel(sender);
});
