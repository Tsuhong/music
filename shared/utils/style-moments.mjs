import { addMonths, calendarDay, dateBuckets, distribution, divergence, entropy, formatDay, listeningDomain, rankedGenres } from './listening-timeline.mjs';

/** @typedef {import('./listening-timeline.mjs').ListeningEvent} ListeningEvent */
/** @typedef {import('./listening-timeline.mjs').DateRange} DateRange */
/** @typedef {'dominant' | 'emerging' | 'shift' | 'discovery' | 'diversity' | 'manual'} MomentType */
/** @typedef {{start: number, end: number, count: number, shares: Record<string, number>}} Evidence */
/** @typedef {{id: string, type: MomentType, start: number, end: number, categories: string[], title: string, note: string | null, metrics: Record<string, number>, evidence: Evidence[], albumIds: string[], source: 'automatic' | 'manual'}} StyleMoment */
/** @typedef {{id: string, targetId: string | null, title: string | null, note: string | null, startsOn: string | null, endsOn: string | null, categories: string[], albumIds: string[], hidden: boolean}} StyleEdit */

export const styleThresholds = {
  monthEvents: 5,
  comparisonEvents: 15,
  emergingChange: 0.10,
  shiftDivergence: 0.10,
  shiftMoverChange: 0.05
};

/** @param {ListeningEvent[]} records @param {string[]} categories */
function examples(records, categories) {
  const counts = new Map(/** @type {[string, number][]} */ ([]));
  for (const event of records) {
    if (!categories.length || categories.some(genre => event.genres.includes(genre))) {
      counts.set(event.albumId, (counts.get(event.albumId) ?? 0) + 1);
    }
  }
  return [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).slice(0, 3);
}

/** @param {DateRange & {events: ListeningEvent[], weights: Map<string | null, number>}} window @param {string[]} categories */
function evidence(window, categories) {
  return { start: window.start, end: window.end, count: window.events.length,
    shares: Object.fromEntries(categories.map(genre => [genre, window.weights.get(genre) ?? 0])) };
}

