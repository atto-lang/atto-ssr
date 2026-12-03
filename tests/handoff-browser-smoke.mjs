import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {strict as assert} from 'node:assert';
import {encodeHandoff} from '../src/handoff-v1.mjs';
const manifest={version:1,build:'build1',islands:[{id:'counter',entry:'counter',state:{count:'41'}}]};
const encoded=encodeHandoff(manifest,'build1',new Map([['counter',null]]));
// Real core Wasm engine fixture, not compiler-generated Atto.
const wasm=Uint8Array.from([0,97,115,109,1,0,0,0,1,6,1,96,1,126,1,126,3,2,1,0,7,7,1,3,105,110,99,0,0,10,9,1,7,0,32,0,66,1,124,11]);
const host=await readFile(new URL('../src/handoff-v1.mjs',import.meta.url));
let wasmRequests=0;
const client=[
"import {createHydrator} from '/handoff.mjs';",
"const check=(ok,msg)=>{if(!ok)throw Error(msg);};",
"try {",
"const text=document.getElementById('handoff').textContent;",
"const root=document.getElementById('atto-counter');",
"const output=root.querySelector('output'),button=root.querySelector('button');",
"let clicks=0,pending;",
"const registry=new Map([['counter',(el,count,signal)=>{",
"check(output.textContent===String(count),'SSR mismatch');",
"button.addEventListener('click',()=>{clicks++;pending=(async()=>{",
"const response=await fetch('/kernel.wasm',{signal});",
"const {instance}=await WebAssembly.instantiate(await response.arrayBuffer());",
"if(!signal.aborted)output.textContent=String(instance.exports.inc(count));",
"})();},{signal});return ()=>{};}]]);",
"const hydrator=createHydrator(document,'build1',registry);hydrator.hydrate(text);",
"let rejected=false;try{hydrator.hydrate(text);}catch{rejected=true;}check(rejected,'duplicate hydration');",
"check(performance.getEntriesByName(location.origin+'/kernel.wasm').length===0,'eager wasm');",
"button.click();await pending;check(output.textContent==='42','real wasm result');",
"hydrator.dispose();hydrator.dispose();button.click();check(clicks===1,'listener cleanup');",
"document.body.dataset.result='pass';",
"}catch(e){document.body.dataset.result='fail';document.body.dataset.error=String(e);}"
].join('\n');
const html='<!doctype html><html><body><section id="atto-counter" data-atto-entry="counter"><output>41</output><button>Increment</button></section><script type="application/json" id="handoff">'+encoded+'</script><script type="module" src="/client.mjs"></script></body></html>';
const server=createServer((req,res)=>{
  const files={'/':['text/html; charset=utf-8',html],'/handoff.mjs':['text/javascript',host],'/client.mjs':['text/javascript',client],'/kernel.wasm':['application/wasm',wasm]};
  if(!Object.hasOwn(files,req.url)){res.writeHead(404);return res.end();}
  if(req.url==='/kernel.wasm')wasmRequests++;
  const [type,body]=files[req.url];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"});res.end(body);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try {
  const url='http://127.0.0.1:'+server.address().port+'/';
  const response=await fetch(url);assert.match(await response.text(),/<output>41<\/output>/);assert.equal(wasmRequests,0);
  const chrome=spawn(process.env.CHROMIUM??'chromium',['--headless','--disable-gpu','--disable-dev-shm-usage','--virtual-time-budget=8000','--dump-dom',url],{stdio:['ignore','pipe','inherit']});
  let out='';chrome.stdout.on('data',chunk=>out+=chunk);
  const timer=setTimeout(()=>chrome.kill('SIGKILL'),20000);
  let code;try{code=await new Promise((resolve,reject)=>{chrome.once('error',reject);chrome.once('exit',resolve);});}finally{clearTimeout(timer);}
  assert.equal(code,0);assert.match(out,/data-result="pass"/,out);assert.match(out,/<output>42<\/output>/);assert.equal(wasmRequests,1);
  console.log('PASS: actual Chromium SSR HTML, JS hydration, on-demand Wasm, duplicate rejection and listener disposal');
}finally{server.closeAllConnections();server.close();}
