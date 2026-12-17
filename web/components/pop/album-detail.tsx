'use client';

import { useEffect, useRef } from 'react';
import { headingLanguage } from '../../../shared/utils/heading-language.mjs';
import CoverImage from '@/components/common/cover-image';
import { MusicBacklinks, useEditorialBacklinks } from '@/components/editorial/backlinks';
import { metrics, names, value, type Album } from './album';
import './album-detail.css';

const paletteDisplayWeight = (weight: number) => Math.log1p(24 * Math.max(0, weight));

function formatDate(a: Album) {
    if (!a.releaseDate) return a.year ? String(a.year) : '日期未知';
    if (!/\d{4}-\d{2}-\d{2}|\b\d{1,2}\s+[a-z]+\s+\d{4}\b/i.test(a.releaseDate)) return a.releaseDate;
    const d = new Date(a.releaseDate);
    return Number.isNaN(d.getTime()) ? a.releaseDate : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
export default function AlbumDetail({ a, close, showTracks = false }: { a: Album; close: () => void; showTracks?: boolean }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const related = useEditorialBacklinks();
    useEffect(() => {
        const node = dialog.current;
        if (!node) return;
        node.showModal();
        return () => { node.close(); };
    }, []);

    const source = a.communitySource === 'rym' ? 'RYM' : a.communitySource === 'douban' ? '豆瓣' : '社群';
    const yearRank = (a.ranks ?? []).find(rank => rank.scope === 'year');
    const overall = (a.ranks ?? []).find(rank => rank.scope === 'overall');
    const coverLabel = a.hasCover === false ? '暫無封面' : a.title + ' · 專輯封面';
    const tracks = showTracks ? a.tracks : undefined;

    return <dialog ref={dialog} className="archiveDialog" aria-labelledby="album-detail-title" data-ambient-detail=""
        onCancel={event => { event.preventDefault(); close(); }}
        onClick={event => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right ||
                event.clientY < bounds.top || event.clientY > bounds.bottom) close();
        }}>
        <article className="archiveDetail">
            <button className="detailClose archiveControl" aria-label="關閉專輯詳情" onClick={close}>×</button>
            <div className="detailArt">
                <CoverImage src={a.cover} alt={coverLabel}/>
                <div className="palette" aria-hidden="true">
                    {a.visual.palette.map((color, i) => <i key={i} style={{ background: color.hex, flex: paletteDisplayWeight(color.weight) }}/>)}
                </div>
            </div>
            <div className="detailCopy">
                <small>{formatDate(a)} · {a.releaseType} · {a.language || '無語言資訊'}</small>
                <h1 id="album-detail-title" data-heading="secondary" lang={headingLanguage(a.title)}>{a.title}</h1>
                <h3 className="musicName" lang={headingLanguage(a.artist)}>{a.artist}</h3>
                <div className="scores">
                    <span><b>{a.userRating ?? '—'}</b>個人評分 / 10</span>
                    <span><b>{a.communityRating ?? '—'}</b>{source}評分 / 10</span>
                    <span><b>{a.ratingCount?.toLocaleString() ?? '—'}</b>評分人數</span>
                    <span><b>{a.trackCount ?? '—'}</b>曲目</span>
                    <span><b>{a.durationSeconds ? Math.round(a.durationSeconds / 60) : '—'}</b>分鐘</span>
                    <span><b>{yearRank ? `#${yearRank.position}` : '—'} / {overall ? `#${overall.position}` : '—'}</b>年度 / 歷史排名</span>
                </div>
                {tracks && tracks.length > 0 && <>
                    <h4 data-heading="section">曲目</h4>
                    <ol className="trackList">
                        {tracks.map((track, index) => <li key={index}>{track.title}</li>)}
                    </ol>
                </>}
                <h4 data-heading="section">流派 · {a.genres.length}</h4>
                <p className="pills">{a.genres.map(genre => <i key={genre}>{genre}</i>)}</p>
                <h4 data-heading="section">語義標籤 · {a.descriptors.length}</h4>
                <p className="pills">{a.descriptors.map(tag => <i key={tag}>{tag}</i>)}</p>
                {a.hasCover !== false && <>
                    <h4 data-heading="section">視覺指標</h4>
                    <div className="metricBars">
                        {metrics.slice(0, 8).map(metric => <span key={metric}>{names[metric]}
                            <i><b style={{ width: `${value(a, metric)}%` }}/></i><em>{value(a, metric).toFixed(1)}</em>
                        </span>)}
                    </div>
                </>}
                {a.links?.rym && <a href={a.links.rym} target="_blank" rel="noreferrer">在 RYM 查看 ↗</a>}
                {a.links?.douban && <a href={a.links.douban} target="_blank" rel="noreferrer">在豆瓣查看 ↗</a>}
                <MusicBacklinks links={related['pop/albums/' + a.id]} />
                {Boolean(a.listening?.length) && <>
                    <h4 data-heading="section">聆聽記錄</h4>
                    <ul>{a.listening?.map(event => <li key={event.id}>
                        {event.listenedOn ?? '日期未知'} · {event.rating ?? '—'} / 10 {event.comment}
                    </li>)}</ul>
                </>}
            </div>
        </article>
    </dialog>;
}
