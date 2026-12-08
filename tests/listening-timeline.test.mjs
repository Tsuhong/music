import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateListening, calendarDay as day, dateBuckets, divergence, distribution, entropy, formatDay,
  grainFor, listeningDomain, listeningEvents, panWindow, recentYear, resizeWindow, timelineSeries, zoomWindow
} from '../shared/utils/listening-timeline.mjs';
import { centeredBounds, strataSegments, streamScale, thicknessAt } from '../shared/utils/liquid-strata.mjs';
import { analyzeStyleMoments, mergeStyleMoments } from '../shared/utils/style-moments.mjs';
import { defaults, validateDatabase, catalog } from '../shared/schemas/music.mjs';

const records = (id, genres, dates, descriptors = genres) => ({
  id, genres, descriptors, listening: dates.map((listenedOn, i) => ({ id: id + '-' + i, listenedOn }))
});
const range = (start, end) => ({ start: day(start), end: day(end) });
const approx = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-10, actual + ' ≠ ' + expected);

test('按公历聚合真实事件，保留空桶、闰日和截断区间', () => {
  const events = listeningEvents([
    records('a', ['Ambient'], ['2023-12-31', '2024-02-29', '2024-02-29', '2023-02-29', null, '2024-2-29']),
    records('b', [], ['2024-03-01'])
  ]);
  assert.equal(events.length, 4);
  assert.equal(listeningDomain([]), null);
  const monthly = dateBuckets(events, listeningDomain(events), 'month');
  assert.deepEqual(monthly.map(bucket => bucket.events.length), [1, 0, 2, 1]);
  assert.equal(formatDay(monthly[0].fullStart), '2023-12-01');
  assert.equal(formatDay(monthly[0].start), '2023-12-31');
  assert.equal(formatDay(monthly[3].fullEnd), '2024-04-01');
  const weekly = dateBuckets(events, range('2024-02-29', '2024-03-01'), 'week');
  assert.equal(weekly.length, 1);
  assert.equal(formatDay(weekly[0].fullStart), '2024-02-26');
  assert.equal(formatDay(weekly[0].fullEnd), '2024-03-04');
  assert.equal(weekly[0].events.length, 2);
  assert.equal(dateBuckets(events, range('2024-02-29', '2024-03-01'), 'day').length, 1);
});

test('重叠类别保留实际计数，Other 和 Unknown 共同构成分母', () => {
  const events = listeningEvents([
    records('a', ['A', 'A', 'B', 'C'], ['2024-02-29', '2024-02-29'], ['x', 'y', 'y']),
    records('b', [], ['2024-02-29'], [])
  ]);
  const buckets = dateBuckets(events, range('2024-02-28', '2024-03-01'), 'day');
  const [, relative] = aggregateListening(buckets, timelineSeries(['A'], true), 'genres', true);
  assert.deepEqual(relative.values.map(row => row.count), [2, 2, 1]);
  assert.deepEqual(relative.values.map(row => row.albumIds), [['a'], ['a'], ['b']]);
  const weights = relative.values.map(row => row.weight);
  approx(weights[0], 2 / 9);
  approx(weights[1], 4 / 9);
  approx(weights.reduce((a, b) => a + b), 1);
  approx(distribution(events).get('A'), weights[0]);
  const [empty, absolute] = aggregateListening(buckets, timelineSeries(['x', 'y']), 'descriptors', false);
  assert.ok(empty.values.every(row => row.thickness === 0));
  assert.deepEqual(absolute.values.map(row => row.count), [2, 2]);
  approx(absolute.values[1].thickness, Math.log1p(2));
  const [, tags] = aggregateListening(buckets, timelineSeries(['x'], true), 'descriptors', true);
  for (const value of tags.values) approx(value.weight, 1 / 3);
});

test('平移与放缩约束边界并保持窗口有效', () => {
  const domain = range('2019-07-18', '2026-03-01');
  const window = recentYear(domain), length = window.end - window.start;
  assert.equal(formatDay(window.start), '2025-03-01');
  assert.deepEqual(panWindow(domain, window, 123), window);
  const first = panWindow(domain, window, -99999);
  assert.equal(first.start, domain.start);
  assert.equal(first.end - first.start, length);
  const zoomed = zoomWindow(domain, window, 0.5, 1);
  assert.equal(zoomed.end, window.end);
  assert.equal(zoomed.end - zoomed.start, Math.round(length / 2));
  assert.deepEqual(zoomWindow(domain, window, 999, 0), domain);
  assert.equal(resizeWindow(domain, window, 'end', domain.start).end, window.start + 1);
  assert.equal(resizeWindow(domain, window, 'start', domain.end).start, window.end - 1);
  assert.equal(grainFor(32, 'day'), 'day');
  assert.equal(grainFor(34, 'day'), 'week');
  assert.equal(grainFor(30, 'week'), 'week');
  assert.equal(grainFor(28, 'week'), 'day');
  assert.equal(grainFor(length), 'month');
  assert.equal(grainFor(domain.end - domain.start), 'year');
  const one = { start: domain.start, end: domain.start + 1 };
  assert.deepEqual(recentYear(one), one);
  assert.deepEqual(zoomWindow(one, one, 0.01, 0.5), one);
});

const strata = matrix => matrix.map((row, i) => ({
  start: i, end: i + 1,
  values: row.map(thickness => ({ thickness, count: Number(thickness > 0), weight: thickness, albumIds: [] }))
}));

