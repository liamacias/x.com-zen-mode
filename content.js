// Decides what should be quiet right now and tells zen.css through
// <html data-zen="…">. The rest handles the things CSS can't do: playing a video
// you asked for, switching to Following, and finding where the feed ends.

(() => {
  // After an install or update this runs again in tabs that already have it. The
  // newest copy takes over; two at once would undo each other's work.
  document.dispatchEvent(new CustomEvent('zen-mode-takeover'));
  const stopped = new AbortController();
  const { signal } = stopped;
  document.addEventListener('zen-mode-takeover', () => stopped.abort(), { signal });
  globalThis.zenModeVersion = chrome.runtime.getManifest().version; // the popup asks for this

  const PLAYER = ':is([data-press-control][style*="aspect-ratio"], [style*="aspect-ratio"]:has(> div > video), [data-testid="videoPlayer"], [data-zen-player]):not([data-zen-open], form *)';
  const PAGE_SIZE = 50;

  // X serves two web apps: the late-2026 rewrite, and the older one (data-testid
  // everywhere) that many signed-in accounts still get. The older app doesn't name
  // its Home tabs, but For you and Following always come first.
  const homeTab = (id, position) => `[role="tab"][data-pinned-timeline="${id}"], `
    + `[data-testid="primaryColumn"] nav:not(section *) [role="presentation"]:nth-child(${position}) > div[role="tab"]`;
  const FOR_YOU = homeTab('for-you', 1);
  const FOLLOWING = homeTab('following', 2);

  const root = () => document.documentElement; // X can replace it while starting up
  let settings = { ...ZenSettings.DEFAULTS };

  const atHome = () => location.pathname === '/home';

  function isOn(feature) {
    if (!settings.blockingEnabled || !settings[feature]) return false;
    if (settings.scope === 'home' && !atHome()) return false;
    if (feature === 'following') return atHome() && !followingFailed;
    if (feature === 'limit') return atHome();
    return true;
  }

  // ── Videos ────────────────────────────────────────────────────────────────

  let lastPlayedPost = null;

  // Any player X wraps in a way we don't recognise still gets covered.
  function adoptUnknownPlayers() {
    for (const video of document.querySelectorAll('video')) adopt(video);
  }

  function adopt(video) {
    if (!video.parentElement || video.closest(`form, [data-zen-open], ${PLAYER}`)) return;
    video.parentElement.setAttribute('data-zen-player', '');
  }

  function labelPlayers() {
    for (const player of document.querySelectorAll(`${PLAYER}:not([data-zen-label])`)) {
      // Expanding a video you already started shouldn't ask a second time.
      if (lastPlayedPost && location.pathname.includes(`/status/${lastPlayedPost}/video/`)
          && player.closest('[data-immersive-viewer], [role="dialog"]')) {
        lastPlayedPost = null;
        player.setAttribute('data-zen-open', '');
        continue;
      }
      player.setAttribute('data-zen-label', JSON.stringify(
        ['role', 'aria-label', 'tabindex'].map((name) => [name, player.getAttribute(name)])));
      player.setAttribute('role', 'button');
      player.setAttribute('aria-label', 'Play video');
      player.setAttribute('tabindex', '0');
    }
  }

  function unlabel(player) {
    const original = JSON.parse(player.getAttribute('data-zen-label') || '[]');
    for (const [name, value] of original) {
      value === null ? player.removeAttribute(name) : player.setAttribute(name, value);
    }
    player.removeAttribute('data-zen-label');
  }

  async function play(player) {
    const post = player.closest('[data-href*="/status/"]')?.dataset.href
      || player.closest('article')?.querySelector('a[href*="/status/"]')?.getAttribute('href')
      || location.pathname;
    lastPlayedPost = post.match(/\/status\/(\d+)/)?.[1] ?? null;

    unlabel(player);
    player.setAttribute('data-zen-open', '');

    // X may only create the <video> once its frame is visible.
    for (let i = 0; i < 30 && player.isConnected; i++) {
      const video = player.querySelector('video');
      if (video) return video.play().catch(() => {}); // X's own play button is there if this fails
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  function onActivate(event) {
    if (!event.isTrusted || !isOn('videos')) return;
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
    const player = event.target.closest?.(PLAYER);
    if (!player) return;
    event.preventDefault();
    event.stopImmediatePropagation(); // otherwise X opens the post
    play(player);
  }
  window.addEventListener('click', onActivate, { capture: true, signal });
  window.addEventListener('keydown', onActivate, { capture: true, signal });

  // Hidden isn't enough: a covered video must not play, or be heard.
  document.addEventListener('play', ({ target }) => {
    if (target.tagName !== 'VIDEO' || !isOn('videos')) return;
    adopt(target);
    if (target.closest(PLAYER)) target.pause();
  }, { capture: true, signal });

  // ── Following ─────────────────────────────────────────────────────────────

  // X draws its tabs well before they respond to a click: several seconds on a slow
  // first load. So keep trying, but never leave anyone looking at an empty page.
  const SHOW_FEED_AFTER = 3000;
  const GIVE_UP_AFTER = 30000;

  let followingFailed = false;
  let waitingSince = null;
  let retry;

  const forYouSelected = () => document.querySelector(FOR_YOU)?.getAttribute('aria-selected') === 'true';
  const waited = () => (waitingSince === null ? 0 : Date.now() - waitingSince);

  function switchToFollowing() {
    if (!forYouSelected()) {
      waitingSince = null;
      return;
    }
    waitingSince ??= Date.now();
    if (waited() > GIVE_UP_AFTER) {
      followingFailed = true;
      waitingSince = null;
      schedule();
    } else if (!retry) {
      document.querySelector(FOLLOWING)?.click();
      retry = setTimeout(() => {
        retry = null;
        update();
      }, 300);
    }
  }

  // ── Limit ─────────────────────────────────────────────────────────────────

  let limit = PAGE_SIZE;
  let feedId = null;
  let counted = new Set(); // older app only: the posts that have gone by
  let endPost = null;

  function startOver() {
    limit = PAGE_SIZE;
    counted = new Set();
    endPost = null;
    openFeed();
  }

  // The feed on screen: what to clip, where the end card goes, and the first row past the end.
  function findFeed() {
    // Switching tabs starts a new count
    const tabs = [...document.querySelector(FOR_YOU)?.closest('[role="tablist"]')?.querySelectorAll('[role="tab"]') ?? []];
    const id = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');

    const list = document.querySelector('main ul:has(> li[data-index])');
    if (list) {
      const row = [...list.querySelectorAll(':scope > li[data-index]')]
        .filter((li) => Number(li.dataset.index) >= limit)
        .sort((a, b) => a.dataset.index - b.dataset.index)[0];
      return { id, clip: list, host: list.closest('main'), row };
    }
    const cells = [...document.querySelectorAll('[data-testid="primaryColumn"] section [data-testid="cellInnerDiv"]')];
    if (!cells.length) return null;
    return { id, clip: cells[0].parentElement.parentElement, host: cells[0].closest('section'), cells };
  }

  // The older app's rows aren't numbered, so count posts as they appear, top to bottom.
  function countPosts(cells) {
    const top = new Map(cells.map((cell) => [cell, cell.getBoundingClientRect().top]));
    for (const cell of cells.sort((a, b) => top.get(a) - top.get(b))) {
      const post = cell.querySelector('article a[href*="/status/"]:has(time)')?.getAttribute('href');
      if (!post || counted.has(post)) continue;
      if (post === endPost) return cell;
      if (counted.size < limit) counted.add(post);
      else if (!endPost) {
        endPost = post;
        return cell;
      }
    }
  }

  function endFeed() {
    const feed = findFeed();
    if (!feed) return;
    if (feed.id !== feedId) {
      if (feedId !== null) startOver();
      feedId = feed.id;
    }
    const row = feed.cells ? countPosts(feed.cells) : feed.row;
    if (row) {
      // Rows past the end only exist while you're near it; keep the last measurement.
      const end = row.getBoundingClientRect().top - feed.clip.getBoundingClientRect().top;
      const value = `${Math.round(end)}px`;
      if (root().style.getPropertyValue('--zen-end') !== value) root().style.setProperty('--zen-end', value);
      root().setAttribute('data-zen-end', '');
    }
    if (root().hasAttribute('data-zen-end') && !document.getElementById('zen-end')) feed.host.append(endCard());
  }

  function endCard() {
    const card = document.createElement('div');
    card.id = 'zen-end';
    const title = document.createElement('strong');
    title.textContent = 'That’s a good place to stop.';
    const detail = document.createElement('span');
    detail.textContent = `You’re ${limit} posts in.`;
    const more = document.createElement('button');
    more.type = 'button';
    more.textContent = `Show ${PAGE_SIZE} more`;
    more.addEventListener('click', () => {
      limit += PAGE_SIZE;
      endPost = null;
      openFeed();
      update();
    });
    card.append(title, detail, more);
    return card;
  }

  function openFeed() {
    root().removeAttribute('data-zen-end');
    root().style.removeProperty('--zen-end');
    document.getElementById('zen-end')?.remove();
  }

  // Going back to the top and staying there starts a fresh sitting.
  let restTimer;
  window.addEventListener('scroll', () => {
    clearTimeout(restTimer);
    if (window.scrollY > 0 || !atHome()) return;
    restTimer = setTimeout(() => {
      startOver();
      update();
    }, 1000);
  }, { passive: true, signal });

  // ── Keeping up with X ─────────────────────────────────────────────────────

  function update() {
    if (signal.aborted) return;
    if (!atHome()) followingFailed = false;
    const active = ['videos', 'following', 'clean', 'limit'].filter(isOn);
    if (active.includes('following')) switchToFollowing();
    else waitingSince = null;

    const tokens = [
      ...(active.length && atHome() ? ['home'] : []),
      ...active,
      ...(waitingSince !== null && waited() < SHOW_FEED_AFTER ? ['switching'] : []),
    ].join(' ');
    if (root().getAttribute('data-zen') !== tokens) root().setAttribute('data-zen', tokens);

    if (active.includes('videos')) {
      adoptUnknownPlayers();
      labelPlayers();
    } else {
      document.querySelectorAll('[data-zen-label]').forEach(unlabel);
    }
    if (active.includes('limit')) endFeed();
    else openFeed();
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      update();
    };
    // Chrome pauses animation frames in background tabs
    if (document.hidden) setTimeout(run, 100);
    else requestAnimationFrame(run);
  }

  // X's startup can also strip our attribute off <html>, so watch for that too.
  const observer = new MutationObserver(schedule);
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-zen'] });

  // X navigates without reloading. Patching history.pushState can't see that from
  // an extension's isolated world; the Navigation API can.
  window.navigation?.addEventListener('currententrychange', update, { signal });

  // Every open X tab hears a change, whichever tab made it.
  async function load() {
    if (signal.aborted || !chrome.runtime?.id) return; // an update left this copy behind
    settings = await ZenSettings.get();
    followingFailed = false;
    waitingSince = null;
    update();
  }
  chrome.storage.onChanged.addListener(load);

  // A tab frozen in the background misses changes; catch up when it's looked at again.
  window.addEventListener('pageshow', ({ persisted }) => persisted && load(), { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    scheduled = false;
    load();
  }, { signal });

  signal.addEventListener('abort', () => {
    observer.disconnect();
    clearTimeout(retry);
    clearTimeout(restTimer);
    openFeed();
    if (chrome.runtime?.id) chrome.storage.onChanged.removeListener(load);
  });

  update(); // quiet from the first frame, corrected a moment later
  load();
})();
