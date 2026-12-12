'use client';

import { useMemo, useState } from 'react';
import CoverImage from '@/components/common/cover-image';
import { hue, metrics, names, value, type Album, type Metric } from './album';

function Ticks({ axis, values, format = (n: number) => String(n) }: {
    axis: 'x' | 'y';
    values: number[];
    format?: (n: number) => string;
}) {
    return <div className={'ticks ticks-' + axis}>{values.map((tick, index) => {
        const offset = `${index / (values.length - 1) * 100}%`;
        return <span key={index} style={axis === 'x' ? { left: offset } : { bottom: offset }}>{format(tick)}</span>;
    })}</div>;
}

const extent = (values: number[]) => values.length ? [Math.min(...values), Math.max(...values)] : [0, 1];
const position = (n: number, [lo, hi]: number[]) => hi === lo ? 50 : 3 + (n - lo) / (hi - lo) * 94;
const linearTicks = ([lo, hi]: number[]) => Array.from({ length: 6 }, (_, i) => lo + (hi - lo) * i / 5);
const formatDuration = (n: number) => {
    const seconds = Math.pow(10, n);
    return seconds < 60 ? `${Math.round(seconds)}秒` : `${Math.round(seconds / 60)}分`;
};

export function ScatterOverview({ data, open }: { data: Album[]; open: (a: Album) => void; }) {
    const [view, setView] = useState<'duration' | 'ratings'>('duration');
    const showDuration = view === 'duration';
    const hasDuration = (album: Album) => Boolean(album.avgTrackSeconds && (album.trackCount ?? 0) > 0);
    const hasRatings = (album: Album) => album.userRating != null && album.communityRating != null;
    const duration = data.filter(hasDuration);
    const ratings = data.filter(hasRatings);
    const durationRange = extent(duration.map(album => Math.log10(album.avgTrackSeconds!)));
    const trackRange = extent(duration.map(album => Math.log10((album.trackCount ?? 0) + 1)));
    const communityRange = extent(ratings.map(album => album.communityRating!));
    const personalRange = extent(ratings.map(album => album.userRating!));
    return <>
        <div className="viewSwitch">
            <button className={showDuration ? 'active' : ''} onClick={() => setView('duration')}>時長地形</button>
            <button className={showDuration ? '' : 'active'} onClick={() => setView('ratings')}>評分關係</button>
        </div>
        <div className="plot chartPlot animatedPlot">
            <span className="axisY">{showDuration ? '曲目數量 →' : '個人評分 →'}</span>
            <span className="axisX">{showDuration ? '平均單曲時長 →' : '社群評分 →'}</span>
            {showDuration ? <>
                <Ticks axis="x" values={linearTicks(durationRange)} format={formatDuration}/>
                <Ticks axis="y" values={linearTicks(trackRange)} format={n => String(Math.max(0, Math.round(Math.pow(10, n) - 1)))}/>
            </> : <>
                <Ticks axis="x" values={linearTicks(communityRange)} format={n => n.toFixed(1)}/>
                <Ticks axis="y" values={linearTicks(personalRange)} format={n => n.toFixed(1)}/>
            </>}
            {data.map(album => {
                const visible = showDuration ? hasDuration(album) : hasRatings(album);
                const left = showDuration && album.avgTrackSeconds
                    ? position(Math.log10(album.avgTrackSeconds), durationRange)
                    : album.communityRating != null ? position(album.communityRating, communityRange) : 50;
                const bottom = showDuration && album.trackCount
                    ? position(Math.log10(album.trackCount + 1), trackRange)
                    : album.userRating != null ? position(album.userRating, personalRange) : 50;
                return <button key={album.id} tabIndex={visible ? 0 : -1} className={visible ? '' : 'plotHidden'}
                    title={album.title} onClick={() => open(album)} style={{ left: `${left}%`, bottom: `${bottom}%` }}>
                    <CoverImage src={album.cover} alt=""/>
                </button>;
            })}
        </div>
        <p className="chartNote">兩種視圖均先歸一到 3–97% 的統一畫布座標；切換時同一專輯保持同一 DOM 節點並平滑遷移。</p>
    </>;
}

