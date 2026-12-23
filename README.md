# YourFeed

**Everything you follow, in one feed.** By Apps For Us.

Websites, YouTube channels, podcasts, Google News topics, Bluesky and Mastodon, side by side in one simple feed. No account and no tracking: your list of sources stays on your device.

- `src/`: the app's source (see `src/README.md`), built into `index.html` by `node tools/build.mjs`. The website and the Android app share it. `catalogue.js`: the search catalogue.
- `app/`: the Android app (Capacitor). `wear/`: the Wear OS watch app.
- `service/`: the YourFeed service, a small locked-down Cloudflare Worker the website uses to read feeds.

Working on it: see `DEVELOPING.md`.

© 2026 Apps For Us. All rights reserved; see `LICENSE`. Fonts are under the SIL Open Font License (see `fonts/`). The media-session plugin in `app/plugins/media-session` is a fork of [jofr/capacitor-media-session](https://github.com/jofr/capacitor-media-session) (MIT).
