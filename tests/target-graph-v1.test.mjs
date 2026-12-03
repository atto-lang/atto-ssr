import test from 'node:test';
import assert from 'node:assert/strict';
import {checkTargetGraph} from '../src/target-graph-v1.mjs';
const roles=['server','client','shared'];
const ids=['a','b','c'];
test('exhaustive finite model: 27 role assignments x 512 directed edge sets',()=>{
  let count=0, accepted=0;
  for(const a of roles)for(const b of roles)for(const c of roles)for(let mask=0;mask<512;mask++){
    const role=[a,b,c];
    const reach=ids.map((_,i)=>ids.map((_,j)=>i===j||Boolean(mask&(1<<(i*3+j)))));
    // Independent transitive-closure oracle, not the production edge predicate.
    for(let k=0;k<3;k++)for(let i=0;i<3;i++)for(let j=0;j<3;j++)reach[i][j] ||= reach[i][k]&&reach[k][j];
    const expected=ids.every((_,i)=>ids.every((_,j)=>!reach[i][j]||(
      role[i]==='shared'?role[j]==='shared':role[i]==='server'?role[j]!=='client':role[j]!=='server')));
    const nodes=ids.map((id,i)=>({id,role:role[i],deps:ids.filter((_,j)=>mask&(1<<(i*3+j)))}));
    if(expected){assert.equal(checkTargetGraph(nodes),true);accepted++;}
    else assert.throws(()=>checkTargetGraph(nodes),/E_TARGET_GRAPH/);
    count++;
  }
  assert.equal(count,13824);assert.ok(accepted>0&&accepted<count);
  console.log('finite graphs:',count,'accepted:',accepted);
});
test('unresolved, duplicate, malformed and transitive cross-target references fail closed',()=>{
  const n=(id,role,deps=[])=>({id,role,deps});
  for(const graph of [[n('a','client',['missing'])],[n('a','client'),n('a','server')],
    [n('a','client',['b','b']),n('b','shared')],[n('a\n','client')],[n('a','unknown')],
    [n('a','client',['b']),n('b','shared',['c']),n('c','server')]])assert.throws(()=>checkTargetGraph(graph),/E_TARGET_GRAPH/);
  assert.equal(checkTargetGraph([n('a','client',['b']),n('b','shared',['b'])]),true);
  assert.throws(()=>checkTargetGraph(Array.from({length:1025},(_,i)=>n('a'+i,'shared'))),/node limit/);
});
