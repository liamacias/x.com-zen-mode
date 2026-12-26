const X = { origins: ['*://*.x.com/*', '*://*.twitter.com/*'] };
const inputs = [...document.querySelectorAll('input')];
const $ = (id) => document.getElementById(id);

async function render() {
  const settings = await ZenSettings.get();
  for (const input of inputs) {
    input.checked = input.type === 'radio'
      ? settings[input.name] === input.value
      : settings[input.name];
  }
  $('options').disabled = !settings.blockingEnabled;
}

document.addEventListener('change', async ({ target }) => {
  try {
    await ZenSettings.set({ [target.name]: target.type === 'radio' ? target.value : target.checked });
  } catch {
    notice('Chrome couldn’t save that. Please try again.');
    render(); // show what is really stored
  }
});
chrome.storage.onChanged.addListener(render); // content.js and the icon listen for the same event

function notice(text, label, action) {
  $('notice').hidden = false;
  $('notice-text').textContent = text;
  $('notice-button').hidden = !label;
  $('notice-button').textContent = label ?? '';
  $('notice-button').onclick = action;
}

// If a switch can't have any effect here, say why and offer the fix.
async function checkTab() {
  if (!await chrome.permissions.contains(X)) {
    return notice('Chrome is keeping Zen Mode off X until you allow it.', 'Always run on X', async () => {
      if (await chrome.permissions.request(X)) window.close(); // background.js takes it from there
    });
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!/^https?:\/\/([^/]+\.)?(x|twitter)\.com\//.test(tab?.url ?? '') || tab.status === 'loading') return;
  const running = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => globalThis.zenModeVersion,
  }).then(([frame]) => frame?.result, () => null);
  if (running !== chrome.runtime.getManifest().version) {
    notice('This tab was open before Zen Mode updated.', 'Reload tab', async () => {
      await chrome.tabs.reload(tab.id);
      window.close();
    });
  }
}

render().finally(() => requestAnimationFrame(() => document.body.classList.add('ready')));
checkTab();

// Show the shortcut the person actually has; it can be changed or unset.
chrome.commands.getAll().then((commands) => {
  const { shortcut } = commands.find(({ name }) => name === 'toggle-blocking');
  $('shortcut').textContent = shortcut ? `${shortcut} to switch` : '';
});
