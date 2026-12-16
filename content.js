// Decides what should be quiet right now and tells zen.css through
// <html data-zen="…">. The rest handles the things CSS can't do: playing a video
// you asked for, switching to Following, and finding where the feed ends.

(() => {
  const PLAYER = ':is([data-press-control][style*="aspect-ratio"], [style*="aspect-ratio"]:has(> div > video), [data-testid="videoPlayer"], [data-zen-player]):not([data-zen-open], form *)';
  const PAGE_SIZE = 50;

  // X serves two web apps: the late-2026 rewrite, and the older one (data-testid
  // everywhere) that many signed-in accounts still get. The older app doesn't name
  // its Home tabs, but For you and Following always come first.
  const homeTab = (id, position) => `[role="tab"][data-pinned-timeline="${id}"], `
    + `[data-testid="primaryColumn"] nav:not(section *) [role="presentation"]:nth-child(${position}) > div[role="tab"]`;
  const FOR_YOU = homeTab('for-you', 1);
  const FOLLOWING = homeTab('following', 2);

  const root = document.documentElement;
  let settings = { ...DEFAULTS };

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
  window.addEventListener('click', onActivate, true);
  window.addEventListener('keydown', onActivate, true);

  // Hidden isn't enough: a covered video must not play, or be heard.
  document.addEventListener('play', ({ target }) => {
    if (target.tagName !== 'VIDEO' || !isOn('videos')) return;
    adopt(target);
    if (target.closest(PLAYER)) target.pause();
  }, true);

  // ── Following ─────────────────────────────────────────────────────────────

  let followingFailed = false;
  let switchAttempts = 0;
  let lastSwitch = 0;

  function switchToFollowing() {
    if (document.querySelector(FOR_YOU)?.getAttribute('aria-selected') !== 'true') {
      switchAttempts = 0;
      return;
    }
    if (Date.now() - lastSwitch < 1000) return;
    // Never strand anyone on an empty page: if X won't switch, show For you.
    if (switchAttempts === 4) {
      followingFailed = true;
      update();
      return;
    }
    switchAttempts++;
    lastSwitch = Date.now();
    document.querySelector(FOLLOWING)?.click();
    setTimeout(update, 1100);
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
    const timeline = document.querySelector('main [id^="urt:"]');
    if (timeline) {
      const row = [...timeline.querySelectorAll(':scope > ul > li[data-index]')]
        .filter((li) => Number(li.dataset.index) >= limit)
        .sort((a, b) => a.dataset.index - b.dataset.index)[0];
      return { id: timeline.id, clip: timeline, host: timeline.closest('main'), row };
    }
    const cells = [...document.querySelectorAll('[data-testid="primaryColumn"] section [data-testid="cellInnerDiv"]')];
    if (!cells.length) return null;
    const host = cells[0].closest('section');
    const tabs = [...document.querySelectorAll('[data-testid="primaryColumn"] nav:not(section *) div[role="tab"]')];
    return {
      id: `tab ${tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true')}`,
      clip: cells[0].parentElement.parentElement,
      host,
      cells,
    };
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
      if (feedId) startOver();
      feedId = feed.id;
    }
    const row = feed.cells ? countPosts(feed.cells) : feed.row;
    if (row) {
      // Rows past the end only exist while you're near it; keep the last measurement.
      const end = row.getBoundingClientRect().top - feed.clip.getBoundingClientRect().top;
      const value = `${Math.round(end)}px`;
      if (root.style.getPropertyValue('--zen-end') !== value) root.style.setProperty('--zen-end', value);
      root.setAttribute('data-zen-end', '');
    }
    if (root.hasAttribute('data-zen-end') && !document.getElementById('zen-end')) feed.host.append(endCard());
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
    root.removeAttribute('data-zen-end');
    root.style.removeProperty('--zen-end');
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
  }, { passive: true });

  // ── Keeping up with X ─────────────────────────────────────────────────────

  function update() {
    const active = ['videos', 'following', 'clean', 'limit'].filter(isOn);
    const tokens = (active.length && atHome() ? ['home', ...active] : active).join(' ');
    if (root.getAttribute('data-zen') !== tokens) root.setAttribute('data-zen', tokens);

    if (active.includes('videos')) {
      adoptUnknownPlayers();
      labelPlayers();
    } else {
      document.querySelectorAll('[data-zen-label]').forEach(unlabel);
    }
    if (active.includes('following')) switchToFollowing();
    if (active.includes('limit')) endFeed();
    else openFeed();
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      update();
    });
  }

  new MutationObserver(schedule).observe(document, { childList: true, subtree: true });
  // X navigates without reloading. Patching history.pushState can't see that from
  // an extension's isolated world; the Navigation API can.
  window.navigation?.addEventListener('currententrychange', update);

  // Every open X tab hears a change, whichever tab or device made it.
  async function load() {
    settings = await chrome.storage.sync.get(DEFAULTS);
    followingFailed = false;
    switchAttempts = 0;
    update();
  }
  chrome.storage.onChanged.addListener(load);

  update(); // quiet from the first frame, corrected a moment later
  load();
})();
