export type Composer = { id: string; name: string; born: number | null; died: number | null; notes: string | null };
export type Work = { id: string; title: string; composerId: string | null; composerName?: string; catalogNumber: string | null; year: number | null; form: string | null; notes: string | null };
export type Recording = { id: string; title: string; workIds: string[]; performers: string[]; composerName?: string; conductor: string | null; ensemble: string | null; recordedOn: string | null; notes: string | null };
export type Release = { id: string; title: string; artists?: string[]; recordingIds: string[]; label: string | null; catalogNumber: string | null; releasedOn: string | null; notes: string | null; cover: string | null };
export type Kind = 'composers' | 'works' | 'recordings' | 'releases';
type Target = Exclude<Kind, 'composers'>;
type Listening = { id: string; listenedOn: string | null; rating: number | null; manualRating: boolean; comment: string | null; target: { kind: Target; id: string } };
export type Library = { composers: Composer[]; works: Work[]; recordings: Recording[]; releases: Release[]; listening: Listening[] };

type Entry = {
  id: string;
  title: string;
  metadata: [string, string | number | null][];
  events: Listening[];
  rating: number | null;
  cover?: string | null;
};

export function classicalEntries(library: Library, kind: Kind): Entry[] {
  const composerById = new Map(library.composers.map(row => [row.id, row.name]));
  const workById = new Map(library.works.map(row => [row.id, row.title]));
  const recordingById = new Map(library.recordings.map(row => [row.id, row.title]));
  const joinNames = (ids: string[], names: Map<string, string>) => ids.map(id => names.get(id)).filter(Boolean).join(' / ');
  const events = new Map<string, Listening[]>();
  for (const event of library.listening) {
    if (event.target.kind !== kind) continue;
    const rows = events.get(event.target.id) ?? [];
    rows.push(event);
    events.set(event.target.id, rows);
  }
  function entry(id: string, title: string, metadata: Entry['metadata'], cover?: string | null) {
    const records = (events.get(id) ?? []).sort((a, b) =>
      (b.listenedOn ?? '').localeCompare(a.listenedOn ?? '') || Number(b.manualRating) - Number(a.manualRating) || a.id.localeCompare(b.id));
    return { id, title, metadata, events: records, rating: records.find(event => event.rating !== null)?.rating ?? null, cover };
  }

  switch (kind) {
    case 'composers': return library.composers.map(row => entry(row.id, row.name, [
      ['出生年', row.born], ['逝世年', row.died], ['作品', library.works.filter(work => work.composerId === row.id).map(work => work.title).join(' / ')], ['備註', row.notes]
    ]));
    case 'works': return library.works.map(row => entry(row.id, row.title, [
      ['作曲家', composerById.get(row.composerId ?? '') ?? row.composerName ?? null], ['目錄號', row.catalogNumber],
      ['年份', row.year], ['體裁', row.form], ['備註', row.notes]
    ]));
    case 'recordings': return library.recordings.map(row => entry(row.id, row.title, [
      ['作品', joinNames(row.workIds, workById)], ['作曲家', row.composerName ?? null], ['演奏者', row.performers.join(' / ')],
      ['指揮', row.conductor], ['樂團', row.ensemble], ['錄製日期', row.recordedOn], ['備註', row.notes]
    ]));
    case 'releases': return library.releases.map(row => entry(row.id, row.title, [
      ['演出陣容', row.artists?.join(' / ') ?? null], ['錄音', joinNames(row.recordingIds, recordingById)], ['廠牌', row.label],
      ['目錄號', row.catalogNumber], ['發行日期', row.releasedOn], ['備註', row.notes]
    ], row.cover));
  }
}
