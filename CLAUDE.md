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

- `settings.js`: the defaults, shared by every context. Always read with `storage.sync.get(DEFAULTS)`. Never write
  defaults on install; v1 did, and wiped people's choices on every update.
- `content.js`: works out which features apply here and writes them to `<html data-zen="home videos following clean limit">`
  (`home` is there only on Home).
  Also plays clicked videos, switches to Following, and measures where the feed ends.
- `zen.css`: everything visual, keyed on those tokens. Chrome applies it before X paints.
- `background.js`: icon, shortcut, and starting up in X tabs that were open before install.
- `popup.html` / `popup.js`: inputs bound to storage by `name`.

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

## X's markup (December 2026)

X serves **two web apps at once**. The late-2026 rewrite (Tailwind, no `data-testid`) is what signed-out visitors get.
Many signed-in accounts still get the older one (`data-testid` everywhere). Every feature needs a hook in both.
`<html data-app-version>` exists only in the rewrite.

| What | Rewrite | Older app |
|---|---|---|
| Video | `[data-press-control][style*="aspect-ratio"]` | `[data-testid="videoPlayer"]` |
| GIF | `[style*="aspect-ratio"]:has(> div > video)` | same as video |
| Video height | the frame's own `aspect-ratio` | a `padding-bottom` spacer before the player |
| Carousel | `[class*="group/carousel"]` | `[data-testid^="ScrollSnap"]` (also used by tab bars) |
| Home tabs | `[data-pinned-timeline="for-you"]`, `"following"` * | first and second `div[role="tab"]`; other pages use `a` |
| Timeline rows | `[id^="urt:"] > ul > li[data-index]` * | `[data-testid="cellInnerDiv"]`, unnumbered, so we count posts |
| Ad | `[data-ad-disclosure]` * | `[data-testid="placementTracking"] > article` |
| Suggestions | `[data-who-to-follow]` * | rows with no `article` that hold a `UserCell`, an `h2` or a `/i/connect_people` link |
| Sidebar modules | `main ~ aside > div > div > *` | what follows the search box or search filters |

Everything was checked on live X except the rows marked *. Those need an account that has the rewrite, and come from
other maintained X extensions and ad-block lists. When something breaks, check the matching row first, then update
`test/fixture.html` so the tests stay honest. The fixture plays both apps: add `?older` to the URL for the older one.
