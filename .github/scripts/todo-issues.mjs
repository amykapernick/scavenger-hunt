/**
 * Keeps GitHub issues in step with TODO.md and to-do comments in the code.
 *   node .github/scripts/todo-issues.mjs            (needs GITHUB_TOKEN and GITHUB_REPOSITORY)
 *   node .github/scripts/todo-issues.mjs --dry-run  (just list what it finds)
 *
 * Each issue carries a hidden key. An item that's ticked, removed or reworded closes its issue
 * (a reworded one opens a new issue). An issue someone closes by hand stays closed.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LABEL = 'todo';
const BOT = 'github-actions[bot]';
const CODE = /\.(m?[jt]sx?|css|sql|html|ya?ml|toml|sh|py)$/;
const SKIP = /(^|\/)(node_modules|dist)\/|^package-lock\.json$|^\.github\/scripts\/|^tests\/todo-issues\.test\.ts$/;
// A comment opener, then the word in capitals, an optional (name), and a colon
const COMMENT = /(?:^|\s|\{)(?:\/\/|\/\*+|\*|#|--|<!--)\s*(TODO|FIXME)(?:\([^)]*\))?:\s*(.+?)\s*(?:\*\/\}?|-->)?\s*$/;

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const key = (...parts) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 16);

export const fromMarkdown = (text) => {
	const items = [];
	const seen = new Set();
	let section = '';
	let fenced = false;
	text.split('\n').forEach((line, i) => {
		if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
		if (fenced) return;
		const heading = line.match(/^#{2,}\s+(.+)/);
		if (heading) section = squash(heading[1]);
		const item = line.match(/^\s*[-*]\s+\[ \]\s+(.+)/);
		if (!item) return;
		const title = squash(item[1]);
		// Keyed by its words alone, so moving it around the file changes nothing
		const id = key('md', title.toLowerCase());
		if (seen.has(id)) return;
		seen.add(id);
		items.push({ key: id, title, path: 'TODO.md', line: i + 1, section });
	});
	return items;
};

export const fromCode = (path, text) => {
	const count = new Map();
	return text.split('\n').flatMap((line, i) => {
		const m = line.match(COMMENT);
		if (!m) return [];
		const title = squash(m[2]);
		const n = (count.get(title) ?? 0) + 1;
		count.set(title, n);
		return [{ key: key('code', path, title.toLowerCase(), String(n)), title, path, line: i + 1, section: '' }];
	});
};

const marker = (id) => `<!-- todo-sync:${id} -->`;
const CLOSED = '<!-- todo-sync-closed -->';
/** Stop text from notifying people or linking other issues. */
const quiet = (s) => s.replace(/([@#])(?=\w)/g, '$1​');

export const issueFor = (item, repo, sha) => ({
	title: quiet(item.title).slice(0, 200),
	body: [
		item.section ? `From **${quiet(item.section)}** in the to-do list.` : 'From a comment in the code.',
		`[${item.path}, line ${item.line}](https://github.com/${repo}/blob/${sha}/${item.path.split('/').map(encodeURIComponent).join('/')}#L${item.line})`,
		'This closes by itself once the item is ticked or removed on `prod`.',
		marker(item.key),
	].join('\n\n'),
});

/** What to do, given what's in the code and the issues this script made before. */
export const plan = (items, issues) => {
	const known = new Map();
	for (const issue of issues) {
		// Anyone can put a marker in an issue, so only trust the bot's own
		if (issue.pull_request || issue.user?.login !== BOT) continue;
		const id = issue.body?.match(/<!-- todo-sync:([0-9a-f]{16}) -->/)?.[1];
		if (id && (!known.has(id) || issue.state === 'open')) known.set(id, issue);
	}
	const wanted = new Set(items.map((i) => i.key));
	return {
		create: items.filter((i) => !known.has(i.key)),
		reopen: items.flatMap((i) => { const k = known.get(i.key); return k?.state === 'closed' && k.body.includes(CLOSED) ? [k] : []; }),
		close: [...known].filter(([id, issue]) => issue.state === 'open' && !wanted.has(id)).map(([, issue]) => issue),
	};
};

const collect = () => {
	const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
	// A missing list is more likely a mistake than everything being finished
	if (!files.includes('TODO.md')) throw new Error('TODO.md is missing, so nothing was changed');
	return [
		...fromMarkdown(readFileSync('TODO.md', 'utf8')),
		...files.filter((f) => CODE.test(f) && !SKIP.test(f)).flatMap((f) => fromCode(f, readFileSync(f, 'utf8'))),
	];
};

const main = async () => {
	const items = collect();
	if (process.argv.includes('--dry-run')) {
		for (const i of items) console.log(`${i.path}:${i.line}  ${i.title}`);
		console.log(`${items.length} items`);
		return;
	}
	const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, GITHUB_SHA: sha = 'prod' } = process.env;
	if (!token || !repo) throw new Error('GITHUB_TOKEN and GITHUB_REPOSITORY are needed');
	const api = async (method, path, body) => {
		const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
			method,
			headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
			body: body && JSON.stringify(body),
		});
		if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
		// GitHub asks for a second between changes
		if (method !== 'GET') await new Promise((r) => setTimeout(r, 1000));
		return res.json();
	};
	const issues = [];
	for (let page = 1; ; page++) {
		const batch = await api('GET', `/issues?state=all&labels=${LABEL}&per_page=100&page=${page}`);
		issues.push(...batch);
		if (batch.length < 100) break;
	}
	const todo = plan(items, issues);
	if (todo.create.length) {
		try { await api('GET', `/labels/${LABEL}`); } catch { await api('POST', '/labels', { name: LABEL, color: '275942', description: 'From TODO.md or a comment in the code' }); }
	}
	for (const i of todo.create) { const made = await api('POST', '/issues', { ...issueFor(i, repo, sha), labels: [LABEL] }); console.log(`Opened #${made.number}: ${i.title}`); }
	for (const i of todo.reopen) { await api('PATCH', `/issues/${i.number}`, { state: 'open', body: i.body.replace(`\n\n${CLOSED}`, '') }); console.log(`Reopened #${i.number}: ${i.title}`); }
	for (const i of todo.close) { await api('PATCH', `/issues/${i.number}`, { state: 'closed', state_reason: 'completed', body: `${i.body}\n\n${CLOSED}` }); console.log(`Closed #${i.number}: ${i.title}`); }
	console.log(`${items.length} items: ${todo.create.length} opened, ${todo.reopen.length} reopened, ${todo.close.length} closed`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