const spreadMetrics = new Set<Metric>(['entropy', 'detail', 'symmetry']);
const visualValue = (a: Album, m: Metric) => m === 'hue' ? hue(a) : value(a, m);

export function CoverScatterPlot({ data, open }: {
    data: Album[];
    open: (a: Album) => void;
}) {
    const [x, setX] = useState<Metric>('hue'), [y, setY] = useState<Metric>('detail'), [axesOpen, setAxesOpen] = useState(false);
    const ordered = useMemo(() => new Map(metrics.map(m => {
        const albums = [...data].sort((a, b) => visualValue(a, m) - visualValue(b, m));
        const ranks = new Map<string, number>();
        for (let start = 0; start < albums.length;) {
            let end = start + 1;
            while (end < albums.length && visualValue(albums[end], m) === visualValue(albums[start], m)) end++;
            const rank = (start + end - 1) / 2;
            for (let i = start; i < end; i++) ranks.set(albums[i].id, rank);
            start = end;
        }
        return [m, { albums, ranks }] as const;
    })), [data]);
    const extent = (m: Metric) => {
        if (m === 'hue') return [0, 360];
        if (!data.length) return [0, 100];
        return [Math.min(...data.map(a => value(a, m))), Math.max(...data.map(a => value(a, m)))];
    };
    const ticks = (m: Metric) => {
        if (spreadMetrics.has(m)) {
            const albums = ordered.get(m)?.albums || [];
            if (!albums.length) return [0, 20, 40, 60, 80, 100];
            return Array.from({length: 6}, (_, i) => visualValue(albums[Math.min(albums.length - 1, Math.round(i * (albums.length - 1) / 5))], m));
        }
        return linearTicks(extent(m));
    };
    const pos = (a: Album, m: Metric) => {
        if (spreadMetrics.has(m)) {
            const rank = ordered.get(m)?.ranks.get(a.id) ?? 0;
            return rank / Math.max(1, data.length - 1) * 94 + 3;
        }
        const [lo, hi] = extent(m), v = visualValue(a, m);
        return hi === lo ? 50 : (v - lo) / (hi - lo) * 94 + 3;
    };
    const format = (m: Metric, n: number) => m === 'hue' ? `${Math.round(n)}°` : n.toFixed(1);
    return <>
        <div className={`axes ${axesOpen ? 'open' : 'collapsed'}`}>
            <button className="axesToggle" aria-expanded={axesOpen} onClick={() => setAxesOpen(v => !v)}>
                <b>座標選項</b><span>{axesOpen ? '−' : '+'}</span>
            </button>
            <div><b>Y 縱軸</b>{metrics.map(metric =>
                <button key={metric} className={y === metric ? 'active' : ''} onClick={() => setY(metric)}>{names[metric]}</button>
            )}</div>
            <button className="axesSwap" onClick={() => { setX(y); setY(x); }}>⇄</button>
            <div><b>X 橫軸</b>{metrics.map(metric =>
                <button key={metric} className={x === metric ? 'active' : ''} onClick={() => setX(metric)}>{names[metric]}</button>
            )}</div>
        </div>
        <div className="plot covers chartPlot">
            <span className="axisY">{names[y]} →</span><span className="axisX">{names[x]} →</span>
            <Ticks axis="x" values={ticks(x)} format={n => format(x, n)}/>
            <Ticks axis="y" values={ticks(y)} format={n => format(y, n)}/>
            {data.map(album => <button key={album.id}
                title={`${album.title} · ${names[x]} ${format(x, visualValue(album, x))} / ${names[y]} ${format(y, visualValue(album, y))}`}
                onClick={() => open(album)} style={{ left: `${pos(album, x)}%`, bottom: `${pos(album, y)}%` }}>
                <CoverImage src={album.cover} alt=""/>
            </button>)}
        </div>
    </>;
}
