# YourFeed for Wear OS

A podcast player for the watch. You pick episodes in YourFeed on your phone (SEND TO WATCH), and the watch downloads them and plays them through Bluetooth headphones, without the phone. Your place in each episode is kept in step with the phone.

- **Requirements:** Wear OS 3 or newer (minSdk 30). Kotlin, Jetpack Compose for Wear OS, Media3 (ExoPlayer) and WorkManager.
- **Shared ID and key:** the watch app has the same app ID (`uk.co.appsforus.yourfeed`) and signing key as the phone app. Wear OS only lets apps with the same ID and key talk to each other.
- **Version numbers:** versionCode is `20000 + run`. It must stay below the phone's (`30000 + run`), so the watch APK can never install over the phone app.

## Building

The project opens in Android Studio as it is (`wear/`). On GitHub, run Actions → "Watch build" (`.github/workflows/wear.yml`). It signs with the release key from the Actions secrets and puts `yourfeed-watch.apk` on the `test-build` release.

- **Shrinking:** release builds are shrunk by R8 (`app/proguard-rules.pro`). Class and method names are kept, so crash reports stay readable. Resources that no code names but Wear OS reads (the `yourfeed_watch` capability) are listed in `res/raw/keep.xml`. The build fails if the capability goes missing, because without it the phone can't find the watch.
- **Installing:** turn on wireless debugging on the watch, then run `adb install yourfeed-watch.apk`.

## The code (`app/src/main/java/uk/co/appsforus/yourfeed/wear/`)

| File | What it does |
|---|---|
| `MainActivity.kt` | Starts the app, connects to the player, moves between screens (swipe right goes back) and reopens the player if an episode is loaded |
| `Theme.kt` | The YourFeed look: colours, Anton and Space Mono fonts (`res/font`), square blocks for buttons, the wordmark |
| `EpisodeListScreen.kt` | The first screen: SOUND (where the sound goes), episodes on the watch (tap to play, hold to remove) and downloads in progress |
| `PlayerScreen.kt` | The player: progress ring, −15 / play / +30, time, speed, VOL |
| `SmallScreens.kt` | Connect headphones, Sound (headphones or the watch speaker, kept in `Settings.useSpeaker` and applied by the player with `setPreferredAudioDevice`), volume, remove an episode |
| `PlaybackService.kt` | Plays in the background (Media3 session): headphone next / previous skip +30 / −15 s (`SkipPlayer`), speech audio focus, pauses when headphones disconnect, saves your place, marks an episode played near its end and removes it if the phone's setting says so |
| `Episodes.kt` | What's stored: `Episodes` (the list), `Places` (your place, when it last moved, played, the file's real length), `Store` (episode files and download progress), `Settings` (choices sent from the phone) |
| `LinkService.kt` | Messages from the phone (see below), receiving a file over Bluetooth, and `tellPhone` for messages the other way |
| `FetchWorker.kt` | Downloads an episode itself: asks for the watch's Wi-Fi, resumes after a drop, leaves 50 MB free, reports progress |
| `Audio.kt` | Headphones connected?, opening Bluetooth settings, volume steps |
| `CrashLog.kt` | Notes a crash so the phone can show it in Source health |

Storage is plain SharedPreferences (`episodes`, `places`, `settings`, `crash`), with episode files in `filesDir/episodes/`.

## Talking to the phone

The phone's side is `app/native/WatchLink.java`. It finds the watch by the capability `yourfeed_watch` (`res/values/wear.xml`). Messages use the Wear OS Data Layer (MessageClient). The bodies are text or JSON.

| Path | From | Body | Meaning |
|---|---|---|---|
| `/yf/meta` | phone | `{id, url, title, show, lengthMs, posMs, startMs}` | Get this episode (the watch downloads `url` itself) |
| `/yf/episode/<key>` | phone | file (ChannelClient) | The episode file over Bluetooth, used only if the watch couldn't download it |
| `/yf/progress` | watch | `{id, pct}` | Download progress |
| `/yf/saved` | watch | id | Episode ready to play |
| `/yf/failed` | watch | `{id, why, phone}` | Couldn't get it (`phone: true` asks the phone to send the file instead) |
| `/yf/list` | phone | — | What's on the watch? |
| `/yf/episodes` | watch | `[ids]` | The answer |
| `/yf/sync` | phone | `{places, autoRemove}` | The phone's places, and its "remove once played" setting |
| `/yf/places` | watch | `[{id, posMs, at, played}]` | The watch's places (after a sync, on pause, at the end and each minute while playing) |
| `/yf/cancel` | phone | `{id, key}` | Stop getting this episode (the phone's ✕, or no progress for 3 minutes): the download stops and partial files are deleted |
| `/yf/remove` | phone | id | Remove this episode from the watch |
| `/yf/removed` | watch | id | An episode was removed on the watch |
| `/yf/crash` | watch | `{text, at}` | The watch app crashed; shown in the phone's Source health |

**Places:** each place carries the time it last changed (`at`), and the most recent change wins. The episode playing on a device right now always keeps its own place. Stopping within the last 45 seconds counts as finished.
