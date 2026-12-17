import { dateOnly } from '../../../shared/schemas/music.mjs';

export type Metric = 'brightness' | 'contrast' | 'saturation' | 'detail' | 'entropy' | 'warmth' | 'colorfulness' | 'symmetry' | 'darkRatio' | 'lightRatio' | 'hue';

export type Album = {
    id: string;
    title: string;
    artist: string | null;
    year: number | null;
    releaseDate?: string | null;
    listening?: { id: string; listenedOn: string | null; rating: number | null; manualRating: boolean; comment: string | null }[];
    links?: { rym: string | null; douban: string | null };
    userRating: number | null;
    communityRating: number | null;
    communitySource?: 'rym' | 'douban' | 'manual' | null;
    ratingCount: number | null;
    releaseType: string | null;
    language: string | null;
    durationSeconds: number | null;
    ranks: {
        position: number;
        scope: string;
        year: number | null;
    }[];
    genres: string[];
    descriptors: string[];
    cover: string;
    hasCover?: boolean;
    trackCount: number | null;
    tracks?: { title: string; durationSeconds: number | null }[];
    avgTrackSeconds: number | null;
    visual: Record<Exclude<Metric, 'hue'>, number> & {
        dominant: {
            hex: string;
            weight: number;
            h: number;
            s: number;
            l: number;
        };
        accent?: {
            hex: string;
            weight: number;
            h: number;
            s: number;
            l: number;
        };
        palette: {
            hex: string;
            weight: number;
            h: number;
            s: number;
            l: number;
        }[];
        chromaticHue?: number;
        hueDiversity?: number;
    };
    url: string | null;
};

const releaseMonths = 'january february march april may june july august september october november december'.split(' ');

export function releaseSortDate(album: Album) {
    const date = album.releaseDate?.trim() ?? '';
    const yearStart = album.year == null ? null : `${String(album.year).padStart(4, '0')}-01-01`;
    const fullDate = dateOnly(date);
    if (fullDate) return fullDate;

    // Sort partial dates using the first day of the known month or year.
    const partial = /^(\d{4})(?:-(\d{1,2}))?$/.exec(date);
    if (partial) return dateOnly(`${partial[1]}-${partial[2] ?? '1'}-1`) ?? yearStart;

    const englishDate = /^(?:(\d{1,2})\s+)?([a-z]+)\s+(\d{4})$/i.exec(date);
    if (englishDate) {
        const [, day = '1', name, year] = englishDate;
        const month = name.toLowerCase();
        const index = releaseMonths.findIndex(value => value === month || value.slice(0, 3) === month);
        if (index >= 0) return dateOnly(`${year}-${index + 1}-${day}`) ?? yearStart;
    }

    return yearStart;
}

export const names: Record<Metric, string> = { brightness: '亮度', contrast: '明暗對比', saturation: '飽和度', detail: '細節密度', entropy: '視覺熵', warmth: '色温', colorfulness: '色彩豐富度', symmetry: '水平對稱', darkRatio: '暗部佔比', lightRatio: '亮部佔比', hue: '主題色相' };
export const metrics = Object.keys(names) as Metric[];
export const accent = (a: Album) => a.visual.accent ?? a.visual.palette.find(c => c.s >= 22 && c.l >= 12 && c.l <= 88) ?? a.visual.dominant;
export const hue = (a: Album) => accent(a).h;
export const value = (a: Album, m: Metric) => m === 'hue' ? hue(a) / 3.6 : a.visual[m];
