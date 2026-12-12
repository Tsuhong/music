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

export const names: Record<Metric, string> = { brightness: '亮度', contrast: '明暗對比', saturation: '飽和度', detail: '細節密度', entropy: '視覺熵', warmth: '色温', colorfulness: '色彩豐富度', symmetry: '水平對稱', darkRatio: '暗部佔比', lightRatio: '亮部佔比', hue: '主題色相' };
export const metrics = Object.keys(names) as Metric[];
export const accent = (a: Album) => a.visual.accent ?? a.visual.palette.find(c => c.s >= 22 && c.l >= 12 && c.l <= 88) ?? a.visual.dominant;
export const hue = (a: Album) => accent(a).h;
export const value = (a: Album, m: Metric) => m === 'hue' ? hue(a) / 3.6 : a.visual[m];
