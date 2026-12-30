// Experimental scalar RPC admission for ONE externally authenticated session.
// Trusted server code constructs grants; never construct this from request data.
// Not HTTP authentication, CSRF, distributed replay persistence or actor transport.
import {decodeI64} from './handoff-v1.mjs';
const ID=/^[a-z][a-z0-9_-]{0,63}(?![\s\S])/;
const MAX=(1n<<63n)-1n;
const deny=()=>Object.freeze({ok:false,error:'E_RPC_DENIED'});
const validId=x=>typeof x==='string'&&ID.test(x);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function createScalarRpcSession({build,session,grants}){
  if(!validId(build)||!validId(session)||!(grants instanceof Map)||grants.size>64)throw TypeError('E_RPC_CONFIG');
  const allowed=new Map(grants);
  for(const [action,handler] of allowed)if(!validId(action)||typeof handler!=='function')throw TypeError('E_RPC_CONFIG');
  let last=0n,closed=false,active=false;
  return Object.freeze({
    dispatch(text){
      if(closed||active||typeof text!=='string'||text.length>4096)return deny();
      let req,sequence,value;
      try{
        if(new TextEncoder().encode(text).length>4096)return deny();
        req=JSON.parse(text);
        if(!exact(req,['version','build','session','seq','action','value'])||JSON.stringify(req)!==text||
          req.version!==1||req.build!==build||req.session!==session||!validId(req.action)||!allowed.has(req.action))return deny();
        sequence=decodeI64(req.seq);value=decodeI64(req.value);
        if(last===MAX||sequence!==last+1n)return deny();
      }catch{return deny();}
      // Consume the sequence BEFORE dispatch; failure is not permission to retry.
      last=sequence;active=true;
      try{
        const result=allowed.get(req.action)(value);
        if(typeof result!=='bigint'||result < -MAX-1n||result>MAX||closed)return deny();
        return Object.freeze({ok:true,seq:req.seq,value:String(result)});
      }catch{return deny();}
      finally{active=false;}
    },
    close(){closed=true;allowed.clear();}
  });
}
