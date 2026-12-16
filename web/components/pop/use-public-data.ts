import { useEffect, useState } from 'react';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export function usePublicData<T>(filename: string) {
    const [value, setValue] = useState<T | 'unavailable' | null>(null);
    useEffect(() => {
        const abort = new AbortController();
        fetch(`${basePath}/data/${filename}`, { signal: abort.signal }).then(response => {
            if (!response.ok) throw new Error(`Failed to read ${filename}`);
            return response.json() as Promise<T>;
        }).then(value => {
            if (!abort.signal.aborted) setValue(value);
        }).catch(() => { if (!abort.signal.aborted) setValue('unavailable'); });
        return () => abort.abort();
    }, [filename]);
    return value;
}
