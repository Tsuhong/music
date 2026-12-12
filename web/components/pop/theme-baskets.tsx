'use client';

import { useState } from 'react';
import CoverImage from '@/components/common/cover-image';
import { accent, hue, type Album } from './album';
import AlbumGrid, { type SortKey } from './album-grid';

type Mode = 'any' | 'all';

type BasketDefinition = [name: string, matches: (album: Album) => boolean];

const visualBasketDefs: BasketDefinition[] = [
    ['多色碰撞', a => (a.visual.hueDiversity || 0) >= 3],
    ['紅色主題', a => hue(a) < 18 || hue(a) >= 342],
    ['橙黃主題', a => hue(a) >= 18 && hue(a) < 60],
    ['綠色主題', a => hue(a) >= 60 && hue(a) < 165],
    ['藍色主題', a => hue(a) >= 165 && hue(a) < 255],
    ['紫粉主題', a => hue(a) >= 255 && hue(a) < 342],
    ['高密度', a => a.visual.detail >= 18],
    ['極簡留白', a => a.visual.detail < 4 && a.visual.brightness > 55],
    ['感知低飽和', a => a.visual.saturation < 18],
    ['鮮明主色', a => accent(a).s >= 62 && accent(a).weight >= .04],
    ['深色封面', a => a.visual.darkRatio > 55],
    ['明亮封面', a => a.visual.lightRatio > 30],
    ['高對稱', a => a.visual.symmetry > 82],
    ['強反差', a=>a.visual.contrast>68],
    ['柔和低反差', a=>a.visual.contrast<28],
    ['高視覺熵', a=>a.visual.entropy>72],
    ['暖色傾向', a=>a.visual.warmth>64],
    ['冷色傾向', a=>a.visual.warmth<42],
    ['暗底亮點', a=>a.visual.darkRatio>45&&(a.visual.lightRatio>12||accent(a).s>58)],
];
const hasWords = (album: Album, words: string[]) =>
    [...album.genres, ...album.descriptors].some(label => words.some(word => label.toLowerCase().includes(word)));
const semanticBasketDefs: BasketDefinition[] = [
    ['氛圍與夢境', a=>hasWords(a,['atmospheric','dream','ethereal','ambient'])],
    ['躁動與侵略', a=>hasWords(a,['aggressive','noisy','energetic','chaotic'])],
    ['憂鬱與內省', a=>hasWords(a,['melancholic','introspective','lonely','sad'])],
    ['明亮與歡快', a=>hasWords(a,['uplifting','happy','playful','optimistic'])],
    ['黑暗與不祥', a=>hasWords(a,['dark','ominous','nocturnal','cold'])],
    ['實驗與抽象', a=>hasWords(a,['experimental','abstract','avant-garde','complex'])],
    ['敍事與詩意', a=>hasWords(a,['poetic','concept album','storytelling','literary'])],
    ['靈性與冥想', a=>hasWords(a,['spiritual','meditative','hypnotic','ritualistic'])],
    ['未來與機械', a=>hasWords(a,['futuristic','mechanical','sci-fi','cyberpunk'])],
    ['復古與懷舊', a=>hasWords(a,['nostalgic','retro','vintage','sentimental'])],
    ['迷幻感', a=>hasWords(a,['psychedelic','surreal','trippy'])],
    ['極繁主義', a=>hasWords(a,['maximalist','dense','wall of sound'])],
];
const combinedBasketDefs: BasketDefinition[] = [
    ['霓虹未來', a=>accent(a).s>58&&hasWords(a,['futuristic','electronic','sci-fi','cyberpunk'])],
    ['幽暗氛圍', a=>a.visual.darkRatio>45&&hasWords(a,['atmospheric','dark','nocturnal','ominous'])],
    ['明亮治癒', a=>a.visual.brightness>58&&hasWords(a,['uplifting','happy','warm','summer'])],
    ['極簡冥想', a=>a.visual.detail<8&&hasWords(a,['minimal','meditative','ambient','sparse'])],
    ['多彩迷幻', a=>(a.visual.hueDiversity||0)>=2&&hasWords(a,['psychedelic','surreal','trippy'])],
    ['黑白內省', a=>a.visual.saturation<24&&hasWords(a,['introspective','melancholic','lonely'])],
    ['高密度實驗', a=>a.visual.detail>17&&hasWords(a,['experimental','complex','avant-garde','chaotic'])],
    ['暖色懷舊', a=>a.visual.warmth>62&&hasWords(a,['nostalgic','retro','sentimental'])],
    ['冷峻機械', a=>a.visual.warmth<42&&hasWords(a,['mechanical','industrial','cold'])],
    ['強烈躁動', a=>a.visual.contrast>62&&hasWords(a,['aggressive','energetic','noisy'])],
];

