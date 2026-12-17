import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewSlug, type QuarterGroup } from '../../shared/utils/editorial.mjs';
import { seasonInfo } from '../../shared/utils/seasons.mjs';
import type { ReviewIndex, Music, ReviewLink, IssueLink } from './editorial-links';

export type IssueSummary = IssueLink & { year: number; season: string; theme: string | null; publishedOn: string };
type Review = ReviewIndex & { bodyMarkdown: string; coverCaption: string | null; updatedAt: string };
export type Selection = Music & { selectionId: string; recommendationMarkdown: string; links: string[]; reviews: ReviewLink[] };
export type Issue = Omit<IssueSummary, 'year' | 'season'> & NonNullable<ReturnType<typeof seasonInfo>> & {
  introduction: string | null; updatedAt: string; sections: { albums: Selection[]; tracks: Selection[] }; groups?: QuarterGroup[];
};

function read<T>(path: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', path + '.json'), 'utf8')) as T;
}

export const reviews = () => read<ReviewIndex[]>('reviews');
export const quarters = () => read<IssueSummary[]>('quarters');
export const review = (slug: string) => reviewSlug(slug) && reviews().some(row => row.slug === slug) ? read<Review>('reviews/' + slug) : null;
export const quarter = (id: string) => seasonInfo(id) && quarters().some(row => row.id === id) ? read<Issue>('quarters/' + id) : null;
