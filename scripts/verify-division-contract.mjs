// Ordinary division errors must survive trap!/unwrap as typed causes.
// Rust's current denial is recorded separately and never counted as execution parity.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,existsSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
assert.equal(process.argv.length,4);
const js=realpathSync(process.argv[2]),attoc=realpathSync(process.argv[3]);
const root=fileURLToPath(new URL('../tests/fixtures/handoff-division/',import.meta.url));
const cases=[['safe_literal',40n],['trap_zero',17n],['trap_over',23n],['unwrap_zero','division_by_zero'],['unwrap_over','integer_overflow']];
const sha=b=>createHash('sha256').update(b).digest('hex');
let failed=0;
for(const [name,expected] of cases){
 for(const backend of ['js','rs']){
  const dir=mkdtempSync(join(tmpdir(),'atto-division-')),source=join(root,name+'.atto'),out=join(dir,backend==='js'?'guest.mjs':'guest.wasm');
  try{
   const p=backend==='js'?spawnSync(process.execPath,[join(js,'bin/oreslang-jsc.mjs'),'--program-v2',source,'--out='+out],{cwd:dir,timeout:30000,encoding:'utf8'}):spawnSync(attoc,[source,'-o',out],{cwd:dir,timeout:30000,encoding:'utf8'});
   assert.ok(!p.error&&!p.signal,'compiler infrastructure failure');
   const common={backend,profile:backend==='js'?'program-v2':'browser-wasm',case:name,source_sha256:sha(readFileSync(source))};
   if(backend==='rs'&&name!=='safe_literal'&&p.status!==0){
    assert.equal(p.status,1);assert.match(p.stderr,/E_UNSUPPORTED: checked integer division requires a proven nonzero divisor/);assert.equal(existsSync(out),false);
    console.log(JSON.stringify({...common,status:'unsupported_fail_closed',execution:false}));continue;
   }
   assert.equal(p.status,0,p.stderr+'\n'+p.stdout);
   const bytes=readFileSync(out);assert.ok(bytes.length>0);
   if(backend==='js'){
    const guest=await import(pathToFileURL(out).href);
    if(typeof expected==='bigint')assert.equal(guest.main(),expected);
    else assert.throws(()=>guest.main(),e=>e.name==='ResultUnwrapError'&&e.cause?.code===expected&&e.cause?.abiCode===(expected==='division_by_zero'?65538:65537));
   }else{
    const mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
    const guest=new WebAssembly.Instance(mod,{});assert.equal(guest.exports.panic_code.value,0);
    assert.equal(typeof expected,'bigint','missing Rust ordinary-error identity adapter');
    assert.equal(guest.exports.main(),expected);assert.equal(guest.exports.panic_code.value,0);
   }
   console.log(JSON.stringify({...common,status:'executed_pass',artifact_sha256:sha(bytes)}));
  }catch(e){failed++;console.error(JSON.stringify({backend,case:name,status:'failed',error:String(e).slice(0,2000)}));}
  finally{rmSync(dir,{recursive:true,force:true});}
 }
}
if(failed)process.exitCode=1;
