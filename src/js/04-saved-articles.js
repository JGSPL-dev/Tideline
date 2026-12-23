/* ---------- saved articles ---------- */
const artDB = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    try{ const r = indexedDB.open("tickrss", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("articles");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }catch(e){ rej(e); }
  }));
  const run = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => {
    const t = db.transaction("articles", mode), st = t.objectStore("articles"); const req = fn(st);
    t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); }); };
  return {
    put: rows => run("readwrite", st => { rows.forEach(r => st.put(r.value, r.key)); }).catch(() => {}),
    get: key => run("readonly", st => st.get(key)).catch(() => null),
    keepOnly: keys => run("readwrite", st => { const q = st.getAllKeys(); q.onsuccess = () => q.result.forEach(k => { if (!keys.has(k)) st.delete(k); }); }).catch(() => {})
  };
})();
// Move full articles out of the story list into the article store, and mark the stories
function stashArticles(items){
  const rows = [];
  const out = items.map(i => {
    if (!i._full) return i;
    rows.push({key: i.id, value: {html: i._full, base: i.link}});
    const {_full, ...rest} = i;
    return {...rest, full: true};
  });
  if (rows.length) artDB.put(rows);
  return out;
}
// Combine stories from several routes; when the same story comes twice, keep the fullest version
function mergeItems(lists){
  const byId = new Map();
  lists.flat().forEach(i => {
    const had = byId.get(i.id);
    if (!had) byId.set(i.id, i);
    else byId.set(i.id, {...had, _full: (i._full || "").length > (had._full || "").length ? i._full : had._full,
      audioUrl: had.audioUrl || i.audioUrl, audio: had.audio || i.audio, image: had.image || i.image});
  });
  return [...byId.values()].sort((x, y) => y.date - x.date);
}
// Reddit: read both the main list (which feed services already know) and the "new" list, and combine them
function redditVariants(url){
  const m = (url || "").match(/^https:\/\/(?:www\.|old\.)?reddit\.com\/r\/(\w+)/i);
  return m ? [`https://www.reddit.com/r/${m[1]}/.rss`, `https://www.reddit.com/r/${m[1]}/new/.rss`] : null;
}
// Reddit: its RSS is often refused to cloud servers (including our service), but its
// JSON listing answers this device directly. Same posts and links as the RSS, newest first.
function redditJsonUrl(url){
  const sub = (url || "").match(/^https:\/\/(?:www\.|old\.)?reddit\.com\/r\/(\w+)/i);
  if (sub) return `https://www.reddit.com/r/${sub[1]}/new.json?limit=50&raw_json=1`;
  const usr = (url || "").match(/^https:\/\/(?:www\.|old\.)?reddit\.com\/(?:u|user)\/([\w-]+)/i);
  if (usr) return `https://www.reddit.com/user/${usr[1]}/submitted.json?limit=50&raw_json=1`;
  return null;
}
async function fetchViaRedditJson(url, feed){
  const api = redditJsonUrl(url); if (!api) throw new Error("Not a Reddit address");
  let j;
  try{
    const r = await fetchWithTimeout(api, 10000);
    if (!r.ok) throw new Error("Reddit answered with error " + r.status);
    j = await r.json();
  }catch(e){
    if (!serviceBase()) throw friendlyNetErr(e);
    j = JSON.parse(await viaService("/json", {url: api}, 14000));
  }
  const kids = j && j.data && j.data.children;
  if (!Array.isArray(kids)) throw new Error("Reddit sent no posts");
  const posts = kids.map(c => c.data).filter(d => d && d.permalink);
  const items = posts.map(d => {
    const prev = d.preview && d.preview.images && d.preview.images[0];
    const img = (prev && prev.source && prev.source.url) || (/^https?:/.test(d.thumbnail || "") ? d.thumbnail : "");
    return makeItem(feed, {
      title: d.title || "", link: "https://www.reddit.com" + d.permalink,
      date: (d.created_utc || 0) * 1000,
      summary: (d.selftext || "").replace(/\s+/g, " ").trim() || (d.domain && !/^self\./.test(d.domain) ? "Link to " + d.domain : ""),
      image: img
    });
  }).sort((a, b) => b.date - a.date);
  const name = posts[0] && (posts[0].subreddit_name_prefixed || (posts[0].author && "u/" + posts[0].author));
  return {title: name || "", items};
}
// YouTube's channel feeds (feeds/videos.xml) go down for hours or days a few times a year, answering
// 404/500 for every channel. When that happens: try the channel's uploads-playlist feed, then read the
// channel's Videos page (from the phone, or via the YourFeed service on the website).
const ytChannelOf = url => (String(url).match(/youtube\.com\/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/) || [])[1] || null;
function agoToMs(t){
  const m = String(t || "").match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/i);
  if (!m) return 0;
  const unit = {second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6}[m[2].toLowerCase()];
  return Date.now() - (+m[1]) * unit;
}
// Videos listed on a channel's Videos page, whatever layout YouTube used
function ytVideosIn(t){
  const out = [], seen = new Set();
  const unesc = x => x.replace(/\\u0026/g, "&").replace(/\\"/g, '"').replace(/\\\//g, "/");
  for (const m of t.matchAll(/"videoRenderer":\{"videoId":"([\w-]{11})"/g)){
    const near = t.slice(m.index, m.index + 6000);
    const title = (near.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)+)"/) || near.match(/"title":\{"simpleText":"((?:[^"\\]|\\.)+)"/) || [])[1];
    const when = (near.match(/"publishedTimeText":\{"simpleText":"([^"]+)"/) || [])[1];
    if (title && !seen.has(m[1])){ seen.add(m[1]); out.push({id: m[1], title: unesc(title), date: agoToMs(when)}); }
  }
  for (const m of t.matchAll(/"lockupViewModel":\{"contentImage".{0,3000}?"contentId":"([\w-]{11})"/g)){
    if (seen.has(m[1])) continue;
    const near = t.slice(m.index, m.index + 8000);
    const title = (near.match(/"lockupMetadataViewModel":\{"title":\{"content":"((?:[^"\\]|\\.)+)"/) || [])[1];
    const when = (near.match(/"content":"(\d+\s*(?:second|minute|hour|day|week|month|year)s?\s+ago)"/i) || [])[1];
    if (title){ seen.add(m[1]); out.push({id: m[1], title: unesc(title), date: agoToMs(when)}); }
  }
  // Keep the page order (newest first); give undated ones a time just after the one before
  let last = Date.now();
  out.forEach(v => { if (!v.date) v.date = last - 60000; last = v.date; });
  return out.slice(0, 30);
}
async function ytChannelPage(channelId, feed){
  let list, title = "";
  if (IS_APP){
    const t = await pageDirect(ytPage(`https://www.youtube.com/channel/${channelId}/videos`), 15000);
    list = ytVideosIn(t); title = channelTitleIn(t) || "";
  } else {
    const j = JSON.parse(await viaService("/youtube/videos", {id: channelId}, 18000));
    list = (j.videos || []).filter(v => /^[\w-]{11}$/.test(v.id || "")); title = j.title || "";
  }
  if (!list.length) throw new Error("No videos found on the channel page");
  // A channel page is ~1 MB (a feed is ~30 KB), so while we depend on it, check hourly to spare mobile data
  return {title, items: list.map(v => makeItem(feed, {title: v.title, link: "https://www.youtube.com/watch?v=" + v.id, videoId: v.id, date: v.date || Date.now(), summary: ""})), everyMin: 60};
}
// YouTube's channel feeds (feeds/videos.xml) have platform-wide outages: every channel answers 404 for
// hours or days (Feb 2026, Oct 2026…), while youtube.com itself works. So when several channels fail in a
// row, check one channel's Videos page:
//  - it works → it's a feed outage: read every channel's Videos page instead (hourly, they're bigger), and
//    try the feeds again every 2 hours;
//  - it fails too → YouTube is limiting this connection: stop asking for 30 min, doubling up to 6 h.
// Both states are remembered across restarts.
const ytUntil = k => store.get(k, 0) || 0;
function ytCooling(){ return Date.now() < ytUntil("yf.ytCoolUntil"); }
function ytFeedsDown(){ return Date.now() < ytUntil("yf.ytRssDownUntil"); }
function ytAnswered(){ state.ytStreak = 0; store.set("yf.ytTrips", 0); }
function ytPause(){
  const trips = Math.min(4, (store.get("yf.ytTrips", 0) || 0) + 1);
  store.set("yf.ytTrips", trips);
  store.set("yf.ytCoolUntil", Date.now() + 30 * 60000 * Math.pow(2, trips - 1));
}
const hhmm = t => new Date(t).toLocaleTimeString("en-GB", {hour: "2-digit", minute: "2-digit"});
// Google News limits one connection that asks for many feeds in a row (a list check of ~140 Google News feeds
// had every one after the first ~80 refused, 25 Nov 2026). Three refusals in a row: no Google News requests for
// 30 min, doubling up to 4 h; the feeds aren't marked as broken meanwhile, they just wait.
const isGN = u => /(^|\/\/)news\.google\.com\//.test(u || "");
const GN_REFUSED = /error 429|error 503|couldn't connect|couldn't reach|failed to fetch|networkerror|load failed|timed? ?out|aborted/i;
function gnCooling(){ return Date.now() < (store.get("yf.gnCoolUntil", 0) || 0); }
function gnAnswered(){ state.gnStreak = 0; if (store.get("yf.gnTrips", 0)) store.set("yf.gnTrips", 0); }
function gnRefused(){
  state.gnStreak = (state.gnStreak || 0) + 1;
  if (state.gnStreak < 3 || gnCooling()) return gnCooling();
  const trips = Math.min(4, (store.get("yf.gnTrips", 0) || 0) + 1);
  store.set("yf.gnTrips", trips); store.set("yf.gnCoolUntil", Date.now() + 30 * 60000 * Math.pow(2, trips - 1));
  // The refusals that led here weren't the feeds' fault: clear them
  state.feeds.forEach(f => { if (isGN(f.url) && f.error && GN_REFUSED.test(f.error) && (f.fails || 0) <= 2){ f.error = null; f.fails = 0; delete f.failingSince; } });
  state.gnStreak = 0; return true;
}
// The official YouTube Data API, through the YourFeed service (cached there and shared by everyone)
async function ytViaApi(channelId, feed){
  const j = JSON.parse(await viaService("/youtube/latest", {id: channelId}, 15000));
  const list = (j.videos || []).filter(v => /^[\w-]{11}$/.test(v.id || ""));
  if (!list.length) throw new Error("No videos from the YouTube API");
  return {title: j.title || "", icon: j.avatar || "", items: list.map(v => makeItem(feed, {title: v.title, link: "https://www.youtube.com/watch?v=" + v.id, videoId: v.id, date: v.date || Date.now(), summary: "", dur: v.dur, short: v.short})), everyMin: null};
}
async function loadYouTube(url, feed){
  const channelId = ytChannelOf(url);
  const routes = [];
  const note = (k, fn) => fn().then(r => { routes.push({k, ok: true, n: r.items.length, newest: Math.max(0, ...r.items.map(i => i.date || 0))}); return r; },
    e => { routes.push({k, ok: false, err: String(friendlyNetErr(e).message || "Failed").replace(/\.$/, "")}); throw e; });
  const viaPage = async () => {
    const r = await note("ytpage", () => ytChannelPage(channelId, feed)); ytAnswered(); feed.routes = routes; return {...r, items: stashArticles(r.items)};
  };
  // First choice: the YourFeed service's shared copy. YouTube pushes new videos to it, so one copy serves
  // everyone and nobody's phone needs to ask YouTube at all
  if (serviceBase()){
    try{
      const r = await note("ytapi", () => ytViaApi(channelId, feed));
      feed.routes = routes;
      return {...r, items: stashArticles(r.items)};
    }catch{}
  }
  if (ytCooling()){
    feed.routes = [...routes, {k: "ytfeed", ok: false, err: "Paused until " + hhmm(ytUntil("yf.ytCoolUntil"))}];
    throw new Error(`YouTube is limiting requests from this connection. Paused until ${hhmm(ytUntil("yf.ytCoolUntil"))} so it can recover`);
  }
  // During a feed outage, go straight to the Videos page
  if (ytFeedsDown()){
    try{ return await viaPage(); }
    catch(e){ feed.routes = routes; if (/error (40[0-9]|429|50\d)/.test(e.message)) ytPause(); throw new Error("YouTube's feeds are down and the channel page didn't load: " + e.message); }
  }
  try{
    const r = await note("ytfeed", () => loadOneFeed(url, feed, {}));
    ytAnswered(); feed.routes = routes; return r;
  }catch(first){
    const refused = /error (40[0-9]|429|50\d)/.test(first.message);
    if (!refused){ feed.routes = routes; throw first; }
    state.ytStreak = (state.ytStreak || 0) + 1;
    // The uploads-playlist feed sometimes still works when channel feeds don't
    try{
      const r = await note("ytplaylist", () => loadOneFeed("https://www.youtube.com/feeds/videos.xml?playlist_id=UU" + channelId.slice(2), feed, {}));
      ytAnswered(); feed.routes = routes; return r;
    }catch{}
    // Is it a feed outage, or are we being limited? The Videos page tells us.
    try{
      const r = await viaPage();
      store.set("yf.ytRssDownUntil", Date.now() + 2 * 3600000);
      return r;
    }catch(e){
      feed.routes = routes;
      if (/error (40[0-9]|429|50\d)/.test(e.message)) ytPause();
      throw new Error("YouTube is refusing requests from this connection" + (ytCooling() ? `. Paused until ${hhmm(ytUntil("yf.ytCoolUntil"))}` : ""));
    }
  }
}
async function loadFeed(url, feed){
  if (ytChannelOf(url)) return loadYouTube(url, feed);
  if (!redditJsonUrl(url)) return loadOneFeed(url, feed);   // loadOneFeed stashes its own articles
  // In the app: one request, newest posts, straight from the phone. Only fall back if Reddit refuses.
  if (IS_APP){
    const v = redditVariants(url), direct = v ? v[1] : url;
    try{
      const r = await fetchWithTimeout(direct, 15000);
      if (!r.ok) throw new Error("Reddit answered with error " + r.status);
      const t = await readCapped(r);
      if (!looksLikeFeed(t)) throw new Error(notFeedReason(t));
      const p = parseFeed(t, feed);
      if (p.items.length){
        feed.routes = [{k: "phone", ok: true, n: p.items.length, newest: Math.max(0, ...p.items.map(i => i.date || 0))}];
        return {title: p.title, items: stashArticles(p.items), everyMin: p.everyMin || null, icon: p.icon, site: p.site};
      }
    }catch(e){ feed._phoneErr = String(e.message || "Failed").replace(/\.$/, ""); }
  }
  const variants = redditVariants(url) || [url];
  const logs = variants.map(() => ({}));
  const jsonLog = {};
  const tasks = [
    fetchViaRedditJson(url, feed).then(r => { const newest = Math.max(0, ...r.items.map(i => i.date || 0)); Object.assign(jsonLog, {ok: true, n: r.items.length, newest}); return r; },
      e => { Object.assign(jsonLog, {ok: false, err: String(e.message || "Failed").replace(/\.$/, "")}); throw e; }),
    ...variants.map((v, i) => loadOneFeed(v, feed, logs[i]))
  ];
  const done = new Array(tasks.length).fill(null), errs = [];
  tasks.forEach((t, i) => t.then(r => { done[i] = r; }, e => { errs.push(e); }));
  const anyStories = Promise.any(tasks.map(t => t.then(r => { if (!r.items.length) throw new Error("empty"); return r; }))).catch(() => null);
  if (await anyStories) await Promise.race([Promise.allSettled(tasks), new Promise(r => setTimeout(r, 4000))]);
  else await Promise.allSettled(tasks);
  // What each route said, best result across the Reddit variants
  const best = {};
  logs.forEach(l => (l.routes || []).forEach(r => {
    const b = best[r.k], score = x => x.ok ? 2 + (x.n || 0) : x.slow || x.skip ? 0 : 1;
    if (!b || score(r) > score(b)) best[r.k] = r;
  }));
  feed.routes = [...(feed._phoneErr ? [{k: "phone", ok: false, err: feed._phoneErr}] : []), {k: "reddit", ...(Object.keys(jsonLog).length ? jsonLog : {slow: true})}, ...Object.values(best)];
  delete feed._phoneErr;
  const ok = done.filter(Boolean);
  if (!ok.some(g => g.items.length)){
    if (ok.length) throw new Error("Every route answered with no stories");
    throw errs.find(e => e && !/empty|All promises/i.test(e.message)) || new Error("Couldn't reach that feed");
  }
  return {title: (ok.find(g => g.title) || {}).title || "", items: stashArticles(mergeItems(ok.map(g => g.items))), everyMin: Math.max(0, ...ok.map(g => g.everyMin || 0)) || null};
}
// Why a route's answer isn't a feed
function notFeedReason(t){
  if (BLOCKED_PAGE.test(t) || /Access denied/i.test(t)) return "Blocked by the site's bot protection";
  if (/<html|<!doctype html/i.test(t.slice(0, 2000))) return "Sent a web page, not a feed";
  return "Didn't send a feed";
}
const ROUTE_NAMES = {ytapi: "YourFeed service (shared copy)", ytfeed: "YouTube feed", ytplaylist: "YouTube uploads feed", ytpage: "YouTube channel page", phone: "Reddit RSS, from your phone", reddit: "Reddit, from this device", direct: IS_APP ? "Direct from your phone" : "Direct from this browser", service: "YourFeed service"};
// Google News topics and searches have a stand-in: Bing News, read with the same words (1 Dec 2026). Used while Google
// is refusing (the app's cooling-off, the website's "busy") or when a topic comes back empty.
function bingFor(gnUrl, feed){
  try{
    const u = new URL(gnUrl); if (u.hostname !== "news.google.com") return null;
    let q = (newsQuery(gnUrl) || {}).q;
    if (!q){ const name = String(feed && feed.title || "").replace(/^g\//i, "").trim(); if (!name) return null; q = `"${name}"`; }   // a topic page: its name
    const mkt = /^US/i.test(u.searchParams.get("ceid") || "") ? "en-US" : "en-GB";
    return `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&mkt=${mkt}`;
  }catch{ return null; }
}
// Bing's story links go through its click counter; the publisher's link is inside
function bingLink(l){ try{ const u = new URL(l); if (!/(^|\.)bing\.com$/.test(u.hostname)) return ""; return safeUrl(u.searchParams.get("url") || "") || ""; }catch{ return ""; } }
async function loadOneFeed(url, feed, logOut){
  const bing = feed && isGN(url) ? bingFor(url, feed) : null;
  if (bing && gnCooling()){ const r = await loadOneFeedFrom(bing, feed, logOut); r.via = "bing"; return r; }
  try{
    const r = await loadOneFeedFrom(url, feed, logOut);
    if (bing && !r.unchanged && !r.items.length) throw new Error("The feed has no stories");
    return r;
  }catch(e){
    if (!bing || !(GN_REFUSED.test(e.message || "") || /no stories|busy/i.test(e.message || ""))) throw e;
    try{ const r = await loadOneFeedFrom(bing, feed, logOut); r.via = "bing"; return r; }catch{ throw e; }
  }
}
async function loadOneFeedFrom(url, feed, logOut){
  // Direct from the publisher, and the YourFeed service (in the app only if direct fails).
  // What each route said is kept on the feed (feed.routes) so the menu can show why a source isn't updating.
  const log = {};
  const take = (key, p) => p.then(t => {
    if (t === NOT_MODIFIED){ log[key] = {ok: true, n: 0, unchanged: true}; return {title: feed.title, items: [], everyMin: feed.everyMin || null, unchanged: true}; }
    const r = parseFeed(t, feed);
    log[key] = {ok: true, n: r.items.length, newest: Math.max(0, ...r.items.map(i => i.date || 0))};
    return r;
  }, e => {
    log[key] = e && e.message === "skip" ? {skip: true} : {ok: false, err: String(friendlyNetErr(e).message || "Failed").replace(/\.$/, "")};
    throw e;
  });
  const priv = isPrivateFeed(feed) || isPrivateUrl(url);
  if (priv && !IS_APP && !(feed && feed.webOk)){
    const r = [{k: "direct", ok: false, err: "Private feeds work in the YourFeed app"}]; if (logOut) logOut.routes = r; else feed.routes = r;
    const e = new Error("Private feeds work in the YourFeed app"); e.needsConsent = true; throw e;   // the add form offers to allow it
  }
  // Website, private feed the person allowed: the service is the only way (the browser can't read it directly)
  if (priv && !IS_APP){
    const res = await Promise.allSettled([take("service", privateViaService(url, 16000))]);
    const r = [{k: "service", ...(log.service || {slow: true})}]; if (logOut) logOut.routes = r; else feed.routes = r;
    if (res[0].status === "fulfilled") return res[0].value;
    throw res[0].reason;
  }
  const direct = take("direct", feedDirect(url, 12000, feed));
  const hasService = !!serviceBase() && !priv;
  const gate = () => IS_APP ? direct.then(r => { if (r.items.length || r.unchanged) throw new Error("skip"); }, () => {}) : Promise.resolve();
  const service = hasService ? take("service", gate().then(() => feedViaService(url, 14000))) : null;
  const routes = service ? [direct, service] : [direct];
  const keep = () => { const r = ["direct", ...(hasService ? ["service"] : [])].map(k => ({k, ...(log[k] || {slow: true})})); if (logOut) logOut.routes = r; else feed.routes = r; };
  const settled = await Promise.allSettled(routes);
  keep();
  const got = settled.filter(x => x.status === "fulfilled").map(x => x.value);
  if (!got.length){
    const errs = settled.map(x => x.reason).filter(e => e && e.message !== "skip");
    const real = errs.find(e => !/Blocked by the browser/.test(friendlyNetErr(e).message));
    if (!IS_APP && !hasService && !real) throw new Error("This feed can't be read in a browser without the YourFeed service");
    throw errs.find(e => !/Blocked by the browser/.test(e.message)) || errs[0] || new Error("Couldn't reach that feed");
  }
  if (!got.some(g => g.items.length)){
    if (got.some(g => g.unchanged)) return {title: feed.title, items: [], everyMin: feed.everyMin || null, unchanged: true};
    const e = new Error("The feed has no stories"); e.feedTitle = (got.find(g => g.title) || {}).title || ""; throw e;
  }
  const title = (got.find(g => g.title) || got[0]).title;
  const everyMin = Math.max(0, ...got.map(g => g.everyMin || 0)) || null;
  const icon = (got.find(g => g.icon) || {}).icon || "", site = (got.find(g => g.site) || {}).site || "";
  return {title, items: stashArticles(mergeItems(got.map(g => g.items))), everyMin, icon, site};
}
// Keep a rolling history: everything seen in the last KEEP_DAYS, per feed
// Same story, different wrapper: a headline without Google News's " - Publisher" tail, lower case, letters and digits only
// Google News items end their headline with " - Publisher"; nobody else's tail is touched ("Live - Arsenal v PSG" stays whole)
function isGNItem(i){ return /news\.google\.com/.test(i.link || ""); }
function storyKey(i){
  if (i.videoId || i.audioUrl) return "";
  let t = i.title || "";
  if (isGNItem(i) && !isGNSiteFeed(feedById(i.feedId))) t = t.replace(/\s+[-–—|]\s+[^-–—|]{2,60}$/, "");   // site feeds: already gone
  t = t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return t.length >= 20 ? t : "";
}
// A story's address without tracking bits (utm_, CMP, oc…), "www." or #fragment; nothing for Google News redirect links
function linkKey(link){
  try{
    const u = new URL(link); if (/news\.google\.com$/.test(u.hostname)) return "";
    [...u.searchParams.keys()].forEach(k => { if (/^(utm_|cmp$|oc$|fbclid|gclid|ref$|src$|at_|ito$|ns_)/i.test(k)) u.searchParams.delete(k); });
    u.hash = ""; return u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "") + (u.search || "");
  }catch{ return ""; }
}
// Same headline in the same source = the same story only for Google News (it re-wraps links), or within 20 hours (a re-posted story).
// A daily "Morning briefing: what you need to know" is a new story each day.
function sameStory(a, b){ return !!a && (isGNItem(a) || isGNItem(b) || Math.abs((a.date || 0) - (b.date || 0)) < 20 * 3600000); }
function mergeHistory(oldItems, newItems){
  const now = Date.now(), cutoff = now - KEEP_DAYS * 86400000;
  const byId = new Map();
  // Same headline again in the same feed under a new address (Google News re-wraps its links): one story
  const byStory = new Map();
  // The same YouTube video under two addresses (older copies): keep one
  const vids = new Map();
  oldItems.forEach(i => {
    if (i.videoId){
      const k = i.feedId + "|" + i.videoId, had = vids.get(k);
      if (had){ had.dur = had.dur || i.dur; had.short = had.short || i.short || /\/shorts\//.test(i.link || "") || undefined; return; }
      i = {...i, short: i.short || /\/shorts\//.test(i.link || "") || undefined, link: /youtube\.com\/shorts\//.test(i.link || "") ? "https://www.youtube.com/watch?v=" + i.videoId : i.link};
      i.id = i.feedId + "|" + i.link; vids.set(k, i);
    }
    const sk = storyKey(i);
    if (sk){ const k = i.feedId + "|" + sk, had = byStory.get(k); if (had && had !== i.id && sameStory(byId.get(had), i)) return; byStory.set(k, i.id); }
    byId.set(i.id, i);
  });
  newItems.forEach(i => {
    const sk = storyKey(i);
    if (sk && !byId.has(i.id)){ const had = byStory.get(i.feedId + "|" + sk); if (had && byId.has(had) && sameStory(byId.get(had), i)) i = {...i, id: had, link: byId.get(had).link || i.link}; }
    const prev = byId.get(i.id);
    if (sk) byStory.set(i.feedId + "|" + sk, i.id);
    // Keep a story where it first appeared: updates (live blogs, re-dated news) don't push it back to the top
    const date = prev && prev.date && i.date ? Math.min(prev.date, i.date) : (i.date || (prev && prev.date) || 0);
    byId.set(i.id, {...i, date, seen: prev && prev.seen || now, full: i.full || (prev && prev.full) || undefined, dur: i.dur || (prev && prev.dur) || undefined, short: i.short || (prev && prev.short) || undefined});
  });
  const counts = {};
  // Newest first; each feed always keeps its MIN_PER_FEED newest stories, however old,
  // so weekly podcasts and quiet channels never vanish. Beyond that, only the last KEEP_DAYS.
  return [...byId.values()]
    .map(i => i.seen ? i : {...i, seen: now})
    .sort((x, y) => (y.date || y.seen) - (x.date || x.seen))
    .filter(i => {
      const when = i.date || i.seen;
      if (when < now - MIN_MAX_AGE_DAYS * 86400000) return false;     // nothing older than ~6 months, ever
      const n = counts[i.feedId] = (counts[i.feedId] || 0) + 1;
      return n <= MIN_PER_FEED || (when >= cutoff && n <= MAX_PER_FEED);
    });
}
async function pool(arr, n, fn){
  const out = new Array(arr.length); let i = 0;
  await Promise.all(Array.from({length: Math.min(n, arr.length)}, async () => {
    while (i < arr.length){ const k = i++; out[k] = await fn(arr[k], k); }
  }));
  return out;
}

