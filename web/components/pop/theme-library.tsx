'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import CoverImage from '@/components/common/cover-image';
import AlbumGrid, { type SortKey } from './album-grid';
import type { Album } from './album';
import { collectThemes, type ThemeGroupId } from './theme-rules';
import './theme-library.css';

type Mode = 'all' | 'any';
type Groups = ReturnType<typeof collectThemes>;
type ThemeEntry = Groups[number]['themes'][number];

function ThemeCard({ theme, open }: { theme: ThemeEntry; open: (name: string) => void }) {
    // One lead cover and two supporting covers fit the preview. The result grid contains every match.
    const covers = [...theme.matches.keys()].filter(album => album.hasCover !== false).slice(0, 3);
    return <li>
        <button type="button" className="themeCard" data-theme-name={theme.name} onClick={() => open(theme.name)}>
            <span className="themeCovers" aria-hidden="true">
                {(covers.length ? covers : [...theme.matches.keys()].slice(0, 1)).map(album =>
                    <CoverImage key={album.id} src={album.cover} loading="lazy"/>)}
            </span>
            <span className="themeCaption">
                <span className="themeName">{theme.name}</span>
                <span className="themeCount">{theme.matches.size} 張</span>
            </span>
        </button>
    </li>;
}

function ThemeIndex({ groups, selected, toggle }: {
    groups: Groups;
    selected: string[];
    toggle: (name: string) => void;
}) {
    return groups.map(({ id, label, themes }) => {
        const active = themes.filter(({ name }) => selected.includes(name)).length;
        return <details key={id} className="themeIndexGroup">
            <summary>{label}{active > 0 && <small>已選 {active}</small>}</summary>
            <ul>
                {themes.map(({ name, matches }) => <li key={name}>
                    <label className="themeChoice">
                        <input type="checkbox" checked={selected.includes(name)} onChange={() => toggle(name)}/>
                        <span>{name}</span>
                        <span className="themeCount">{matches.size} 張</span>
                    </label>
                </li>)}
            </ul>
        </details>;
    });
}

