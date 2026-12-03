// Actual compiler-emitted i64 execution, with exact traps and full-width values.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
assert.equal(process.argv.length,5);
const js=realpathSync(process.argv[2]),attoc=realpathSync(process.argv[3]),backend=process.argv[4];
assert.ok(['js','rs'].includes(backend));
const root=fileURLToPath(new URL('../tests/fixtures/handoff-i64/',import.meta.url));
const cases=[['add_over',1],['sub_over',1],['mul_over',1],['div_zero',2],['div_over',1],['max_ok',9223372036854775807n],['min_ok',-9223372036854775808n]];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
let failed=0;
for(const [name,expected] of cases){
 const dir=mkdtempSync(join(tmpdir(),'atto-i64-'));
 const source=join(root,name+'.atto'),out=join(dir,backend==='js'?'guest.mjs':'guest.wasm');
 try{
  const p=backend==='js'?spawnSync(process.execPath,[join(js,'bin/oreslang-jsc.mjs'),'--atto-scalar-v1',source,'--out='+out],{cwd:dir,timeout:30000,encoding:'utf8'}):spawnSync(attoc,[source,'-o',out],{cwd:dir,timeout:30000,encoding:'utf8'});
  assert.ok(!p.error&&!p.signal,'compiler infrastructure failure');assert.equal(p.status,0,p.stderr+'\n'+p.stdout);
  const bytes=readFileSync(out);assert.ok(bytes.length>0);
  if(backend==='js'){
   const mod=await import(pathToFileURL(out).href);
   if(typeof expected==='bigint')assert.equal(mod.main(),expected);
   else assert.throws(()=>mod.main(),e=>e instanceof RangeError&&e.code===(expected===1?'integer_overflow':'division_by_zero')&&e.abiCode===(expected===1?65537:65538));
  }else{
   const mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
   const guest=new WebAssembly.Instance(mod,{});
   assert.equal(guest.exports.panic_code.value,0);
   if(typeof expected==='bigint'){assert.equal(guest.exports.main(),expected);assert.equal(guest.exports.panic_code.value,0);}
   else{assert.throws(()=>guest.exports.main(),WebAssembly.RuntimeError);assert.equal(guest.exports.panic_code.value,expected);}
  }
  console.log(JSON.stringify({backend,case:name,status:'passed',expected:typeof expected==='bigint'?String(expected):'trap:'+expected,source_sha256:sha(readFileSync(source)),artifact_sha256:sha(bytes)}));
 }catch(e){failed++;console.error(JSON.stringify({backend,case:name,status:'failed',error:String(e).slice(0,2000)}));}
 finally{rmSync(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify({backend,passed:cases.length-failed,failed}));
if(failed)process.exitCode=1;
