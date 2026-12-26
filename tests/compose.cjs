const assert=require("node:assert/strict"), fs=require('fs'), vm=require('vm');
const [link,scenario,txt]=process.argv.slice(2);
const relay=fs.readFileSync(link,'utf8').trim();
const text=fs.readFileSync(txt,'utf8');
const a="https://chatgpt.com/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",b="https://chatgpt.com/c/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
let handle, edits=[], updates=0;
const tabs={1:{id:1,url:relay,active:true,status:"complete"},2:{id:2,url:a,active:false,status:"complete"},3:{id:3,url:b,active:false,status:"complete"}};
if(scenario==="open") delete tabs[3];
const state={bridgeThreads:[{name:'one',url:a},{name:'two',url:b}]};
const editor={textContent:scenario==="draft"?"existing":"",isConnected:true,querySelector:()=>null,contains:n=>n===editor,focus(){document.activeElement=this}};
globalThis.window={getSelection:()=>({anchorNode:editor,removeAllRanges(){},addRange(){}})};
globalThis.document={visibilityState:"visible",querySelectorAll:s=>s.includes("file")?[]:[editor],querySelector:()=>editor,
 createRange:()=>({selectNodeContents(){},collapse(){}}),
 execCommand(cmd,ui,val){
  if(cmd==="insertText"){editor.textContent+=val;edits.push(val);}
  else if(cmd==="insertParagraph")edits.push("\n");
  else throw Error(cmd);
  return true;
 }};
globalThis.location=new URL(b);
globalThis.MutationObserver=class{observe(){} disconnect(){}};
document.readyState="complete";
Object.assign(editor,{isContentEditable:true,getClientRects:()=>[{}],closest:()=>null});
globalThis.browser={runtime:{onMessage:{addListener:f=>handle=f}},storage:{local:{get:async()=>state,set:async o=>Object.assign(state,o)}},
 tabs:{get:async id=>tabs[id],query:async()=>Object.values(tabs),update:async(id,o)=>{updates++;if(o.active)for(const t of Object.values(tabs))t.active=false;return Object.assign(tabs[id],o)},remove:async id=>delete tabs[id]},
 scripting:{executeScript:async({target:t,func,args})=>{assert.equal(t.tabId,scenario==="open"?1:3);assert.equal(args[0],b);assert.equal(args[1],text);assert.deepEqual(args[2],[]);return [{frameId:0,result:await func(...args)}]}}};
for(const f of ['registry','background'])vm.runInThisContext(fs.readFileSync(__dirname+'/../ext/'+f+'.js','utf8'));
browser.runtime.sendMessage=async message=>{
 const tab=Object.values(tabs).find(t=>t.active);
 return handle(message,{frameId:0,url:tab.url,tab});
};
const call=(type,target)=>handle({type,target},{frameId:0,url:relay,tab:tabs[1]});
(async()=>{
 const p=await call("bridge-job-preview");
 assert(p.ok);assert.equal(p.mode,"choose");assert(p.hasText);assert.deepEqual(p.names,[]);assert.equal(updates,0);assert.equal(edits.length,0);
 if(scenario==="cancel"){assert((await call('bridge-job-cancel')).ok);assert.equal(updates,0);assert.equal(edits.length,0);return;}
 const r=await call('bridge-job',b);
 if(scenario==="draft"){assert(!r.ok);assert.equal(editor.textContent,"existing");assert.equal(edits.length,0);return}
 assert(r.ok,r.message);assert.equal(r.mode,scenario);assert.equal(edits.join(""),text)
})().catch(e=>{console.error(e);process.exitCode=1});
