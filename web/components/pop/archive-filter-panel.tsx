import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { GenreTaxonomy } from '../../../shared/utils/genre-taxonomy.mjs';
import { activeFilterCount, emptyFilters, rangeFields, type ArchiveFilters, type RangeField } from './archive-filters';
import './archive-filter-panel.css';

const panelId = 'archive-filters';

export default function ArchiveFilterPanel({ open, setOpen, filters, applyFilters, taxonomy }: {
    open: boolean;
    setOpen: (open: boolean) => void;
    filters: ArchiveFilters;
    applyFilters: (filters: ArchiveFilters) => void;
    taxonomy: GenreTaxonomy | 'unavailable' | null;
}) {
    const anchor = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const count = activeFilterCount(filters);

    useEffect(() => {
        if (!open) return;
        function dismissOutside(event: PointerEvent) {
            if (event.target instanceof Node && !anchor.current?.contains(event.target)) setOpen(false);
        }
        document.addEventListener('pointerdown', dismissOutside);
        return () => document.removeEventListener('pointerdown', dismissOutside);
    }, [open, setOpen]);

    function close() {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
    }

    return <div ref={anchor} onBlur={event => {
        if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
        if (open && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
        }
    }}>
        <button ref={trigger} className="filterButton" type="button" aria-expanded={open}
            aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
            篩選{count ? ` · ${count}` : ''} {open ? '−' : '＋'}
        </button>
        {open && <FilterForm filters={filters} taxonomy={taxonomy} apply={next => { applyFilters(next); close(); }}/>}
    </div>;
}

function FilterForm({ filters, taxonomy, apply }: {
    filters: ArchiveFilters;
    taxonomy: GenreTaxonomy | 'unavailable' | null;
    apply: (filters: ArchiveFilters) => void;
}) {
    const [invalidRange, setInvalidRange] = useState<RangeField['key'] | null>(null);
    const families = taxonomy && taxonomy !== 'unavailable' ? taxonomy.families : [];

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        const number = (name: string) => {
            const value = values.get(name);
            return typeof value === 'string' && value !== '' ? Number(value) : null;
        };
        const ranges: ArchiveFilters['ranges'] = {};
        for (const { key } of rangeFields) {
            const min = number(`${key}-min`), max = number(`${key}-max`);
            if (min !== null && max !== null && min > max) {
                setInvalidRange(key);
                (form.elements.namedItem(`${key}-min`) as HTMLInputElement).focus();
                return;
            }
            if (min !== null || max !== null) ranges[key] = { min, max };
        }
        apply({ ranges, mode: values.get('mode') === 'any' ? 'any' : 'all', families: values.getAll('family').map(String) });
    }

    return <form id={panelId} className="archiveFilterPanel" aria-label="篩選" onSubmit={submit}>
        <label className="archiveFilterMode">條件組合
            <select name="mode" defaultValue={filters.mode}>
                <option value="all">交集（符合所有條件）</option>
                <option value="any">聯集（符合任一條件）</option>
            </select>
        </label>
        <div className="archiveFilterRanges">
            {rangeFields.map(({ key, label, min, max, digits }) => {
                const invalid = invalidRange === key;
                return <fieldset key={key}>
                    <legend>{label}{digits > 0 && '（滿分 10 分）'}</legend>
                    <div className="archiveFilterBounds">
                        {(['min', 'max'] as const).map(bound => <input key={bound} type="number"
                            inputMode={digits ? 'decimal' : 'numeric'} name={`${key}-${bound}`}
                            aria-label={`${label}${bound === 'min' ? '下限' : '上限'}`}
                            aria-invalid={invalid || undefined} aria-describedby={invalid ? `${key}-error` : undefined}
                            placeholder={bound === 'min' ? '不限下限' : '不限上限'}
                            min={min} max={max} step={10 ** -digits} defaultValue={filters.ranges[key]?.[bound]?.toFixed(digits)}
                            onInput={() => { if (invalid) setInvalidRange(null); }}/>)}
                    </div>
                    {invalid && <p id={`${key}-error`} role="alert">下限須小於或等於上限。</p>}
                </fieldset>;
            })}
        </div>
        <fieldset>
            <legend>流派家族（符合任一所選家族）</legend>
            {families.length ? <div className="archiveFilterFamilies">
                {families.map(({ id, name }) => <label key={id}>
                    <input type="checkbox" name="family" value={id} defaultChecked={filters.families.includes(id)}/>{name}
                </label>)}
            </div> : <p role="status">{taxonomy === null ? '正在載入流派家族…' : '目前無可用的流派家族。'}</p>}
        </fieldset>
        <div className="archiveFilterActions">
            <button type="button" onClick={() => apply(emptyFilters)}>清空篩選</button>
            <button type="submit">套用篩選</button>
        </div>
    </form>;
}