test('绝对厚度的 PCHIP 不过冲，且空段无色带', () => {
  const periods = strata([[0, 8], [1, 2], [8, 1], [0, 0], [3, 9]]);
  const segments = strataSegments(periods);
  for (const [i, period] of periods.entries()) {
    thicknessAt(segments, i + 0.5).forEach((value, j) => approx(value, period.values[j].thickness));
  }
  for (const [i, segment] of segments.entries()) {
    for (let k = 0; k <= 10; k++) {
      if (i < segments.length - 1 && k === 10) continue;
      const values = thicknessAt(segments, segment.x0 + (segment.x1 - segment.x0) * k / 10);
      const edges = centeredBounds(values);
      assert.ok(edges.every((y, j) => j === 0 || y <= edges[j - 1]));
      assert.ok(values.reduce((total, value) => total + value, 0) <= streamScale(periods) + 1e-10);
      values.forEach((value, j) => {
        const [start, , , end] = segment.controls[j];
        assert.ok(value >= Math.min(start, end) - 1e-10 && value <= Math.max(start, end) + 1e-10);
      });
    }
  }
  assert.deepEqual(thicknessAt(segments, 3.2), [0, 0]);
});

test('构成模式的有记录区间从边到边保持总厚度 100%', () => {
  const segments = strataSegments(strata([[1, 0], [0.4, 0.6], [0, 0], [0, 1]]), true);
  for (let i = 0; i <= 40; i++) {
    const at = i / 10;
    approx(thicknessAt(segments, at).reduce((sum, value) => sum + value, 0), at >= 2 && at < 3 ? 0 : 1);
  }
});

test('风格分析覆盖并列、探索、窗口变化、持续转向与统计范围', () => {
  const dates = (month, length) => Array.from({ length }, (_, i) =>
    '2024-' + String(month).padStart(2, '0') + '-' + String(i + 1).padStart(2, '0'));
  const events = listeningEvents([
    records('ambient', ['Ambient'], [1, 2, 3].flatMap(month => dates(month, 10))),
    records('drone', ['Drone'], [4, 5, 6, 7].flatMap(month => dates(month, 10))),
    records('ties', ['Drone', 'Ambient'], dates(8, 8)),
    records('end', [], ['2024-09-02'])
  ]);
  approx(entropy(new Map([['A', 0.5], ['B', 0.5], ['C', 0]])), 1);
  approx(divergence(new Map([['A', 1]]), new Map([['B', 1]])), 1);
  const moments = analyzeStyleMoments(events);
  const shift = moments.find(item => item.id === 'shift-2024-04-01');
  assert.ok(shift);
  assert.deepEqual(shift.evidence.map(item => item.count), [30, 30, 10]);
  assert.deepEqual(shift.categories, ['Drone', 'Ambient']);
  approx(shift.metrics.jsd, 1);
  assert.ok(moments.some(item => item.id === 'emerging-2024-04-01'));
  const dominant = moments.find(item => item.id === 'dominant-2024-08-01');
  assert.deepEqual(dominant.categories, ['Ambient', 'Drone']);
  assert.equal(dominant.evidence[0].count, 8);
  assert.ok(moments.some(item => item.id === 'diversity-2024-08-01'));
  assert.ok(!moments.some(item => item.id === 'dominant-2024-09-01'));
  const discovery = moments.filter(item => item.type === 'discovery');
  assert.equal(discovery.length, 2);
  assert.equal(discovery[1].albumIds[0], 'drone');
  assert.ok(!analyzeStyleMoments(events, range('2024-05-01', '2024-09-01')).some(item => item.type === 'discovery'));
  assert.ok(!analyzeStyleMoments(events.slice(0, 2)).some(item => item.type !== 'discovery'));
  const partial = events.filter(item => item.day < day('2024-07-12'));
  assert.ok(!analyzeStyleMoments(partial).some(item => item.id === 'shift-2024-04-01'));
  assert.deepEqual(analyzeStyleMoments(events.map(event => ({ ...event, genres: [] }))), []);
});

test('人工标注、自动覆盖和隐藏随重算保留，旧库可读取', () => {
  const events = listeningEvents([records('album', ['Test'], ['2024-03-01'])]);
  const [discovery] = analyzeStyleMoments(events);
  const row = { ...defaults('pop/style-moments'), id: 'edit', targetId: discovery.id, hidden: true, locks: [], fieldSources: {} };
  const db = Object.fromEntries(Object.keys(catalog).filter(kind => kind !== 'pop/style-moments').map(kind => [kind, []]));
  assert.deepEqual(validateDatabase(db), []);
  db['pop/style-moments'] = [row];
  assert.deepEqual(validateDatabase(db), []);
  assert.deepEqual(mergeStyleMoments([discovery], [row]), []);
  const extended = analyzeStyleMoments(listeningEvents([records('album', ['Test'], ['2024-02-28', '2024-03-01'])]));
  assert.equal(extended[0].id, discovery.id);
  const edited = mergeStyleMoments(extended, [{ ...row, hidden: false, title: '人工文案' }]);
  assert.equal(edited[0].title, '人工文案');
  assert.equal(edited[0].source, 'manual');
  assert.equal(edited[0].evidence[0].count, 1);
  const manual = { ...row, targetId: null, title: '日记', hidden: false, startsOn: '2024-03-01', endsOn: '2024-03-02' };
  assert.equal(mergeStyleMoments([], [manual])[0].id, 'manual-edit');
  assert.equal(mergeStyleMoments([], [manual], range('2024-03-03', '2024-03-04')).length, 0);
  assert.ok(validateDatabase({ ...db, 'pop/style-moments': [row, { ...row, id: 'second' }] }).length);
});

