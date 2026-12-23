// YouTube: finding channels by address or name, reading a channel's videos (through the service's API route first,
// then YouTube's feeds and pages), and pausing YouTube requests after refusals.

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

// Find a YouTube channel ID from a channel or video page. Tries several routes at once.
function channelIdIn(text, isVideo){
  const pats = isVideo
    ? [/"channelId":"(UC[\w-]{22})"/, /itemprop="channelId" content="(UC[\w-]{22})"/, /\/channel\/(UC[\w-]{22})/]
    : [/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/, /"externalId":"(UC[\w-]{22})"/,
       /channel_id=(UC[\w-]{22})/, /"browseId":"(UC[\w-]{22})"/, /itemprop="(?:channelId|identifier)" content="(UC[\w-]{22})"/,
       /youtube\.com\/channel\/(UC[\w-]{22})/, /href="\/channel\/(UC[\w-]{22})"/];
  for (const p of pats){ const m = text.match(p); if (m) return m[1]; }
  return null;
}
// Channel picture from a channel page's HTML or text
function channelTitleIn(text){
  const m = text.match(/<meta property="og:title" content="([^"]+)"/) || text.match(/"channelMetadataRenderer":\{"title":"((?:[^"\\]|\\.)+)"/);
  return m ? htmlToText(m[1].replace(/\\u0026/g, "&").replace(/\\"/g, '"')) : null;
}
// Every channel in a YouTube page's data, whatever layout YouTube used (desktop, mobile or the newer view models)
function ytChannelsIn(t){
  const out = [], seen = new Set();
  const unesc = x => x.replace(/\\u0026/g, "&").replace(/\\"/g, '"').replace(/\\\//g, "/");
  for (const m of t.matchAll(/"(?:channelRenderer|compactChannelRenderer|gridChannelRenderer)":\{"channelId":"(UC[\w-]{22})"/g)){
    const near = t.slice(m.index, m.index + 4000);
    const title = (near.match(/"(?:title|displayName)":\{"simpleText":"((?:[^"\\]|\\.)+)"/) || near.match(/"(?:title|displayName)":\{"runs":\[\{"text":"((?:[^"\\]|\\.)+)"/) || [])[1];
    const handle = (near.match(/"canonicalBaseUrl":"\/(@[^"]+)"/) || [])[1];
    const pic = (near.match(/"thumbnails":\[\{"url":"([^"]+)"/) || [])[1];
    if (!title || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({id: m[1], title: unesc(title), handle: handle || null, avatar: pic ? safeUrl(unesc(pic).replace(/^\/\//, "https://")) : null});
  }
  return out;
}
function channelAvatarIn(text){
  const m = text.match(/<meta property="og:image" content="([^"]+)"/) || text.match(/"avatar":\{"thumbnails":\[\{"url":"([^"]+)"/) ||
            text.match(/(https:\/\/yt3\.(?:googleusercontent|ggpht)\.com\/[^\s"')\]]+)/);
  return m ? safeUrl(m[1].replace(/\\u0026/g, "&").replace(/^\/\//, "https://")) : null;
}
// UK/EU visitors get a cookie-consent page instead of YouTube. ucbcb=1 skips it.
function ytPage(url){
  try{ const u = new URL(url); u.searchParams.set("hl", "en"); u.searchParams.set("gl", "GB"); u.searchParams.set("ucbcb", "1"); return u.href; }catch{ return url; }
}
// Find a channel's ID (and picture) from a channel, @handle or video page: read directly in the app,
// or asked of the YourFeed service on the website
async function findChannel(page){
  const isVideo = /watch\?v=/.test(page);
  // The YourFeed service remembers every channel anyone has looked up, so ask it first
  if (serviceBase()){
    try{
      const j = JSON.parse(await viaService("/youtube/channel", {url: page}, 15000));
      if (j && /^UC[\w-]{22}$/.test(j.id || "")) return {id: j.id, avatar: safeUrl(j.avatar || "") || null, title: j.title || null};
    }catch(e){ if (/Couldn't find/.test(e.message)) return null; }
  }
  if (IS_APP){
    try{
      const t = await pageDirect(ytPage(page), 12000);
      const id = channelIdIn(t, isVideo);
      if (id) return {id, avatar: isVideo ? null : channelAvatarIn(t), title: isVideo ? null : channelTitleIn(t)};
    }catch{}
  }
  return null;
}
async function findChannelId(page){ const c = await findChannel(page); return c && c.id; }

// Find a channel from its name: likely @handles first (checked against the channel's real name), then search
const loose = t => (t || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const looser = t => loose(t).replace(/(official|channel|tv|hq|youtube|yt)$/g, "").replace(/^the/, "");
async function ytIdForName(name){
  const base = name.replace(/[’']/g, "").replace(/&/g, "and");
  const words = base.toLowerCase().match(/[a-z0-9]+/g) || [];
  const handles = [...new Set([words.join(""), words.filter(w => w !== "the").join(""), words.join("_"), words.join("-"), words.join(".")])].filter(h => h.length >= 3);
  const same = t => t && (loose(t) === loose(name) || looser(t) === looser(name));
  for (const h of handles.slice(0, 1)){
    try{
      const ch = await findChannel("https://www.youtube.com/@" + h);
      if (ch && ch.id){
        let title = ch.title;
        if (!title){ try{ title = (await loadFeed("https://www.youtube.com/feeds/videos.xml?channel_id=" + ch.id, {id: "probe"})).title; }catch{} }
        if (same(title)) return ch.id;
      }
    }catch{}
  }
  try{
    const res = await searchYouTube(name);
    const hit = res.find(r => r.id && loose(r.title) === loose(name)) || res.find(r => r.id && looser(r.title) === looser(name));
    return hit ? hit.id : null;
  }catch{ return null; }
}
