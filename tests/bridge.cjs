const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const [relayPath,scenario,...files]=process.argv.slice(2);
const relay=fs.readFileSync(relayPath,'utf8').trim();
const a='https://chatgpt.com/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const b='https://chatgpt.com/c/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const c='https://chatgpt.com/c/cccccccc-cccc-cccc-cccc-cccccccccccc';
let requests=0;
let handle,changes=0,execCount=0,updates=0;
const state={bridgeThreads:[{url:a,name:'Alpha'},{url:b,name:'Beta'}]};
const tabs={1:{id:1,url:relay,active:true,status:'complete'},2:{id:2,url:a,active:false,status:'complete'},3:{id:3,url:b,active:false,status:'complete'}};
if(scenario==='open')delete tabs[3];
if(scenario==='duplicate')tabs[4]={id:4,url:b,active:false,status:'complete'};
const editor={textContent:'',isConnected:true,querySelector(){return null}};
const inp={isConnected:true,files:[],dispatchEvent(e){assert.equal(e.type,'change');changes++}};
globalThis.document={visibilityState:'visible',querySelectorAll(s){return s.includes('file')?[inp]:[editor]}};
globalThis.location=new URL(b);
globalThis.MutationObserver=class{observe(){} disconnect(){}};
document.readyState="complete";
Object.assign(editor,{isContentEditable:true,getClientRects:()=>[{}],closest:()=>null});
globalThis.DataTransfer=class{files=[];items={add:f=>this.files.push(f)}};
globalThis.browser={runtime:{onMessage:{addListener:f=>handle=f}},storage:{local:{get:async()=>state,set:async o=>Object.assign(state,o)}},
 tabs:{get:async id=>tabs[id],query:async()=>Object.values(tabs),update:async(id,o)=>{updates++;if(o.active)for(const t of Object.values(tabs))t.active=false;return Object.assign(tabs[id],o)},remove:async id=>delete tabs[id]},
 scripting:{executeScript:async({target:t,func,args})=>{execCount++;assert.equal(t.tabId,scenario==='open'?1:3);assert.equal(args[0],b);assert.equal(args[1],'');assert(!JSON.stringify(args).includes(relay.split('#')[1].slice(11)));
 if(args[3])assert(JSON.stringify(args).length<16000);
 const injected=vm.runInThisContext('('+func.toString()+')');
 return[{frameId:0,result:await injected(...structuredClone(args))}]}}};
vm.runInThisContext(fs.readFileSync('ext/registry.js','utf8'));
vm.runInThisContext(fs.readFileSync('ext/background.js','utf8'));
browser.runtime.sendMessage=async message=>{

  const tab=Object.values(tabs).find(x=>x.active);
  const sender={url:tab.url,tab,frameId:0};
  if(message.type==="bridge-permit")return handle(message,sender);
  requests++;
  if(requests===1){
    for(const wrong of [{...sender,frameId:1},{...sender,url:a},{...sender,tab:tabs[2]}])
      assert((await handle(message,wrong)).error);
    assert((await handle({...message,part:9},sender)).error);
    assert((await handle({...message,key:'wrong'},sender)).error);
  }
  const response=structuredClone(await handle(message,sender));
  if(scenario==='corrupt'&&requests===2)new Uint8Array(response.block)[7]^=1;
  if(scenario==='switch'&&requests===2)globalThis.location=new URL(a);
  if(scenario==='draft'&&requests===2)editor.textContent='下書き';
  if(scenario==='drop'&&requests===2)throw Error('切断');
  if(response.block)assert(response.block.byteLength<=1048576);
  return response;
};
const sender={url:relay,frameId:0,tab:tabs[1]};
const call=(type,target)=>handle({type,target},sender);
(async()=>{
  const preview=await call('bridge-job-preview');
  assert.equal(preview.ok,true,preview.message);
  if(scenario==='legacy')assert.equal(preview.mode,'fixed');else {
    assert.equal(preview.mode,'choose');
    assert.deepEqual(preview.threads,state.bridgeThreads);
    assert.deepEqual(preview.names,files.map(f=>require('path').basename(f)));
  }
  assert.equal(updates,0);assert.equal(execCount,0);assert.equal(changes,0);
  if(scenario==='cancel'){
    assert.equal((await call('bridge-job-cancel')).ok,true);
    assert.equal(updates,0);assert.equal(execCount,0);
    console.log('PASS cancel before any tab or composition changes');return;
  }
  if(scenario==='wrong'){
    assert.equal((await call('bridge-job',c)).ok,false);
    assert.equal(updates,0);assert.equal(execCount,0);
  }
  const result=await call('bridge-job',scenario==='legacy'?undefined:b);
  if(scenario==='duplicate'){
    assert.equal(result.ok,false);assert.equal(updates,0);assert.equal(execCount,0);
    console.log('PASS duplicate rejected');return;
  }
  if(['corrupt','switch','draft','drop'].includes(scenario)){
    assert.equal(result.ok,false);assert.equal(changes,0);assert.equal(inp.files.length,0);
    assert(requests>=2);console.log('PASS blocked '+scenario+' '+result.message);return;
  }
  assert.equal(requests,files.reduce((n,p)=>n+fs.statSync(p).size,0)>8388608?files.reduce((n,p)=>n+Math.ceil(fs.statSync(p).size/1048576),0):0);
  assert.equal(result.ok,true,result.message);assert.equal(changes,1);assert.equal(execCount,1);
  assert.equal(inp.files.length,files.length);
  for (const [i,p] of files.entries()) {
    assert.equal(inp.files[i].name,require('path').basename(p));
    assert.deepEqual(Buffer.from(await inp.files[i].arrayBuffer()),fs.readFileSync(p));
  }
  assert.equal(result.mode,scenario==='open'?'open':'reuse');
  console.log('PASS blocks='+requests+' '+scenario+' selected target + identical file bytes '+files.length);
})().catch(e=>{console.error(e);process.exitCode=1});
