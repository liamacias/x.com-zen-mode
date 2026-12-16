importScripts('settings.js');

const X_TABS = ['*://*.x.com/*', '*://*.twitter.com/*'];

async function updateIcon() {
  const { blockingEnabled } = await chrome.storage.sync.get(DEFAULTS);
  const name = blockingEnabled ? 'active' : 'inactive';
  await chrome.action.setIcon({
    path: { 16: `icon-${name}-16.png`, 32: `icon-${name}-32.png` },
  });
}

chrome.storage.onChanged.addListener(updateIcon);
chrome.runtime.onStartup.addListener(updateIcon); // Chrome forgets the icon on restart

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-blocking') return;
  const { blockingEnabled } = await chrome.storage.sync.get(DEFAULTS);
  await chrome.storage.sync.set({ blockingEnabled: !blockingEnabled });
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  updateIcon();
  if (reason !== 'install') return;
  // Work in the X tabs that are already open, with no reload.
  for (const { id } of await chrome.tabs.query({ url: X_TABS })) {
    const target = { tabId: id };
    chrome.scripting.insertCSS({ target, files: ['zen.css'] })
      .then(() => chrome.scripting.executeScript({ target, files: ['settings.js', 'content.js'] }))
      .catch(() => {}); // discarded or error page; it will load normally later
  }
});