export default function ThemeLibrary({ data, ready, emptyMessage, scope, open, sorts, setSorts }: {
    data: Album[];
    ready: boolean;
    emptyMessage?: string;
    scope: string;
    open: (album: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) {
    const [groupId, setGroupId] = useState<ThemeGroupId>('combined');
    const [selected, setSelected] = useState<string[] | null>(null);
    const [mode, setMode] = useState<Mode>('all');
    const drawer = useRef<HTMLDialogElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const gallery = useRef<HTMLElement>(null);
    const lastTheme = useRef<string | null>(null);
    const groups = useMemo(() => collectThemes(data), [data]);
    const showingResults = selected !== null;
    const currentGroup = groups.find(group => group.id === groupId) ?? groups[0];
    const available = currentGroup.themes.filter(theme => theme.matches.size > 0);
    const empty = currentGroup.themes.filter(theme => theme.matches.size === 0);
    const choices = selected ?? [];
    const conditions = choices.flatMap(name => groups.flatMap(group => group.themes).filter(theme => theme.name === name));
    const results = data.filter(album => !conditions.length || (mode === 'all'
        ? conditions.every(({ matches }) => matches.has(album))
        : conditions.some(({ matches }) => matches.has(album))));

    useEffect(() => {
        const desktop = matchMedia('(min-width: 821px)');
        const closeOnDesktop = () => {
            if (desktop.matches && drawer.current?.open) drawer.current.close();
        };
        desktop.addEventListener('change', closeOnDesktop);
        return () => desktop.removeEventListener('change', closeOnDesktop);
    }, []);

    useEffect(() => {
        if (showingResults) {
            window.scrollTo({ top: 0, behavior: 'instant' });
            heading.current?.focus({ preventScroll: true });
        } else if (lastTheme.current) {
            const card = gallery.current?.querySelector<HTMLButtonElement>(`[data-theme-name="${CSS.escape(lastTheme.current)}"]`);
            const disclosure = card?.closest('details');
            if (disclosure) disclosure.open = true;
            (card ?? gallery.current)?.focus();
        }
    }, [showingResults]);

    const browseTheme = (name: string) => {
        lastTheme.current = name;
        setMode('all');
        setSelected([name]);
    };
    const toggle = (name: string) => setSelected(current => {
        const names = current ?? [];
        return names.includes(name) ? names.filter(value => value !== name) : [...names, name];
    });

    return <div className="themeLibrary">
        {scope && <p className="themeScope">{scope}</p>}
        {selected === null ? <section className="themeGallery" aria-label="瀏覽主題" tabIndex={-1} ref={gallery}>
            <div className="themeCategories" role="group" aria-label="主題類別">
                {groups.map(({ id, label }) => <button type="button" key={id} aria-pressed={id === groupId}
                    onClick={() => setGroupId(id)}>{label}</button>)}
            </div>
            {!ready ? <p role="status">正在載入主題…</p> : <>
                {emptyMessage ? <p role="status">{emptyMessage}</p>
                    : !available.length && <p role="status">目前沒有符合這個類別的專輯。</p>}
                <ul className="themeCards">
                    {available.map(theme => <ThemeCard key={theme.name} theme={theme} open={browseTheme}/>)}
                </ul>
                {empty.length > 0 && <details className="themeEmptyIndex">
                    <summary>目前無專輯的主題（{empty.length}）</summary>
                    <ul>{empty.map(({ name }) => <li key={name}>
                        <button type="button" data-theme-name={name} onClick={() => browseTheme(name)}>{name}</button>
                    </li>)}</ul>
                </details>}
            </>}
        </section> : <>
            <button type="button" className="themeBack" onClick={() => setSelected(null)}>← 返回主題目錄</button>
            <div className="themeResultLayout">
                <aside className="themeSidebar" aria-labelledby="themeIndexHeading">
                    <h2 id="themeIndexHeading" data-heading="section">調整條件</h2>
                    <ThemeIndex groups={groups} selected={selected} toggle={toggle}/>
                </aside>
                <section className="themeResults" aria-labelledby="themeResultHeading">
                    <header className="themeResultHeader">
                        <h2 id="themeResultHeading" data-heading="section" ref={heading} tabIndex={-1}>
                            {selected.length === 1 ? selected[0] : selected.length ? '組合結果' : '目前範圍內的專輯'}
                        </h2>
                        <span className="themeCount" role="status">{results.length} 張專輯</span>
                        <button type="button" className="themeDrawerToggle" aria-haspopup="dialog"
                            onClick={() => drawer.current?.showModal()}>調整條件</button>
                    </header>
                    {selected.length > 0 && <div className="themeSelection">
                        <ul className="themeChips" aria-label="已選條件">
                            {selected.map(name => <li key={name}>
                                <button type="button" onClick={() => {
                                    toggle(name);
                                    heading.current?.focus();
                                }} aria-label={`移除 ${name}`}>{name} <span aria-hidden="true">×</span></button>
                            </li>)}
                        </ul>
                        <div className="themeSelectionControls">
                            {selected.length > 1 && <div className="themeMode" role="group" aria-label="條件配對方式">
                                <button type="button" aria-pressed={mode === 'all'} onClick={() => setMode('all')}>全部符合</button>
                                <button type="button" aria-pressed={mode === 'any'} onClick={() => setMode('any')}>任一符合</button>
                            </div>}
                            <button type="button" onClick={() => {
                                setSelected([]);
                                setMode('all');
                                heading.current?.focus();
                            }}>清空條件</button>
                        </div>
                    </div>}
                    {results.length > 0
                        ? <AlbumGrid data={results} open={open} sorts={sorts} setSorts={setSorts} inlineSort
                            renderMetadata={album => conditions.filter(({ matches }) => matches.has(album)).map(({ name, matches }) =>
                                <span className="themeReason" key={name}>{name} · {matches.get(album)}</span>)}/>
                        : <p>{emptyMessage ?? (selected.length > 1 && mode === 'all'
                            ? '沒有專輯符合全部條件。可移除一項條件，或改為任一符合。'
                            : '目前沒有符合所選主題的專輯。')}</p>}
                </section>
            </div>
            <dialog ref={drawer} className="themeDrawer" aria-labelledby="themeDrawerHeading">
                <header>
                    <h2 id="themeDrawerHeading" data-heading="section">調整條件</h2>
                    <button type="button" onClick={() => drawer.current?.close()}>完成 · {results.length} 張</button>
                </header>
                <ThemeIndex groups={groups} selected={selected} toggle={toggle}/>
            </dialog>
        </>}
    </div>;
}
