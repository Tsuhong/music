import { useId, type CSSProperties, type ReactNode } from 'react';
import type { Entry, FamilyEntry, GenreEntry } from '../../../../shared/utils/genre-collection.mjs';
import { genreKey } from '../../../../shared/utils/genre-taxonomy.mjs';

export type Selection = { kind: 'family' | 'genre'; id: string; parentId?: string };
export type IndexSort = 'name' | 'count' | 'rating';
export const selectionKey = ({ kind, id }: Selection) => `${kind}:${id}`;
const familyAccent = (family: FamilyEntry) => ({ '--genre-accent': family.color || 'var(--text-secondary)' }) as CSSProperties;

type Props = {
    families: FamilyEntry[];
    childrenFor: (family: FamilyEntry) => GenreEntry[];
    query: string;
    search: (value: string) => void;
    order: IndexSort;
    sort: (value: IndexSort) => void;
    expanded: Set<string>;
    toggleFamily: (id: string) => void;
    chosen: Set<string>;
    mode: 'browse' | 'combine';
    changeMode: (mode: 'browse' | 'combine') => void;
    home: () => void;
    choose: (selection: Selection) => void;
    drawerActions?: ReactNode;
};

export default function GenreIndex({ families, childrenFor, query, search, order, sort, expanded,
    toggleFamily, chosen, mode, changeMode, home, choose, drawerActions }: Props) {
    const indexId = useId();
    const term = genreKey(query);
    const isMatch = (entry: Entry, aliases: string[] = []) =>
        [entry.name, entry.zh ?? '', ...aliases].some(name => genreKey(name).includes(term));
    const rows = families.flatMap(family => {
        const children = childrenFor(family).filter(genre => !term || isMatch(family) || isMatch(genre, genre.aliases));
        return children.length ? [{ family, children }] : [];
    });

    const entryControl = (entry: Entry, kind: Selection['kind'], parentId?: string) => {
        const selection = { kind, id: entry.id, parentId };
        const selected = chosen.has(selectionKey(selection));
        const content = <><span>{entry.name}{entry.zh?.trim() && <small>{entry.zh}</small>}</span>
            <span className="genreCount" aria-label={`${entry.ids.size} 張唱片`}>{entry.ids.size}</span></>;
        return mode === 'combine' ? <label className="genreChoice" data-selected={selected || undefined}>
            <input type="checkbox" checked={selected} onChange={() => choose(selection)}/>{content}
        </label> : <button type="button" className="genreChoice" aria-current={selected || undefined}
            onClick={() => choose(selection)}>{content}</button>;
    };

    return <nav className="genreIndex" aria-label="流派索引">
        <div className="genreIndexHeading"><h2 data-heading="section">流派索引</h2>{drawerActions}</div>
        <button type="button" className="genreChoice genreHome" aria-current={mode === 'browse' && !chosen.size ? true : undefined}
            onClick={home}>全部流派</button>
        <label className="genreField">搜尋流派
            <input type="search" value={query} onChange={event => search(event.target.value)} placeholder="名稱、譯名或別名"/>
        </label>
        <label className="genreField">索引排序
            <select value={order} onChange={event => sort(event.target.value as IndexSort)}>
                <option value="name">名稱</option><option value="count">館藏數量</option><option value="rating">個人平均評分</option>
            </select>
        </label>
        <div className="genreControls" role="group" aria-label="索引模式">
            <button type="button" aria-pressed={mode === 'browse'} onClick={() => changeMode('browse')}>瀏覽</button>
            <button type="button" aria-pressed={mode === 'combine'} onClick={() => changeMode('combine')}>組合</button>
        </div>
        {!rows.length && <p role="status">{term ? '沒有符合搜尋的流派。' : '索引目前沒有流派。'}</p>}
        <ul className="genreFamilyList">{rows.map(({ family, children }) => {
            const open = Boolean(term) || expanded.has(family.id);
            const childId = `${indexId}-${family.id}`;
            return <li key={family.id} style={familyAccent(family)}>
                <div className="genreFamilyRow">
                    {term ? <span className="genreDisclosure" aria-hidden="true">▾</span> :
                        <button type="button" className="genreDisclosure" aria-expanded={open} aria-controls={childId}
                            aria-label={`${open ? '折疊' : '展開'} ${family.name}`} onClick={() => toggleFamily(family.id)}>
                            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                        </button>}
                    {entryControl(family, 'family')}
                </div>
                <ul id={childId} hidden={!open} className="genreChildList">
                    {open && children.map(genre => <li key={genre.id}>{entryControl(genre, 'genre', family.id)}</li>)}
                </ul>
            </li>;
        })}</ul>
    </nav>;
}
