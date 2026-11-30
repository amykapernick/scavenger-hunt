import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript, run directly by GitHub Actions
import * as todo from '../.github/scripts/todo-issues.mjs';

const { fromCode, fromMarkdown, issueFor, plan } = todo as any;
const titles = (x: { title: string }[]) => x.map((i) => i.title);
const bot = (item: any, over = {}) => ({ number: 1, state: 'open', user: { login: 'github-actions[bot]' }, title: item.title, ...issueFor(item, 'o/r', 'abc'), ...over });

describe('to-do issues', () => {
	it('reads unticked items only, with their section', () => {
		const md = '# To do\n- [ ] Top\n## Later\n- [x] Done\n- [ ]  Two   spaces\n  - [ ] Nested\n- plain\n```\n- [ ] In code\n```\n- [ ] top';
		expect(titles(fromMarkdown(md))).toEqual(['Top', 'Two spaces', 'Nested']);
		expect(fromMarkdown(md)[1]).toMatchObject({ section: 'Later', line: 5 });
	});
	it('keeps an item’s identity when it moves', () => {
		expect(fromMarkdown('- [ ] A')[0].key).toBe(fromMarkdown('## X\n\n- [ ] B\n- [ ] a')[1].key);
	});
	it('finds comments in each language, and not lookalikes', () => {
		const code = ['// TODO: one', '\tx(); // TODO(amy): two', '/* FIXME: three */', '{/* TODO: four */}', '-- TODO: five', '# TODO: six', '<!-- TODO: seven -->', ' * TODO: eight',
			'const TODO = 1;', '// todo: lower case', '// see TODO.md', '"https://TODO: no"', '// Not a TODO: mid-sentence'].join('\n');
		expect(titles(fromCode('a.ts', code))).toEqual(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']);
	});
	it('tells identical comments apart, but not by line number', () => {
		const a = fromCode('a.ts', '// TODO: x\n// TODO: x');
		expect(a[0].key).not.toBe(a[1].key);
		expect(fromCode('a.ts', '\n\n// TODO: x')[0].key).toBe(a[0].key);
		expect(fromCode('b.ts', '// TODO: x')[0].key).not.toBe(a[0].key);
	});
	it('doesn’t notify people or link issues', () => {
		const i = issueFor(fromMarkdown('- [ ] ask @someone about #12')[0], 'o/r', 'abc');
		expect(i.title).not.toMatch(/@someone|#12/);
	});
	it('opens new items once and closes finished ones', () => {
		const [a, b] = fromMarkdown('- [ ] A\n- [ ] B');
		expect(titles(plan([a, b], []).create)).toEqual(['A', 'B']);
		expect(plan([a, b], [bot(a)])).toMatchObject({ create: [b], close: [], reopen: [] });
		expect(plan([b], [bot(a), bot(b)]).close).toHaveLength(1);
	});
	it('reopens what it closed, but respects issues closed by hand', () => {
		const [a] = fromMarkdown('- [ ] A');
		expect(plan([a], [bot(a, { state: 'closed' })])).toEqual({ create: [], reopen: [], close: [] });
		const closed = bot(a, { state: 'closed' });
		closed.body += '\n\n<!-- todo-sync-closed -->';
		expect(plan([a], [closed]).reopen).toHaveLength(1);
		expect(plan([], [closed]).close).toHaveLength(0);
	});
	it('ignores markers it didn’t write', () => {
		const [a] = fromMarkdown('- [ ] A');
		const fake = bot(a, { user: { login: 'someone' } });
		expect(plan([a], [fake]).create).toHaveLength(1);
		expect(plan([], [fake, bot(a, { pull_request: {} })]).close).toHaveLength(0);
	});
});