const sections = [
    { label: '視覺籃子', title: '01 · 視覺顯著類型', note: '由色相、明暗、飽和度、紋理密度、視覺熵、冷暖與對稱性直接提取。', definitions: visualBasketDefs },
    { label: '語義籃子', title: '02 · 流派 / 標籤語義', note: '從流派與描述詞中歸併情緒、敍事、時代感和審美傾向。', definitions: semanticBasketDefs },
    { label: '綜合籃子', title: '03 · 視覺 × 語義', note: '將封面信號與音樂語義交叉，形成更具體的複合主題。', definitions: combinedBasketDefs },
];
const basketDefinitions = sections.flatMap(section => section.definitions);
const sectionLabels = [...sections.map(section => section.label), '網格目錄'];

export default function ThemeBaskets({ data, open, sorts, setSorts }: {
    data: Album[];
    open: (album: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) {
    const [activeSection, setActiveSection] = useState(0);
    const [selected, setSelected] = useState<string[]>([]);
    const [mode, setMode] = useState<Mode>('all');
    const filters = basketDefinitions.filter(([name]) => selected.includes(name));
    const result = data.filter(album => !selected.length || (mode === 'all'
        ? filters.every(([, matches]) => matches(album))
        : filters.some(([, matches]) => matches(album))));
    const toggle = (name: string) => setSelected(selected.includes(name)
        ? selected.filter(value => value !== name) : [...selected, name]);
    const jump = (index: number) => {
        setActiveSection(index);
        document.querySelectorAll<HTMLElement>('.basketPanel, .basketPage>h2')[index]?.scrollIntoView({
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
            block: 'start',
        });
    };
    return <div className="basketPage">
        <nav className="basketDirectory" aria-label="主題籃子章節">
            {sectionLabels.map((label, index) => <button key={label} className={activeSection === index ? 'active' : ''}
                onClick={() => jump(index)}>{label}</button>)}
        </nav>
        <div className="tagTools basketTools">
            <button className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>交集 · 全部滿足</button>
            <button className={mode === 'any' ? 'active' : ''} onClick={() => setMode('any')}>並集 · 滿足任一</button>
            <button onClick={() => setSelected([])}>清空已選</button>
            <span>三組籃子共用 · 已選 {selected.length}</span>
        </div>
        {sections.map(({ title, note, definitions }) => {
            const baskets = definitions.map(([name, matches]) => ({ name, albums: data.filter(matches) }))
                .sort((a, b) => b.albums.length - a.albums.length);
            return <section key={title} className="basketPanel">
                <header><h2 data-heading="section">{title}</h2><p>{note}</p></header>
                <div className="baskets">{baskets.map(({ name, albums }) => {
                    const active = selected.includes(name);
                    const total = albums.length;
                    return <article key={name} role="button" tabIndex={0} aria-pressed={active}
                        aria-label={`${name} · ${total} 張專輯`} className={active ? 'active' : ''}
                        onClick={() => toggle(name)} onKeyDown={event => {
                            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                                event.preventDefault();
                                toggle(name);
                            }
                        }}>
                        <header><b>{name}</b><span>{total}<em>張專輯</em></span></header>
                        <div>{albums.slice(0, 48).map(album => <button className="basketAlbum" key={album.id}
                            onClick={event => { event.stopPropagation(); open(album); }} aria-label={`查看 ${album.title}`}>
                            <CoverImage src={album.cover} alt=""/>
                        </button>)}</div>
                    </article>;
                })}</div>
            </section>;
        })}
        <h2>組合結果 · {result.length} 張</h2>
        <AlbumGrid data={result} open={open} sorts={sorts} setSorts={setSorts}/>
    </div>;
}

