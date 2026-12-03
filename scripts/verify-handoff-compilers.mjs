// Opt-in gate: approved local compiler inputs only; never downloads or publishes artifacts.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [jsRootArg,jsHead,attocArg,attocDigest]=process.argv.slice(2);
const browser=process.argv[6]==='--browser';
assert.equal(process.argv.length,browser?7:6,'usage: node scripts/verify-handoff-compilers.mjs JS_CHECKOUT JS_HEAD ATTOC ATTOC_SHA256 [--browser]');
assert.match(jsHead,/^[0-9a-f]{40}$/);assert.match(attocDigest,/^[0-9a-f]{64}$/);
const jsRoot=realpathSync(jsRootArg),attoc=realpathSync(attocArg);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',['-C',jsRoot,...args],{encoding:'utf8',timeout:15000}).trim();
assert.equal(git('rev-parse','HEAD'),jsHead);
assert.equal(git('status','--porcelain','--untracked-files=all'),'');
assert.equal(sha(readFileSync(attoc)),attocDigest);
const fixture=fileURLToPath(new URL('../tests/fixtures/handoff-kernel.atto',import.meta.url));
const source=readFileSync(fixture);
const dir=mkdtempSync(join(tmpdir(),'atto-ssr-compilers-'));
try {
  const input=join(dir,'kernel.atto'),js=join(dir,'kernel.mjs'),wasm=join(dir,'kernel.wasm');
  writeFileSync(input,source,{flag:'wx'});
  const compileJs=(src,out)=>execFileSync(process.execPath,[join(jsRoot,'bin/oreslang-jsc.mjs'),'--atto-scalar-v1',src,'--out='+out],{timeout:30000,cwd:dir,stdio:'pipe'});
  const compileWasm=(src,out)=>execFileSync(attoc,[src,'-o',out],{timeout:30000,cwd:dir,stdio:'pipe'});
  compileJs(input,js);compileWasm(input,wasm);
  const jsBytes=readFileSync(js),wasmBytes=readFileSync(wasm);
  const esm=await import(pathToFileURL(js).href);
  const module=new WebAssembly.Module(wasmBytes);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const guest=new WebAssembly.Instance(module,{});
  assert.equal(esm.main(),42n);assert.equal(guest.exports.main(),42n);
  const bad=join(dir,'invalid.atto');writeFileSync(bad,'pub fnc main(): int { return missing_name; }\n',{flag:'wx'});
  for(const [compile,out] of [[compileJs,join(dir,'invalid.mjs')],[compileWasm,join(dir,'invalid.wasm')]]){
    assert.throws(()=>compile(bad,out),error=>Number.isInteger(error.status)&&error.status!==0&&!error.signal);
    assert.equal(existsSync(out),false,'failed compilation published output');
  }
  assert.equal(git('rev-parse','HEAD'),jsHead);
  assert.equal(git('status','--porcelain','--untracked-files=all'),'');
  assert.equal(sha(readFileSync(attoc)),attocDigest);
  if(browser)execFileSync(process.execPath,[fileURLToPath(new URL('../tests/handoff-browser-smoke.mjs',import.meta.url)),js,wasm,sha(jsBytes),sha(wasmBytes)],{timeout:90000,stdio:'inherit'});
  console.log(JSON.stringify({scope:'scalar compiler output; not browser/SSR compiler partitioning',jsHead,attocDigest,fixtureSha256:sha(source),jsSha256:sha(jsBytes),wasmSha256:sha(wasmBytes),result:'42',negative:'both rejected without artifact'}));
} finally {rmSync(dir,{recursive:true,force:true});}
