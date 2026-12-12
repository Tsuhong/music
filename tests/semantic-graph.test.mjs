import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildSemanticGraph, semanticSnapshot } from '../tools/build/semantic-graph.mjs';

const { outputFiles: [model] } = await build({
  entryPoints: [fileURLToPath(new URL('../web/components/pop/semantic/model.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'node', write: false,
});
const { focusNeighborhood, indexGraph, matchingAlbums, measureGraph, normalizeSearch, PointIndex } =
  await import('data:text/javascript;base64,' + Buffer.from(model.contents).toString('base64'));

const row = (id, ...descriptors) => ({ id, descriptors });
const node = (graph, id) => graph.nodes.find(entry => entry.id === id);

test('uses distinct album IDs, normalizes descriptor spelling representation and smooths Jaccard', () => {
  const albums = [
    ...Array.from({ length: 3 }, (_, i) => row('both-' + i, ' A ', 'a', 'b')),
    ...Array.from({ length: 5 }, (_, i) => row('a-' + i, 'A')),
    ...Array.from({ length: 3 }, (_, i) => row('b-' + i, 'b')),
    row('single', 'Once', 'ONE-OFF'), row('isolated', 'Éclat', 'e\u0301clat'), row('empty'),
  ];
  const graph = buildSemanticGraph(albums);
  assert.equal(node(graph, 'a').label, 'A');
  assert.equal(node(graph, 'a').albums.length, 8);
  assert.equal(node(graph, 'b').albums.length, 6);
  assert.deepEqual(graph.edges.find(([a, b]) => graph.nodes[a].id === 'a' && graph.nodes[b].id === 'b').slice(2),
    [3, 3 / 11, 3 / 22]);
  assert.equal(graph.edges.find(([a]) => graph.nodes[a].id === 'once')[4], .25);
  assert.deepEqual(node(graph, 'éclat').albums, ['isolated']);
  assert.equal(node(graph, 'éclat').community, null);
  assert.equal(normalizeSearch(' E\u0301CLAT '), 'éclat');
  assert.equal(graph.nodes.some(node => node.albums.includes('empty')), false);
  assert.deepEqual(buildSemanticGraph([...albums].reverse()), graph);
});

test('keeps empty graphs and isolated nodes valid and refreshes a portable incremental snapshot', () => {
  assert.deepEqual(buildSemanticGraph([]).nodes, []);
  const single = buildSemanticGraph([row('one', 'alone')]);
  assert.deepEqual(single.nodes[0], { id: 'alone', label: 'alone', albums: ['one'], community: null, x: 0, y: 0 });
  const albums = [row('a', 'soft', 'warm'), row('b', 'soft', 'warm'), row('c', 'distant', 'dreamy'), row('d', 'separate')];
  const first = buildSemanticGraph(albums);
  const snapshot = JSON.parse(JSON.stringify(semanticSnapshot(first)));
  assert.deepEqual(buildSemanticGraph(albums, snapshot), first);
  const news = buildSemanticGraph([...albums, row('new', 'warm', 'bright')], snapshot);
  assert.ok(node(news, 'bright').community);
  assert.ok(news.edges.some(([a, b]) => news.nodes[a].id === 'bright' && news.nodes[b].id === 'warm'));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(distance(node(news, 'bright'), node(news, 'warm')) < distance(node(news, 'bright'), node(news, 'separate')));
  assert.ok(distance(node(news, 'soft'), node(first, 'soft')) < 24);
  assert.equal(first.groups.find(group => group.id === node(first, 'warm').community).color,
    news.groups.find(group => group.id === node(news, 'warm').community).color);
  assert.equal(node(buildSemanticGraph(albums.slice(0, 2), snapshot), 'separate'), undefined);
});

test('applies global eligibility once and retains real two-hop paths without changing coordinates', () => {
  const graph = buildSemanticGraph([
    row('ab-1', 'a', 'b'), row('ab-2', 'a', 'b'), row('bc', 'b', 'c'), row('cd', 'c', 'd'), row('isolated', 'e'),
  ]);
  const indexed = indexGraph(graph);
  const eligible = new Set(['ab-1', 'bc', 'cd', 'isolated']);
  const measured = measureGraph(indexed, eligible);
  assert.deepEqual(measured.counts, [1, 2, 2, 1, 1]);
  assert.deepEqual([...matchingAlbums(indexed, eligible, ['a', 'c'], 'all')], []);
  assert.deepEqual([...matchingAlbums(indexed, eligible, ['a', 'b'], 'all')], ['ab-1']);
  assert.deepEqual([...matchingAlbums(indexed, eligible, ['a', 'c', 'c'], 'any')], ['ab-1', 'bc', 'cd']);
  assert.equal(matchingAlbums(indexed, eligible, [], 'all'), eligible);
  const one = focusNeighborhood(indexed, measured, 0, false);
  const two = focusNeighborhood(indexed, measured, 0, true);
  assert.deepEqual([...one.points.keys()], [0, 1]);
  assert.deepEqual([...two.points.keys()], [0, 1, 2]);
  assert.deepEqual([...two.visibleEdges].map(i => measured.edges[i].slice(0, 2)), [[0, 1], [1, 2]]);
  assert.deepEqual(measureGraph(indexed, new Set()).counts, [0, 0, 0, 0, 0]);
  assert.deepEqual(two.points.get(0), graph.nodes[0]);
});

test('generates and indexes thousands of labels across dense, sparse and isolated components', () => {
  const albums = [row('dense', ...Array.from({ length: 180 }, (_, i) => 'dense ' + i))];
  for (let i = 0; i < 2200; i++) albums.push(row('album ' + i, 'tag ' + i, ...(i % 5 ? ['cluster ' + (i % 40)] : [])));
  const graph = buildSemanticGraph(albums);
  assert.equal(graph.nodes.length, 2412);
  assert.equal(graph.edges.length, 180 * 179 / 2 + 1760);
  const isolated = graph.nodes.findIndex(node => node.id === 'tag 1000');
  const { x, y } = graph.nodes[isolated];
  const spatial = new PointIndex(graph.nodes);
  assert.ok(spatial.visible({ left: x - 1, right: x + 1, top: y - 1, bottom: y + 1 }).includes(isolated));
  assert.equal(graph.nodes[isolated].community, null);
  assert.deepEqual(semanticSnapshot(graph), semanticSnapshot(buildSemanticGraph(albums, semanticSnapshot(graph))));
});

