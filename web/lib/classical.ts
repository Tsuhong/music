export type Composer = { id: string; name: string; born: number | null; died: number | null; notes: string | null };
export type Work = { id: string; title: string; composerId: string | null; composerName?: string; catalogNumber: string | null; year: number | null; form: string | null; notes: string | null };
export type Recording = { id: string; title: string; workIds: string[]; performers: string[]; composerName?: string; conductor: string | null; ensemble: string | null; recordedOn: string | null; notes: string | null };
export type Release = { id: string; title: string; artists?: string[]; recordingIds: string[]; label: string | null; catalogNumber: string | null; releasedOn: string | null; notes: string | null; cover: string | null };
export const classicalLabels = { composers: '作曲家', works: '作品', recordings: '錄音', releases: '唱片' };
export type Kind = keyof typeof classicalLabels;
export function isClassicalKind(value: string | null): value is Kind {
  return value !== null && Object.hasOwn(classicalLabels, value);
}
type Target = Exclude<Kind, 'composers'>;
type Listening = { id: string; listenedOn: string | null; rating: number | null; manualRating: boolean; comment: string | null; target: { kind: Target; id: string } };
export type Library = { composers: Composer[]; works: Work[]; recordings: Recording[]; releases: Release[]; listening: Listening[] };

type Relation = { kind: Kind; ids: string[] };
export type Entry = {
  kind: Kind;
  id: string;
  title: string;
  subtitle: string;
  metadata: [string, string | number | null][];
  relations: Relation[];
  events: Listening[];
  rating: number | null;
  cover?: string | null;
};
export type Catalog = Record<Kind, Map<string, Entry>>;

function append<T>(index: Map<string, T[]>, id: string, value: T) {
  const values = index.get(id);
  if (values) values.push(value);
  else index.set(id, [value]);
}

export function classicalCatalog(library: Library): Catalog {
  const result: Catalog = { composers: new Map(), works: new Map(), recordings: new Map(), releases: new Map() };
  const worksByComposer = new Map<string, string[]>();
  const recordingsByWork = new Map<string, string[]>();
  const releasesByRecording = new Map<string, string[]>();
  for (const row of library.works) {
    if (row.composerId) append(worksByComposer, row.composerId, row.id);
  }
  for (const row of library.recordings) {
    for (const id of row.workIds) append(recordingsByWork, id, row.id);
  }
  for (const row of library.releases) {
    for (const id of row.recordingIds) append(releasesByRecording, id, row.id);
  }
  const events = new Map<string, Listening[]>();
  for (const event of library.listening) append(events, event.target.kind + '/' + event.target.id, event);

  function add(kind: Kind, id: string, title: string, subtitle: string, metadata: Entry['metadata'], relations: Relation[], cover?: string | null) {
    const records = (events.get(kind + '/' + id) ?? []).sort((a, b) =>
      (b.listenedOn ?? '').localeCompare(a.listenedOn ?? '') || Number(b.manualRating) - Number(a.manualRating) || a.id.localeCompare(b.id));
    result[kind].set(id, { kind, id, title, subtitle, metadata, relations, events: records,
      rating: records.find(event => event.rating !== null)?.rating ?? null, cover });
  }

  for (const row of library.composers) {
    add('composers', row.id, row.name, [row.born, row.died].filter(Boolean).join('–'), [
      ['出生年', row.born], ['逝世年', row.died], ['備註', row.notes]
    ], [{ kind: 'works', ids: worksByComposer.get(row.id) ?? [] }]);
  }
  for (const row of library.works) {
    const composer = row.composerId ? result.composers.get(row.composerId) : undefined;
    const composerName = composer?.title ?? row.composerName ?? null;
    add('works', row.id, row.title, [composerName, row.catalogNumber].filter(Boolean).join(' · '), [
      ['作曲家', composer ? null : composerName], ['目錄號', row.catalogNumber],
      ['年份', row.year], ['體裁', row.form], ['備註', row.notes]
    ], [
      { kind: 'recordings', ids: recordingsByWork.get(row.id) ?? [] },
      ...(composer ? [{ kind: 'composers' as const, ids: [composer.id] }] : [])
    ]);
  }
  for (const row of library.recordings) {
    add('recordings', row.id, row.title, [row.performers.join('、'), row.recordedOn].filter(Boolean).join(' · '), [
      ['作曲家', row.composerName ?? null], ['演奏者', row.performers.join(' / ')],
      ['指揮', row.conductor], ['樂團', row.ensemble], ['錄製日期', row.recordedOn], ['備註', row.notes]
    ], [
      { kind: 'releases', ids: releasesByRecording.get(row.id) ?? [] },
      { kind: 'works', ids: row.workIds }
    ]);
  }
  for (const row of library.releases) {
    add('releases', row.id, row.title, [row.artists?.join('、'), row.releasedOn, row.catalogNumber].filter(Boolean).join(' · '), [
      ['演出陣容', row.artists?.join(' / ') ?? null], ['廠牌', row.label],
      ['目錄號', row.catalogNumber], ['發行日期', row.releasedOn], ['備註', row.notes]
    ], [{ kind: 'recordings', ids: row.recordingIds }], row.cover);
  }
  return result;
}

export function classicalRelations(catalog: Catalog, entry: Entry) {
  return entry.relations.map(({ kind, ids }) => ({
    kind,
    items: ids.flatMap(id => {
      const target = catalog[kind].get(id);
      return target ? [target] : [];
    })
  }));
}
