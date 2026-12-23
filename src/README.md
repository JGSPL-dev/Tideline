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
Numbered by area; the number sets the order the parts run in. Each file starts with a line or two saying what it holds.

**Core**

| File | What it does |
|---|---|
| `01-setup.js` | App-wide basics: app or website, build number, opening links outside, settings storage (store), the error log, the story database (itemsDB), the shared state and view, and the website's no-zoom rule. |
| `02-network.js` | The two network routes: straight to the publisher (feedDirect, pageDirect) or through our own YourFeed service (feedViaService, getJSON, postService). Size-capped reading (readCapped) and repairing cut-off feeds and sitemaps. |
| `03-private-links.js` | Spotting private (paid) feed links (isPrivateUrl, isPrivateFeed) and blanking them in reports (redactUrl). Private links are read only from the phone, never through the service without consent. |
| `04-helpers.js` | Small shared helpers: element builder (el), ages and lengths, story flags, colours, ids, icons and toasts. |

**Feeds: reading, loading, checking**

| File | What it does |
|---|---|
| `10-parse-feed.js` | Reading a feed into stories (parseFeed): RSS, Atom and news sitemaps, pictures, lengths, publisher tags, English-only Google News topics, the newest 80 entries. |
| `11-youtube.js` | YouTube: finding channels by address or name, reading a channel's videos (through the service's API route first, then YouTube's feeds and pages), and pausing YouTube requests after refusals. |
| `12-google-news.js` | Google News routes: refusals and cooling off (gnRefused, gnCooling), Bing News as the stand-in for topics and searches, turning news.google.com page links into feeds. |
| `13-reddit.js` | Reddit (dropped since its feeds ended in November 2026): telling existing Reddit sources apart and stopping them. |
| `14-load-feed.js` | Loading one feed (loadOneFeed): straight from the publisher first, then the service; YouTube, Google News and Bing routes; each route's answer is recorded for the edit screen. |
| `15-story-store.js` | Saving and loading stories (IndexedDB, at most one write every 0.4 s, written at once when the app goes to the background). |
| `16-merge-stories.js` | Merging newly read stories into history (mergeHistory): duplicates within a feed, a story's date never moving later, history limits. |
| `17-discover.js` | Finding a site's feed (discoverFeed): announced feeds, RSS links in the menu, usual addresses, news sitemaps; turning what was pasted into an address (resolveInput); re-finding feeds that stopped working (healFeed). |
| `18-sources.js` | What kind each source is (typeOf, sourceType, platformOf), folders, and hiding sources or categories from the main feed. |
| `19-whats-shown.js` | Which stories are on screen: the filters (setView, baseItems, visibleItems), duplicates across feeds (dupeIds), find words, and seen tracking (markLooked). |

**Feeds: sources, adding, logos**

| File | What it does |
|---|---|
| `20-refresh.js` | Checking feeds: each feed's own schedule (isDue, nextCheck), the crash guard (crashCheck), troubled sources (isTroubled, plainTrouble) and checking everything that's due (refreshAll). |
| `21-categories.js` | The fixed categories (INTERESTS) and sorting new sources into one (categorise). |
| `22-add-feed.js` | Adding a feed (addFeed): tidying names, private-feed consent on the website, empty Google topics, sharing a pasted site's domain with the community list. |
| `23-logos.js` | Source logos: the feed's own artwork, a channel's picture, the sharpest site icon (sharpenLogos), chosen pictures, and letters when nothing loads. |
| `24-pictures.js` | Story pictures: asking for bigger versions (IMAGE_RULES) and remembering each picture's shape. |

**Search**

| File | What it does |
|---|---|
| `30-search-catalogue.js` | Our own catalogue of sites (DIRECTORY from catalogue.js): fuzzy matching, publishers with many sections, and moving people off old catalogue addresses. |
| `31-search-online.js` | The searches that go out: websites, YouTube, podcasts, news topics and social accounts, the search type buttons, and sorting out mirror accounts. |
| `32-search-screen.js` | The add-a-feed search screen: running searches, results, ADD / ADDED / FOLLOWING buttons and pictures. |
| `33-adult-filter.js` | The adult content filter for social sources (Bluesky, Mastodon, Lemmy, PeerTube): labels, words and the block list. |

**Trending**

| File | What it does |
|---|---|
| `40-trending.js` | Trending in your feeds, worked out on the phone: names and subjects from the last 48 hours against their usual level, and the row of topic chips. |
| `41-topic-page.js` | A trending topic's page: videos, news, conversation, and live posts from Mastodon and Bluesky on request. |

**The look: feed, panels, menus**

| File | What it does |
|---|---|
| `50-look.js` | The rail and top strip: placing the controls, which thumb, the long-press sheet, pull to check, and "N NEW · TAP TO SEE". |
| `51-design-settings.js` | Look settings: Colourful or Basic, colours, side bar, text and picture size. |
| `52-status.js` | Picking a feed, the status line and health light, the strip's heading. |
| `53-feed-list.js` | The feed: colour slabs (ogCard), Shorts, Continue listening, keeping your place when redrawing, saving and sharing posts. |
| `54-filter-panel.js` | The FEEDS panel: find words, what kind, how far back, your feeds by category; own categories. |
| `55-menu.js` | The menu screens (add, edit, settings): opening, going back, titles and settings pages. |
| `56-your-feeds.js` | The list of your feeds in the menu: rows, folders, removing. |
| `57-edit-feed.js` | The EDIT FEED screen: logo, name, folder, address, private, pause, a podcast's start point, health and remove. |

**Listening and watching**

| File | What it does |
|---|---|
| `60-one-thing-playing.js` | One thing plays at a time: YouTube players are told to pause when something else starts, and the screen stays on while a video plays. |
| `61-videos.js` | Videos: playing inside the feed, and the full-screen video page. |
| `62-downloads.js` | Downloading episodes for offline listening (app only): where an episode plays from (podSrc), the download buttons. |
| `63-watch.js` | Sending episodes to the watch and keeping places in step (most recent change wins). |
| `64-podcast-player.js` | The podcast player (pod, playEpisode): places, played, speed, skips, the phone's media controls, reconnecting and the stall guard. |
| `65-player-strip.js` | The player strip at the bottom and the full episode page. |

**Reading**

| File | What it does |
|---|---|
| `70-reader.js` | Reading a story inside YourFeed (reached from Trending): fetching the article, cleaning it with our own allowlist (basicSanitize), the reader page. |

**Settings and Source health**

| File | What it does |
|---|---|
| `80-settings.js` | Settings: the service address, downloads, podcast settings, the search list check, FAQs, what we support, community list approvals. |
| `81-source-health.js` | Source health: what every source is doing, needs attention and quiet sources, and the shareable report. |

**Everything else, and start-up**

| File | What it does |
|---|---|
| `90-import-export.js` | Importing and exporting your sources (OPML), saving files on the phone. |
| `91-onboarding.js` | The first run: interest picker and the spotlight tour. |
| `92-keyboard.js` | J / K keys, phone or wide layout, keeping forms above the on-screen keyboard. |
| `93-setup-link.js` | The …/#service=<address> set-up link. |
| `94-back-button.js` | The Android back button: close what's open, then go back to the main feed. |
| `99-start.js` | Start-up: one-off data changes (MIGRATIONS, never renumber or remove one), tidying, drawing the feed and the first check. |

