import type { RouteFile } from '../domain/types';

/** Every JSON file in /templates ships with the app. */
const found = import.meta.glob('/templates/*.json', { eager: true, import: 'default' }) as Record<string, RouteFile>;
export const templates = Object.entries(found).map(([file, data]) => ({ file, data }));
