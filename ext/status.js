"use strict";
const $=id=>document.getElementById(id);
let writing=false;
function renderResult(r){
  if(!r)return;
  const expired=r.mode==="running"&&Date.now()>=r.deadline;
  const trace=(r.trace||[]).map(t=>t.time.slice(11,19)+" "+t.stage).join("\n");
  $("result").textContent=[expired?"期限経過・結果未確認":r.mode,r.message,r.time,trace].filter(Boolean).join("\n");
}
browser.storage.onChanged?.addListener((changes,area)=>{
  if(area==="local"&&changes.lastResult)renderResult(changes.lastResult.newValue);
});
const status=text=>$("message").textContent=text;
function valid(){const u=canonical($("threadUrl").value.trim());$("save").disabled=writing||!u||!$("threadName").value.trim();}
async function refresh(){
  const list=await registry();const container=$("threads");container.replaceChildren();
  if(!list.length){container.textContent="登録なし";return;}
  for(const entry of list){
    const row=document.createElement("div");row.className="thread";
    const label=document.createElement("span");label.textContent=entry.name;
    const tail=document.createElement("small");tail.textContent=entry.url.slice(-8);label.appendChild(tail);
    const remove=document.createElement("button");remove.textContent="解除";remove.setAttribute("aria-label",entry.name+" の登録を解除");
    remove.addEventListener("click",async()=>{
      if(writing)return;writing=true;valid();remove.disabled=true;
      try{const current=await registry();await browser.storage.local.set({[THREAD_KEY]:current.filter(t=>t.url!==entry.url)});await refresh();status("登録を解除しました");}
      catch(e){status(String(e.message||e));remove.disabled=false;}finally{writing=false;valid();}
    });
    row.append(label,remove);container.appendChild(row);
  }
}
$("threadName").addEventListener("input",valid);$("threadUrl").addEventListener("input",valid);
$("save").addEventListener("click",async()=>{
  if(writing)return;
  const name=$("threadName").value.trim(),url=canonical($("threadUrl").value.trim());
  if(!url||!name||name.length>100)return;
  writing=true;valid();
  try{
    const list=await registry(),idx=list.findIndex(t=>t.url===url);
    if(idx<0&&list.length>=50)throw Error("最大50件です");
    if(idx<0)list.push({name,url});else list[idx]={name,url};
    await browser.storage.local.set({[THREAD_KEY]:list});$("threadUrl").value=url;await refresh();status("登録しました");
  }catch(e){status(String(e.message||e));}finally{writing=false;valid();}
});
(async()=>{
  try{
    await refresh();
    const {lastResult:r}=await browser.storage.local.get("lastResult");
    renderResult(r);
    const tabs=await browser.tabs.query({active:true,currentWindow:true});
    const tab=tabs.find(t=>canonical(t.url)&&!t.incognito);
    if(tab&&!$("threadUrl").value){
      const url=canonical(tab.url);const item=(await registry()).find(t=>t.url===url);
      $("threadUrl").value=url;
      if(!$("threadName").value)$("threadName").value=(item?.name||tab.title||"").slice(0,100);
    }
    valid();
  }catch(e){status(String(e.message||e));}
})();
