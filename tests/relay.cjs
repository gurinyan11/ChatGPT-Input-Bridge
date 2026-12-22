const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const url='https://chatgpt.com/c/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', relay='http://127.0.0.1:18765/launch.html#bridge-job-'+'1'.repeat(64);
const sent=[];
class Elem{
 constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.textContent='';}
 addEventListener(t,f){this.listeners[t]=f}
 setAttribute(){}
 append(...nodes){this.children.push(...nodes)}
 appendChild(n){this.children.push(n);return n}
 replaceChildren(...nodes){this.children=nodes}
 attachShadow(){return this.shadow=new Elem('shadow')}
 querySelectorAll(tag){return this.children.flatMap(n=>[...(n.tag===tag?[n]:[]),...n.querySelectorAll(tag)])}
}
globalThis.document={createElement:tag=>new Elem(tag),body:new Elem('body')};
globalThis.location=new URL(relay);globalThis.window={};window.top=window;
globalThis.browser={runtime:{sendMessage:async m=>{sent.push(m);return m.type==='bridge-job-preview'?{ok:true,mode:'choose',names:['normal.csv','photo.png'],hasText:false,threads:[{url,name:'Bridge'}]}:{ok:true,message:'done'}}}};
vm.runInThisContext(fs.readFileSync('ext/relay.js','utf8'));
(async()=>{
 await new Promise(r=>setImmediate(r));
 assert.equal(sent.length,1);assert.equal(sent[0].type,'bridge-job-preview');
 const buttons=document.body.children[0].shadow.querySelectorAll('button');assert.equal(buttons.length,2);
 buttons[0].listeners.click();buttons[0].listeners.click();await new Promise(r=>setImmediate(r));
 assert.equal(sent.length,2);assert.equal(sent[1].type,'bridge-job');assert.equal(sent[1].target,url);
 console.log('PASS chooser waits for explicit selection and blocks double click');
})().catch(e=>{console.error(e);process.exitCode=1});
