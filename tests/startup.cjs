// Load the packaged handlers and model a tab whose composer is rebuilt after load.
// The virtual clock advances only on page/tabs sleeps. deadlines.cjs covers stalls.
const fs=require("node:fs"), vm=require("node:vm"), assert=require("node:assert/strict");
const target="https://chatgpt.com/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const urlText="https://example.com/";
let count=0;
async function test(name,opt={}){
 const {reuse=false,page=0,ready=0,swap=Infinity,mutate=Infinity,hideFor=0,
        switchAt=Infinity,leaveAt=Infinity,resetAfter=Infinity,draftAt=Infinity,
        expire=Infinity,busyFor=0,file=false,replaceFile=Infinity}=opt;
 const relay="http://127.0.0.1:18765/launch.html#bridge-job-"+(++count).toString(16).padStart(64,"0");
 let now=0,handle,watched,notify,edits=0,attached=0,finish=0,first=Infinity;
 let ticked=false,replaced=false,restored=false,cleared=false,fileChanged=false;
 const state={bridgeThreads:[{name:"test",url:target}]};
 const t={id:1,url:relay,active:true,status:"complete"};
 const tabs={1:t};
 if(reuse)tabs[2]={id:2,url:target,active:false,status:"complete"};
 const location=new URL(target);
 const makeEditor=()=>({textContent:"",isConnected:true,isContentEditable:true,
   querySelector:()=>null,closest:()=>now<busyFor?{}:null,getClientRects:()=>[{}],
   focus(){doc.activeElement=this;},contains:n=>n===editor});
 const makeFile=()=>({files:[],isConnected:true,dispatchEvent(){attached++;first=Math.min(first,now);}});
 let editor=makeEditor(),input=makeFile();
 const doc={readyState:"complete",get visibilityState(){return now<hideFor||now>=leaveAt?"hidden":"visible"},
   querySelectorAll:s=>s.includes("file")?(file?[input]:[]):now<ready?[]:[editor],
   querySelector:()=>editor,createRange:()=>({selectNodeContents(){},collapse(){}}),
   execCommand(cmd,ui,val){assert.equal(cmd,"insertText");edits++;first=Math.min(first,now);editor.textContent+=val;return true;}};
 function advance(ms){
   now+=ms;
   if(now>=page&&t.url===target)t.status="complete";
   if(now>=switchAt)location.pathname="/c/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
   if(now>=swap&&!replaced){editor.isConnected=false;editor=makeEditor();replaced=true;}
   if(now>=replaceFile&&!fileChanged){input.isConnected=false;input=makeFile();fileChanged=true;}
   if(now>=mutate&&!ticked){if(watched===editor)notify();ticked=true;}
   if(now>=draftAt&&!restored){editor.textContent="existing";restored=true;}
   if(now>=first+resetAfter&&!cleared){editor.textContent="";cleared=true;}
 }
 const browser={runtime:{onMessage:{addListener:f=>handle=f},sendMessage:m=>{
    const tab=tabs[reuse?2:1];return handle(m,{frameId:0,url:location.href,tab});
   }},storage:{local:{get:async()=>state,set:async v=>Object.assign(state,v)}},
   tabs:{query:async()=>Object.values(tabs),get:async id=>tabs[id],
    update:async(id,o)=>{for(const tab of Object.values(tabs))tab.active=false;
      Object.assign(tabs[id],o);if(o.url&&page)tabs[id].status="loading";return tabs[id];},
    remove:async id=>delete tabs[id]},
   scripting:{executeScript:async({func,args})=>{
     const isolated=vm.runInContext("("+func.toString()+")",ctx);
     return [{frameId:0,result:await isolated(...structuredClone(args))}];
   }}};
 const fileData=[{name:"test.txt",type:"text/plain",size:1,
    sha256:require("node:crypto").createHash("sha256").update("x").digest("hex")}];
 const ctx=vm.createContext({URL,crypto,TextEncoder,TextDecoder,AbortSignal,File,Event,atob,btoa,
   location,browser,document:doc,window:{getSelection:()=>({anchorNode:editor,removeAllRanges(){},addRange(){}})},
   Date:class extends Date{static now(){return 100000+now;}},
   DataTransfer:class{files=[];items={add:v=>this.files.push(v)}},
   MutationObserver:class{constructor(fn){notify=fn;}observe(e){watched=e;}disconnect(){watched=null;}},
   setTimeout:(fn,ms)=>{if(ms<=250)queueMicrotask(()=>{advance(ms);fn();});return 1;},clearTimeout:()=>{},
   fetch:async path=>{
     if(path.endsWith("finish"))finish++;
     if(now>=expire)return new Response("",{status:403});
     const body=path.endsWith("finish")?"OK":path.endsWith("/file/0")?"x":
       JSON.stringify({version:2,target:null,text:file?"":urlText,files:file?fileData:[]});
     return new Response(body,{headers:{"Content-Length":String(Buffer.byteLength(body))}});
   }});
 for(const f of ["registry","background"])vm.runInContext(fs.readFileSync("ext/"+f+".js","utf8"),ctx);
 const sender={url:relay,tab:t,frameId:0};
 assert((await handle({type:"bridge-job-preview"},sender)).ok);
 const result=await handle({type:"bridge-job",target},sender);
 advance(2000);
 assert.equal(finish,1);assert(!watched);
 assert.equal(result.ok,!opt.reject,name+" "+result.message);
 assert.equal(edits+attached,opt.reject?(opt.wrote?1:0):1,name);
 if(!opt.reject){
   assert.equal(result.mode,reuse?"reuse":"open");
   assert.equal(editor.textContent,file?"":urlText);
   assert.equal(attached,file?1:0);
   if(reuse)assert.equal(first,0);
   else assert(first>=Math.max(page,hideFor,ready,busyFor,opt.lastChange||0)+1500,name);
 }
 if(opt.draftAt!==undefined)assert.equal(editor.textContent,"existing");
 console.log("PASS",name,"first write ms",Number.isFinite(first)?first:"none",result.mode);
}
(async()=>{
 await test("reuse unchanged",{reuse:true});
 await test("early replacement",{page:1500,swap:2100,lastChange:2100});
 await test("mutation in place",{mutate:1250,lastChange:1250});
 await test("initially hidden",{hideFor:250});
 await test("initially busy",{busyFor:2500});
 await test("21 s editor delay",{ready:21000});
 await test("31 s page delay",{page:31000,ready:31000});
 await test("file input replacement",{file:true,replaceFile:750,lastChange:750});
 await test("late replacement",{swap:2250,reject:true,wrote:true});
 await test("late clear no retry",{resetAfter:600,reject:true,wrote:true});
 await test("late change after attach",{file:true,swap:2250,reject:true,wrote:true});
 await test("restored draft protected",{draftAt:750,reject:true});
 await test("hidden after visible",{leaveAt:750,reject:true});
 await test("switch before ready",{switchAt:750,reject:true});
 await test("expired during render",{expire:1250,reject:true});
 await test("editor deadline",{ready:61000,reject:true});
 await test("tab deadline",{page:61000,reject:true});
 process.exitCode=0;
})().catch(e=>{console.error(e);process.exitCode=1;});
process.exitCode=1;
