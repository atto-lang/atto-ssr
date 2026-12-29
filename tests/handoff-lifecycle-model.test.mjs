import test from 'node:test';
import assert from 'node:assert/strict';
import {createHydrator} from '../src/handoff-v1.mjs';
const ops=['a','b','pair_fail','close','invalid'];
const manifest=ids=>JSON.stringify({version:1,build:'build1',islands:ids.map(id=>({id,entry:'counter',state:{count:'41'}}))});
test('exhaustive lifecycle traces agree with independent mounted-set model',()=>{
 let traces=0,steps=0;
 for(let i=0;i<5**5;i++){
  let code=i,closed=false,failB=false;
  const live=new Set(),history=[],modelHistory=[];
  const roots=new Map(['a','b'].map(id=>['atto-'+id,{id,dataset:{attoEntry:'counter'}}]));
  const doc={getElementById:id=>roots.get(id),querySelectorAll:s=>roots.has(s.slice(1))?[roots.get(s.slice(1))]:[]};
  const h=createHydrator(doc,'build1',new Map([['counter',(root,_value,signal)=>{
   const entry={id:root.id,signal,disposed:0};history.push(entry);
   if(root.id==='b'&&failB)throw Error('injected');
   return ()=>entry.disposed++;
  }]]));
  for(let j=0;j<5;j++){
   const op=ops[code%5];code=Math.floor(code/5);failB=op==='pair_fail';
   if(op==='close'){
    h.dispose();closed=true;live.clear();for(const x of modelHistory)if(!x.aborted){x.aborted=true;x.disposed=1;}
   }else{
    const ids=op==='pair_fail'?['a','b']:op==='invalid'?['missing']:[op];
    if(closed||op==='invalid'||ids.some(id=>live.has(id)))assert.throws(()=>h.hydrate(manifest(ids)),/E_HANDOFF/);
    else if(failB){assert.throws(()=>h.hydrate(manifest(ids)),/injected/);modelHistory.push({id:'a',aborted:true,disposed:1},{id:'b',aborted:true,disposed:0});}
    else{h.hydrate(manifest(ids));for(const id of ids){live.add(id);modelHistory.push({id,aborted:false,disposed:0});}}
   }
   assert.deepEqual(history.map(x=>({id:x.id,aborted:x.signal.aborted,disposed:x.disposed})),modelHistory);
   assert.deepEqual(history.filter(x=>!x.signal.aborted).map(x=>x.id).sort(),[...live].sort());
   steps++;
  }
  h.dispose();h.dispose();assert.ok(history.every(x=>x.signal.aborted&&x.disposed<=1));traces++;
 }
 assert.equal(traces,3125);assert.equal(steps,15625);console.log('lifecycle traces',traces,'transitions',steps);
});
