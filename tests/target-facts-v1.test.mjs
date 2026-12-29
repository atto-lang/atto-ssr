import test from 'node:test';
import assert from 'node:assert/strict';
import {admitTargetFacts} from '../src/target-facts-v1.mjs';
const expected={producer:'reference-test-only',compiler_git_sha:'a'.repeat(40),source_sha256:'b'.repeat(64)};
const nodes=[{id:'main',role:'client',deps:['helper']},{id:'helper',role:'shared',deps:[]}];
const full={schema:'atto-ssr-target-facts-v1',...expected,dependency_complete:true,coverage:['calls','closures','effects','generic_specializations','initializers','reexports','types'],nodes};
const admit=obj=>admitTargetFacts(JSON.stringify(obj),expected);
test('complete trusted-build envelope validates immutable graph',()=>{
 const graph=admit(full);assert.deepEqual(graph,nodes);assert.ok(Object.isFrozen(graph[0].deps));
});
test('actual index direct-call profile cannot certify client artifact safety',()=>{
 const partial={schema:'atto-index-checked-direct-calls-v1',producer:'atto-source.js',unit:'deps.atto',source_sha256:expected.source_sha256,declarations:['helper/0','main/0'],direct_calls:[['main/0','helper/0']],dependency_complete:false};
 assert.throws(()=>admit(partial),/E_TARGET_FACTS/);
 for(const bad of [{...full,dependency_complete:false},{...full,coverage:full.coverage.slice(0,-1)},{...full,source_sha256:'c'.repeat(64)},{...full,compiler_git_sha:'c'.repeat(40)},{...full,producer:'different'},{...full,nodes:[{...nodes[0],hidden:'no'},nodes[1]]}])assert.throws(()=>admit(bad),/E_TARGET_FACTS/);
 assert.throws(()=>admitTargetFacts(JSON.stringify(full).replace('"dependency_complete":true','"dependency_complete":false,"dependency_complete":true'),expected),/E_TARGET_FACTS/);
});
test('complete envelope does not excuse prohibited graph paths',()=>{
 assert.throws(()=>admit({...full,nodes:[nodes[0],{id:'helper',role:'shared',deps:['db']},{id:'db',role:'server',deps:[]}]}),/E_TARGET_GRAPH/);
 assert.throws(()=>admit({...full,nodes:[nodes[0]]}),/E_TARGET_GRAPH/);
});
