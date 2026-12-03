import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {strict as assert} from 'node:assert';
import {encodeHandoff} from '../src/handoff-v1.mjs';
const manifest={version:1,build:'build1',islands:[{id:'counter',entry:'counter',state:{count:'41'}}]};
const encoded=encodeHandoff(manifest,'build1',new Map([['counter',null]]));
// Explicit compiled mode; no silent fallback when an artifact is missing.
const [jsPath,wasmPath,jsDigest,wasmDigest]=process.argv.slice(2);
const compiled=process.argv.length!==2;
if(compiled)assert.equal(process.argv.length,6,'usage: browser smoke [ESM WASM ESM_SHA256 WASM_SHA256]');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const esm=compiled?await readFile(jsPath):null;
const wasm=compiled?await readFile(wasmPath):Uint8Array.from([0,97,115,109,1,0,0,0,1,6,1,96,1,126,1,126,3,2,1,0,7,7,1,3,105,110,99,0,0,10,9,1,7,0,32,0,66,1,124,11]);
if(compiled){assert.equal(digest(esm),jsDigest);assert.equal(digest(wasm),wasmDigest);}
const host=await readFile(new URL('../src/handoff-v1.mjs',import.meta.url));
const fenceModule=await readFile(new URL('../src/response-fence-v1.mjs',import.meta.url));
let wasmRequests=0,jsRequests=0;
const nonce=randomBytes(16).toString('hex');
let report;
const completed=new Promise(resolve=>{report=resolve;});
const client=[
"import {createHydrator} from '/handoff.mjs';",
"import {createResponseFence} from '/response-fence.mjs';",
"const check=(ok,msg)=>{if(!ok)throw Error(msg);};",
"try {",
compiled?"const guest=await import('/kernel.mjs');check(guest.main()===42n,'compiled JS result');":"",
"const text=document.getElementById('handoff').textContent;",
"const root=document.getElementById('atto-counter');",
"const output=root.querySelector('output'),button=root.querySelector('button');",
"let clicks=0,pending,fence;",
"const registry=new Map([['counter',(el,count,signal)=>{",
"check(output.textContent===String(count),'SSR mismatch');fence=createResponseFence(signal);",
"button.addEventListener('click',()=>{clicks++;const ticket=fence.issue();pending=(async()=>{",
"const response=await fetch('/kernel.wasm',{signal});",
"const {instance}=await WebAssembly.instantiate(await response.arrayBuffer());",
compiled?"check(instance.exports.main()===guest.main(),'compiled JS/Wasm mismatch');check(fence.commit(ticket,()=>{output.textContent=String(instance.exports.main());}),'fresh result rejected');":"check(fence.commit(ticket,()=>{output.textContent=String(instance.exports.inc(count));}),'fresh result rejected');",
"})();},{signal});return ()=>{};}]]);",
"const hydrator=createHydrator(document,'build1',registry);hydrator.hydrate(text);",
"let rejected=false;try{hydrator.hydrate(text);}catch{rejected=true;}check(rejected,'duplicate hydration');",
"check(performance.getEntriesByName(location.origin+'/kernel.wasm').length===0,'eager wasm');",
"button.click();await pending;check(output.textContent==='42','real wasm result');",
"const stale=fence.issue(),late=fence.issue();check(!fence.commit(stale,()=>{throw Error('stale effect');}),'stale result');hydrator.dispose();hydrator.dispose();check(!fence.commit(late,()=>{throw Error('retired effect');}),'retired result');button.click();check(clicks===1,'listener cleanup');",
"await fetch('/receipt/"+nonce+"',{method:'POST',body:JSON.stringify({ok:true,value:output.textContent,clicks})});",
"}catch(e){await fetch('/receipt/"+nonce+"',{method:'POST',body:JSON.stringify({ok:false,error:String(e)})});}"
].join('\n');
const html='<!doctype html><html><body><section id="atto-counter" data-atto-entry="counter"><output>41</output><button>Increment</button></section><script type="application/json" id="handoff">'+encoded+'</script><script type="module" src="/client.mjs"></script></body></html>';
const server=createServer((req,res)=>{
  if(req.method==='POST'&&req.url==='/receipt/'+nonce){
    let body='',bytes=0;
    req.on('data',chunk=>{bytes+=chunk.length;if(bytes>4096){req.destroy();return;}body+=chunk.toString('utf8');});
    req.on('end',()=>{try{report(JSON.parse(body));res.writeHead(204);res.end();}catch{res.writeHead(400);res.end();}});return;
  }
  const files={'/':['text/html; charset=utf-8',html],'/handoff.mjs':['text/javascript',host],'/response-fence.mjs':['text/javascript',fenceModule],'/client.mjs':['text/javascript',client],'/kernel.wasm':['application/wasm',wasm]};
  if(compiled)files['/kernel.mjs']=['text/javascript',esm];
  if(!Object.hasOwn(files,req.url)){res.writeHead(404);return res.end();}
  if(req.url==='/kernel.wasm')wasmRequests++;
  if(req.url==='/kernel.mjs')jsRequests++;
  const [type,body]=files[req.url];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"});res.end(body);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const profile=await mkdtemp(join(tmpdir(),'atto-chrome-'));
let chrome,timer;
try {
  const url='http://127.0.0.1:'+server.address().port+'/';
  const response=await fetch(url);assert.match(await response.text(),/<output>41<\/output>/);assert.equal(wasmRequests,0);
  chrome=spawn(process.env.CHROMIUM??'chromium',['--headless','--disable-gpu','--disable-dev-shm-usage','--user-data-dir='+profile,url],{stdio:['ignore','ignore','inherit']});
  const premature=new Promise((_,reject)=>{chrome.once('error',reject);chrome.once('exit',code=>reject(Error('Chrome exited before receipt: '+code)));});
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('browser receipt timeout; wasm requests='+wasmRequests)),30000);});
  const result=await Promise.race([completed,premature,deadline]);
  assert.deepEqual(result,{ok:true,value:'42',clicks:1});
  assert.equal(wasmRequests,1);assert.equal(jsRequests,compiled?1:0);
  console.log('PASS: actual Chromium SSR HTML, JS hydration, on-demand Wasm, duplicate rejection and listener disposal; mode='+ (compiled?'compiler-generated JS and Wasm':'hand-built Wasm fixture'));
}finally{clearTimeout(timer);if(chrome&&chrome.exitCode===null&&chrome.signalCode===null){const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');const force=setTimeout(()=>chrome.kill('SIGKILL'),5000);try{await exited;}finally{clearTimeout(force);}}server.closeAllConnections();server.close();await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
