# x.com Zen Mode: Spec (v2)

## Problem

People open X to see what a few people said, and lose half an hour to autoplay, the algorithm and a feed with no
bottom. Blockers usually fail because wanting one video means turning the whole thing off, and it stays off.

## Promise

Install it and X is quiet. There is nothing to set up, and never a reason to turn it off.

## Behaviour

| Feature | On |
|---|---|
| Quiet videos | Videos and GIFs in posts collapse to a 44px "Play video" line. In carousels and full-screen views they keep their size. One click plays that one. Media you are posting is untouched. |
| Following only | Home switches to Following and hides For you. If X is slow, the feed shows after 3 seconds and Zen Mode keeps trying for 30. Then For you comes back. |
| No clutter | Hides promoted posts, trends, suggested follows and Premium upsells. Keeps search and its filters. |
| Home has an end | Home stops after 50 rows with "Show 50 more". Resting at the top for a second starts a new sitting at 50. |

- **Master switch:** toolbar popup or `Alt+V`. Applies to every open X tab at once, with no reload.
- **Scope:** All of X, or Home only.
- **Defaults:** everything on, all of X. Choices are saved on this computer, survive updates and restarts, and are copied to
  Chrome sync so a reinstall gets them back.
- **Never silent:** if Chrome is blocking Zen Mode on X, or a tab needs a reload after an update, the popup says so and
  offers one button that fixes it.

## Changed from v1

- Per-video play was out of scope in v1. It is now the core of the product, because it removes the reason to switch off.
- Videos no longer reserve their full height. An empty box is still a distraction.

## Out of scope

Statistics, streaks, timers, accounts, per-account rules, themes, Firefox and Safari.
