# x.com Zen Mode

X, but quiet. A Chrome extension with one switch.

| Before | After |
|---|---|
| ![X with autoplaying videos, trends and ads](store/1-before.png) | ![The same feed as calm, readable text](store/2-after.png) |

- **Quiet videos.** Videos and GIFs become a single line. Click one and it plays; nothing else does.
- **Following only.** Home opens on the people you chose. The For you tab is gone.
- **No clutter.** No ads, trends, suggestions or Premium upsells. Search stays.
- **Home has an end.** After 50 posts there is a place to stop, and a button if you'd rather not.

Everything is on from the start. Press `Alt+V` (`⌥V` on Mac) to switch it all off and on, or click the
toolbar icon to turn off a part you don't want. No account, no tracking, no network requests.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.

X tabs you already have open go quiet right away. Needs Chrome 123 or newer.

## Develop

```bash
npm test             # the real extension in real Chrome, against a local stand-in for X
npm run screenshots  # tests, then regenerates store/
npm run icons        # redraws the icons
npm run package      # extension.zip
npm run publish      # test, package, submit to the Chrome Web Store (copy .env.example to .env)
```

Only `publish` needs `npm install`. [CLAUDE.md](CLAUDE.md) explains how it works and what to do when X changes its markup.
