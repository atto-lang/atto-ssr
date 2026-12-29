import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeHandoff,encodeHandoff,decodeI64,createHydrator} from '../src/handoff-v1.mjs';
const registry = new Map([['counter',()=>()=>{}]]);
const good = {version:1,build:'build1',islands:[{id:'counter',entry:'counter',state:{count:'41'}}]};
const parse = v=>decodeHandoff(JSON.stringify(v),'build1',registry);
test('exact signed i64 boundaries and canonical decimal',()=>{
  assert.equal(decodeI64('9223372036854775807'),(1n<<63n)-1n);
  assert.equal(decodeI64('-9223372036854775808'),-(1n<<63n));
  for(const x of ['9223372036854775808','-9223372036854775809','-0','01','1e2',1,' 1']) assert.throws(()=>decodeI64(x),/E_HANDOFF/);
});
test('valid immutable state and closed manifest fields',()=>{
  const rows=parse(good); assert.equal(rows[0].count,41n); assert.ok(Object.isFrozen(rows[0]));
  for(const v of [{...good,build:'other'},{...good,version:2},{...good,secret:'no'},
    {...good,islands:[good.islands[0],good.islands[0]]},
    {...good,islands:[{...good.islands[0],entry:'evil'}]},
    {...good,islands:[{...good.islands[0],url:'https://evil.test'}]},
    {...good,islands:[{...good.islands[0],id:'</script>'}]},
    {...good,islands:[{...good.islands[0],state:{count:'1',secret:'no'}}]}]) assert.throws(()=>parse(v),/E_HANDOFF/);
  assert.throws(()=>decodeHandoff(' '.repeat(65537),'build1',registry),/E_HANDOFF/);
  assert.throws(()=>decodeHandoff('{','build1',registry),/E_HANDOFF/);
  assert.equal(encodeHandoff(good,'build1',registry),JSON.stringify(good));
});
test('preflight prevents partial hydration; dispose once; no rehydration',()=>{
  let calls=0,disposed=0;
  const reg=new Map([['counter',(_root,_count,signal)=>{calls++;return ()=>{assert.ok(signal.aborted);disposed++;};}]]);
  const root={dataset:{attoEntry:'counter'}};
  const doc={getElementById:id=>id==='atto-counter'?root:null,querySelectorAll:()=>[root]};
  const h=createHydrator(doc,'build1',reg);
  assert.throws(()=>h.hydrate(JSON.stringify({...good,islands:[...good.islands,{...good.islands[0],id:'missing'}]})),/E_HANDOFF/);assert.equal(calls,0);
  h.hydrate(JSON.stringify(good)); assert.equal(calls,1);
  assert.throws(()=>h.hydrate(JSON.stringify(good)),/E_HANDOFF/);
  h.dispose();h.dispose();assert.equal(disposed,1);
  assert.throws(()=>h.hydrate(JSON.stringify(good)),/E_HANDOFF/);
});
test('adapter failure rolls back prior islands and blocks reentrant operations',()=>{
  let h, disposed=0, aborted=0;
  const roots=new Map(['counter','second'].map(id=>['atto-'+id,{dataset:{attoEntry:'counter'}}]));
  const doc={getElementById:id=>roots.get(id),querySelectorAll:()=>[{}]};
  const reg=new Map([['counter',(root,_count,signal)=>{
    signal.addEventListener('abort',()=>aborted++);
    assert.throws(()=>h.hydrate(JSON.stringify(good)),/E_HANDOFF/);
    assert.throws(()=>h.dispose(),/E_HANDOFF/);
    if(root===roots.get('atto-second')) throw Error('adapter failed');
    return ()=>disposed++;
  }]]);
  h=createHydrator(doc,'build1',reg);
  assert.throws(()=>h.hydrate(JSON.stringify({...good,islands:[...good.islands,{...good.islands[0],id:'second'}]})),/adapter failed/);
  assert.equal(aborted,2);assert.equal(disposed,1);
  h.hydrate(JSON.stringify(good));h.dispose();assert.equal(disposed,2);assert.equal(aborted,3);
});
test('real Wasm i64 kernel agrees with JS for bounded fixture inputs',async()=>{
  const wasm=Uint8Array.from([0,97,115,109,1,0,0,0,1,6,1,96,1,126,1,126,3,2,1,0,7,7,1,3,105,110,99,0,0,10,9,1,7,0,32,0,66,1,124,11]);
  const {instance}=await WebAssembly.instantiate(wasm);
  for(const n of [-42n,0n,41n,9007199254740993n]) assert.equal(instance.exports.inc(n),n+1n);
});

test('reject trailing line terminators, duplicate JSON keys and ambiguous spellings',()=>{
  for(const suffix of ['\n','\r','\r\n','\u2028','\u2029']) {
    assert.throws(()=>decodeI64('41'+suffix),/E_HANDOFF/);
    assert.throws(()=>parse({...good,islands:[{...good.islands[0],id:'counter'+suffix}]}),/E_HANDOFF/);
  }
  const text=JSON.stringify(good);
  for(const invalid of [text.replace('"version":1','"version":2,"version":1'),text.replace('"count":"41"','"count":"999","count":"41"'),text+' ',text.replace('"41"','"\\u00341"')])
    assert.throws(()=>decodeHandoff(invalid,'build1',registry),/E_HANDOFF/);
});
