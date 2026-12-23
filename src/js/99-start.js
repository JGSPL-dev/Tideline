// Start-up: one-off data changes (MIGRATIONS, never renumber or remove one), tidying, drawing the feed and the first
// check.

// One-off changes to saved data, run in order, once each. "yf.migrated" holds the number of the last one done.
// Each runs on its own: one that fails is logged and skipped, and never stops YourFeed opening.
// To add one: append [next number, null, () => {...}]. Never renumber or remove old ones.
// (The middle value is the older yes/no flag each early migration used, so installs that already ran it skip it.)
const MIGRATIONS = [
  // Nov 2026: "new" became "not seen yet"; only stories you've tapped count as seen to begin with
  [1, "yf.lookedMig2", () => { state.looked = new Set(state.read); store.set("yf.looked", [...state.looked].slice(-6000)); }],
  // Nov 2026: sites read through Google News lose the "via Google" tag
  [2, "yf.noViaGoogle", () => state.feeds.forEach(f => { if (/ via Google$/.test(f.title || "") && /news\.google\.com/.test(f.url)) f.title = f.title.replace(/ via Google$/, ""); })],
  // Nov 2026: strip filler from website names ("IGN All" → "IGN")
  [3, "yf.tidyNames", () => state.feeds.forEach(f => { if (platformOf(f) !== "Websites" || /news\.google\.com/.test(f.url)) return; const t = tidySiteName(f.title); if (t && t !== f.title) f.title = t; })],
  // Nov 2026: the podcast starting point moved from Settings to each show (edit form); keep what was chosen
  // (stories aren't loaded yet, so which feeds are podcasts isn't known: the old choice is kept as yf.startAtOld and
  // used by `startPoint` for any podcast whose own starting point hasn't been set)
  [4, null, () => { const g = store.get("yf.startAt", 0); if (g) store.set("yf.startAtOld", g); try{ localStorage.removeItem("yf.startAt"); }catch{} }],
  // Dec 2026: sources paused by the crash guard before 0.2.101 were blamed for the offline podcast-artwork crash
  // (an Android-side bug, not theirs): start them again
  [5, null, () => state.feeds.forEach(f => { if (f.crashPaused){ f.crashPaused = false; f.crashes = 0; f.error = null; f.fails = 0; delete f.failingSince; } })],
];
function runMigrations(){
  const done = store.get("yf.migrated", 0); let changed = false;
  for (const [n, legacy, fn] of MIGRATIONS){
    if (n <= done) continue;
    if (!(legacy && store.get(legacy, false))){
      try{ fn(); changed = true; }catch(e){ console.warn("Migration " + n + " failed", e); logError("Migration " + n + ": " + (e && e.message || e)); }
    }
    store.set("yf.migrated", n);
  }
  if (changed) save();
}
// Every-start tidying: a failure here is logged, never fatal
function startTidy(){
  // Tidy names saved before cleanTitle existed (Reddit, Bluesky, Google News)
  state.feeds.forEach(f => { const t = cleanTitle(f.title, f.url); if (t && t !== f.title && /submissions|\s-\s|bsky\.social|google news/i.test(f.title || "")) f.title = t; });
  // A source added through Google News whose site now has a direct route in our list (e.g. its news sitemap): switch it over
  let changedRoutes = false;
  // Google News feeds "healed" into Google's world news (before 0.2.86): put them back. A pasted "thing" topic
  // (/rss/topics/…, which Google leaves empty) becomes a Google News search for its name instead. The world
  // news stories go at the first successful check.
  state.feeds.forEach(f => {
    if (!f.movedFrom || !isGN(f.movedFrom) || !isGN(f.url)) return;
    let to = f.movedFrom;
    const name = String(f.title || "").replace(/^g\//i, "").trim();
    if (/\/rss\/topics\//.test(to) && name){ try{ const u = new URL(to); to = `https://news.google.com/rss/search?q=${encodeURIComponent('"' + name + '"')}&hl=${u.searchParams.get("hl") || "en-GB"}&gl=${u.searchParams.get("gl") || "GB"}&ceid=${u.searchParams.get("ceid") || "GB:en"}`; }catch{} }
    if (state.feeds.some(g => g !== f && g.url === to)) return;
    f.url = to; delete f.movedFrom; f.http = {}; f.nextCheck = 0; f.error = null; f.fails = 0; delete f.failingSince; f.purgeOld = true; changedRoutes = true;
    if (name) f.title = name;
  });
  // Catalogue addresses found broken or wrong (24 Nov 2026 check): move people who follow them to the fixed address.
  // purge: the old address brought the wrong stories (BBC Food showed all of BBC News), so they go at the next check.
  state.feeds.forEach(f => {
    const fix = CATALOGUE_FIXES[f.url]; if (!fix || state.feeds.some(g => g.url === fix.to)) return;
    f.url = fix.to; f.http = {}; f.nextCheck = 0; f.error = null; f.sitemap = false; if (fix.purge) f.purgeOld = true; changedRoutes = true;
  });
  state.feeds.forEach(f => {
    const nq = /news\.google\.com/.test(f.url || "") ? newsQuery(f.url) : null; if (!nq || !nq.site) return;
    const d = DIRECTORY.find(([n, u]) => n === f.title && !/news\.google\.com/.test(u));
    if (d && !state.feeds.some(g => g.url === d[1])){ f.url = d[1]; f.http = {}; f.nextCheck = 0; f.error = null; changedRoutes = true; }
  });
  if (changedRoutes) save();
}
const safely = (name, fn) => { try{ fn(); }catch(e){ console.warn(name, e); logError(name + ": " + (e && e.message || e)); } };
safely("Downloads", initDownloads);
safely("Crash check", crashCheck);
// The Android side of the app crashed last time: Android closed it, so say so now and keep the details
safely("Crash note", () => {
  const c = nativeCrash;   // read by crashCheck
  if (c){ logError("App crashed: " + c); setTimeout(() => toast("YOURFEED CLOSED UNEXPECTEDLY · DETAILS IN SOURCE HEALTH REPORT"), 1500); }
});
// Android stopped the page (usually to free memory) and the app restarted it: say so, and keep a note
safely("Restart note", () => {
  const r = window.YFNative && window.YFNative.takeRestart && window.YFNative.takeRestart();
  if (r){ logError("Page restarted: " + r); setTimeout(() => toast("YourFeed restarted: its page " + String(r).replace(/ at \d+$/, "")), 1500); }
});
safely("Migrations", runMigrations);
state.lookSnap = new Set(state.looked);
safely("Tidy", startTidy);
renderChips(); renderStatus(); renderPaneEmpty();

// Stories come from IndexedDB, which answers a moment after start; draw the list once they're in
const boot = window.__yfBoot || {finish(){}, fail(){}};
boot.started = true;
itemsReady.then(() => { renderChips(); renderStatus(); renderList(); }).then(() => boot.finish(), e => boot.fail(e));
// Opening the app only fetches if the last update is over 10 minutes old (or there's nothing to show yet)
if (state.forceRefresh) state.feeds.forEach(f => { f.lastFetched = 0; });
refreshAll();   // fetches only the feeds that are due
