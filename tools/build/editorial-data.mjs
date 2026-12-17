import { compareReviews, musicKey } from '../../shared/utils/editorial.mjs';
import { markdownText, readingMinutes, reviewExcerpt } from '../../shared/utils/markdown.mjs';
import { compareSeasons, seasonInfo } from '../../shared/utils/seasons.mjs';
import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { assetRefs } from '../storage/editorial-assets.mjs';

export function editorialData(db, albums, classical, exportAsset, output) {
  for (const ref of assetRefs(db)) exportAsset(ref);
  const music = new Map();
  function add(kind, { id, title }, fields) {
    music.set(musicKey({ kind, id }), { kind, id, title, ...fields });
  }
  for (const album of albums) add('pop/albums', album, {
    artist: album.artist, year: album.year, genres: album.genres, durationSeconds: album.durationSeconds,
    cover: album.hasCover ? album.cover : null, links: Object.values(album.links).filter(Boolean)
  });
  const composers = new Map(classical.composers.map(row => [row.id, row.name]));
  for (const work of classical.works) add('classical/works', work, { artist: composers.get(work.composerId) ?? work.composerName, year: work.year });
  for (const recording of classical.recordings) {
    const artists = [...recording.performers, recording.conductor, recording.ensemble];
    add('classical/recordings', recording, {
      artist: [...new Set(artists.filter(Boolean))].join('、'), year: Number(recording.recordedOn?.slice(0, 4)) || null,
      composers: [...new Set(recording.workIds.map(id => music.get('classical/works/' + id)?.artist).filter(Boolean))]
    });
  }
  for (const release of classical.releases) {
    const recordings = release.recordingIds.map(id => music.get('classical/recordings/' + id));
    add('classical/releases', release, {
      artist: [...new Set(recordings.map(row => row.artist).filter(Boolean))].join(' / '),
      composers: [...new Set(recordings.flatMap(row => row.composers))],
      year: Number(release.releasedOn?.slice(0, 4)) || null, cover: release.cover
    });
  }
  const tracks = (db['pop/tracks'] ?? []).map(({ id, title, artist, releaseYear, albumId, durationSeconds, cover, links }) => {
    const album = music.get('pop/albums/' + albumId);
    const data = { artist, year: releaseYear, durationSeconds, cover: cover ?? album?.cover ?? null, links,
      album: album ? { id: album.id, title: album.title } : null };
    add('pop/tracks', { id, title }, data);
    return music.get('pop/tracks/' + id);
  });
  output('tracks.json', tracks);

  const reverse = {};
  const reverseFor = key => reverse[key] ??= { reviews: [], quarters: [] };
  const search = {}, reviewLinks = new Map();
  const reviews = [...(db['editorial/reviews'] ?? [])].sort(compareReviews).map(row => {
    const { id, slug, writtenOn, publishedOn, updatedAt, category, bodyMarkdown } = row;
    const title = traditionalChinese(row.title);
    const subtitle = traditionalChinese(row.subtitle);
    const tags = row.tags.map(traditionalChinese);
    const plain = markdownText(bodyMarkdown);
    const link = { slug, title };
    reviewLinks.set(id, link);
    const relatedMusic = row.relatedMusic.map(ref => {
      const key = musicKey(ref);
      reverseFor(key).reviews.push(link);
      return { ...music.get(key), role: ref.role ?? null };
    });
    const primary = relatedMusic.find(item => item.role === 'primary') ?? relatedMusic[0];
    const cover = row.cover ?? primary?.cover ?? null;
    const index = { slug, title, subtitle, writtenOn, publishedOn, category, tags, cover,
      excerpt: traditionalChinese(row.excerpt ?? reviewExcerpt(plain)), minutes: readingMinutes(plain),
      relatedMusic: relatedMusic.map(({ kind, id, title, artist, role }) => ({ kind, id, title, artist, role })) };
    search[slug] = [...new Set([plain, traditionalChinese(plain), row.title, row.subtitle, row.excerpt, ...row.tags].filter(Boolean))].join('\n');
    output('reviews/' + slug + '.json', { ...index, bodyMarkdown, coverCaption: row.cover ? traditionalChinese(row.coverCaption) : null, updatedAt, relatedMusic });
    return index;
  });
  output('reviews.json', reviews);
  output('reviews-search.json', search);

  const selections = Map.groupBy(db['editorial/selections'] ?? [], row => row.quarterId);
  const quarters = [...(db['editorial/quarters'] ?? [])].sort((a, b) => compareSeasons(a.id, b.id))
    .map(({ id, title, introduction, groups, publishedOn, updatedAt }) => {
      const info = seasonInfo(id);
      const sections = { albums: [], tracks: [] };
      for (const row of (selections.get(id) ?? []).sort((a, b) => a.order - b.order)) {
        const key = musicKey(row.target);
        const target = music.get(key);
        const issueLink = { id, title: info.title };
        reverseFor(key).quarters.push(issueLink);
        if (target.album) reverseFor('pop/albums/' + target.album.id).quarters.push({ ...issueLink, track: target.title, trackId: target.id });
        const explicit = reviewLinks.get(row.reviewId);
        const related = explicit ? [explicit] : reverseFor(key).reviews;
        sections[row.section].push({
          ...target, selectionId: row.id, cover: row.cover ?? target.cover ?? null,
          links: [...new Set([...(row.links ?? []), ...(target.links ?? [])])],
          recommendationMarkdown: row.recommendationMarkdown, reviews: related
        });
      }
      const theme = traditionalChinese(title);
      const headings = groups?.map(group => ({ ...group, title: traditionalChinese(group.title) }));
      output('quarters/' + id + '.json', { ...info, theme, introduction, publishedOn, updatedAt, sections, groups: headings });
      return { id, year: info.year, season: info.season, title: info.title, theme, publishedOn };
    });
  output('quarters.json', quarters);
  output('editorial-related.json', reverse);
}
