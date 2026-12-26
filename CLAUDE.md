# CLAUDE.md

Chrome extension (Manifest V3) that makes x.com quiet: videos wait for a click, Home shows Following, ads and
trends are hidden, and the feed ends every 50 posts. Plain JavaScript and CSS, no build step, no runtime dependencies.

Commands are in README.md. After changing a file, reload the extension at `chrome://extensions`, then reload X.

## Product rules

- **One switch.** Everything is on by default. Add a setting only if people would really disagree about it.
- **Fail towards X.** If X changes and something stops matching, people should see normal X, never a blank page.
- **Nothing plays unless it was clicked.** No exceptions by page or account.
- **No network requests, no data collection.** Permissions stay at `storage` and `scripting` plus X's hosts. An
  earlier version was rejected by the Chrome Web Store for an unneeded permission.

## How it works

- `settings.js`: the defaults, plus `ZenSettings.get()` and `.set()`. Use only those. Local storage wins and sync is a
  copy, so nothing remote can undo a choice. Never write defaults on install; v1 did, and wiped choices on every update.
- `content.js`: works out which features apply here and writes them to `<html data-zen="home videos following clean limit">`
  (`home` is there only on Home).
  Also plays clicked videos, switches to Following, and measures where the feed ends.
- `zen.css`: everything visual, keyed on those tokens. Chrome applies it before X paints.
- `background.js`: icon, shortcut, and starting up in X tabs that were already open after an install or update.
- `popup.html` / `popup.js`: inputs bound to storage by `name`, and a notice when a switch can't work in this tab.

Storage is the only channel. Nothing sends messages; every context listens to `storage.onChanged`, so all tabs agree.

`blockingEnabled` is the master switch. The name is from v1 and kept so existing choices carry over.

## Things that will bite you

- **Don't add elements inside X's players, and don't add any early.** X hydrates server-rendered HTML, and foreign
  nodes can make React rebuild the page. Covers are `::before` plus attributes. The only element we add is `#zen-end`.
- **Content scripts run in an isolated world.** Patching `history.pushState` there never sees X's calls, which is why
  v1's "Home only" failed. Use the Navigation API.
- **Collapse timeline rows to 1px, not 0.** X's virtual list treats 0 as unmeasured and reserves 400px.
- **`:has()` can't nest inside `:has()`,** even within `:is()`. The inner branch is silently dropped.
- **The player selector exists twice,** in `zen.css` and as `PLAYER` in `content.js`. A test compares them.

- **X's tabs ignore clicks for up to 10 seconds on a slow first load.** 2.0 gave up after 4 and stayed on For you. Keep
  trying, but show the feed after 3 seconds.
- **X's startup can wipe attributes off `<html>`,** including `data-zen`. The observer puts it back.
- **Animation frames stop in background tabs.** `schedule()` uses a timer there.
- **Both scripts run again in tabs that already have them.** No top-level `const` in `settings.js` or `content.js` (it
  throws the second time), and the new copy must stop the old one: that's the `zen-mode-takeover` event.
- **People can hold back site access** (Chrome's "on click" setting). Then nothing runs on a normal page load. The icon
  shows `!` and the popup offers "Always run on X".

## X's markup (December 2026)

X serves **two web apps at once**. The late-2026 rewrite (Tailwind, no `data-testid`) is what signed-out visitors get.
Signed-in accounts can get either, and get moved over without notice (`data-testid` everywhere in the older one). Every feature needs a hook in both.
`<html data-app-version>` exists only in the rewrite.

| What | Rewrite | Older app |
|---|---|---|
| Video | `[data-press-control][style*="aspect-ratio"]` | `[data-testid="videoPlayer"]` |
| GIF | `[style*="aspect-ratio"]:has(> div > video)` | same as video |
| Video height | the frame's own `aspect-ratio` | a `padding-bottom` spacer before the player |
| Carousel | `[class*="group/carousel"]` | `[data-testid^="ScrollSnap"]` (also used by tab bars) |
| Home tabs | `[data-pinned-timeline="for-you"]`, `"following"` | first and second `div[role="tab"]`; other pages use `a` |
| Timeline rows | `main ul > li[data-index]`, with the type in `data-key` (`tweet-…`, `who-to-follow-…`) | `[data-testid="cellInnerDiv"]`, unnumbered, so we count posts |
| Ad | `[data-ad-disclosure]` * | `[data-testid="placementTracking"] > article` |
| Suggestions | `[data-key^="who-to-follow"]`, `[data-key*="-prompt-"]` | rows with no `article` that hold a `UserCell`, an `h2` or a `/i/connect_people` link |
| Sidebar modules | `main ~ aside > div > div >` sections, asides and navs | what follows the search box or search filters |

Everything was checked on live X except the row marked *, which comes from other maintained X extensions and ad-block
lists. When something breaks, check the matching row first, then update
`test/fixture.html` so the tests stay honest. The fixture plays both apps: add `?older` to the URL for the older one.
