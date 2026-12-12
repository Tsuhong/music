// Weighted undirected Louvain. Aggregation retains internal weights as self-loops.
export function communities(size, edges) {
  let graph = Array.from({ length: size }, () => new Map());
  const add = (rows, a, b, w) => rows[a].set(b, (rows[a].get(b) ?? 0) + w);
  for (const { a, b, weight } of edges) {
    add(graph, a, b, weight);
    add(graph, b, a, weight);
  }
  let membership = Array.from({ length: size }, (_, i) => i);
  while (graph.length) {
    const degrees = graph.map(row => [...row.values()].reduce((sum, w) => sum + w, 0));
    const total = degrees.reduce((sum, degree) => sum + degree, 0);
    if (!total) break;
    const group = degrees.map((_, i) => i);
    const strengths = [...degrees];
    // Stable index order is derived from the normalized descriptor keys.
    for (let pass = 0; pass < 50; pass++) {
      let moved = false;
      for (let i = 0; i < group.length; i++) {
        const previous = group[i];
        const degree = degrees[i];
        if (!degree) continue;
        const links = new Map();
        for (const [neighbor, weight] of graph[i]) {
          if (neighbor === i) continue;
          const target = group[neighbor];
          links.set(target, (links.get(target) ?? 0) + weight);
        }
        strengths[previous] -= degree;
        let best = previous;
        let bestGain = (links.get(previous) ?? 0) - degree * strengths[previous] / total;
        for (const [target, weight] of links) {
          const gain = weight - degree * strengths[target] / total;
          if (gain <= bestGain + 1e-12) continue;
          best = target;
          bestGain = gain;
        }
        strengths[best] += degree;
        group[i] = best;
        moved ||= best !== previous;
      }
      if (!moved) break;
    }
    const compact = new Map();
    const next = group.map(id => {
      if (!compact.has(id)) compact.set(id, compact.size);
      return compact.get(id);
    });
    membership = membership.map(id => next[id]);
    if (compact.size === graph.length) break;
    const merged = Array.from({ length: compact.size }, () => new Map());
    graph.forEach((row, a) => {
      for (const [b, weight] of row) add(merged, next[a], next[b], weight);
    });
    graph = merged;
  }
  return membership;
}

