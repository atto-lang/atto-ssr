// Exact fixture differential runner. A failing or unsupported case is never a pass.
// Build pinned compiler inputs before invoking; this script never fetches sources.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync,realpathSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [backend,compilerArg]=process.argv.slice(2);
assert.equal(process.argv.length,4);
const compiler=realpathSync(compilerArg);
const fixtures=fileURLToPath(new URL('../tests/fixtures/handoff-parity/',import.meta.url));
const cases=[['precedence',19],['wide_i64',41],['signed',73],['division',7],['helper',56],['unbound',null],['type_error',null]];
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
function run(command,args,cwd,limit=60000){
 const p=spawnSync(command,args,{cwd,encoding:'utf8',timeout:limit,maxBuffer:8*1024*1024});
 if(p.error||p.signal||!Number.isInteger(p.status))throw Error('infrastructure failure: '+command+' '+(p.error??p.signal));
 return p;
}
function success(p){assert.equal(p.status,0,p.stderr+'\n'+p.stdout);return p.stdout;}
function absent(p){assert.equal(existsSync(p),false,'rejected source published artifact');}
function decimal(text){assert.match(text,/^-?(?:0|[1-9][0-9]*)\n$(?![\s\S])/,'expected exactly one canonical decimal line');return BigInt(text.slice(0,-1));}
function exitValue(p,expected){assert.ok(Number.isInteger(expected)&&expected>=0&&expected<=125,'exit-status oracle range');assert.equal(p.stdout,'','unexpected guest stdout');return BigInt(p.status);}
function rejection(p){assert.equal(p.status,1,p.stderr+'\n'+p.stdout);assert.ok(p.stderr.trim()||p.stdout.trim(),'missing diagnostic');}
let failures=0;
for(const [name,expected] of cases){
 const dir=mkdtempSync(join(tmpdir(),'atto-parity-'));
 const source=join(fixtures,name+'.atto'),out=join(dir,'guest');
 try{
  let p,artifact,result;
  switch(backend){
   case 'js':
    artifact=out+'.mjs';p=run(process.execPath,[join(compiler,'bin/oreslang-jsc.mjs'),'--atto-scalar-v1',source,'--out='+artifact],dir);
    if(expected===null){rejection(p);absent(artifact);break;}
    success(p);result=(await import(pathToFileURL(artifact).href)).main();break;
   case 'rs':
    artifact=out+'.wasm';p=run(compiler,[source,'-o',artifact],dir);
    if(expected===null){rejection(p);absent(artifact);break;}
    success(p);const mod=new WebAssembly.Module(readFileSync(artifact));assert.deepEqual(WebAssembly.Module.imports(mod),[]);
    result=new WebAssembly.Instance(mod,{}).exports.main();break;
   case 'llvm':
    artifact=out+'.ll';p=run(compiler,[source,'-o',artifact,'--emit-llvm'],dir);
    if(expected===null){rejection(p);absent(artifact);break;}
    success(p);success(run('clang',['-x','ir','-O2',artifact,'-o',out],dir));
    result=exitValue(run(out,[],dir,15000),expected);break;
   case 'cranelift':
   case 'forge': {
    const cr=backend==='cranelift';
    artifact=out+(cr?'.o':'.s');
    // Binary stdout must not pass through an UTF-8 decoder.
    const raw=spawnSync(compiler,cr?['emit-object',source]:['emit-call-asm','x86_64',source],{cwd:dir,timeout:60000,maxBuffer:8*1024*1024});
    if(raw.error||raw.signal||!Number.isInteger(raw.status))throw Error('compiler infrastructure failure');
    if(expected===null){assert.equal(raw.status,1,raw.stderr.toString());assert.equal(raw.stdout.length,0);assert.ok(raw.stderr.length);break;}
    assert.equal(raw.status,0,raw.stderr.toString());assert.ok(raw.stdout.length);writeFileSync(artifact,raw.stdout);
    const driver=join(dir,cr?'driver.c':'driver.cpp');
    writeFileSync(driver,cr?'#include <stdint.h>\n#include <stdio.h>\n#include <inttypes.h>\nextern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);\nint main(void){int64_t r=0;if(oreslang_scalar_entry(0,0,0,0,&r))return 1;printf("%" PRId64 "\\n",r);return 0;}\n':'#include <cstdint>\n#include <iostream>\nextern "C" std::int64_t oresforge_entry();\nint main(){std::cout<<oresforge_entry()<<"\\n";}\n');
    success(run(cr?'clang':'clang++',[driver,artifact,'-o',out],dir));
    result=decimal(success(run(out,[],dir,15000)));break;
   }
   case 'java':{
    const cp=readFileSync(join(compiler,'target/classpath.txt'),'utf8').trim();
    const base=['--enable-native-access=ALL-UNNAMED','-p',join(compiler,'target/classes')+':'+cp,'-m','dev.oreslang/dev.oreslang.launcher.OresMain'];
    p=run('java',[...base,'--check',source],compiler);
    if(expected===null){rejection(p);break;}
    success(p);result=exitValue(run('java',[...base,source],compiler,30000),expected);break;
   }
   case 'net':{
    // The structured path is distinct from shipping scalar admission.
    const project=join(compiler,'compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj');
    artifact=join(dir,'OresGenerated.dll');
    p=run('dotnet',['run','--no-build','-c','Release','--project',project,'--',name==='helper'?'compile-structured':'compile',source,'--out',artifact],compiler);
    if(expected===null){rejection(p);absent(artifact);break;}
    success(p);
    const native=join(dir,'native'),host=join(compiler,'host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj');
    success(run('dotnet',['clean',host,'-c','Release','-r','linux-x64','-p:GeneratedAssembly='+artifact],compiler,180000));
    success(run('dotnet',['publish',host,'-c','Release','-r','linux-x64','-o',native,'-p:GeneratedAssembly='+artifact,'-warnaserror'],compiler,240000));
    const binary=join(native,'oreslang-app');assert.match(success(run('file',[binary],dir)),/ELF 64-bit/);
    assert.ok(!existsSync(join(native,'OresGenerated.dll'))&&!existsSync(join(native,'oreslang-app.runtimeconfig.json')));
    result=decimal(success(run(binary,[],dir,15000)));break;
   }
   default:throw Error('unknown backend');
  }
  if(expected!==null){assert.equal(result,BigInt(expected));if(artifact)assert.ok(statSync(artifact).isFile()&&statSync(artifact).size>0,'missing compiler artifact');}
  console.log(JSON.stringify({backend,case:name,source_sha256:sha(source),status:'passed',expected:expected===null?'reject':String(expected),...(artifact&&existsSync(artifact)?{artifact_sha256:sha(artifact)}:{})}));
 }catch(error){failures++;console.error(JSON.stringify({backend,case:name,source_sha256:sha(source),status:'failed',error:String(error).slice(0,3000)}));}
 finally{rmSync(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify({backend,cases:cases.length,passed:cases.length-failures,failed:failures}));
if(failures)process.exitCode=1;
