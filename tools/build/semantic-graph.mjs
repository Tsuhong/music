import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { association, descriptorKey } from '../../shared/utils/semantic-descriptors.mjs';
import { communities } from './semantic-communities.mjs';
import { layOut, layoutVersion, seedOf } from './semantic-layout.mjs';

export const semanticConfig = Object.freeze({ schema: 1, layoutVersion, smoothing: 3 });
export const snapshotPath = workspace => join(workspace, 'tools', 'build', 'semantic-layout.snapshot.json');

export function readSemanticSnapshot(workspace) {
  const path = snapshotPath(workspace);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
}

function catalogIndex(albums) {
  const labels = new Map();
  const byAlbum = new Map();
  for (const { id, descriptors } of [...albums].sort((a, b) => a.id < b.id ? -1 : Number(a.id > b.id))) {
    const unique = byAlbum.get(id) ?? new Set();
    for (const raw of descriptors) {
      const label = raw.trim();
      const key = descriptorKey(label);
      if (!key) continue;
      if (!labels.has(key)) labels.set(key, { id: key, label, albums: [] });
      if (!unique.has(key)) labels.get(key).albums.push(id);
      unique.add(key);
    }
    if (unique.size) byAlbum.set(id, unique);
  }
  const keys = [...labels.keys()].sort();
  return { nodes: keys.map(key => labels.get(key)), byAlbum, index: new Map(keys.map((key, i) => [key, i])) };
}

function coOccurrences(nodes, byAlbum, index, smoothing) {
  const pairs = nodes.map(() => new Map());
  for (const tags of byAlbum.values()) {
    const indices = [...tags].map(key => index.get(key)).sort((a, b) => a - b);
    for (let i = 0; i < indices.length; i++) {
      const row = pairs[indices[i]];
      for (let j = i + 1; j < indices.length; j++) {
        const b = indices[j];
        row.set(b, (row.get(b) ?? 0) + 1);
      }
    }
  }
  return pairs.flatMap((row, a) => [...row].map(([b, shared]) => ({
    a, b, shared, ...association(shared, nodes[a].albums.length, nodes[b].albums.length, smoothing),
  }))).sort((a, b) => b.weight - a.weight || a.a - b.a || a.b - b.b);
}

function describeCommunities(nodes, edges, snapshot) {
  const memberships = communities(nodes.length, edges);
  const groups = new Map();
  const centrality = nodes.map(() => 0);
  for (const { a, b, weight } of edges) {
    if (memberships[a] !== memberships[b]) continue;
    centrality[a] += weight;
    centrality[b] += weight;
  }
  for (const [i, group] of memberships.entries()) {
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(i);
  }
  const old = new Map();
  snapshot?.groups.forEach(({ color, members }, group) => {
    for (const id of members) old.set(id, { group, color });
  });
  const matches = [];
  const descriptions = [];
  for (const members of groups.values()) {
    if (members.length === 1) continue;
    const ranked = [...members].sort((a, b) =>
      nodes[b].albums.length - nodes[a].albums.length || centrality[b] - centrality[a] || a - b);
    const id = nodes[members[0]].id;
    const group = {
      id, label: ranked.slice(0, 3).map(i => nodes[i].label).join(' · '),
      color: -1, members,
    };
    const overlaps = new Map();
    for (const i of members) {
      nodes[i].community = id;
      const previous = old.get(nodes[i].id);
      if (previous) overlaps.set(previous.group, (overlaps.get(previous.group) ?? 0) + 1);
    }
    for (const [previous, count] of overlaps) {
      const prior = snapshot.groups[previous];
      matches.push({ group, previous, color: prior.color, score: count / (members.length + prior.members.length - count) });
    }
    descriptions.push(group);
  }
  const used = new Set();
  for (const { group, previous, color } of matches.sort((a, b) => b.score - a.score)) {
    if (group.color !== -1 || used.has(previous)) continue;
    group.color = color;
    used.add(previous);
  }
  const palette = Array.from({ length: 6 }, () => 0);
  for (const group of descriptions) if (group.color >= 0) palette[group.color]++;
  for (const group of descriptions) {
    if (group.color !== -1) continue;
    const start = Math.floor(seedOf(group.id) * palette.length);
    group.color = palette.indexOf(Math.min(...palette), start);
    if (group.color === -1) group.color = palette.indexOf(Math.min(...palette));
    palette[group.color]++;
  }
  return descriptions;
}

export function buildSemanticGraph(albums, previous) {
  const { schema, smoothing } = semanticConfig;
  const { nodes, byAlbum, index } = catalogIndex(albums);
  const fingerprint = createHash('sha256').update(JSON.stringify([semanticConfig, nodes])).digest('hex');
  const snapshot = previous?.version === layoutVersion ? previous : undefined;
  const edges = coOccurrences(nodes, byAlbum, index, smoothing);
  const groups = describeCommunities(nodes, edges, snapshot);
  const old = new Map(snapshot?.points);
  const points = snapshot?.fingerprint === fingerprint && nodes.every(node => old.has(node.id))
    ? nodes.map(node => old.get(node.id)) : layOut(nodes, edges, groups, old);
  return {
    schema, smoothing, fingerprint,
    nodes: nodes.map((node, i) => ({ ...node, community: node.community ?? null, x: points[i][0], y: points[i][1] })),
    // Edges use node indices. Order is descending by full-catalogue weight.
    edges: edges.map(({ a, b, shared, jaccard, weight }) => [a, b, shared, jaccard, weight]),
    groups,
  };
}

export function semanticSnapshot(graph) {
  return {
    version: layoutVersion, fingerprint: graph.fingerprint,
    points: graph.nodes.map(({ id, x, y }) => [id, [x, y]]),
    groups: graph.groups.map(({ color, members }) => ({ color, members: members.map(i => graph.nodes[i].id) })),
  };
}

