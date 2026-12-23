# Developing YourFeed

How the project fits together, how to change it safely, and how to build and release it. Start here, then read `src/README.md` for a map of the app's code.

## What's in the repo

| Path | What it is | How it's built or deployed |
|---|---|---|
| `src/` | The app: one web page (HTML, styles, script parts) | `node tools/build.mjs` joins it into `index.html` |
| `index.html`, `catalogue.js`, `fonts/`, icons, `manifest.webmanifest` | The built app and its files | GitHub Pages serves them as the website (custom domain in `CNAME`) |
| `app/` | The Android app's own parts (Capacitor 7) | `.github/workflows/android.yml` |
| `wear/` | The Wear OS watch app (Kotlin) | `.github/workflows/wear.yml` |
| `service/worker.js` | The YourFeed service (a Cloudflare Worker) | Pasted into Cloudflare by hand |
| `tools/shopfeed.mjs`, `shop/` | Shop feeds (new listings as RSS on our site) | `.github/workflows/shop-feeds.yml`, hourly |
| `tests/`, `tools/lint.mjs` | Checks | `.github/workflows/checks.yml`, on every push |

The website and the Android app run the same page. In the app, `window.Capacitor` exists (`IS_APP` in `src/js/01-setup.js`), so the page reads feeds straight from the phone. On the website it goes through the service.

## Rules the code must keep

These are product promises, so check every change against them.

1. **Only two network routes:** the publisher itself (straight from the device) or our own service. No outside relays, readers or feed services.
2. **The service never relays web pages:** only validated feeds, an allowlist of JSON APIs, or extracted facts.
3. **Private (paid) feed links** never reach the service, except on the website after the person agrees for that feed. They never appear in reports, shares or exports.
4. **No secrets in the repo or the app.** Keys live in GitHub Actions secrets and Cloudflare Worker secrets. Never commit a keystore.
5. **Nothing loads from other sites at start-up** (fonts ship in `fonts/`). HTTPS only.
6. **No account, no tracking:** sources, saved stories and places stay on the device.

## Setting up

You need Node.js 22 and Python 3.12. Then:

```
cd tests && npm install && npx playwright install chromium && cd ..
pip install -r tests/browser/requirements.txt && python -m playwright install chromium
npm install -g eslint@9
```

To try the app, serve the repo folder (for example `python -m http.server`) and open `index.html`. Most feeds won't load on `localhost`, because the website reads them through the service, which only answers our own addresses. The browser tests use pretend feeds instead.

## Changing the app

1. Edit files in `src/`. **Never edit `index.html` directly**: it's rebuilt from `src/`, and a push fails if the two don't match.
2. Run `node tools/build.mjs`.
3. Run the checks:
   ```
   node tools/build.mjs --check
   node tools/lint.mjs
   cd tests && node smoke.mjs && node --test worker.test.mjs && cd ..
   cd tests/browser && python -m pytest -q && cd ../..
   ```
   - `lint.mjs` reports problems as `src/js/<file>:<line>`.
   - `node tools/build.mjs --where <n>` turns an `index.html` line number (from a browser error, say) into the `src/` file and line.
4. Commit `src/` and the rebuilt `index.html` together.

Things to know about the code:

- **One shared scope.** The files in `src/js/` run as one script, in file-name order, inside `(() => { "use strict"; … })();`. Any file can use another file's functions. A setting or start-up step can only use things defined in files before it. Keep the number at the front of a file's name when renaming.
- **One-off changes to saved data** go in `MIGRATIONS` in `src/js/99-start.js`. Each is numbered and runs once. Never renumber or remove one, and add a saved state to `tests/smoke.mjs` when you do.
- **Storage keys** keep the old `tl.` prefix. New ones use `yf.`.
- **Stories** live in IndexedDB (`itemsDB`). Settings live in `localStorage` (`store`).
- **An empty `catch{}`** means the failure is expected and harmless.
- **Testing changes:** the browser tests (`tests/browser/`, pytest + Playwright) load the real page with every request answered by mocks. Add a test with each change. `App(native=True)` pretends to be the Android app.

## Building the Android app

Builds run on GitHub Actions only when started by hand: Actions → "Android build" → Run workflow, or `gh workflow run android.yml --ref main`. The result lands on the `test-build` release:

- `yourfeed.apk`: for testers to install directly.
- `yourfeed.aab`: for Google Play.

The Android project is **not** kept in the repo. Each build:

1. generates it with `npx cap add android` inside `app/`
2. copies in the built page and files
3. copies in `app/native/*.java` (full-screen video, crash notes, the watch link)
4. copies in `app/res/` (icons)
5. uses the forked media-session plugin from `app/plugins/media-session/`
6. raises the target to Android 16 (API 36)
7. adds the background-playback permission
8. signs the app

All of that is in `android.yml`. To build on your own computer, run the same steps with Android Studio's SDK installed.

- **Version numbers:** versionName `0.3.<run>`, versionCode `30000 + run`.
- **Signing:** release builds are signed with the key in the Actions secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD` (alias `yourfeed`). Without them, the build signs with a one-off key, and that APK won't update an installed copy. Keep a copy of the keystore outside GitHub: losing it means the app can never be updated again.

## Building the watch app

Run Actions → "Watch build" (`wear.yml`). It adds `yourfeed-watch.apk` to the same `test-build` release.

- **Project:** `wear/` is an ordinary Gradle project (Kotlin, Compose for Wear OS, Media3), so Android Studio opens it directly. `wear/README.md` describes each file and the messages between phone and watch.
- **Version numbers:** versionCode `20000 + run`. This must stay below the phone's, so the watch APK can never install over the phone app (they share the app ID and key).
- **Installing:** turn on wireless debugging on the watch, then use `adb install yourfeed-watch.apk`, or an installer app on the phone.

## The service

`service/worker.js` is one Cloudflare Worker with no build step.

- **Deploying:** paste it into the Cloudflare dashboard (Workers → the YourFeed service → Edit code), then check `/health` reports the new version (the `version` date in the `/health` reply inside the file; change it with each update).
- **Tests:** `node --test tests/worker.test.mjs` stubs `fetch` and checks the service's rules.
- **Setup:** the secrets and bindings it needs are listed at the top of the file. Their values are kept by the owner, not in the repo.

## Releasing

- **Website:** pushing to `main` publishes it through GitHub Pages within a minute or two.
- **Android:** run the Android build. Send `yourfeed.apk` to testers, or upload `yourfeed.aab` to Google Play.
- **Watch:** run the watch build after any change in `wear/`.
- **Service:** paste `worker.js` into Cloudflare when `service/` changes.

## Getting help from the code

- Start with `src/README.md`: each file in `src/js/` has a one-line description there and at its top.
- Search for a function name across `src/js/`: names are unique, because all files share one scope.
- Comments explain why something is done (often with a date and the problem it fixed), not what each line does.
