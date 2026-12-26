// Simulate suspended Firefox APIs with a deterministic clock. No external I/O.
const fs=require("node:fs"), vm=require("node:vm"), assert=require("node:assert/strict");
const realTimeout=global.setTimeout;
let now=Date.now();
Date.now=()=>now;
const timers=new Map();
global.setTimeout=(fn,ms)=>{
  if(ms<300)return realTimeout(fn,1);
  const id=Symbol();timers.set(id,{at:now+ms,fn});return id;
};
global.clearTimeout=id=>timers.delete(id);
function advance(ms){
  now+=ms;
  for(const [id,t] of timers)if(t.at<=now){timers.delete(id);t.fn();}
}
const targetUrl="https://chatgpt.com/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const payload="https://example.test/same/url";
const db={bridgeThreads:[{name:"test",url:targetUrl}]};
const targetTab={id:1,url:targetUrl,active:false,status:"complete"};
let receive, fault, sender, current, count=0, edits=0, finishes=0, launches=0, holds, fileChanges=0;
let allTabs=[targetTab];
const editor={textContent:"",isConnected:true,querySelector:()=>null,contains:n=>n===editor,focus(){document.activeElement=this;}};
const input={files:[],dispatchEvent(){fileChanges++;}};
global.window={getSelection:()=>({anchorNode:editor,removeAllRanges(){},addRange(){}})};
global.document={visibilityState:"visible",querySelectorAll:s=>s.includes('file')?[input]:[editor],
 querySelector:()=>editor,createRange:()=>({selectNodeContents(){},collapse(){}}),
 execCommand(cmd,ui,val){edits++;editor.textContent+=val||"";return true;}};
global.DataTransfer=class{files=[];items={add:v=>this.files.push(v)}};
global.location=new URL(targetUrl);
function suspend(name){
 if(fault!==name)return Promise.resolve();
 holds.started.resolve();
 return holds.resume.promise;
}
global.browser={
 storage:{local:{get:async()=>db,set:async v=>Object.assign(db,v)}},
 runtime:{onMessage:{addListener:f=>receive=f},sendMessage:async msg=>{
   const validSender={frameId:0,tab:targetTab,url:targetUrl};
   assert(!(await receive({...msg,key:"invalid"},validSender)).ok);
   assert(!(await receive(msg,{...validSender,frameId:1})).ok);
   const r=await receive(msg,validSender);
   await suspend("permit");
   return r;
 }},
 tabs:{
  get:async id=>allTabs.find(t=>t.id===id),
  query:async()=>allTabs,
  update:async id=>{await suspend("activate");for(const tab of allTabs)tab.active=tab.id===id;},
  remove:async id=>{await suspend("remove");allTabs=allTabs.filter(t=>t.id!==id);}
 },
 scripting:{executeScript:async({func,args})=>{
   launches++;
   assert(!JSON.stringify(args).includes(current));
   await suspend("inject");
   const isolated=vm.runInThisContext("("+func.toString()+")");
   const value=await isolated(...structuredClone(args));
   return [{frameId:0,result:value}];
 }}
};
const response=(v,status=200)=>new Response(v,{status,headers:{"Content-Length":String(Buffer.byteLength(v))}});
let gets;
global.fetch=async(url,opts)=>{
 if(opts.headers.Authorization!=="Bearer "+current)return response("",403);
 if(url.endsWith("/finish")){
   finishes++;
   await suspend("finish");
   return response("OK");
 }
 if(url.endsWith("/file/0"))return response("x");
 gets++;
 if(gets===2)await suspend("job");
 if((gets>=3&&["expired","expired-file"].includes(fault))||(gets>=4&&fault==="mid"))return response("",403);
 const file=fault==="expired-file";
 const files=file?[{name:"test.txt",type:"text/plain",size:1,sha256:require("node:crypto").createHash("sha256").update("x").digest("hex")}]:[];
 return response(JSON.stringify({version:2,target:null,text:file?"":fault==="mid"?"first\nsecond":payload,files}));
};
for(const f of ["registry","background"])vm.runInThisContext(fs.readFileSync("ext/"+f+".js","utf8"));
function start(name){
 fault=name;edits=gets=launches=fileChanges=0;editor.textContent="";input.files=[];
 holds={started:Promise.withResolvers(),resume:Promise.withResolvers()};
 current=(++count).toString(16).padStart(64,"0");
 const url="http://127.0.0.1:18765/launch.html#bridge-job-"+current;
 const tab={url,id:count+10,active:true,status:"complete"};
 targetTab.active=false;allTabs=[targetTab,tab];sender={frameId:0,tab,url};
}
const send=type=>receive({type,target:targetUrl},sender);
async function select(){
 const p=await send("bridge-job-preview");
 assert(p.ok,p.message);
 return send("bridge-job");
}
async function success(){
 start("normal");
 const r=await select();
 assert(r.ok,r.message);assert.equal(edits,1);assert.equal(editor.textContent,payload);
 assert.equal(timers.size,0);assert.equal(r.mode,"reuse");
 assert(!JSON.stringify(db.lastResult).includes(current));
 assert(!JSON.stringify(db.lastResult).includes(payload));
}
(async()=>{
 await success();await success();
 for(const [name,ms] of [["job",45000],["activate",10000],["remove",10000],["inject",27000],["permit",27000]]){
   start(name);const old=holds;const prior=finishes;
   const task=select();await old.started.promise;
   assert(!(await send("bridge-job")).ok);
   assert.equal(db.lastResult.mode,"running");
   const stage=db.lastResult.stage;
   advance(ms+10);
   const r=await task;
   assert(!r.ok);assert.equal(r.stage,stage);assert.match(r.message,/タイムアウト/);
   assert.equal(finishes,prior+1);assert.equal(edits,0);
   start("remove");const second=select();await holds.started.promise;
   const saved=db.lastResult;old.resume.resolve();
   await new Promise(resolve=>realTimeout(resolve,10));
   assert.equal(edits,0);assert.equal(launches,0);assert.equal(db.lastResult,saved);
   assert(!(await send("bridge-job-cancel")).ok);
   holds.resume.resolve();assert((await second).ok);assert.equal(edits,1);
   console.log("PASS timeout, late continuation rejected, next job intact:",name);
 }
 for(const name of ["expired","expired-file","mid"]){
   start(name);
   assert(!(await select()).ok);assert.equal(edits,name==="mid"?1:0);
   assert.equal(fileChanges,0);assert.equal(input.files.length,0);
   await success();
 }
 start("permit");const delayed=select();await holds.started.promise;
 advance(3100);holds.resume.resolve();assert(!(await delayed).ok);assert.equal(edits,0);
 start("finish");const closing=select();await holds.started.promise;advance(4100);
 const done=await closing;assert(done.ok);assert.match(done.message,/中継終了/);assert.equal(edits,1);
 holds.resume.resolve();await success();
 start("finish");const canceling=send("bridge-job-cancel");await holds.started.promise;advance(4100);
 assert(!(await canceling).ok);holds.resume.resolve();
 start("normal");assert((await send("bridge-job-cancel")).ok);await success();
 console.log("PASS relay expiry, file expiry, mid-edit expiry, stale permission, finish/cancel stall, same URL twice");
})().then(()=>process.exitCode=0).catch(e=>{console.error(e);process.exitCode=1;});
process.exitCode=1; // A pending promise alone must not be mistaken for a pass.
