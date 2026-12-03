// Experimental trusted-app SSR host bridge. Not compiler partitioning or RPC authorization.
const ID = /^[a-z][a-z0-9_-]{0,63}$(?![\s\S])/;
const I64 = /^(?:0|-?[1-9][0-9]{0,18})$(?![\s\S])/;
const MAX_BYTES = 65536;
function fail(message) { throw new TypeError("E_HANDOFF: "+message); }
function record(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).length !== keys.length || !keys.every(k => Object.hasOwn(value,k))) fail('invalid record');
}
function id(value) { if (typeof value !== 'string' || !ID.test(value)) fail('invalid id'); return value; }
export function decodeI64(value) {
  if (typeof value !== 'string' || !I64.test(value)) fail('invalid i64');
  const n = BigInt(value);
  if (n < -(1n<<63n) || n >= (1n<<63n)) fail('i64 range');
  return n;
}
export function decodeHandoff(text, build, registry) {
  if (typeof text !== 'string' || text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) fail('payload size');
  let data; try { data = JSON.parse(text); } catch { fail('invalid JSON'); }
  record(data,['version','build','islands']);
  if (JSON.stringify(data) !== text) fail('noncanonical JSON');
  if (data.version !== 1 || data.build !== id(build) || !Array.isArray(data.islands) || data.islands.length > 64) fail('version/build/island count');
  const seen = new Set();
  return Object.freeze(data.islands.map(row => {
    record(row,['id','entry','state']); id(row.id); id(row.entry);
    if (seen.has(row.id) || !registry.has(row.entry)) fail('duplicate island or unknown entry');
    seen.add(row.id); record(row.state,['count']);
    return Object.freeze({id:row.id, entry:row.entry, count:decodeI64(row.state.count)});
  }));
}
// JSON emitted inside an inert application/json script; no raw closing tags.
export function encodeHandoff(data, build, registry) {
  const text = JSON.stringify(data);
  decodeHandoff(text,build,registry);
  return text.replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
}
// Only a build-owned registry can select executable code. Request data never supplies URLs.
export function createHydrator(document, build, registry) {
  const entries = new Map(registry);
  const mounted = new Map();
  let closed = false, mounting = false;
  return Object.freeze({
    hydrate(text) {
      if (closed || mounting) fail('closed or reentrant');
      const rows = decodeHandoff(text,build,entries);
      // Validate every root before any side effects.
      const roots = rows.map(row=>{
        const root = document.getElementById('atto-'+row.id);
        if (!root || mounted.has(row.id) || root.dataset.attoEntry !== row.entry ||
            document.querySelectorAll('#atto-'+row.id).length !== 1 ||
            typeof entries.get(row.entry) !== 'function') fail('missing, duplicate or mismatched root');
        return root;
      });
      const started = [];
      mounting = true;
      try {
        rows.forEach((row,i)=>{
          const controller = new AbortController();
          const slot = {controller,dispose:null};
          mounted.set(row.id,slot); started.push(row.id);
          const dispose = entries.get(row.entry)(roots[i],row.count,controller.signal);
          if (typeof dispose !== 'function') fail('synchronous disposer required');
          slot.dispose=dispose;
        });
      } catch (error) {
        for (const key of started.reverse()) retire(key);
        throw error;
      } finally { mounting=false; }
    },
    dispose() { if (mounting) fail('reentrant dispose'); if (closed) return; closed=true; for (const key of [...mounted.keys()].reverse()) retire(key); }
  });
  function retire(key) {
    const slot=mounted.get(key); if (!slot) return;
    mounted.delete(key); slot.controller.abort();
    try { slot.dispose?.(); } catch { /* cleanup other islands even if trusted adapter throws */ }
  }
}
