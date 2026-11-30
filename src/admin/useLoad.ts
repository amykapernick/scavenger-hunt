import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText } from '../ui/kit';

/** Load data, with a reload that keeps showing the old data meanwhile. */
export const useLoad = <T,>(fn: () => Promise<T>, deps: unknown[]) => {
	const [data, setData] = useState<T | null>(null);
	const [error, setError] = useState<string | null>(null);
	const latest = useRef(0);
	const ref = useRef(fn);
	ref.current = fn;
	const reload = useCallback(async () => {
		const n = ++latest.current;
		try {
			const d = await ref.current();
			if (n === latest.current) { setData(d); setError(null); }
		} catch (e) { if (n === latest.current) setError(errorText(e)); }
	}, []);
	useEffect(() => { void reload(); return () => { latest.current++; }; }, deps);
	return { data, error, reload };
};
