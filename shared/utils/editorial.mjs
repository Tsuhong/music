export const reviewKinds = ['pop/albums', 'classical/works', 'classical/recordings', 'classical/releases'];
export const sectionKinds = { albums: ['pop/albums', 'classical/releases'], tracks: ['pop/tracks'] };
export const categories = { modern: '現代音樂', classical: '古典音樂', mixed: '跨類別', essay: '音樂隨筆' };
export const roles = { primary: '主要對象', comparison: '比較對象', reference: '參考對象' };
export const editorialTables = ['editorial/reviews', 'editorial/quarters', 'editorial/selections', 'pop/tracks'];
export const emptyEditorialPath = '~empty';
export const musicKey = ({ kind, id }) => kind + '/' + id;
export const managedImage = value => typeof value === 'string' && /^\/covers\/editorial\/[a-f0-9]{64}\.webp$/.test(value);
export const reviewSlug = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 100;
export const compareReviews = (a, b) => b.writtenOn.localeCompare(a.writtenOn) ||
  b.publishedOn.localeCompare(a.publishedOn) || a.id.localeCompare(b.id);

/** @typedef {{firstSelectionId: string, title: string, recommendationMarkdown: string | null}} QuarterGroup */

/**
 * @template T
 * @param {T[]} selections
 * @param {QuarterGroup[] | undefined} groups
 * @param {(selection: T) => string} selectionId
 * @returns {{heading: QuarterGroup | undefined, selections: T[]}[]}
 */
export function groupQuarterSelections(selections, groups, selectionId) {
  const starts = new Map(groups?.map(group => [group.firstSelectionId, group]));
  const parts = [];
  let part;
  for (const selection of selections) {
    const heading = starts.get(selectionId(selection));
    if (!part || heading) {
      part = { heading, selections: [] };
      parts.push(part);
    }
    part.selections.push(selection);
  }
  return parts;
}
