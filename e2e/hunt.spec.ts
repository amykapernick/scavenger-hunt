import { expect, test, type Browser, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const watch = (p: Page, errors: string[]) => p.on('pageerror', (e) => errors.push(e.message));

const phone = async (browser: Browser, code: string, name: string, errors: string[]) => {
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
	const p = await ctx.newPage();
	watch(p, errors);
	await p.goto(`/join/${code}`);
	await p.evaluate(() => navigator.serviceWorker.ready);
	await p.getByLabel('Your name').fill(name);
	await p.getByRole('button', { name: 'Join team' }).click();
	return { ctx, p };
};
const answer = async (p: Page, title: string, value: string) => {
	await p.getByLabel(`Answer for ${title}`).fill(value);
	await p.locator('article', { hasText: title }).getByRole('button', { name: 'Check' }).click();
};

test('organise, play offline on two phones, and finish', async ({ browser }) => {
	const errors: string[] = [];
	const org = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
	watch(org, errors);
	org.on('dialog', (d) => void d.accept());

	// Fresh install: first account owns it and gets the templates
	await org.goto('/admin');
	await org.getByRole('button', { name: 'Create an account instead' }).click();
	await org.getByLabel('Email').fill('owner@example.com');
	await org.getByLabel('Password').fill('local-test-password');
	await org.getByRole('button', { name: 'Create account' }).click();
	await org.getByRole('link', { name: 'Routes' }).click();
	await expect(org.getByRole('link', { name: 'Try it anywhere' })).toHaveCount(1);
	await expect(org.getByRole('link', { name: 'Town explorer (starter)' })).toHaveCount(1);
	await shot(org, 'routes');

	// Edit, autosave, publish
	await org.getByRole('link', { name: 'Try it anywhere' }).click();
	await org.getByText('Details and theme').click();
	await org.getByLabel('Introduction').fill('Edited introduction');
	await expect(org.getByText('✓ Saved')).toBeVisible();
	await org.reload();
	await org.getByText('Details and theme').click();
	await expect(org.getByLabel('Introduction')).toHaveValue('Edited introduction');
	await org.getByText('2. The crossroads').click();
	await shot(org, 'editor');
	await org.getByRole('button', { name: 'Publish' }).click();
	await expect(org.getByText('Version 1 ·')).toBeVisible();

	// Share link copies a route into (this) install
	await org.getByRole('button', { name: 'Share link' }).click();
	const link = await org.getByLabel('Share link').inputValue();
	await org.getByRole('link', { name: '← Routes' }).click();
	await org.getByRole('button', { name: 'Add a route' }).click();
	await org.getByLabel('Share link').fill(link);
	await org.getByRole('button', { name: 'Import', exact: true }).click();
	await expect(org).toHaveURL(/routes\/[0-9a-f-]{36}/);
	await expect(org.getByRole('heading', { name: 'Try it anywhere' })).toBeVisible();

	// A hunt: one instance of the route
	await org.getByRole('link', { name: 'Hunts', exact: true }).click();
	await org.getByRole('button', { name: 'New hunt' }).click();
	const route = org.getByLabel('Route', { exact: true });
	await expect(route.locator('option')).toHaveCount(4);
	const ids = await route.locator('option', { hasText: 'Try it anywhere' }).evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
	for (const id of ids) { await route.selectOption(id); await org.waitForTimeout(400); if (!(await org.getByText('published yet').isVisible())) break; }
	await org.getByLabel('Hunt name').fill('Around Perth, Nov 2026');
	const local = (ms: number) => { const d = new Date(Date.now() + ms); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
	await org.getByLabel('Starts').fill(local(3_600_000));
	await org.getByLabel('Back by').fill(local(7_200_000));
	await org.getByRole('button', { name: 'Create hunt' }).click();
	await org.getByRole('tab', { name: 'Teams' }).click();
	await org.getByLabel('New team').fill('Quokkas');
	await org.getByRole('button', { name: 'Add team' }).click();
	const code = (await org.locator('li code').first().textContent())!;

	// Join before it opens, then get it live
	const a = await phone(browser, code, 'Ann', errors);
	await expect(a.p.getByText('hasn’t opened yet')).toBeVisible();
	const b = await phone(browser, code, 'Bob', errors);
	await org.getByRole('button', { name: 'Open the hunt' }).click();
	// Open, but nothing shows until the start time
	await expect(a.p.getByText('to go')).toBeVisible({ timeout: 40_000 });
	await expect(a.p.getByRole('button', { name: 'Start the hunt' })).toBeHidden();
	await expect(a.p.getByText('Base camp')).toBeHidden();
	await expect(a.p.getByText('Back by')).toBeVisible();
	await org.getByRole('tab', { name: 'Settings' }).click();
	await org.getByLabel('Starts').fill(local(-60_000));
	await org.getByLabel('Back by').fill(local(-60_000));
	await org.getByRole('button', { name: 'Save details' }).click();
	await expect(a.p.getByRole('button', { name: 'Start the hunt' })).toBeVisible({ timeout: 40_000 });
	// Past the finish time is a nudge, not a lock
	await expect(a.p.getByText('start heading back')).toBeVisible();
	await expect(b.p.getByRole('button', { name: 'Start the hunt' })).toBeVisible({ timeout: 40_000 });
	await a.p.getByRole('button', { name: 'Start the hunt' }).click();
	await expect(b.p.getByRole('heading', { name: 'Base camp' })).toBeVisible({ timeout: 10_000 });
	await shot(a.p, 'stop');

	// Ann goes offline, even restarts the app, and keeps playing
	await a.ctx.setOffline(true);
	await a.p.reload();
	await expect(a.p.getByRole('heading', { name: 'Base camp' })).toBeVisible();
	await answer(a.p, 'Count the crew', '12');
	await expect(a.p.getByText('Not quite')).toBeVisible();
	await answer(a.p, 'Count the crew', '17');
	await a.p.locator('input[type=file]').setInputFiles({ name: 'team.png', mimeType: 'image/png', buffer: PNG });
	await expect(a.p.getByText('Photo added')).toBeVisible();
	await a.p.getByRole('button', { name: 'Continue to the next clue' }).click();
	await expect(a.p.getByText('Iroorz wkh ulyhu')).toBeVisible();
	await shot(a.p, 'clue-offline');
	await answer(a.p, 'Signpost message', 'follow the RIVER!');
	await a.p.getByRole('button', { name: 'Up the hill' }).click();
	await a.p.getByRole('button', { name: 'Continue to the next clue' }).click();
	await expect(a.p.getByRole('heading', { name: 'The hilltop' })).toBeVisible();

	// Bob, still online, independently reaches the fork later and picks the other way
	await answer(b.p, 'Count the crew', '17');
	await b.p.getByRole('button', { name: 'Continue to the next clue' }).click();
	await answer(b.p, 'Signpost message', 'follow the river');
	await b.p.getByRole('button', { name: 'Into the forest' }).click();
	await b.p.getByRole('button', { name: 'Continue to the next clue' }).click();
	await expect(b.p.getByRole('heading', { name: 'The forest' })).toBeVisible();

	// Ann reconnects: earliest choice wins on both phones
	await a.ctx.setOffline(false);
	await expect(a.p.getByText('✓ Up to date')).toBeVisible({ timeout: 20_000 });
	await expect(b.p.getByRole('heading', { name: 'The hilltop' })).toBeVisible({ timeout: 40_000 });

	// Organiser sees it, reviews the photo, messages, helps
	await org.getByRole('tab', { name: 'Progress' }).click();
	await expect(org.getByRole('cell', { name: /The hilltop/ })).toBeVisible({ timeout: 50_000 });
	await org.getByRole('tab', { name: /Photos/ }).click();
	await expect(org.getByRole('img', { name: 'Submitted photo' })).toBeVisible();
	await org.getByLabel('Points').fill('8');
	await org.getByRole('button', { name: 'Approve' }).click();
	await expect(org.getByText('No photos to review')).toBeVisible();
	await org.getByRole('tab', { name: 'Messages' }).click();
	await org.getByLabel('Message every team').fill('Back by 5pm!');
	await org.getByRole('button', { name: 'Send to everyone' }).click();
	await expect(b.p.getByText('Back by 5pm!')).toBeVisible({ timeout: 40_000 });
	await shot(b.p, 'message');
	await b.p.getByRole('button', { name: 'Got it' }).click();
	await org.getByRole('tab', { name: 'Progress' }).click();
	await org.getByRole('button', { name: 'Help Quokkas' }).click();
	await org.getByRole('button', { name: 'Mark done' }).click();
	await expect(b.p.getByRole('button', { name: 'Continue to the next clue' })).toBeVisible({ timeout: 40_000 });
	await org.getByRole('button', { name: 'Close' }).click();

	// Finish
	await b.p.getByRole('button', { name: 'Continue to the next clue' }).click();
	await answer(b.p, 'Riddle', 'A map');
	await b.p.getByRole('button', { name: 'Finish the hunt' }).click();
	await expect(b.p.getByRole('heading', { name: 'Finished!' })).toBeVisible();
	// 10 count - 1 wrong + 8 photo + 15 gate + 15 plaque + 10 riddle
	await expect(b.p.locator('.celebrate').getByText('57 points')).toBeVisible({ timeout: 40_000 });
	await shot(b.p, 'finished');
	await expect(org.getByRole('cell', { name: '57' })).toBeVisible({ timeout: 50_000 });
	await shot(org, 'progress');
	await org.getByRole('button', { name: 'End the hunt' }).click();
	await org.getByRole('button', { name: 'Publish results' }).click();
	await expect(b.p.getByRole('heading', { name: 'Results' })).toBeVisible({ timeout: 40_000 });

	// Photos can be saved by the team and the organiser, then cleaned up
	await b.p.getByText('Team photos (1)').click();
	await b.p.getByRole('button', { name: 'Get our photos' }).click();
	const zip = b.p.waitForEvent('download');
	await b.p.getByRole('button', { name: 'Download as zip' }).click();
	expect((await zip).suggestedFilename()).toContain('Quokkas photos.zip');
	await org.getByRole('tab', { name: /Photos/ }).click();
	const all = org.waitForEvent('download');
	await org.getByRole('button', { name: 'Download all photos' }).click();
	expect((await all).suggestedFilename()).toContain('photos.zip');
	await org.getByRole('tab', { name: 'Settings' }).click();
	await org.getByRole('button', { name: 'Delete photos, locations and messages' }).click();
	await org.getByRole('tab', { name: 'Progress' }).click();
	await expect(org.getByRole('cell', { name: '57' })).toBeVisible();
	await org.getByRole('tab', { name: 'Teams' }).click();
	await expect(org.getByText('2 players')).toBeVisible();

	// Duplicate: same route, clean slate
	await org.getByRole('link', { name: '← Hunts' }).click();
	await org.getByRole('button', { name: 'Duplicate' }).click();
	await org.getByRole('button', { name: 'With the same team names' }).click();
	await expect(org.getByRole('cell', { name: 'Not started' })).toBeVisible();
	await org.getByRole('tab', { name: 'Print' }).click();
	await expect(org.getByRole('img', { name: 'QR code for Quokkas' })).toBeVisible();
	expect(errors).toEqual([]);
});

test('teams sign up, and stops match what players chose', async ({ browser }) => {
	const errors: string[] = [];
	const org = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
	watch(org, errors);
	org.on('dialog', (d) => void d.accept());
	await org.goto('/admin');
	await org.getByLabel('Email').fill('owner@example.com');
	await org.getByLabel('Password').fill('local-test-password');
	await org.getByRole('button', { name: 'Sign in', exact: true }).click();

	// A shared route file with tagged stops
	const stop = (id: string, x: object) => ({ id, title: id, clue: `Clue ${id}`, location: { name: '' }, body: `Welcome to ${id}`, challenges: [{ id: `${id}c`, kind: 'text', title: `Task ${id}`, prompt: '', points: 10, required: true, hints: [], answers: ['x'] }], outro: '', next: { type: 'next' }, ...x });
	const file = (personalise: string) => ({ format: 'scavenger-hunt-route', formatVersion: 1, route: { name: `Matched ${personalise}`, settings: { flow: 'fixed', scoring: 'points', personalise, stopCount: 3 }, stops: [
		stop('Brewery', { interests: ['Drink'] }), stop('Playground', { interests: ['Activities'], needs: ['Child friendly'] }), stop('Cliffs', { interests: ['Walking'] }), stop('Finish', { mustDo: true, needs: ['Child friendly'] }),
	] } });
	const hunt = async (personalise: string) => {
		await org.getByRole('link', { name: 'Routes' }).click();
		await org.getByRole('button', { name: 'Add a route' }).click();
		await org.locator('dialog input[type=file]').setInputFiles({ name: 'r.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file(personalise))) });
		await expect(org.getByRole('heading', { name: `Matched ${personalise}` })).toBeVisible();
		await org.getByRole('button', { name: 'Publish' }).click();
		await expect(org.getByText('Version 1 ·')).toBeVisible();
		await org.getByRole('link', { name: 'Hunts', exact: true }).click();
		await org.getByRole('button', { name: 'New hunt' }).click();
		await org.getByLabel('Route', { exact: true }).selectOption({ label: `Matched ${personalise}` });
		await org.getByLabel('Hunt name').fill(`Hunt ${personalise}`);
		await org.getByRole('button', { name: 'Create hunt' }).click();
		await org.getByRole('tab', { name: 'Teams' }).click();
		await org.getByRole('button', { name: 'Let teams sign up' }).click();
		return (await org.locator('section code').first().textContent())!;
	};
	const signUp = async (code: string, team: string) => {
		const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
		watch(p, errors);
		await p.goto(`/signup/${code}`);
		await p.getByLabel('Team name').fill(team);
		await p.getByLabel('Your name').fill('Cat');
		await p.getByRole('button', { name: 'Create team' }).click();
		await expect(p.getByText('You’re in')).toBeVisible();
		return p;
	};

	// Automatic: choose before it opens, then play
	const p = await signUp(await hunt('auto'), 'Families');
	await p.getByRole('checkbox', { name: 'Child friendly' }).check();
	await p.getByRole('checkbox', { name: 'Drink' }).check();
	await shot(p, 'choices');
	await expect(org.getByLabel('Team name')).toHaveValue('Families', { timeout: 50_000 });
	await org.getByRole('button', { name: 'Open the hunt' }).click();
	await expect(p.getByText('2 stops, plus 1 optional')).toBeVisible({ timeout: 40_000 });
	await p.getByRole('button', { name: 'Start the hunt' }).click();
	await expect(p.getByRole('heading', { name: 'Optional stop' })).toBeVisible();
	await expect(p.getByText('Not marked as child friendly')).toBeVisible();
	await expect(p.getByText('Clue Brewery')).toBeHidden();
	await shot(p, 'optional');
	expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await p.getByRole('button', { name: 'Pass' }).click();
	await expect(p.getByText('Welcome to Playground')).toBeVisible();
	await answer(p, 'Task Playground', 'x');
	await p.getByRole('button', { name: 'Continue to the next clue' }).click();
	await answer(p, 'Task Finish', 'x');
	await p.getByRole('button', { name: 'Finish the hunt' }).click();
	await expect(p.locator('.celebrate').getByText('20 points · 100%')).toBeVisible();
	await org.getByRole('tab', { name: 'Progress' }).click();
	await expect(org.getByText('100% of 20')).toBeVisible({ timeout: 50_000 });

	// Approval: the team waits for the organiser's list
	const q = await signUp(await hunt('approve'), 'Walkers');
	await q.getByRole('checkbox', { name: 'Walking', exact: true }).check();
	await expect(org.getByLabel('Team name')).toHaveValue('Walkers', { timeout: 50_000 });
	await org.getByRole('button', { name: 'Open the hunt' }).click();
	await expect(q.getByText('organiser is choosing your stops')).toBeVisible({ timeout: 40_000 });
	await expect(org.getByText('1 team needs its stops approved')).toBeVisible();
	await org.getByRole('button', { name: 'Stops for Walkers' }).click();
	await expect(org.getByRole('dialog').getByText('Walking', { exact: true })).toBeVisible();
	await shot(org, 'plan');
	await org.getByRole('button', { name: 'Remove Brewery' }).click();
	await org.getByRole('button', { name: '+ Playground' }).click();
	await org.getByRole('button', { name: 'Move Playground up' }).click();
	await org.getByRole('button', { name: 'Approve these stops' }).click();
	await expect(q.getByRole('button', { name: 'Start the hunt' })).toBeVisible({ timeout: 40_000 });
	await q.getByRole('button', { name: 'Start the hunt' }).click();
	await expect(q.getByText('Welcome to Cliffs')).toBeVisible();
	await expect(q.getByText('Stop 1 of 3')).toBeVisible();
	expect(errors).toEqual([]);
});

test('find places, then build a route from them', async ({ browser }) => {
	const org = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
	// Never calls the real search service from tests
	await org.route('https://nominatim.openstreetmap.org/**', (r) => r.fulfill({ json: [{ name: 'Fremantle Prison', lat: '-32.055344', lon: '115.753456', display_name: 'Fremantle Prison, 1 The Terrace, Fremantle', address: { house_number: '1', road: 'The Terrace', suburb: 'Fremantle' } }], headers: { 'access-control-allow-origin': '*' } }));
	await org.goto('/admin');
	await org.getByLabel('Email').fill('owner@example.com');
	await org.getByLabel('Password').fill('local-test-password');
	await org.getByRole('button', { name: 'Sign in', exact: true }).click();
	await org.getByRole('link', { name: 'Locations' }).click();
	await org.getByRole('button', { name: 'Add a location' }).click();
	await org.getByLabel('Find the place').fill('freo prison');
	await org.getByRole('button', { name: 'Search' }).click();
	await org.getByRole('button', { name: /1 The Terrace/ }).click();
	await expect(org.getByLabel('Name', { exact: true })).toHaveValue('Fremantle Prison');
	await expect(org.getByLabel('Latitude')).toHaveValue('-32.055344');
	await expect(org.getByRole('link', { name: 'Check on a map' })).toBeVisible();
	await shot(org, 'lookup');
	await org.getByLabel('Tags').fill('History, Unknown tag');
	await org.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(org.getByText('Fremantle · 1 The Terrace, Fremantle')).toBeVisible();

	await org.locator('label', { hasText: 'Import' }).locator('input').setInputFiles({ name: 'l.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([
		{ name: 'Markets', lat: -32.056, lng: 115.7496, tags: ['Food'] }, { name: 'Zoo', lat: -31.977, lng: 115.8546 }, { name: 'Mystery', notes: 'Check the location: unknown.' }, { name: 'Park', lat: -31.96, lng: 115.84, points: [{ name: 'Lookout', lat: -31.959, lng: 115.844 }, { name: 'Memorial' }] }, { name: 'Twice' }, { name: 'Twice', tags: ['Food'] },
	])) });
	await expect(org.getByText('Added 6 locations.')).toBeVisible();
	await org.getByRole('checkbox', { name: /to add a location to or check/ }).check();
	await expect(org.getByText('3 locations', { exact: true })).toBeVisible();

	await org.getByRole('link', { name: 'Routes' }).click();
	await org.getByRole('button', { name: 'Add a route' }).click();
	await org.getByRole('button', { name: 'Start from scratch' }).click();
	await org.getByRole('button', { name: 'Add from your locations' }).click();
	await org.getByRole('button', { name: 'Select all shown' }).click();
	await org.getByRole('checkbox', { name: /Just Lookout/ }).check();
	await org.getByRole('button', { name: 'Add 8 stops' }).click();
	await expect(org.getByText(/About 2\d km in this order|About 1\d km in this order/)).toBeVisible();
	await org.getByText(/Fremantle Prison 0 challenges/).click();
	await expect(org.getByRole('checkbox', { name: 'History' })).toBeChecked();
	await expect(org.getByText('✓ Saved')).toBeVisible();

	// One stop could be in two places, another is just an idea: settled on the hunt
	await org.getByText(/Park 0 challenges/).click();
	await expect(org.getByRole('textbox', { name: 'Point 2', exact: true })).toHaveValue('Memorial');
	const route = { format: 'scavenger-hunt-route', formatVersion: 1, route: { name: 'Ideas', settings: { flow: 'fixed' }, stops: [
		{ id: 'burger', title: 'Burgers', choose: true, options: [{ name: 'Wembley', lat: -31.94, lng: 115.815 }, { name: 'North Freo', lat: -32.035, lng: 115.753 }] },
		{ id: 'room', title: 'Escape room', choose: true }, { id: 'risky', title: 'Risky island' }, { id: 'end', points: [{ id: 'p1', name: 'Steps' }], challenges: [{ id: 'c1', kind: 'text', title: 'Count', answers: ['x'], pointId: 'p1' }], title: 'End', location: { name: 'City', lat: -31.953, lng: 115.857 } },
	] } };
	await org.getByRole('link', { name: 'Routes', exact: true }).click();
	await org.getByRole('button', { name: 'Add a route' }).click();
	await org.locator('dialog input[type=file]').setInputFiles({ name: 'r.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(route)) });
	await expect(org.getByRole('heading', { name: 'Ideas' })).toBeVisible();
	await org.getByRole('button', { name: 'Publish' }).click();
	await expect(org.getByText('Version 1 ·')).toBeVisible();
	await org.getByRole('link', { name: 'Hunts', exact: true }).click();
	await org.getByRole('button', { name: 'New hunt' }).click();
	await org.getByLabel('Route', { exact: true }).selectOption({ label: 'Ideas' });
	await org.getByLabel('Hunt name').fill('Ideas hunt');
	await org.getByRole('button', { name: 'Create hunt' }).click();
	await org.getByRole('tab', { name: 'Teams' }).click();
	await org.getByLabel('New team').fill('Solo');
	await org.getByRole('button', { name: 'Add team' }).click();
	const code = (await org.locator('li code').first().textContent())!;
	await expect(org.getByRole('button', { name: 'Open the hunt' })).toBeDisabled();
	await org.getByRole('tab', { name: 'Places (1)' }).click();
	await expect(org.getByLabel('Place for Burgers').locator('option').first()).toHaveText('Recommended: Wembley');
	await org.getByRole('textbox', { name: 'Find the place' }).first().fill('fremantle');
	await org.getByRole('button', { name: 'Search' }).first().click();
	await org.getByRole('button', { name: /1 The Terrace/ }).click();
	await expect(org.getByLabel('Place for Burgers').locator('option').first()).toHaveText('Recommended: North Freo');
	await expect(org.getByText('2.3 km from Fremantle')).toBeVisible();
	await org.getByLabel('Place for Burgers').selectOption('0');
	await expect(org.getByText('Recommended instead: North Freo')).toBeVisible();
	await org.getByRole('button', { name: 'Use it' }).click();
	await expect(org.getByText('Recommended instead')).toBeHidden();
	await org.getByLabel('Place for Escape room').selectOption('leave-out');
	await org.getByRole('checkbox', { name: 'Risky island' }).click();
	await expect(org.getByRole('checkbox', { name: 'Risky island' })).not.toBeChecked();
	await expect(org.getByRole('checkbox', { name: 'Steps (1 challenge)' })).toBeChecked();
	await shot(org, 'places');
	await expect(org.getByRole('tab', { name: 'Places', exact: true })).toBeVisible();
	await org.getByRole('button', { name: 'Open the hunt' }).click();
	await expect(org.getByRole('button', { name: 'End the hunt' })).toBeVisible();
	const { p } = await phone(browser, code, 'Ann', []);
	await p.getByRole('button', { name: 'Start the hunt' }).click();
	await expect(p.getByText('📍 North Freo')).toBeVisible();
	await expect(p.getByText('Stop 1 of 2')).toBeVisible();
	await p.getByRole('button', { name: 'Continue to the next clue' }).click();
	await expect(p.locator('article').getByText('📍 Steps')).toBeVisible();
});

test('practice hunt works and phones don’t scroll sideways', async ({ page }) => {
	await page.goto('/');
	await shot(page, 'home');
	await page.getByRole('button', { name: 'Play the practice hunt' }).click();
	await page.getByRole('button', { name: 'Start the hunt' }).click();
	await expect(page.getByRole('heading', { name: 'Base camp' })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('organiser can reset a forgotten password', async ({ page, request }) => {
	await page.goto('/admin');
	await page.getByRole('button', { name: 'Forgot your password?' }).click();
	await page.getByLabel('Email').fill('owner@example.com');
	await page.getByRole('button', { name: 'Send reset link' }).click();
	await expect(page.getByText('reset link is on its way')).toBeVisible();
	const mail = 'http://127.0.0.1:55324/api/v1';
	let id = '';
	await expect.poll(async () => (id = (await (await request.get(`${mail}/messages`)).json()).messages?.[0]?.ID ?? '')).not.toBe('');
	const body = (await (await request.get(`${mail}/message/${id}`)).json()) as { HTML: string };
	await page.goto(body.HTML.match(/href="([^"]+)"/)![1].replace(/&amp;/g, '&'));
	await page.getByLabel('New password').fill('a-brand-new-password');
	await page.getByRole('button', { name: 'Save password' }).click();
	await expect(page.getByRole('heading', { name: 'Hunts' })).toBeVisible();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page.getByLabel('Email').fill('owner@example.com');
	await page.getByLabel('Password').fill('a-brand-new-password');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Hunts' })).toBeVisible();
});

test('iPhones are told how to install', async ({ browser }) => {
	const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
	const page = await ctx.newPage();
	await page.goto('/');
	await page.getByRole('button', { name: 'Play the practice hunt' }).click();
	// Practice needs no install, so it stays out of the way
	await expect(page.getByRole('button', { name: 'Start the hunt' })).toBeVisible();
	await expect(page.getByText('Add this to your home screen')).toBeHidden();
	const id = await page.evaluate(async () => {
		const open = indexedDB.open('scavenger-hunt');
		const db = await new Promise<IDBDatabase>((r) => { open.onsuccess = () => r(open.result); });
		const store = db.transaction('sessions', 'readwrite').objectStore('sessions');
		const get = store.get('local-practice');
		return new Promise<string>((r) => { get.onsuccess = () => { store.put({ ...get.result, teamId: 'real', local: false }).onsuccess = () => r('real'); }; });
	});
	await page.goto(`/play/${id}`);
	await expect(page.getByText('Add to Home Screen', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Not now' }).click();
	await expect(page.getByText('Add this to your home screen')).toBeHidden();
});
