// Google News routes: refusals and cooling off (gnRefused, gnCooling), Bing News as the stand-in for topics and
// searches, turning news.google.com page links into feeds.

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
// Keep a rolling history: everything seen in the last KEEP_DAYS, per feed
// Same story, different wrapper: a headline without Google News's " - Publisher" tail, lower case, letters and digits only
// Google News items end their headline with " - Publisher"; nobody else's tail is touched ("Live - Arsenal v PSG" stays whole)
function isGNItem(i){ return /news\.google\.com/.test(i.link || ""); }
function gnFeedFor(u){
  const m = u.pathname.match(/^\/(?:rss\/)?(topics|publications|stories)\/([\w-]{10,})/);
  const isSearch = /^\/(?:rss\/)?search\/?$/.test(u.pathname) && u.searchParams.get("q");
  if (!m && !isSearch) return null;
  const [gl, lang] = (u.searchParams.get("ceid") || "GB:en").split(":");
  const ed = `hl=${encodeURIComponent((lang || "en") + "-" + (gl || "GB"))}&gl=${encodeURIComponent(gl || "GB")}&ceid=${encodeURIComponent((gl || "GB") + ":" + (lang || "en"))}`;
  return m ? `https://news.google.com/rss/${m[1]}/${m[2]}?${ed}` : `https://news.google.com/rss/search?q=${encodeURIComponent(u.searchParams.get("q"))}&${ed}`;
}
// Add a feed from an address, @handle, channel ID or r/subreddit. Returns the new feed.
// Tidy names feeds give themselves: "newest submissions : gunners" → "r/gunners", "@x.bsky.social - Name" → "bs/Name"
// A Google News feed's search words, and the site it's limited to (site:apnews.com), if any
function newsQuery(url){
  try{ const u = new URL(url); if (!/news\.google\.com$/.test(u.hostname)) return null;
    const q = (u.searchParams.get("q") || "").replace(/\s*when:\w+/g, "").trim();
    const site = (q.match(/^site:(\S+)$/) || [])[1] || "";
    return {q, site};
  }catch{ return null; }
}
