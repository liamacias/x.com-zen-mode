// The only list of settings. Loaded by the content script, popup and service
// worker. Always read with chrome.storage.sync.get(DEFAULTS), so nothing has to
// be written on install and an update can never overwrite a choice.

const DEFAULTS = {
  blockingEnabled: true, // the master switch (named in v1, kept so it carries over)
  scope: 'everywhere',   // 'everywhere' | 'home'
  videos: true,
  following: true,
  clean: true,
  limit: true,
};
