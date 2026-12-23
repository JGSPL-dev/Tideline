# The app's source

The YourFeed app (the website and the inside of the Android app) is one web page, `index.html` at the top of the repo. It is **built from the files in this folder**. Edit these, never `index.html`, then run:

```
node tools/build.mjs           # writes index.html
node tools/build.mjs --check   # fails if index.html is out of date (runs on every push)
node tools/build.mjs --where 4321   # which file here an index.html line came from
```

`index.html` stays in the repo because GitHub Pages serves it as it is and the Android build copies it into the app.

## How the parts fit together

- `index.html` here is the page itself: the `<head>`, every screen and dialog as plain HTML, and three marker lines (`@@include css`, `@@include boot.js`, `@@include js`) where the build puts the other files.
- `css/` is joined, in file-name order, into the page's one `<style>`.
- `boot.js` is the start-up safety net. It runs on its own, before the app, so it can still show a rescue screen if the app fails to start.
- `js/` is joined, in file-name order, into **one script** inside `(() => { "use strict"; … })();`. The files share one scope: a function in one file can be used in any other, and nothing leaks onto `window`. Top-level code runs in order, so a file can only *run* code from files before it while starting. It can still *call* anything later on, for example in a click handler. The number at the front of each name sets the order. Keep it when renaming.
- `catalogue.js` (top of the repo) is the search catalogue, loaded as its own file before the app.

The code check (`node tools/lint.mjs`) checks the joined script and reports each problem against the file and line here.

## What's in each file

### Styles (`css/`)
| File | What it styles |
|---|---|
| `01-base.css` | Fonts, page layout, settings-driven variations, the settings panel |
| `02-header-and-feed.css` | Top bar, refresh and status, the feed list, the viewer, Shorts |
| `03-menus-and-dialogs.css` | The feeds dialog, Trending, menu dots |
| `04-player-and-phone.css` | Full-screen episode player, status row and filter box, menu groups, phone sizes |
| `05-look-feed.css` | The YourFeed look: rail, top strip, colour slabs, seen state, long-press sheet, video page |
| `06-look-panels.css` | FEEDS panel, menu screens, player strip, episode page, menu panel, source list, EDIT FEED, settings pages, Source health |
| `07-look-extras.css` | Trending in the look, rail details, logo row, pull to check, focus outlines, wide screens, topic page, reader |
| `08-basic-tone.css` | The Basic tone (white, black and yellow) and website-width layout, first run, toasts, empty states |

### Script (`js/`)
| File | What it does |
|---|---|
| `01-setup.js` | App-wide basics: is this the app or the website, settings storage (`store`), error log, story database (`itemsDB`), the shared `state` and `view` |
| `02-fetching.js` | Size-capped downloads (`readCapped`), repairing cut-off feeds, the service's address |
| `03-private-feeds.js` | Spotting private (paid) links, the two network routes (`feedDirect`, `feedViaService`, `getJSON`) and the rules that keep private links off the service |
| `04-saved-articles.js` | Saved article text, merging new stories into history (`mergeItems`), loading one feed (`loadOneFeed`, with the YouTube, Google News and Bing routes and their cooling-off) |
| `05-parsing.js` | Reading RSS, Atom and news sitemaps into stories (`parseFeed`), tags, English-only filtering |
| `06-helpers.js` | Small shared helpers: element builder `el`, ages, lengths, flags, saving stories |
| `07-sources.js` | Source types and kinds (`typeOf`, `sourceType`), folders, hiding from the main feed |
| `08-trending.js` | Trending topics worked out on the phone (`trendTopics`) and the topic page |
| `09-status.js` | Picking a feed, the status line and health light, the top strip's heading |
| `10-filter.js` | Changing what's shown (`setView`), managing own categories |
| `11-feed-list.js` | Sharper story pictures, toasts, saving and sharing posts, the list of posts |
| `12-look.js` | The YourFeed look: rail, strip, slabs (`ogCard`), FEEDS panel, menus, sheets, player strip, episode and video pages, logos |
| `13-viewer.js` | Finding a story's card, videos playing inside the list |
| `14-one-thing-playing.js` | One thing plays at a time (YouTube players, keep-awake), plus article fetching and cleaning (`basicSanitize`) |
| `15-refresh.js` | Each feed's own schedule (`isDue`), the crash guard, checking every due feed (`refreshAll`) |
| `16-feeds-menu.js` | Needs attention and quiet sources, what we support, FAQs, the feed list in the menu, folders |
| `17-source-icons.js` | Source logos (`iconFor`, `srcIcon`), feed rows, the edit form, adding a feed (`addFeed`) |
| `18-search.js` | The catalogue search (`searchDirectory`), publisher sections, catalogue fixes for old addresses |
| `19-search-sources.js` | The search type buttons and what each searches |
| `20-adult-filter.js` | Adult content filter for social sources, block list, social search, and the search screen itself |
| `21-design-settings.js` | Look settings (tone, colours, side bar, text and image size) |
| `22-keyboard.js` | J / K keys to move through stories, and keeping forms above the on-screen keyboard |
| `23-podcast-player.js` | The podcast player (`pod`, `playEpisode`), places, played, phone media controls |
| `24-downloads.js` | Downloading episodes for offline listening (app only) |
| `25-watch.js` | Sending episodes to the watch and keeping places in step |
| `26-reader.js` | Reading a story inside YourFeed, opening the episode page |
| `27-setup-link.js` | The `#service=` set-up link |
| `28-source-health.js` | Source health and its shareable report, podcast settings, community list approvals |
| `29-import-export.js` | Finding YouTube channels by name, OPML import and export, saving files |
| `30-onboarding.js` | Categories and auto-sorting (`categorise`), first run and the tour |
| `31-back-button.js` | Android back button |
| `32-start.js` | One-off data changes (`MIGRATIONS`) and starting the app |

Some files still hold code that belongs elsewhere: for example the search screen is in `20-adult-filter.js`, adding a feed is in `17-source-icons.js` and loading a feed is in `04-saved-articles.js`. That's being sorted out in the next clean-up stage.
