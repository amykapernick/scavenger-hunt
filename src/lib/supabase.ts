import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
export const configured = !!(url && key);

const make = (storageKey: string) => createClient(url || 'http://localhost', key || 'missing', {
	auth: { storageKey, persistSession: true, autoRefreshToken: configured, detectSessionInUrl: storageKey === 'hunt-admin' },
});
// Separate sessions, so signing in to organise doesn't sign a player out on the same phone.
export const playerApi = make('hunt-player');
export const adminApi = make('hunt-admin');

/** Throw a readable error instead of returning it. */
export const ok = <T,>(r: { data: T; error: { message: string } | null }): NonNullable<T> => {
	if (r.error) throw new Error(r.error.message);
	return r.data as NonNullable<T>;
};
