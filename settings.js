// The only list of settings, and the only way to read or write them. Loaded by the
// content script, popup and service worker.
//
// Written to local storage first: it always works, and nothing outside this browser
// can overwrite it. Sync is a copy, so a reinstall gets the choices back. Defaults are
// never written, so an update can't undo a choice.
//
// Assigned rather than declared: this file runs again in tabs that already have it.

globalThis.ZenSettings = {
  DEFAULTS: {
    blockingEnabled: true, // the master switch (named in v1, kept so it carries over)
    scope: 'everywhere',   // 'everywhere' | 'home'
    videos: true,
    following: true,
    clean: true,
    limit: true,
  },

  async get() {
    const synced = await chrome.storage.sync.get().catch(() => ({}));
    return { ...this.DEFAULTS, ...synced, ...await chrome.storage.local.get() };
  },

  async set(changes) {
    await chrome.storage.local.set(changes);
    chrome.storage.sync.set(changes).catch(() => {});
  },
};
