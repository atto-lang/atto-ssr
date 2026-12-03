import test from 'node:test';
import assert from 'node:assert/strict';
import {createResponseFence} from '../src/response-fence-v1.mjs';
test('bounded exhaustive response lifecycle against independent generation model',()=>{
 const ops=['issue','latest','oldest','cancel','dispose'];
 let traces=0,transitions=0;
 for(let n=0;n<5**6;n++){
  const ctrl=new AbortController(),fence=createResponseFence(ctrl.signal),tickets=[];
  let code=n,closed=false,latest=-1,calls=0,expectedCalls=0;
  for(let i=0;i<6;i++){
   const op=ops[code%5];code=Math.floor(code/5);
   if(op==='dispose'){ctrl.abort();closed=true;latest=-1;}
   else if(op==='issue'){
    if(closed)assert.throws(()=>fence.issue(),/E_RESPONSE_FENCE/);
    else{tickets.push(fence.issue());latest=tickets.length-1;}
   }else{
    const index=op==='oldest'?0:tickets.length-1;
    const valid=!closed&&index>=0&&index===latest;
    const ticket=tickets[index];
    const actual=op==='cancel'?fence.cancel(ticket):fence.commit(ticket,()=>calls++);
    assert.equal(actual,valid);
    if(valid){latest=-1;if(op!=='cancel')expectedCalls++;}
   }
   assert.equal(calls,expectedCalls);transitions++;
  }
  traces++;
 }
 assert.equal(traces,15625);assert.equal(transitions,93750);
 console.log('response fence traces',traces,'transitions',transitions);
});
test('reject foreign, copied, stale, duplicate and retired tickets; consume before callback',()=>{
 const a=new AbortController(),b=new AbortController(),x=createResponseFence(a.signal),y=createResponseFence(b.signal);
 const first=x.issue(),fresh=x.issue(),foreign=y.issue();
 const fail=()=>assert.fail('stale effect executed');
 for(const ticket of [first,foreign,{},null])assert.equal(x.commit(ticket,fail),false);
 assert.equal(x.commit(fresh,()=>assert.equal(x.commit(fresh,fail),false)),true);
 assert.equal(x.commit(fresh,fail),false);
 const t=x.issue();assert.throws(()=>x.commit(t,()=>{throw Error('effect failure');}),/effect failure/);
 assert.equal(x.commit(t,fail),false);
 const late=x.issue();a.abort();assert.equal(x.commit(late,fail),false);
 assert.equal(y.commit(foreign,()=>{}),true);
});
