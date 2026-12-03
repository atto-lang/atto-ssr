// Build-time reference checker for already resolved, complete compiler facts.
// It does not parse Atto, infer effects or authenticate compiler output.
const roles = new Set(['server','client','shared']);
const idPattern = /^[a-z][a-z0-9_.-]{0,127}$(?![\s\S])/;
const deny = reason => { throw new TypeError('E_TARGET_GRAPH: '+reason); };
const validId = id => typeof id === 'string' && idPattern.test(id);
export function checkTargetGraph(nodes) {
  if (!Array.isArray(nodes) || nodes.length > 1024) deny('node limit');
  const graph = new Map();
  let edges = 0;
  for (const node of nodes) {
    if (!node || !validId(node.id) || !roles.has(node.role) || !Array.isArray(node.deps) || graph.has(node.id)) deny('invalid node');
    edges += node.deps.length;
    if (edges > 8192) deny('edge limit');
    const deps = new Set();
    for (const dep of node.deps) {
      if (!validId(dep) || deps.has(dep)) deny('invalid dependency');
      deps.add(dep);
    }
    graph.set(node.id,{role:node.role,deps});
  }
  // All edges are checked, including unreachable nodes and recursive SCCs.
  // A shared node can only reach shared; a role-specific node can only reach
  // its own role or shared. Induction on path length gives transitive isolation.
  for (const [id,node] of graph) for (const dep of node.deps) {
    const target = graph.get(dep);
    if (!target) deny('unresolved '+id+' -> '+dep);
    if (target.role !== 'shared' && target.role !== node.role) deny('cross-target '+id+' -> '+dep);
  }
  return true;
}
