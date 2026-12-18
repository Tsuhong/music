export const editorialBase = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
export const reviewUrl = (slug: string) => '/music/reviews/' + slug + '/';
export const quarterUrl = (id: string) => '/music/quarterly/' + id + '/';
export const albumUrl = (id: string) => '/music/pop/?album=' + encodeURIComponent(id);
export const classicalUrl = (kind: string, id?: string) =>
  '/music/classical/?kind=' + encodeURIComponent(kind) + (id ? '&id=' + encodeURIComponent(id) : '');
export const musicNames: Record<string, string> = {
  'pop/albums': '現代專輯', 'classical/works': '古典作品', 'classical/recordings': '古典錄音',
  'classical/releases': '古典唱片', 'pop/tracks': '單曲',
};
export type Music = {
  id: string; kind: string; title: string; artist?: string | null; year?: number | null; cover?: string | null;
  genres?: string[]; role?: string | null; durationSeconds?: number | null; composers?: string[];
  album?: { id: string; title: string } | null;
};
export type ReviewLink = { slug: string; title: string };
export type IssueLink = { id: string; title: string; track?: string; trackId?: string };
export type Backlinks = { reviews: ReviewLink[]; quarters: IssueLink[] };
export type ReviewIndex = ReviewLink & {
  subtitle: string | null; writtenOn: string; publishedOn: string; category: string;
  tags: string[]; cover: string | null; excerpt: string; minutes: number; relatedMusic: Music[];
};

export function musicUrl(music: Music) {
  if (music.kind === 'pop/albums') return albumUrl(music.id);
  if (music.kind === 'pop/tracks') return music.album ? albumUrl(music.album.id) : null;
  return classicalUrl(music.kind.split('/')[1], music.id);
}
