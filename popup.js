const inputs = [...document.querySelectorAll('input')];

async function render() {
  const settings = await chrome.storage.sync.get(DEFAULTS);
  for (const input of inputs) {
    input.checked = input.type === 'radio'
      ? settings[input.name] === input.value
      : settings[input.name];
  }
  document.getElementById('options').disabled = !settings.blockingEnabled;
}

document.addEventListener('change', ({ target }) => {
  chrome.storage.sync.set({ [target.name]: target.type === 'radio' ? target.value : target.checked });
});
chrome.storage.onChanged.addListener(render); // content.js and the icon listen for the same event
render();

// Show the shortcut the person actually has; it can be changed or unset.
chrome.commands.getAll().then((commands) => {
  const { shortcut } = commands.find(({ name }) => name === 'toggle-blocking');
  document.getElementById('shortcut').textContent = shortcut ? `${shortcut} to switch` : '';
});
