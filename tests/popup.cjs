const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const url='https://chatgpt.com/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const state={};
class Elem{
 constructor(){this.children=[];this.listeners={};this.value='';this.disabled=false;this.textContent='';}
 addEventListener(t,f){this.listeners[t]=f;}
 setAttribute(){}
 append(...nodes){this.children.push(...nodes);}
 appendChild(n){this.children.push(n);return n;}
 replaceChildren(){this.children=[];this.textContent='';}
}
const nodes=Object.fromEntries(['threadName','threadUrl','save','message','threads','result'].map(id=>[id,new Elem()]));
globalThis.document={getElementById:id=>nodes[id],createElement:()=>new Elem()};
globalThis.browser={storage:{local:{get:async()=>state,set:async value=>Object.assign(state,value)}},tabs:{query:async()=>[{url,title:'Bridge test',active:true,incognito:false}]}};
vm.runInThisContext(fs.readFileSync('ext/registry.js','utf8'));
vm.runInThisContext(fs.readFileSync('ext/status.js','utf8'));
(async()=>{
 await new Promise(r=>setImmediate(r));assert.equal(nodes.threadUrl.value,url);assert.equal(nodes.threadName.value,'Bridge test');
 await nodes.save.listeners.click();assert.deepEqual(state.bridgeThreads,[{name:'Bridge test',url}]);
 nodes.threadName.value='Changed';await nodes.save.listeners.click();assert.deepEqual(state.bridgeThreads,[{name:'Changed',url}]);
 nodes.threadUrl.value='https://example.org/c/a';nodes.threadUrl.listeners.input();assert(nodes.save.disabled);await nodes.save.listeners.click();assert.equal(state.bridgeThreads.length,1);
 let deleteButton=nodes.threads.children[0].children[1];await deleteButton.listeners.click();assert.deepEqual(state.bridgeThreads,[]);
 console.log('PASS popup current conversation registration, rename, invalid URL rejection, deletion');
})().catch(e=>{console.error(e);process.exitCode=1});
