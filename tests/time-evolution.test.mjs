import test from 'node:test';
import assert from 'node:assert/strict';
import { unclassifiedId } from '../shared/utils/genre-collection.mjs';
import { calendarDay, dateBuckets, listeningDomain } from '../shared/utils/listening-timeline.mjs';
import { strataSegments, streamScale, thicknessAt, centeredBounds } from '../shared/utils/liquid-strata.mjs';
import { analyzeStyleMoments, mergeStyleMoments } from '../shared/utils/style-moments.mjs';
import {
  categoryScope, evolutionBuckets, evolutionIndex, familyStyleMoments, otherCategory, recordedListening, releaseBuckets,
  releaseRecords, unknownCategory,
} from '../shared/utils/time-evolution.mjs';

const family = (id, name, color, order) => ({ id, name, color, order });
const genre = (id, name, familyIds, aliases = []) => ({ id, name, familyIds, aliases, status: familyIds.length ? 'confirmed' : 'pending' });
const taxonomy = {
  families: [{ ...family('jazz', 'Jazz', '#88bbef', 2), zh: '爵士樂' }, family('funk', 'Funk', '#af9f55', 1), family('unused', 'Unused', '#8899aa', 3)],
  genres: [{ ...genre('jazz-funk', 'Jazz-Funk', ['jazz', 'funk'], ['Jazz Funk']), zh: '爵士放克' }, genre('bop', 'Bop', ['jazz'])],
};
const album = (id, genres, info = {}) => ({ id, genres, artist: null, year: 2000, userRating: null, descriptors: [], ...info });
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} vs ${expected}`);
const examples = [
  album('mixed', ['Jazz Funk', 'Jazz-Funk', 'Bop'], { descriptors: ['Warm', ' warm ', 'deep', 'late'], listening: [
    { id: 'a', listenedOn: '2023-12-31' }, { id: 'b', listenedOn: '2024-01-01' }, { id: 'c', listenedOn: '2024-01-01' },
    { id: 'bad', listenedOn: '2024-02-30' }, { id: 'timestamp', listenedOn: '2024-02-15T23:00:00-08:00' },
  ] }),
  album('pending', ['Bop', 'Unmapped'], { year: null, releaseDate: '2000-02-29', descriptors: ['warm'], listeningDate: '2024-01-02' }),
  album('missing', [], { year: 2002, listeningDate: '2024-03-02' }),
  album('date-missing', [], { year: 10000, releaseDate: '2000-02-30' }),
];
const index = evolutionIndex(examples, taxonomy);

test('taxonomy uses aliases and unique memberships, retaining pending genres alongside known families', () => {
  assert.deepEqual(index.options.family.map(item => item.key), ['funk', 'jazz', 'unused', unclassifiedId, unknownCategory.key]);
  assert.equal(index.options.family.find(item => item.key === 'unused').count, 0);
  assert.deepEqual(index.memberships.get('mixed'), { family: ['jazz', 'funk'], genre: ['jazz-funk', 'bop'], descriptor: ['warm', 'deep', 'late'] });
  assert.deepEqual(index.memberships.get('pending').family, ['jazz', unclassifiedId]);
  assert.ok(index.options.genre.find(item => item.key === 'raw:unmapped'));
  assert.deepEqual(index.children.get('funk').map(item => item.key), ['jazz-funk']);
  assert.equal(index.options.family[1].color, '#88bbef');
  assert.equal(index.options.family[1].label, 'Jazz');
  assert.deepEqual(index.options.family[1].aliases, []);
  assert.deepEqual(index.children.get('funk')[0].aliases, ['Jazz Funk']);
  const reversed = evolutionIndex([...examples].reverse(), taxonomy);
  assert.deepEqual(reversed.options.genre.map(item => item.color), index.options.genre.map(item => item.color));
  assert.deepEqual(reversed.children.get('jazz').map(item => item.color), index.children.get('jazz').map(item => item.color));
});

test('release years stay consecutive, use valid metadata only, and share raw overlapping counts', () => {
  const records = releaseRecords(examples);
  const buckets = releaseBuckets(records, listeningDomain(records), 1);
  assert.deepEqual(buckets.map(({ start, events }) => [start, events.length]), [[2000, 2], [2001, 0], [2002, 1]]);
  const categories = categoryScope(index, 'family', null);
  const linear = evolutionBuckets(buckets, index.options.family, categories, 'linear');
  assert.deepEqual(linear[0].values.map(item => item.thickness), [1, 2, 0, 1, 0]);
  assert.equal(linear[0].total, 2);
  assert.deepEqual(evolutionBuckets(buckets, index.options.family, categories, 'log')[0].values.map(item => item.thickness),
    [Math.log1p(1), Math.log1p(2), 0, Math.log1p(1), 0]);
});

test('fractional composition preserves the full denominator across selections and the family drill changes the record scope', () => {
  const records = releaseRecords(examples);
  const buckets = releaseBuckets(records, listeningDomain(records), 1);
  const jazz = index.options.family.find(item => item.key === 'jazz');
  const series = [jazz, otherCategory, unknownCategory];
  const family = evolutionBuckets(buckets, series, categoryScope(index, 'family', null), 'composition');
  assert.deepEqual(family.map(period => period.values.map(item => item.weight)), [[0.5, 0.5, 0], [0, 0, 0], [0, 0, 1]]);
  assert.deepEqual(family[0].values.map(item => item.count), [2, 2, 0]);
  const tag = index.options.descriptor.find(item => item.key === 'warm');
  const tags = evolutionBuckets(buckets, [tag, otherCategory, unknownCategory], categoryScope(index, 'descriptor', null), 'composition');
  closeTo(tags[0].values[0].weight, (1 + 1 / 3) / 2);
  closeTo(tags[0].values[1].weight, (2 / 3) / 2);
  assert.equal(tags[0].values[1].count, 1);
  const funk = categoryScope(index, 'family', 'funk');
  const drill = evolutionBuckets(releaseBuckets(records.filter(record => funk(record.albumId).length), listeningDomain(records), 1),
    [...index.children.get('funk'), otherCategory], funk, 'composition');
  assert.equal(drill[0].total, 1);
  assert.deepEqual(drill[0].values[0], { count: 1, albumIds: ['mixed'], weight: 1, thickness: 1 });
});

test('individual listening entries retain calendar dates, partial buckets, and unique album IDs', () => {
  const events = recordedListening(examples);
  assert.deepEqual(events.map(event => event.day), ['2023-12-31', '2024-01-01', '2024-01-01', '2024-01-02', '2024-03-02'].map(calendarDay));
  const buckets = dateBuckets(events, listeningDomain(events), 'month');
  assert.deepEqual(buckets.map(bucket => bucket.events.length), [1, 3, 0, 1]);
  assert.equal(buckets[0].start, calendarDay('2023-12-31'));
  assert.equal(buckets[0].fullStart, calendarDay('2023-12-01'));
  assert.equal(buckets[3].end, calendarDay('2024-03-03'));
  const [jazz] = index.options.family.filter(entry => entry.key === 'jazz');
  const result = evolutionBuckets(buckets, [jazz], categoryScope(index, 'family', null), 'log');
  assert.equal(result[1].values[0].count, 3);
  assert.deepEqual(result[1].values[0].albumIds, ['mixed', 'pending']);
});

test('composition draws uninterrupted unit thickness in populated runs and leaves empty periods blank', () => {
  const events = recordedListening(examples);
  const buckets = dateBuckets(events, listeningDomain(events), 'month');
  const series = [...index.options.family, otherCategory];
  const categories = categoryScope(index, 'family', null);
  const result = evolutionBuckets(buckets, series, categories, 'composition');
  const curves = strataSegments(result, true);
  for (const period of result) for (let i = 0; i < 12; i++) {
    const values = thicknessAt(curves, period.start + (period.end - period.start) * i / 12);
    const edges = centeredBounds(values);
    assert.ok(edges.every((edge, j) => j === 0 || edge <= edges[j - 1]));
    closeTo(values.reduce((sum, value) => sum + value, 0), Number(period.total > 0));
  }
  const counts = evolutionBuckets(buckets, series, categories, 'log');
  assert.ok(streamScale(counts) >= streamScale(counts.slice(1, 3)));
});

test('chronicle uses full family memberships and preserves manual and hidden overrides', () => {
  const events = recordedListening(examples);
  const legacy = analyzeStyleMoments(events).find(event => event.type === 'discovery' && event.categories.includes('Bop'));
  const moments = familyStyleMoments(events, index, undefined, [legacy.id]);
  const funk = moments.find(event => event.type === 'discovery' && event.categories.includes('family:funk'));
  assert.ok(funk.title.includes('聆聽檔案中首次記錄 Funk'));
  closeTo(funk.evidence[0].shares['family:funk'], 0.5);
  const edit = { id: 'manual-1', title: null, note: null, categories: [], albumIds: [], startsOn: null, endsOn: null, hidden: false };
  const merged = mergeStyleMoments(moments, [
    { ...edit, targetId: legacy.id, title: 'Earlier annotation' },
    { ...edit, targetId: funk.id, hidden: true },
    { ...edit, id: 'standalone', targetId: null, startsOn: '2024-01-01', endsOn: '2024-01-01', title: 'Manual event' },
  ]);
  assert.equal(merged.find(event => event.id === legacy.id).title, 'Earlier annotation');
  assert.ok(!merged.some(event => event.id === funk.id));
  assert.ok(merged.some(event => event.title === 'Manual event' && event.source === 'manual'));
});
