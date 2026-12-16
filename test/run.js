// End-to-end tests: the real extension, in real Chrome, on a stand-in for x.com.
// node test/run.js [--shots <dir>]

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, sleep } = require('./chrome');

const ROOT = path.join(__dirname, '..');
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixture.html'));

const $ = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const height = (sel) => `${$(sel)}.getBoundingClientRect().height`;
const zen = (token) => `(document.documentElement.dataset.zen ?? '').split(' ').includes('${token}')`;
const visible = (sel) => `(() => { const e = ${$(sel)}; return !!e && e.checkVisibility({ visibilityProperty: true }); })()`;
const following = `${$('[data-pinned-timeline="following"]')}?.getAttribute('aria-selected') === 'true'`;

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// Opens a page on x.com, answered by the fixture instead of the network.
async function openX(chrome, url = 'https://x.com/home') {
  const page = await chrome.open();
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  page.on('Fetch.requestPaused', ({ requestId, resourceType }) => page.call('Fetch.fulfillRequest', {
    requestId,
    responseCode: resourceType === 'Document' ? 200 : 404,
    responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }],
    body: resourceType === 'Document' ? FIXTURE.toString('base64') : '',
  }));
  await page.call('Page.navigate', { url });
  await page.waitFor(`document.readyState === 'complete' && !!${$('main > *')}`);
  return page;
}

