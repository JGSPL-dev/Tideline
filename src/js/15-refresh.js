/* ---------- refresh ---------- */
/* ---------- per-feed schedule ---------- */
// How often each kind of source is checked when its feed doesn't say (minutes)
function defaultEveryMin(f){
  const u = f.url || "";
  if (/youtube\.com\/feeds/.test(u)) return serviceBase() ? 10 : 30;   // through the service it's a cheap shared copy; asking YouTube directly, it limits connections that ask too often
  if (/reddit\.com/.test(u)) return 15;                    // keep well inside Reddit's request limits
  if (/news\.google\.com/.test(u)) return 15;
  if (/bsky\.app|mastodon|\.rss$/.test(u) && /bsky|@/.test(u)) return 15;
  if (f.audio) return 60;                                   // podcasts publish rarely
  return 15;
}
const MIN_EVERY = 10, MAX_EVERY = 6 * 60;   // never more often than 10 min, never less than every 6 h
function everyMin(f){
  const want = f.everyMin || defaultEveryMin(f);
  return Math.min(MAX_EVERY, Math.max(MIN_EVERY, want));
}
function nextCheck(f){
  if (ytChannelOf(f.url) && ytCooling()) return Math.max(store.get("yf.ytCoolUntil", 0), f.lastFetched ? 0 : 0);
  if (isGN(f.url) && gnCooling() && !bingFor(f.url, f)) return store.get("yf.gnCoolUntil", 0);   // topics: Bing answers meanwhile
  if (!f.lastFetched) return 0;
  if (f.error){                                             // failed: try again after 5, 10, 20… minutes, at most an hour
    const wait = Math.min(60, 5 * 2 ** Math.min(4, (f.fails || 1) - 1));
    return (f.lastTried || f.lastFetched) + wait * 60000;
  }
  return f.lastFetched + (everyMin(f) + jitterMin(f)) * 60000;
}
// Each source gets its own small, steady offset so they don't all fall due at the same moment
function jitterMin(f){
  let h = 0; for (const c of String(f.id)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (Math.abs(h) % 1000) / 1000 * everyMin(f) * 0.25;
}
const isDue = (f, now = Date.now()) => !f.crashPaused && !f.paused && !(redditGone() && isRedditFeed(f)) && nextCheck(f) <= now + 30000;
// Reddit ends its RSS feeds on 13 Nov 2026 (and its public API by March 2027). Once Reddit sources start failing after
// that date, all of them are paused together with one plain message instead of each one being flagged a day later.
const REDDIT_END = Date.UTC(2026, 10, 13);
const isRedditFeed = f => /(^|\.)reddit\.com\//.test(String(f.url).replace(/^https?:\/\//, ""));
const redditGone = () => true;   // Reddit dropped (22 Nov 2026): its feeds ended on 13 Nov
const REDDIT_NO = "Reddit no longer offers feeds, so YourFeed can't follow it";
function noteRedditFailure(f){
  if (Date.now() < REDDIT_END || redditGone()) return;
  f.redditFail = Date.now();
  const rs = state.feeds.filter(isRedditFeed), failing = rs.filter(g => g.redditFail && Date.now() - g.redditFail < 86400000);
  if (failing.length >= Math.min(2, rs.length)){ store.set("yf.redditGone", Date.now()); renderStatus(); renderAttention(); }
}
// Crash guard: remember which sources are loading. If the app is closed mid-load (a crash), those sources are
// suspects; one that was loading during two crashes is paused until checked by hand (Source health → Check)
const inflight = new Set();
// Only while the app is on screen: being swiped away or closed in the background isn't a crash
const saveInflight = () => { try{ if (document.hidden || !inflight.size) localStorage.removeItem("yf.inflight"); else localStorage.setItem("yf.inflight", JSON.stringify([...inflight])); }catch{} };
document.addEventListener("visibilitychange", saveInflight);
// An Android-side crash (noted by MainActivity, e.g. the offline podcast-artwork bug of 29 Nov 2026) isn't caused by
// the feeds that happened to be loading, so they aren't blamed for it (1 Dec 2026: Retro Game Corps was paused for days)
let nativeCrash = "";
function crashCheck(){
  try{ nativeCrash = (window.YFNative && window.YFNative.takeCrash && window.YFNative.takeCrash()) || ""; }catch{}
  let left = []; try{ left = JSON.parse(localStorage.getItem("yf.inflight") || "[]"); }catch{}
  try{ localStorage.removeItem("yf.inflight"); }catch{}
  if (!left.length || nativeCrash) return;
  const paused = [];
  left.forEach(id => { const f = feedById(id); if (!f) return; f.crashes = (f.crashes || 0) + 1; if (f.crashes >= 2 && !f.crashPaused){ f.crashPaused = true; f.error = "YourFeed closed while loading this, so it's paused. Tap Check to try again."; paused.push(f.title); } });
  save();
  if (paused.length) setTimeout(() => toast(`Paused ${paused.join(", ")}: YourFeed closed while loading ${paused.length === 1 ? "it" : "them"}`), 1500);
}
function soonestCheck(){ return Math.min(...state.feeds.map(nextCheck)); }

async function fetchFeedNow(f){
  f.lastTried = Date.now();
  inflight.add(f.id); saveInflight();
  try{
    const p = await loadFeed(f.url, f);
    f.crashes = 0; f.crashPaused = false;
    if (!f.title && p.title) f.title = cleanTitle(p.title, f.url);
    f.error = null; f.fails = 0; f.lastFetched = f.lastOk = Date.now(); delete f.failingSince; delete f.dismissed;
    if (p.icon && !/redditstatic\.com/.test(p.icon) && p.icon !== f.icon && !f.iconFixed){ f.icon = p.icon; f.iconFailed = false; }
    if (p.site) f.site = p.site;
    if (!p.unchanged) f.iconParsed = true;
    if (!f.icon && !f.iconAt) fetchSourceIcon(f);
    f.everyMin = p.everyMin || null;
    if (!f.folder && !f.folderSet && !f.autoCat && p.items.length){ f.autoCat = true; const c = categorise(f, p.items); if (c){ f.folder = makeFolder(c); } }
    if (p.items.length) f.audio = isPodcastFeed(p.items);
    if (isGN(f.url) && p.via !== "bing") gnAnswered();
    return p.items;
  }catch(e){
    if (f.crashPaused) return null;
    // Google News refusing this connection: wait it out without counting it against the feed
    if (isGN(f.url) && GN_REFUSED.test(e.message || "") && gnRefused()) return null;
    if (isRedditFeed(f)) noteRedditFailure(f);
    f.error = e.message; f.fails = (f.fails || 0) + 1; if (!f.lastFetched) f.lastFetched = Date.now();
    if (!f.failingSince) f.failingSince = Date.now();
    const healed = await healFeed(f);
    return healed;
  }finally{ inflight.delete(f.id); saveInflight(); }
}
// Errors that won't clear by waiting: the address is no longer a feed, or it's gone
const PERMANENT = /isn't an RSS|isn't a feed|web page, not a feed|Didn't send a feed|error 410|error 404|no stories/i;
// (Google News sends an empty feed while it's limiting a phone, so "no stories" from it is never taken as final)
const isPermanent = f => !!f.error && PERMANENT.test(f.error) && !ytChannelOf(f.url) && !redditJsonUrl(f.url) && !isGN(f.url);
// A source needs you only if it has failed for a day, or failed twice in a way that won't fix itself
const TROUBLE_AFTER = 24 * 3600000;
const isTroubled = f => !!f.error && !(isPrivateFeed(f) && !IS_APP) && !(redditGone() && isRedditFeed(f)) && (Date.now() - (f.failingSince || f.lastTried || 0) > TROUBLE_AFTER || (isPermanent(f) && (f.fails || 0) >= 2));
// Self-healing: when a website's feed has moved, look for it again from the site's home page (once a day)
async function healFeed(f){
  // A filtered sitemap (#only=/food/) must never be "healed" into the whole site's feed
  // Nor a Google News feed: news.google.com's own feed is Google's world news, so a topic or search that came back
  // empty (Google does that while limiting a phone) was "healed" into world news (g/Analogue, 25 Nov 2026)
  if (!isPermanent(f) || isPrivateFeed(f) || /#only=/.test(f.url) || isGN(f.url) || Date.now() - (f.healTried || 0) < 86400000) return null;
  f.healTried = Date.now();
  try{
    const res = await resolveInput(new URL(f.url).origin);
    if (!res || !res.url || res.url === f.url || state.feeds.some(x => x !== f && x.url === res.url)) return null;
    const p = res.text ? parseFeed(res.text, f) : await loadFeed(res.url, f);
    if (!p.items.length) return null;
    f.movedFrom = f.url; f.url = res.url;
    f.error = null; f.fails = 0; f.lastFetched = f.lastOk = Date.now(); delete f.failingSince;
    state.items = state.items.filter(i => i.feedId !== f.id);
    return p.items;
  }catch{ return null; }
}
// What to tell you about a source in one plain sentence
function plainTrouble(f){
  const e = f.error || "", since = f.lastOk || f.lastFetched;
  const day = since ? (Date.now() - since < 6 * 86400000 ? new Date(since).toLocaleDateString(undefined, {weekday: "long"}) : new Date(since).toLocaleDateString(undefined, {day: "numeric", month: "short"})) : "";
  if (f.crashPaused) return "Paused: YourFeed closed while this was loading. Tap Check now to start it again.";
  if (/isn't an RSS|isn't a feed|web page, not a feed|Didn't send a feed/i.test(e)) return "This link isn't a feed any more.";
  if (/error 41?0\b|error 404/i.test(e) && !ytChannelOf(f.url)) return "The feed seems to have moved or closed.";
  if (/bot protection|error 403/i.test(e)) return "The site is blocking feed readers" + (day ? `. Last update ${day}.` : ".");
  // It's our checks that are failing, not (necessarily) the source that's gone quiet: say so (1 Dec 2026)
  if (/couldn't connect|failed to fetch|timed out|network/i.test(e)) return day ? `YourFeed couldn't reach it since ${day}.` : "YourFeed couldn't reach it yet.";
  return day ? `YourFeed couldn't check it since ${day}.` : "YourFeed couldn't check it yet.";
}
// Check one source straight away, whatever its schedule
async function refreshOne(f){
  if (f._checking) return;
  if (f.crashPaused){ f.crashPaused = false; f.crashes = 1; }
  f._checking = true; renderFeedList();
  const items = await fetchFeedNow(f);
  f._checking = false;
  if (items){
    state.items = mergeHistory(state.items, items);
    artDB.keepOnly(new Set(state.items.map(i => i.id)));
  }
  save(); renderChips(); renderStatus(); renderFeedList(); renderList();
}
async function refreshAll(force){
  await itemsReady;
  if (state.busy || !state.feeds.length) return;
  try{ await refreshAllInner(force === true); }
  finally{
    // Whatever happens, Refresh must work again
    if (state.busy){ state.busy = false; const btn = $("#refresh"); btn.disabled = false; btn.classList.remove("spin"); renderStatus(); }
  }
}
async function refreshAllInner(force){
  // Only feeds whose own refresh time has come are fetched; the rest keep what they have. Tapping refresh (or
  // pulling down) also checks every source not checked in the last 5 minutes.
  const recent = f => f.lastFetched && Date.now() - f.lastFetched < 5 * 60000;
  let due = state.feeds.filter(f => isDue(f) || (force && !f.paused && !f.crashPaused && !(redditGone() && isRedditFeed(f)) && !f.error && !recent(f)));
  // YouTube: none while it's pausing us, and at most 10 channels per round (the rest follow a minute later),
  // so a big import or a long gap never turns into a burst of requests
  const isYT = f => !!ytChannelOf(f.url);
  const ytDue = due.filter(isYT).sort((a, b) => (a.lastFetched || 0) - (b.lastFetched || 0));
  const ytNow = (ytCooling() && !serviceBase()) ? [] : ytDue.slice(0, serviceBase() ? 40 : 10);
  state.ytWaiting = ytDue.length - ytNow.length;
  due = due.filter(f => !isYT(f)).concat(ytNow);
  // Google News: none while it's limiting us, and at most 20 per round (oldest first; the rest follow next round)
  const gnDue = due.filter(f => isGN(f.url)).sort((a, b) => (a.lastFetched || 0) - (b.lastFetched || 0));
  const gnNow = gnCooling() ? gnDue.filter(f => bingFor(f.url, f)).slice(0, 20) : gnDue.slice(0, 20);
  due = due.filter(f => !isGN(f.url)).concat(gnNow);
  if (!due.length){ state.note = "upToDate"; renderStatus(); return; }
  state.note = "";
  state.busy = true; renderStatus();
  const btn = $("#refresh"); btn.disabled = true; btn.classList.add("spin");
  if (!state.items.length) renderList();
  // Sources that were loading when YourFeed last closed unexpectedly go first, one at a time, so if one of them
  // brings it down again only that one is blamed (and paused), not the three innocent ones loading beside it
  const suspects = due.filter(f => f.crashes > 0);
  if (suspects.length) due = suspects.concat(due.filter(f => !(f.crashes > 0)));
  const results = [];
  // Progress for the Off-grid status line ("CHECKING 12/48")
  state.progress = {done: 0, total: due.length};
  const counted = async f => { try{ return await fetchFeedNow(f); } finally { state.progress.done++; paintHealth(); } };
  for (const f of suspects) results.push(await counted(f));
  results.push(...await pool(due.slice(suspects.length), 4, counted));
  state.progress = null;
  const ids = new Set(state.feeds.map(f => f.id));
  const fresh = new Map(due.map((f, i) => [f.id, results[i]]));
  let incoming = [];
  fresh.forEach(v => { if (v) incoming = incoming.concat(v); });
  const before = new Set(state.items.map(i => i.id));
  // A feed whose address was corrected (CATALOGUE_FIXES) drops what the old, wrong address brought in
  const purge = new Set(due.filter(f => f.purgeOld && fresh.get(f.id)).map(f => f.id));
  due.forEach(f => { if (purge.has(f.id)) delete f.purgeOld; });
  state.items = mergeHistory(state.items.filter(i => ids.has(i.feedId) && !purge.has(i.feedId)), incoming);
  const added = state.items.filter(i => !before.has(i.id) && sourceMatch(i.feedId)).length;
  artDB.keepOnly(new Set(state.items.map(i => i.id)));
  state.lastUpdated = Date.now();
  state.busy = false;
  btn.disabled = false; btn.classList.remove("spin");
  save(); renderChips(); renderStatus(); renderFeedList();
  const keepScroll = $("#list").scrollTop;
  // A video playing in a card would stop if the list were redrawn: wait until it's closed
  // Off-grid: never move the list under someone reading further down; offer the new stories instead
  const readingDown = (window.scrollY || $("#list").scrollTop) > 400;
  toast(added ? `${added} NEW ${added === 1 ? "STORY" : "STORIES"}` : "NOTHING NEW");
  if (readingDown && added){ state.ogNew = (state.ogNew || 0) + added; paintOgNew(); }
  else if (videoInList()) state.listStale = true; else renderList();
  $("#list").scrollTop = keepScroll;
}

