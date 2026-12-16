// Draws icon-{active,inactive}-{16,32,48,128}.png: an ensō, the open zen circle.
// Uses the installed Chrome's canvas, so there is nothing to install.

const fs = require('fs');
const path = require('path');
const { launch } = require('../test/chrome');

const COLORS = { active: '#1d9bf0', inactive: '#8b98a5' };
const SIZES = [16, 32, 48, 128];

const draw = (size, color) => `(() => {
  const canvas = new OffscreenCanvas(${size}, ${size});
  const c = canvas.getContext('2d');
  c.scale(${size} / 128, ${size} / 128);
  c.strokeStyle = '${color}';
  c.lineCap = 'round';
  // One turn of the brush, thinning towards the end
  const steps = 160, start = -0.95, sweep = 5.5;
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    c.lineWidth = 24 - 12 * t ** 2;
    c.beginPath();
    c.arc(64, 64, 48, start + sweep * t, start + sweep * (t + 1.2 / steps));
    c.stroke();
  }
  return canvas.convertToBlob().then((blob) => blob.arrayBuffer())
    .then((buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))));
})()`;

(async () => {
  const chrome = await launch();
  try {
    const page = await chrome.open();
    for (const [name, color] of Object.entries(COLORS)) {
      for (const size of SIZES) {
        const png = Buffer.from(await page.evaluate(draw(size, color)), 'base64');
        fs.writeFileSync(path.join(__dirname, '..', `icon-${name}-${size}.png`), png);
      }
    }
  } finally {
    await chrome.close();
  }
})();
