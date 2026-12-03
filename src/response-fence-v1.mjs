// Per-island latest-response fence. Host-only; not network authorization or RPC.
export function createResponseFence(signal) {
  if (!(signal instanceof AbortSignal)) throw new TypeError('E_RESPONSE_FENCE: signal required');
  let pending=null;
  const clear=()=>{pending=null;};
  if(!signal.aborted)signal.addEventListener('abort',clear,{once:true});
  return Object.freeze({
    issue(){
      if(signal.aborted)throw new TypeError('E_RESPONSE_FENCE: disposed');
      // Unique object identity, no numeric generation wraparound.
      pending=Object.freeze(Object.create(null));
      return pending;
    },
    commit(ticket,apply){
      if(signal.aborted||pending===null||pending!==ticket)return false;
      if(typeof apply!=='function')throw new TypeError('E_RESPONSE_FENCE: callback required');
      // Consume before invoking trusted synchronous application code.
      pending=null;
      apply();
      return true;
    },
    cancel(ticket){
      if(signal.aborted||pending===null||pending!==ticket)return false;
      pending=null;
      return true;
    }
  });
}
