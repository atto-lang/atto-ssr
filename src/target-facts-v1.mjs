// Trusted build-side adapter; does not authenticate a compiler or prove extraction completeness.
import {checkTargetGraph} from './target-graph-v1.mjs';
const SHA=/^[0-9a-f]{64}(?![\s\S])/;
const GIT=/^[0-9a-f]{40}(?![\s\S])/;
const fail=reason=>{throw new TypeError('E_TARGET_FACTS: '+reason);};
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const scopes=['calls','closures','effects','generic_specializations','initializers','reexports','types'];
export function admitTargetFacts(text, expected) {
  // expected must come from the trusted build configuration, not request or guest data.
  if(!exact(expected,['producer','compiler_git_sha','source_sha256'])||
      typeof expected.producer!=='string'||expected.producer.length===0||
      !GIT.test(expected.compiler_git_sha)||!SHA.test(expected.source_sha256))fail('missing trusted build identity');
  if(typeof text!=='string'||text.length>1048576||new TextEncoder().encode(text).length>1048576)fail('facts size');
  let facts;try{facts=JSON.parse(text);}catch{fail('invalid JSON');}
  if(!exact(facts,['schema','producer','compiler_git_sha','source_sha256','dependency_complete','coverage','nodes'])||
     facts.schema!=='atto-ssr-target-facts-v1'||facts.dependency_complete!==true||
     JSON.stringify(facts)!==text)fail('incomplete or noncanonical facts');
  for(const k of ['producer','compiler_git_sha','source_sha256'])if(facts[k]!==expected[k])fail('build identity mismatch');
  if(!Array.isArray(facts.coverage)||JSON.stringify(facts.coverage)!==JSON.stringify(scopes))fail('missing dependency coverage');
  if(!Array.isArray(facts.nodes)||facts.nodes.some(n=>!exact(n,['id','role','deps'])))fail('invalid node shape');
  checkTargetGraph(facts.nodes);
  return Object.freeze(facts.nodes.map(n=>Object.freeze({id:n.id,role:n.role,deps:Object.freeze([...n.deps])})));
}
