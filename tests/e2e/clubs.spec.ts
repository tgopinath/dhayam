/**
 * Clubs end to end on the Firebase emulators, three people at 360 px:
 * create / join (code and open list), presence, a reaction, a club table started from the club and
 * finished (forced to the end by the server's own bot logic), then table history, the club leaderboard
 * and the weekly club ranking. Screenshots go to $SHOTS_DIR (default: test-results/shots).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.SHOTS_DIR ?? join('test-results', 'shots');
mkdirSync(SHOTS, { recursive: true });

async function person(browser: Browser, name: string): Promise<Page> {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem('dhayam.tutorialSeen', '1'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${name}] pageerror`, e.message));
  await page.goto('/');
  await page.getByPlaceholder('e.g. Kavya').fill(name);
  await page.getByRole('button', { name: 'Play as guest' }).click();
  await expect(page.locator('.hello-name')).toHaveText(name);
  return page;
}

const tab = (p: Page, label: string) => p.locator('nav.tabs').getByRole('button', { name: label }).click();
const seg = (p: Page, label: string) => p.locator('.seg').getByRole('button', { name: label, exact: true }).click();

test('three people: club, presence, reaction, club table, leaderboard', async ({ browser }) => {
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Bala');
  const c = await person(browser, 'Chitra');

  // A creates a club, picking a generated name first and then typing one
  await tab(a, 'Clubs');
  await expect(a.getByText('You are not in a club yet')).toBeVisible();
  await a.getByRole('button', { name: 'Create club' }).click();
  const sheet = a.getByRole('dialog', { name: 'Create club' });
  await sheet.locator('.name-ideas .chip').first().click();
  await expect(sheet.getByRole('textbox')).not.toHaveValue('');
  await sheet.getByRole('textbox').fill('Fu ck squad');
  await expect(sheet.getByText('Please choose a friendlier name')).toBeVisible();
  await sheet.getByRole('textbox').fill('Madurai Tigers');
  await sheet.getByRole('button', { name: 'Create club' }).click();
  await expect(a.locator('.appbar h1')).toHaveText('🦚 Madurai Tigers');

  await seg(a, 'Members');
  const code = (await a.locator('.room-code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{6}$/);

  // B joins with the code, C finds the open club
  await tab(b, 'Clubs');
  await b.getByLabel('Club code').fill(code);
  await b.getByRole('button', { name: 'Join with code' }).click();
  await expect(b.locator('.appbar h1')).toHaveText('🦚 Madurai Tigers');
  await tab(c, 'Clubs');
  await seg(c, 'Open clubs');
  await c.locator('.club-row', { hasText: 'Madurai Tigers' }).getByRole('button', { name: 'Join' }).click();
  await expect(c.locator('.appbar h1')).toHaveText('🦚 Madurai Tigers');

  // presence: A sees all three online
  await seg(a, 'Hang-out');
  await expect(a.locator('.section-title', { hasText: 'Online now' })).toHaveText('Online now · 3');
  await expect(a.locator('.online-pill')).toHaveCount(3);
  await expect(a.locator('.member-row')).toHaveCount(0);

  // B sends a reaction; A and C see it. Then a quick phrase after the 3 s gap.
  await b.getByRole('button', { name: 'Vanakkam' }).click();
  await expect(a.locator('.react-feed li', { hasText: 'Bala' })).toContainText('🙏');
  await expect(c.locator('.react-feed li', { hasText: 'Bala' })).toContainText('🙏');
  await b.waitForTimeout(3200);
  await b.getByRole('button', { name: "Let's play!" }).click();
  await expect(a.locator('.react-feed li', { hasText: "Let's play!" })).toBeVisible();
  await a.waitForTimeout(2500); // presence must survive re-renders and remounts
  await expect(a.locator('.section-title', { hasText: 'Online now' })).toHaveText('Online now · 3');
  await a.screenshot({ path: join(SHOTS, 'club-lobby-360.png') });
  await a.locator('.react-feed').scrollIntoViewIfNeeded();
  await a.screenshot({ path: join(SHOTS, 'club-reactions-360.png') });
  await a.locator('.online-strip').scrollIntoViewIfNeeded();

  // Tamil UI
  await a.getByRole('button', { name: 'தமிழில் காட்டு' }).click();
  await expect(a.locator('.section-title', { hasText: 'இப்போது ஆன்லைனில்' })).toBeVisible();
  await a.screenshot({ path: join(SHOTS, 'club-lobby-tamil-360.png'), fullPage: false });
  await a.getByRole('button', { name: 'Show in English' }).click();

  // A starts a 3-seat club table for three people; B and C join from the hang-out
  await a.getByRole('button', { name: 'Start a club table' }).first().click();
  const start = a.getByRole('dialog', { name: 'Start a club table' });
  await start.locator('.setting', { hasText: 'Seats' }).getByRole('button', { name: '3', exact: true }).click();
  await start.locator('.setting', { hasText: 'People' }).getByRole('button', { name: '3', exact: true }).click();
  await start.getByRole('button', { name: 'Start a club table' }).click();
  await expect(a.getByText('Club table · Madurai Tigers')).toBeVisible();
  const room = (await a.locator('.room-code').textContent())!.trim();
  for (const p of [b, c]) {
    await expect(p.locator('.list-row', { hasText: room })).toBeVisible();
    await p.locator('.list-row', { hasText: room }).getByRole('button', { name: 'Join' }).click();
    await expect(p.getByText('Club table · Madurai Tigers')).toBeVisible();
    await p.getByRole('button', { name: "I'm ready" }).click();
  }
  await a.getByRole('button', { name: 'Start game' }).click();
  await expect(a.locator('.game')).toBeVisible();

  // forced end: the server's own bot logic plays every seat to a normal finish
  const ff = await a.request.post('/__dev/fastforward', { data: { code: room, uid: 'e2e' } });
  expect((await ff.json()).status).toBe('finished');
  for (const p of [a, b, c]) {
    const home = p.getByRole('button', { name: 'Home', exact: true });
    await expect(home).toBeVisible({ timeout: 60_000 });
    await home.click();
    await expect(p.locator('.appbar h1')).toHaveText('🦚 Madurai Tigers');
  }

  // the game was recorded once: history, club leaderboard, weekly ranking
  await seg(a, 'Tables');
  await expect(a.locator('.history-row')).toHaveCount(1);
  await expect(a.locator('.history-row')).toContainText('won');
  await seg(a, 'Leaderboard');
  await expect(a.locator('.club-board li')).toHaveCount(3);
  await expect(a.locator('.club-board li').first()).toContainText('1 wins');
  await expect(a.locator('.club-board li').nth(1)).toContainText('0 wins');
  await a.screenshot({ path: join(SHOTS, 'club-leaderboard-360.png'), fullPage: false });
  await seg(a, 'All time');
  await expect(a.locator('.club-board li')).toHaveCount(1);
  await expect(a.locator('.club-head')).toContainText('1 pts');

  await a.locator('.appbar').getByRole('button', { name: 'Back' }).click();
  await expect(a.locator('.club-row', { hasText: 'Madurai Tigers' })).toBeVisible();
  await a.screenshot({ path: join(SHOTS, 'club-list-360.png'), fullPage: false });
  await seg(a, 'Ranking');
  await expect(a.locator('.board-list li', { hasText: 'Madurai Tigers' })).toContainText('1 pts');
  await a.screenshot({ path: join(SHOTS, 'club-ranking-360.png'), fullPage: false });
});
