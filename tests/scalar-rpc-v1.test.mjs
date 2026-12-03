import test from 'node:test';
import assert from 'node:assert/strict';
import {createScalarRpcSession} from '../src/scalar-rpc-v1.mjs';
const req=(seq,action='add',over={})=>JSON.stringify({version:1,build:'build1',session:'session1',seq:String(seq),action,value:'41',...over});
const denied={ok:false,error:'E_RPC_DENIED'};
test('RPC admission rejects wrong binding, ungranted actions and replay without leaking diagnostics',()=>{
 let count=0;const grants=new Map([['add',x=>{count++;return x+1n;}]]);
 const rpc=createScalarRpcSession({build:'build1',session:'session1',grants});grants.set('evil',()=>99n);
 for(const text of [req(1,'evil'),req(1,'add',{session:'session2'}),req(1,'add',{build:'build2'}),req(1,'add',{value:'01'}),req(1,'add',{value:'9223372036854775808'}),req(2),req(1)+' ',req(1).replace('"seq":"1"','"seq":"2","seq":"1"'),req(1,'add',{principal:'admin'})])assert.deepEqual(rpc.dispatch(text),denied);
 assert.equal(count,0);assert.deepEqual(rpc.dispatch(req(1)),{ok:true,seq:'1',value:'42'});
 assert.deepEqual(rpc.dispatch(req(1)),denied);rpc.close();rpc.close();assert.deepEqual(rpc.dispatch(req(2)),denied);assert.equal(count,1);
});
test('failure consumes sequence; reentrant dispatch denied; retired handler output suppressed',()=>{
 let rpc,count=0,reentrant;
 rpc=createScalarRpcSession({build:'build1',session:'session1',grants:new Map([['add',x=>{count++;reentrant=rpc.dispatch(req(2));throw Error('secret');}],['close',()=>{rpc.close();return 42n;}]])});
 assert.deepEqual(rpc.dispatch(req(1)),denied);assert.deepEqual(rpc.dispatch(req(1)),denied);assert.equal(count,1);assert.deepEqual(reentrant,denied);
 assert.deepEqual(rpc.dispatch(req(2,'close')),denied);assert.deepEqual(rpc.dispatch(req(3)),denied);
});
test('finite model: all 6^5 operation sequences against independent next-sequence oracle',()=>{
 const ops=['next','replay','gap','unauthorized','fail','close'];let traces=0,transitions=0;
 for(let n=0;n<6**5;n++){
  let counter=0,expectedCalls=0,next=1,closed=false,code=n;
  const rpc=createScalarRpcSession({build:'build1',session:'session1',grants:new Map([['add',v=>{counter++;return v+1n;}],['fail',()=>{counter++;throw Error('failure');}]])});
  for(let j=0;j<5;j++){
   const op=ops[code%6];code=Math.floor(code/6);
   if(op==='close'){rpc.close();closed=true;}
   else{
    const seq=op==='replay'?next-1:op==='gap'?next+1:next;
    const action=op==='unauthorized'?'evil':op==='fail'?'fail':'add';
    const admitted=!closed&&(op==='next'||op==='fail');
    const expected=admitted&&op==='next'?{ok:true,seq:String(next),value:'42'}:denied;
    assert.deepEqual(rpc.dispatch(req(seq,action)),expected);
    if(admitted){next++;expectedCalls++;}
   }
   assert.equal(counter,expectedCalls);transitions++;
  }traces++;
 }
 assert.equal(traces,7776);assert.equal(transitions,38880);console.log('rpc admission traces',traces,'transitions',transitions);
});