/** @param {ListeningEvent[]} events @param {DateRange} [scope] @param {{label?: (key: string) => string, categoryName?: string}} [options] @returns {StyleMoment[]} */
export function analyzeStyleMoments(events, scope, { label = key => key, categoryName = '流派' } = {}) {
  const domain = listeningDomain(events);
  if (!domain) return [];
  const monthList = dateBuckets(events, domain, 'month')
    .filter(month => month.start === month.fullStart && month.end === month.fullEnd)
    .map(month => ({ ...month, weights: distribution(month.events) }));
  const eligible = monthList.filter(month => month.events.length >= styleThresholds.monthEvents);
  /** @type {StyleMoment[]} */
  const moments = [];
  for (const month of eligible) {
    const ranking = rankedGenres(month.weights);
    if (!ranking.length) continue;
    const share = ranking[0][1];
    const categories = ranking.filter(([, value]) => Math.abs(value - share) < 1e-10).map(([genre]) => genre);
    moments.push({
      id: 'dominant-' + formatDay(month.start), type: 'dominant', source: 'automatic',
      start: month.start, end: month.end, categories, metrics: { share }, evidence: [evidence(month, categories)],
      albumIds: examples(month.events, categories),
      title: categories.map(label).join('、') + (categories.length > 1 ? ' 並列該月聆聽佔比最高' : ' 是該月聆聽佔比最高的' + categoryName),
      note: null
    });
  }

  for (let i = 1; i < monthList.length; i++) {
    const before = monthList[i - 1], after = monthList[i];
    if (Math.min(before.events.length, after.events.length) < styleThresholds.monthEvents) continue;
    const rising = rankedGenres(after.weights).map(([genre, value]) => ({
      genre, change: value - (before.weights.get(genre) ?? 0)
    })).filter(({ change }) => change >= styleThresholds.emergingChange - 1e-10);
    if (!rising.length) continue;
    const categories = rising.map(({ genre }) => genre);
    moments.push({
      id: 'emerging-' + formatDay(after.start), type: 'emerging', source: 'automatic',
      start: before.start, end: after.end, categories, metrics: { maxIncrease: Math.max(...rising.map(item => item.change)) },
      evidence: [evidence(before, categories), evidence(after, categories)],
      albumIds: examples(after.events, categories), title: categories.map(label).join('、') + ' 的聆聽佔比上升', note: null
    });
  }

  const threeMonths = monthList.slice(2).map((last, i) => {
    const records = monthList.slice(i, i + 3).flatMap(month => month.events);
    return { start: monthList[i].start, end: last.end, events: records, weights: distribution(records) };
  });
  for (let i = 3; i < threeMonths.length - 1; i++) {
    const before = threeMonths[i - 3], after = threeMonths[i], follow = monthList[i + 3];
    if (before.events.length < styleThresholds.comparisonEvents || after.events.length < styleThresholds.comparisonEvents ||
      follow.events.length < styleThresholds.monthEvents) continue;
    const jsd = divergence(before.weights, after.weights);
    if (jsd < styleThresholds.shiftDivergence) continue;
    const movers = [...new Set([...rankedGenres(before.weights), ...rankedGenres(after.weights)].map(([genre]) => genre))]
      .map(genre => {
        const baseline = before.weights.get(genre) ?? 0;
        return { genre, change: (after.weights.get(genre) ?? 0) - baseline, sustained: (follow.weights.get(genre) ?? 0) - baseline };
      }).filter(({ change, sustained }) => Math.abs(change) >= styleThresholds.shiftMoverChange &&
        Math.sign(change) * sustained >= styleThresholds.shiftMoverChange)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.genre.localeCompare(b.genre, 'en'));
    if (!movers.length) continue;
    const growing = movers.filter(({ change }) => change > 0).slice(0, 2).map(({ genre }) => genre);
    const shrinking = movers.filter(({ change }) => change < 0).slice(0, 2).map(({ genre }) => genre);
    const categories = [...growing, ...shrinking];
    moments.push({
      id: 'shift-' + formatDay(after.start), type: 'shift', source: 'automatic',
      start: before.start, end: follow.end, categories, metrics: { jsd },
      evidence: [evidence(before, categories), evidence(after, categories), evidence(follow, categories)],
      albumIds: examples(after.events, growing.length ? growing : categories),
      title: [growing.length && growing.map(label).join('、') + ' 佔比上升', shrinking.length && shrinking.map(label).join('、') + ' 佔比下降'].filter(Boolean).join('，'),
      note: '比較連續且互不重疊的兩個三個月窗口，主要變化在緊隨其後的完整月份仍可觀察到。'
    });
  }

  const first = new Map(/** @type {[string, ListeningEvent][]} */ ([]));
  for (const event of events) {
    for (const genre of event.genres) if (!first.has(genre)) first.set(genre, event);
  }
  const recordsByDay = new Map(/** @type {[number, ListeningEvent[]][]} */ ([]));
  for (const event of events) {
    if (!recordsByDay.has(event.day)) recordsByDay.set(event.day, []);
    recordsByDay.get(event.day).push(event);
  }
  for (const [genre, event] of first) {
    const day = event.day, end = day + 1, records = recordsByDay.get(day);
    const category = [genre];
    // The category, rather than the date or the first album, identifies a discovery across imports.
    const key = [...genre].map(char => char.codePointAt(0).toString(36)).join('_');
    moments.push({
      id: 'discovery-' + key, type: 'discovery', source: 'automatic', start: day, end,
      categories: category, metrics: { matchingEvents: records.filter(record => record.genres.includes(genre)).length },
      evidence: [evidence({ start: day, end, events: records, weights: distribution(records) }, category)],
      albumIds: examples(records, category), title: '聆聽檔案中首次記錄 ' + label(genre), note: null
    });
  }

  const range = scope ?? domain;
  const diversity = eligible.filter(month => month.start >= range.start && month.end <= range.end && rankedGenres(month.weights).length)
    .map(month => ({ ...month, bits: entropy(month.weights) }));
  if (diversity.length > 1) {
    const maxBits = Math.max(...diversity.map(month => month.bits));
    const peaks = diversity.filter(month => Math.abs(month.bits - maxBits) < 1e-10);
    for (const peak of peaks) {
      const categories = rankedGenres(peak.weights).slice(0, 3).map(([genre]) => genre);
      moments.push({
        id: 'diversity-' + formatDay(peak.start), type: 'diversity', source: 'automatic',
        start: peak.start, end: peak.end, categories, metrics: { entropy: peak.bits, comparedMonths: diversity.length },
        evidence: diversity.map(month => evidence(month, month === peak ? categories : [])),
        albumIds: examples(peak.events, []), title: peaks.length > 1 ? '該月並列風格多樣性最高' : '該月風格多樣性最高',
        note: `比較 ${formatDay(range.start)} 至 ${formatDay(range.end - 1)} 內達到樣本門檻的完整月份。`
      });
    }
  }
  return moments.filter(event => event.start < range.end && event.end > range.start)
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id, 'en'));
}

/** @param {StyleMoment[]} automatic @param {StyleEdit[]} edits @param {DateRange} [scope] */
export function mergeStyleMoments(automatic, edits, scope) {
  const overrides = new Map(edits.filter(edit => edit.targetId).map(edit => [edit.targetId, edit]));
  const result = automatic.flatMap(moment => {
    const edit = overrides.get(moment.id);
    if (!edit) return [moment];
    if (edit.hidden) return [];
    return [{
      ...moment, source: /** @type {const} */ ('manual'),
      start: calendarDay(edit.startsOn) ?? moment.start,
      end: edit.endsOn ? calendarDay(edit.endsOn) + 1 : moment.end,
      title: edit.title ?? moment.title, note: edit.note ?? moment.note,
      categories: edit.categories.length ? edit.categories : moment.categories,
      albumIds: edit.albumIds.length ? edit.albumIds : moment.albumIds
    }];
  });
  for (const edit of edits) {
    if (edit.targetId || edit.hidden) continue;
    const start = calendarDay(edit.startsOn), end = calendarDay(edit.endsOn);
    if (start === null || end === null || end < start || !edit.title) continue;
    result.push({
      id: 'manual-' + edit.id, type: 'manual', source: 'manual', start, end: end + 1, title: edit.title,
      note: edit.note, categories: edit.categories, albumIds: edit.albumIds, metrics: {}, evidence: []
    });
  }
  return result.filter(event => event.end > event.start && (!scope || event.start < scope.end && event.end > scope.start))
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id, 'en'));
}
