import { accent, hue, type Album } from './album';

type Rule = (album: Album) => string | null;
type Theme = readonly [name: string, ...rules: Rule[]];

function visual(label: string, read: (album: Album) => number, matches: (value: number) => boolean, unit = ''): Rule {
    return album => {
        if (album.hasCover === false) return null;
        const value = read(album);
        return matches(value) ? `${label} ${value.toLocaleString('zh-Hant', { maximumFractionDigits: 1 })}${unit}` : null;
    };
}

function tags(...words: string[]): Rule {
    return album => {
        const matches = [...new Set([...album.genres, ...album.descriptors])].filter(label =>
            words.some(word => label.toLowerCase().includes(word)));
        return matches.length ? matches.join('、') : null;
    };
}

const detail = (a: Album) => a.visual.detail;
const diversity = (a: Album) => a.visual.hueDiversity ?? 0;
const saturation = (a: Album) => a.visual.saturation;
const brightness = (a: Album) => a.visual.brightness;
const darkRatio = (a: Album) => a.visual.darkRatio;
const lightRatio = (a: Album) => a.visual.lightRatio;
const contrast = (a: Album) => a.visual.contrast;
const warmth = (a: Album) => a.visual.warmth;
const accentSaturation = (a: Album) => accent(a).s;

const coverThemes: Theme[] = [
    ['多色碰撞', visual('主要色相數', diversity, v => v >= 3)],
    ['紅色主題', visual('主題色相', hue, v => v < 18 || v >= 342, '°')],
    ['橙黃主題', visual('主題色相', hue, v => v >= 18 && v < 60, '°')],
    ['綠色主題', visual('主題色相', hue, v => v >= 60 && v < 165, '°')],
    ['藍色主題', visual('主題色相', hue, v => v >= 165 && v < 255, '°')],
    ['紫粉主題', visual('主題色相', hue, v => v >= 255 && v < 342, '°')],
    ['高密度', visual('細節密度', detail, v => v >= 18)],
    ['極簡留白', visual('細節密度', detail, v => v < 4), visual('亮度', brightness, v => v > 55)],
    ['感知低飽和', visual('飽和度', saturation, v => v < 18)],
    ['鮮明主色', visual('主題色飽和度', accentSaturation, v => v >= 62),
        visual('主題色佔比', a => accent(a).weight * 100, v => v >= 4, '%')],
    ['深色封面', visual('暗部佔比', darkRatio, v => v > 55, '%')],
    ['明亮封面', visual('亮部佔比', lightRatio, v => v > 30, '%')],
    ['高對稱', visual('水平對稱', a => a.visual.symmetry, v => v > 82)],
    ['強反差', visual('明暗對比', contrast, v => v > 68)],
    ['柔和低反差', visual('明暗對比', contrast, v => v < 28)],
    ['高視覺熵', visual('視覺熵', a => a.visual.entropy, v => v > 72)],
    ['暖色傾向', visual('色溫', warmth, v => v > 64)],
    ['冷色傾向', visual('色溫', warmth, v => v < 42)],
    ['暗底亮點', visual('暗部佔比', darkRatio, v => v > 45, '%'), a =>
        visual('亮部佔比', lightRatio, v => v > 12, '%')(a) ??
        visual('主題色飽和度', accentSaturation, v => v > 58)(a)],
];

const moodThemes: Theme[] = [
    ['氛圍與夢境', tags('atmospheric', 'dream', 'ethereal', 'ambient')],
    ['躁動與侵略', tags('aggressive', 'noisy', 'energetic', 'chaotic')],
    ['憂鬱與內省', tags('melancholic', 'introspective', 'lonely', 'sad')],
    ['明亮與歡快', tags('uplifting', 'happy', 'playful', 'optimistic')],
    ['黑暗與不祥', tags('dark', 'ominous', 'nocturnal', 'cold')],
    ['實驗與抽象', tags('experimental', 'abstract', 'avant-garde', 'complex')],
    ['敍事與詩意', tags('poetic', 'concept album', 'storytelling', 'literary')],
    ['靈性與冥想', tags('spiritual', 'meditative', 'hypnotic', 'ritualistic')],
    ['未來與機械', tags('futuristic', 'mechanical', 'sci-fi', 'cyberpunk')],
    ['復古與懷舊', tags('nostalgic', 'retro', 'vintage', 'sentimental')],
    ['迷幻感', tags('psychedelic', 'surreal', 'trippy')],
    ['極繁主義', tags('maximalist', 'dense', 'wall of sound')],
];

const combinedThemes: Theme[] = [
    ['霓虹未來', visual('主題色飽和度', accentSaturation, v => v > 58), tags('futuristic', 'electronic', 'sci-fi', 'cyberpunk')],
    ['幽暗氛圍', visual('暗部佔比', darkRatio, v => v > 45, '%'), tags('atmospheric', 'dark', 'nocturnal', 'ominous')],
    ['明亮治癒', visual('亮度', brightness, v => v > 58), tags('uplifting', 'happy', 'warm', 'summer')],
    ['極簡冥想', visual('細節密度', detail, v => v < 8), tags('minimal', 'meditative', 'ambient', 'sparse')],
    ['多彩迷幻', visual('主要色相數', diversity, v => v >= 2), tags('psychedelic', 'surreal', 'trippy')],
    ['黑白內省', visual('飽和度', saturation, v => v < 24), tags('introspective', 'melancholic', 'lonely')],
    ['高密度實驗', visual('細節密度', detail, v => v > 17), tags('experimental', 'complex', 'avant-garde', 'chaotic')],
    ['暖色懷舊', visual('色溫', warmth, v => v > 62), tags('nostalgic', 'retro', 'sentimental')],
    ['冷峻機械', visual('色溫', warmth, v => v < 42), tags('mechanical', 'industrial', 'cold')],
    ['強烈躁動', visual('明暗對比', contrast, v => v > 62), tags('aggressive', 'energetic', 'noisy')],
];

export const themeGroups = [
    { id: 'combined', label: '綜合主題', themes: combinedThemes },
    { id: 'cover', label: '封面特徵', themes: coverThemes },
    { id: 'mood', label: '音樂氣質', themes: moodThemes },
] as const;

export type ThemeGroupId = (typeof themeGroups)[number]['id'];

export function collectThemes(albums: Album[]) {
    return themeGroups.map(({ id, label, themes }) => ({
        id,
        label,
        themes: themes.map(([name, ...rules]) => {
            const matches = new Map<Album, string>();
            for (const album of albums) {
                const evidence = rules.map(rule => rule(album));
                if (evidence.every(reason => reason !== null)) matches.set(album, evidence.join(' · '));
            }
            return { name, matches };
        }).sort((a, b) => b.matches.size - a.matches.size),
    }));
}
