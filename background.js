importScripts('settings.js');

const X = { origins: ['*://*.x.com/*', '*://*.twitter.com/*'] };

async function updateIcon() {
  const { blockingEnabled } = await ZenSettings.get();
  const allowed = await chrome.permissions.contains(X);
  const name = blockingEnabled ? 'active' : 'inactive';
  await chrome.action.setIcon({
    path: { 16: `icon-${name}-16.png`, 32: `icon-${name}-32.png` },
  });
  // Chrome lets people hold back an extension's site access. The popup explains and fixes it.
  await chrome.action.setBadgeText({ text: allowed ? '' : '!' });
}

// Work in the X tabs that are already open, with no reload.
async function startInOpenTabs() {
  for (const { id } of await chrome.tabs.query({ url: X.origins })) {
    const target = { tabId: id };
    chrome.scripting.insertCSS({ target, files: ['zen.css'] })
      .then(() => chrome.scripting.executeScript({ target, files: ['settings.js', 'content.js'] }))
      .catch(() => {}); // discarded or error page; it will load normally later
  }
}

chrome.storage.onChanged.addListener(updateIcon);
chrome.runtime.onStartup.addListener(updateIcon); // Chrome forgets the icon on restart
chrome.permissions.onRemoved.addListener(updateIcon);
chrome.permissions.onAdded.addListener(() => {
  updateIcon();
  startInOpenTabs();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-blocking') return;
  const { blockingEnabled } = await ZenSettings.get();
  await ZenSettings.set({ blockingEnabled: !blockingEnabled });
});

chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  updateIcon();
  // Copies from before 2.1 don't know how to step aside, so those tabs need one
  // reload. The popup offers it.
  const stepsAside = previousVersion?.localeCompare('2.1', undefined, { numeric: true }) >= 0;
  if (reason === 'install' || (reason === 'update' && stepsAside)) startInOpenTabs();
});