async function main() {
  const chrome = await launch({ extension: ROOT });
  const worker = await chrome.worker();
  const set = (values) => worker.evaluate(`chrome.storage.sync.set(${JSON.stringify(values)})`);
  const open = (url) => openX(chrome, url);
  const click = async (page, sel) => {
    const [x, y] = await page.evaluate(`(() => { const e = ${$(sel)}; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  };
  const scrollDown = async (page, until, label) => {
    for (let i = 0; i < 200; i++) {
      if (await page.evaluate(until)) return;
      await page.evaluate('scrollBy(0, 600)');
      await sleep(30);
    }
    throw new Error(`Scrolled a long way without reaching: ${label}`);
  };

  let failed = 0;
  try {
    for (const { name, fn } of tests) {
      await worker.evaluate('chrome.storage.sync.clear()');
      let page;
      try {
        await fn({ open: async (url) => (page = await open(url)), set, click, scrollDown, worker, chrome });
        console.log(`  ✓ ${name}`);
      } catch (error) {
        failed++;
        console.log(`  ✗ ${name}\n      ${error.stack.split('\n').slice(0, 4).join('\n      ')}`);
      }
      if (page) await chrome.send('Target.closeTarget', { targetId: page.targetId });
    }
    const shots = process.argv.indexOf('--shots');
    if (shots > 0) await screenshots({ open, set, chrome, scrollDown, worker }, path.resolve(process.argv[shots + 1]));
  } finally {
    await chrome.close();
  }
  console.log(failed ? `\n${failed} of ${tests.length} failed` : `\nAll ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
}

test('content.js and zen.css agree on what a player is', async () => {
  const selector = fs.readFileSync(path.join(ROOT, 'content.js'), 'utf8').match(/PLAYER = '(.+)';/)[1];
  assert.ok(fs.readFileSync(path.join(ROOT, 'zen.css'), 'utf8').includes(`~="videos"] ${selector} {`));
});

test('videos collapse to one line and never play on their own', async ({ open }) => {
  const page = await open();
  await page.waitFor(following);
  await page.waitFor(`!!${$('#post-5 video')}`);
  await sleep(600);
  assert.equal(await page.evaluate(height('#post-1 [data-press-control]')), 44);
  assert.ok(await page.evaluate(height('#post-1 .frame')) <= 46, 'wrapper collapses too');
  assert.ok(await page.evaluate(height('#post-2 .frame')) <= 46, 'GIF collapses');
  assert.ok(await page.evaluate(height('#post-5 .quote .frame')) <= 46, 'quoted video collapses');
  assert.equal(await page.evaluate(`[...document.querySelectorAll('video')].filter(v => !v.paused).length`), 0);
});

test('a carousel keeps its shape and its photos', async ({ open }) => {
  const page = await open();
  await page.waitFor(`${following} && !!${$('#post-4 video')}`);
  assert.ok(await page.evaluate(visible('#post-4 .photo > div')));
  assert.ok(await page.evaluate(height('#post-4 [data-press-control]')) > 200);
  assert.equal(await page.evaluate(visible('#post-4 video')), false);
});

test('one click plays that video only, without opening the post', async ({ open, click }) => {
  const page = await open();
  await page.waitFor(`${following} && !!${$('#post-1 [data-zen-label]')}`);
  await click(page, '#post-1 [data-press-control]');
  await page.waitFor(`!${$('#post-1 video')}.paused`);
  assert.ok(await page.evaluate(height('#post-1 .frame')) > 200);
  assert.equal(await page.evaluate(`${$('#post-1 [data-press-control]')}.getAttribute('role')`), 'group');
  assert.equal(await page.evaluate(`${$('#post-1 [data-press-control]')}.getAttribute('aria-label')`), 'Video');
  assert.equal(await page.evaluate(`[...document.querySelectorAll('video')].filter(v => !v.paused).length`), 1);
  assert.deepEqual(await page.evaluate('events'), []);
});

test('the keyboard can play a video', async ({ open }) => {
  const page = await open();
  await page.waitFor(`${following} && !!${$('#post-1 [data-zen-label]')}`);
  await page.evaluate(`${$('#post-1 [data-press-control]')}.focus()`);
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await page.waitFor(`!${$('#post-1 video')}.paused`);
});

test('an unfamiliar player is still covered, but your own upload is not', async ({ open }) => {
  const page = await open();
  await page.waitFor(following);
  await page.evaluate(`document.querySelector('main').append($('<div id="odd"></div>')); ${$('#odd')}.append(stage().firstChild);
    ${$('#composer')}.hidden = false; ${$('#composer')}.append(player()); ${$('#composer video')}.play(); ${$('#odd video')}.play().catch(() => {}); 1`);
  await page.waitFor(`${$('#odd')}.hasAttribute('data-zen-player')`);
  await sleep(300);
  assert.equal(await page.evaluate(`${$('#odd video')}.paused`), true);
  assert.equal(await page.evaluate(`${$('#composer video')}.paused`), false);
});

test('Home opens on Following and For you is gone', async ({ open }) => {
  const page = await open();
  await page.waitFor(following);
  assert.equal(await page.evaluate(visible('[data-pinned-timeline="for-you"]')), false);
  assert.ok(await page.evaluate(visible('#post-0')));
  await page.evaluate(`go('/jack')`);
  await page.evaluate(`go('/home')`);
  await page.waitFor(following, 'Following again after navigating back');
});

test('if X will not switch tabs, For you comes back rather than a blank page', async ({ open }) => {
  const page = await open('https://x.com/home?broken');
  await page.waitFor(`!(${visible('#post-0')})`);
  await page.waitFor(visible('#post-0'), 'For you to reappear', 8000);
  assert.ok(await page.evaluate(visible('[data-pinned-timeline="for-you"]')));
});

test('ads, trends and suggestions are gone; search stays', async ({ open }) => {
  const page = await open();
  await page.waitFor(`${following} && !!${$('[data-ad-disclosure]')}`);
  assert.equal(await page.evaluate(height('li[data-index="3"]')), 1);
  assert.equal(await page.evaluate(height('li[data-index="6"]')), 1);
  for (const sel of ['#trends', '#suggestions', '#upsell', 'nav a[href="/i/premium_sign_up"]']) {
    assert.equal(await page.evaluate(visible(sel)), false, sel);
  }
  assert.ok(await page.evaluate(visible('#search input')));
  await page.evaluate(`go('/jack/followers'); document.querySelector('main').append($('<ul><li data-index="0"><div data-who-to-follow id="person">Someone</div></li></ul>'))`);
  await sleep(100);
  assert.ok(await page.evaluate(visible('#person')), 'lists of people are left alone');
});

test('the feed ends at 50 posts, and continues if you ask', async ({ open, click, scrollDown }) => {
  const page = await open();
  await page.waitFor(following);
  await scrollDown(page, `!!${$('#zen-end')}`, 'the end card');
  for (let i = 0; i < 10; i++) { await page.evaluate('scrollBy(0, 900)'); await sleep(30); }
  const gap = `${$('#zen-end')}.getBoundingClientRect().top - ${$('li[data-index="49"]')}.getBoundingClientRect().bottom`;
  assert.ok(Math.abs(await page.evaluate(gap)) <= 1, 'card sits directly under post 50');
  await click(page, '#zen-end button');
  await scrollDown(page, `!!${$('#post-80')}`, 'post 80');
  await scrollDown(page, `!!${$('#zen-end')}`, 'the next end card');
  assert.match(await page.evaluate(`${$('#zen-end')}.textContent`), /100 posts in/);
  await page.evaluate('scrollTo(0, 0)');
  await sleep(1300);
  await scrollDown(page, `!!${$('#zen-end')}`, 'a fresh end card');
  assert.match(await page.evaluate(`${$('#zen-end')}.textContent`), /50 posts in/);
  await page.evaluate(`go('/jack')`);
  await page.waitFor(`!${$('#zen-end')}`, 'no end card away from Home');
});

test('"Home only" follows in-app navigation', async ({ open, set }) => {
  await set({ scope: 'home' });
  const page = await open();
  await page.waitFor(zen('videos'));
  await page.evaluate(`go('/jack/status/1')`);
  await page.waitFor(`!(${zen('videos')}) && !${$('main video')}.paused`);
  await page.evaluate(`go('/home')`);
  await page.waitFor(zen('videos'));
});

test('the switch applies to every open tab at once and puts X back', async ({ open, set }) => {
  const a = await open();
  const b = await open();
  await a.waitFor(following);
  await set({ blockingEnabled: false });
  for (const page of [a, b]) {
    await page.waitFor(`document.documentElement.dataset.zen === ''`);
    assert.equal(await page.evaluate(`document.querySelectorAll('[data-zen-label]').length`), 0);
    assert.ok(await page.evaluate(visible('#trends')));
    assert.ok(await page.evaluate(visible('[data-pinned-timeline="for-you"]')));
  }
  await set({ blockingEnabled: true });
  for (const page of [a, b]) await page.waitFor(zen('videos'));
});

test('v1 choices survive, and updating does not reset them', async ({ open, set, worker }) => {
  await set({ blockingEnabled: false, scope: 'home' });
  await worker.evaluate(`chrome.runtime.onInstalled.dispatch({ reason: 'update', previousVersion: '1.0.0' })`);
  await sleep(200);
  assert.deepEqual(await worker.evaluate('chrome.storage.sync.get()'), { blockingEnabled: false, scope: 'home' });
  const page = await open();
  await sleep(300);
  assert.equal(await page.evaluate('document.documentElement.dataset.zen'), '');
});

test('the shortcut is registered', async ({ worker }) => {
  const commands = await worker.evaluate('chrome.commands.getAll()');
  assert.ok(commands.find(({ name }) => name === 'toggle-blocking').shortcut);
});

test('the popup reads and writes settings', async ({ chrome, worker }) => {
  const popup = await chrome.open(`chrome-extension://${chrome.extensionId}/popup.html`);
  await popup.waitFor(`${$('[name=videos]')}?.checked`);
  await popup.evaluate(`${$('[name=clean]')}.click(); ${$('[value=home]')}.click()`);
  await sleep(200);
  assert.deepEqual(await worker.evaluate('chrome.storage.sync.get()'), { clean: false, scope: 'home' });
  await popup.evaluate(`${$('[name=blockingEnabled]')}.click()`);
  await popup.waitFor(`${$('#options')}.disabled`);
});

// X still serves its older app to many signed-in accounts.
const OLDER = 'https://x.com/home?older';
const olderTab = (n) => `${$(`nav [role=presentation]:nth-child(${n}) > [role=tab]`)}`;
const olderFollowing = `${olderTab(2)}?.getAttribute('aria-selected') === 'true'`;

test('older app: videos collapse, and one click plays just that one', async ({ open, click }) => {
  const page = await open(OLDER);
  await page.waitFor(`${olderFollowing} && !!${$('#post-4 video')}`);
  await sleep(600);
  assert.ok(await page.evaluate(height('#post-1 .frame')) <= 46);
  assert.ok(await page.evaluate(height('#post-2 .frame')) <= 46, 'GIF collapses');
  assert.ok(await page.evaluate(height('#post-4 [data-testid=videoPlayer]')) > 200, 'carousel keeps its shape');
  assert.equal(await page.evaluate(`[...document.querySelectorAll('video')].filter(v => !v.paused).length`), 0);
  await click(page, '#post-1 [data-testid=videoPlayer]');
  await page.waitFor(`!${$('#post-1 video')}.paused`);
  assert.ok(await page.evaluate(height('#post-1 .frame')) > 200);
  assert.deepEqual(await page.evaluate('events'), []);
});

test('older app: Home opens on Following; other pages keep their tabs and people', async ({ open }) => {
  const page = await open(OLDER);
  await page.waitFor(olderFollowing);
  assert.equal(await page.evaluate(`${olderTab(1)}.checkVisibility()`), false);
  await page.waitFor(visible('#post-0'));
  await page.evaluate(`go('/jack')`);
  await sleep(200);
  assert.ok(await page.evaluate(visible('#posts-tab')));
  assert.ok(await page.evaluate(visible('#person')));
});

test('older app: ads, suggestions and trends are gone; other extensions are left alone', async ({ open }) => {
  const page = await open(OLDER);
  await page.waitFor(`${olderFollowing} && !!${$('#ad')}`);
  for (const sel of ['#ad', '#trends', '#news', '#upsell']) assert.equal(await page.evaluate(visible(sel)), false, sel);
  await page.evaluate('scrollBy(0, 300)');
  await page.waitFor(`!!${$('#more')}`);
  for (const sel of ['#who', '#guru', '#more']) assert.equal(await page.evaluate(visible(sel)), false, sel);
  assert.ok(await page.evaluate(visible('#search input')));
  assert.ok(await page.evaluate(visible('#other-extension')));
});

test('older app: the feed ends at 50 posts, continues, and starts over on another tab', async ({ open, click, scrollDown }) => {
  const page = await open(OLDER);
  await page.waitFor(olderFollowing);
  await scrollDown(page, `!!${$('#zen-end')}`, 'the end card');
  await sleep(300);
  // 50 posts, plus one ad and three suggestion rows that don't count
  const gap = `${$('#zen-end')}.getBoundingClientRect().top - ${$('#post-53')}.getBoundingClientRect().bottom`;
  assert.ok(Math.abs(await page.evaluate(gap)) <= 1, 'card sits directly under the 50th post');
  await click(page, '#zen-end button');
  await scrollDown(page, `!!${$('#zen-end')}`, 'the next end card');
  assert.match(await page.evaluate(`${$('#zen-end')}.textContent`), /100 posts in/);
  await page.evaluate(`${olderTab(3)}.click()`);
  await page.waitFor(`${olderTab(3)}.getAttribute('aria-selected') === 'true' && !${$('#zen-end')}`);
  await scrollDown(page, `!!${$('#zen-end')}`, 'an end card on the other tab');
  assert.match(await page.evaluate(`${$('#zen-end')}.textContent`), /50 posts in/);
});

test('installing quiets the X tabs you already have open', async () => {
  const fresh = await launch();
  try {
    const page = await openX(fresh);
    await page.waitFor(`!!${$('#post-1 video')} && !${$('#post-1 video')}.paused`);
    await fresh.install(ROOT);
    await page.waitFor(following);
    await page.waitFor(`${height('#post-1 [data-press-control]')} === 44`);
  } finally {
    await fresh.close();
  }
});

async function screenshots({ open, set, chrome, scrollDown, worker }, dir) {
  fs.mkdirSync(dir, { recursive: true });
  await worker.evaluate('chrome.storage.sync.clear()');
  const size = { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false };
  await set({ blockingEnabled: false });
  const page = await open();
  await page.call('Emulation.setDeviceMetricsOverride', size);
  await sleep(800);
  await page.screenshot(path.join(dir, '1-before.png'));
  await set({ blockingEnabled: true });
  await page.waitFor(following);
  await sleep(800);
  await page.screenshot(path.join(dir, '2-after.png'));
  await scrollDown(page, `!!${$('#zen-end')}`, 'the end card');
  await sleep(200);
  await page.evaluate(`${$('#zen-end strong')}.scrollIntoView({ block: 'center' })`);
  await sleep(400);
  await page.screenshot(path.join(dir, '3-end.png'));
  for (const scheme of ['light', 'dark']) {
    const popup = await chrome.open(`chrome-extension://${chrome.extensionId}/popup.html`);
    await popup.call('Emulation.setDeviceMetricsOverride', { width: 288, height: 360, deviceScaleFactor: 2, mobile: false });
    await popup.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await sleep(400);
    await popup.screenshot(path.join(dir, `popup-${scheme}.png`));
  }
}

main();
