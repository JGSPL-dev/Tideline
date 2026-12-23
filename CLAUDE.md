# YourFeed: working notes for code changes

**Read first:** the full project notes are private, in the claude.ai project "App ideas", doc `claude/yourfeed-notes.md` (every feature with its function names and storage keys, decisions, history, open items). Also there: `claude/yourfeed-review-brief.md`, `claude/yourfeed-service-setup.md`, `claude/yourfeed-watch-plan.md`. Keep that doc up to date after each change. **This repo is public:** don't add business plans, terms questions, people's names, security review notes or setup secrets here or in code comments.

Developer guide: `DEVELOPING.md` (setup, checks, builds, releases). Map of the app's code: `src/README.md`.

## What's where
- `src/`: the app's source (page, styles, script parts; guide in `src/README.md`). **Edit `src/`, never `index.html`**, then run `node tools/build.mjs`, which joins the parts into `index.html` (the website, GitHub Pages with the custom domain in `CNAME`, and the inside of the Android app). The `src/js/` parts run as one script sharing one scope, in file-name order. `catalogue.js`: the search catalogue (`window.YF_CATALOGUE`).
- `app/`: the Android app (Capacitor 7, app ID `uk.co.appsforus.yourfeed`); `app/native/*.java` are copied in by `.github/workflows/android.yml`. `app/plugins/media-session/`: forked media-session plugin (MIT).
- `wear/`: the Wear OS watch app (Kotlin, Compose for Wear OS, Media3), built by `.github/workflows/wear.yml`.
- `service/worker.js`: the YourFeed service (Cloudflare Worker), pasted into Cloudflare by hand.
- `tools/shopfeed.mjs` + `shop/`: shop feeds, rebuilt by `.github/workflows/shop-feeds.yml`.
- `tests/`, `tools/lint.mjs`: checks run on every push by `.github/workflows/checks.yml`.

## Rules the code must keep
- Only two network routes: the publisher itself (direct from the device) and our own service. No third-party relays, readers or feed services.
- The service never relays web pages: validated feeds, allowlisted JSON APIs or extracted facts only.
- Private (paid) feed links never reach the service unless the person consents on the website; never in reports, shares or exports.
- No secrets in the repo or app. Never commit a keystore (signing uses Actions secrets). HTTPS only.
- No third-party loads at startup (fonts are in `fonts/`).
- One-off data changes go in `MIGRATIONS` (numbered, never renumber or remove). Storage keys keep the old `tl.` prefix; new ones use `yf.`.

## Checks
- `node tools/build.mjs --check` (index.html up to date with src/); `node tools/lint.mjs` (reports src/ file:line); `cd tests && node smoke.mjs && node --test worker.test.mjs`; `cd tests/browser && python -m pytest`. The sandbox can't reach outside sites: tests use mocked routes.
- Android and watch builds are manual (workflow_dispatch). Phone versionCode 30000 + run, watch 20000 + run (the watch must stay below the phone).
