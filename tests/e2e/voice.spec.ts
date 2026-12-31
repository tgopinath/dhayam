/** Two people in one online room talk over WebRTC voice chat (fake microphones, Firebase emulators). */
import { expect, test, type Browser, type Page } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });

/** whose voice join takes long to reach the server */
const slow = { name: '' };

async function person(browser: Browser, name: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  await ctx.addInitScript(() => {
    localStorage.setItem('dhayam.tutorialSeen', '1');
    // keep every connection so the test can read real audio statistics
    const Real = window.RTCPeerConnection;
    (window as any).pcs = [];
    window.RTCPeerConnection = class extends Real {
      constructor(c?: RTCConfiguration) {
        super(c);
        (window as any).pcs.push(this);
      }
    };
  });
  await ctx.route('**/api/game', async (r) => {
    const body = r.request().postDataJSON();
    if (body?.action === 'voice' && body.on && slow.name === name) await new Promise((ok) => setTimeout(ok, 1500));
    await r.continue();
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${name}] pageerror`, e.message));
  page.on('console', (m) => /signal/.test(m.text()) && console.log(`[${name}]`, m.text()));
  await page.goto('/');
  await page.getByPlaceholder('e.g. Kavya').fill(name);
  await page.getByRole('button', { name: 'Play as guest' }).click();
  await expect(page.locator('.hello-name')).toHaveText(name);
  return page;
}

/** loudness received from the other person so far */
const heard = (p: Page) => p.evaluate(async () => {
  let e = 0;
  for (const pc of (window as any).pcs as RTCPeerConnection[]) (await pc.getStats()).forEach((s: any) => { if (s.type === 'inbound-rtp' && s.kind === 'audio') e += s.totalAudioEnergy ?? 0; });
  return e;
});
const connected = (p: Page, n: number) => expect(p.locator('.voice-bar')).toContainText(`${n} connected`);

test('two players hear each other; mute, leave and rejoin work', async ({ browser }) => {
  const a = await person(browser, 'Asha');
  const b = await person(browser, 'Bala');
  const call = (p: Page, action: string, body: object) => p.evaluate(async ([act, bd]) => {
    const { call } = await import(/* @vite-ignore */ '/src/ui/firebase.ts' as string);
    return call(act, bd);
  }, [action, body] as const);

  const { code } = await call(a, 'createRoom', { mode: 'friends', settings: { maxPlayers: 2, turnSeconds: 0 }, bots: [] });
  await call(b, 'join', { code });
  await call(b, 'ready', { code, ready: true });
  await call(a, 'start', { code });

  // On a real network one join lands later, so that person sees the other in the voice chat before being
  // listed themselves. Either may be the one who has to call, so try both.
  for (const name of ['Asha', 'Bala']) {
    slow.name = name;
    for (const p of name === 'Asha' ? [a, b] : [b, a]) await p.getByRole('button', { name: 'Join voice chat' }).click();
    await connected(a, 1);
    await connected(b, 1);
    if (name === 'Asha') {
      for (const p of [a, b]) await p.getByRole('button', { name: 'Leave voice' }).click();
      await a.waitForTimeout(1500);
    }
  }
  slow.name = '';
  await expect.poll(() => heard(a)).toBeGreaterThan(0);
  await expect.poll(() => heard(b)).toBeGreaterThan(0);

  // muted, left and rejoined: still muted, so B hears nothing new
  await a.getByRole('button', { name: 'Mute', exact: true }).click();
  await a.getByRole('button', { name: 'Leave voice' }).click();
  await connected(b, 0);
  await a.getByRole('button', { name: 'Join voice chat' }).click();
  await connected(a, 1);
  await connected(b, 1);
  await b.waitForTimeout(1000);
  const quiet = await heard(b);
  await b.waitForTimeout(2500);
  expect((await heard(b)) - quiet).toBeLessThan(1e-6);

  await a.getByRole('button', { name: 'Unmute', exact: true }).click();
  await expect.poll(async () => (await heard(b)) - quiet).toBeGreaterThan(1e-4);
});
