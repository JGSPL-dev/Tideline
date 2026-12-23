// The two network routes: straight to the publisher (feedDirect, pageDirect) or through our own YourFeed service
// (feedViaService, getJSON, postService). Size-capped reading (readCapped) and repairing cut-off feeds and sitemaps.

// Only two kinds of route, both trusted: the publisher itself (direct from the phone or browser),
// and the YourFeed service, our own locked-down Cloudflare Worker (service/worker.js). No third-party relays.
// The app (IS_APP) goes direct first and only falls back to the service; the website needs the service
// for most feeds, because browsers block reading other sites unless they allow it.
const SERVICE_DEFAULT = "https://service.appsforus.co.uk";   // the YourFeed service (service/worker.js)
const SERVICE_BACKUP = "https://yourfeed-service.josh-gray294.workers.dev";   // same service, Cloudflare's own address
const ACCEPT_FEED = {"Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.5"};
async function fetchWithTimeout(url, ms, headers){
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try{ return await fetch(url, headers ? {signal: ctrl.signal, headers} : {signal: ctrl.signal}); } finally { clearTimeout(t); }
}
// Read a reply's text with a size limit: refused up front when the site says it's too big, and cut off while
// reading otherwise, so one huge file can't use up the phone's memory (the likely cause of the 0.2.40 crash)
const MAX_FEED = 8e6, MAX_PAGE = 3e6;
// partial: for feeds. Long-running shows list every episode ever (newest first), easily 10–20 MB: keep the first
// part and close it off (wholeFeed) instead of refusing. r._cut says it was cut. Over HARD_FEED is still refused.
const HARD_FEED = 40e6, BIG_RANGE = "bytes=0-7999999";
async function readCapped(r, max = MAX_FEED, what = "That feed", {partial = false} = {}){
  const tooBig = () => new Error(`${what} is too big to read on a phone`);
  if ((+r.headers.get("content-length") || 0) > (partial ? HARD_FEED : max)) throw tooBig();
  if (!r.body || !r.body.getReader){
    const t = await r.text();
    if (t.length <= max) return t;
    if (!partial) throw tooBig();
    r._cut = true; return t.slice(0, max);
  }
  const reader = r.body.getReader(), dec = new TextDecoder();
  let out = "", size = 0;
  for (;;){
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max){
      try{ reader.cancel(); }catch{}
      if (!partial) throw tooBig();
      r._cut = true; out += dec.decode(value.subarray(0, value.length - (size - max)), {stream: true}); break;
    }
    out += dec.decode(value, {stream: true});
  }
  return out + dec.decode();
}
// A feed read only in part ends mid-episode: keep the whole entries and close the document
function wholeFeed(t){
  const head = t.slice(0, 5000);
  if (/<urlset[\s>]/i.test(head)) return wholeSitemap(t);
  const tail = t.slice(-200);
  if (/<\/(rss|feed|rdf:RDF)>\s*$/i.test(tail)) return t;
  if (/<rss[\s>]/i.test(head)){ const e = t.lastIndexOf("</item>"); return e < 0 ? t : t.slice(0, e + 7) + "</channel></rss>"; }
  if (/<rdf:RDF[\s>]/i.test(head)){ const e = t.lastIndexOf("</item>"); return e < 0 ? t : t.slice(0, e + 7) + "</rdf:RDF>"; }
  if (/<feed[\s>]/i.test(head)){ const e = t.lastIndexOf("</entry>"); return e < 0 ? t : t.slice(0, e + 8) + "</feed>"; }
  return t;
}
// A news sitemap asked for in part (Range) ends mid-entry: keep the whole entries
function wholeSitemap(t){
  if (!/<urlset[\s>]/i.test(t.slice(0, 5000)) || /<\/urlset>\s*$/i.test(t)) return t;
  const end = t.lastIndexOf("</url>");
  return end < 0 ? t : t.slice(0, end + 6) + "</urlset>";
}
const SITEMAP_RANGE = "bytes=0-2999999";      // news sitemaps: the first 3 MB is plenty (sites list at most 1,000 recent articles)
function serviceBase(){
  const s = (state.service || SERVICE_DEFAULT || "").trim().replace(/\/+$/, "");
  return /^https:\/\//.test(s) ? s : "";
}
async function viaService(path, params, ms = 14000){
  // Private feed addresses are never sent to the service, whatever asks
  // (except a feed the person allowed on the website: privateViaService, which says so with private=1)
  if (!(params && params.private === "1") && Object.values(params || {}).some(v => typeof v === "string" && (isPrivateUrl(v) || state.feeds.some(f => f.private && f.url === v)))){ const e = new Error(IS_APP ? "skip" : "Private feeds work in the YourFeed app"); if (!IS_APP) e.needsConsent = true; throw e; }
  const base = serviceBase();
  if (!base) throw new Error(IS_APP ? "Not available from your phone" : "The website needs the YourFeed service for this");
  const q = path + "?" + new URLSearchParams(params);
  let r;
  try{ r = await fetchWithTimeout(base + q, ms); }
  catch(e){
    // Can't reach our own address (e.g. its certificate is still being set up): use Cloudflare's address for the same service
    if (base !== SERVICE_DEFAULT || !SERVICE_BACKUP) throw e;
    r = await fetchWithTimeout(SERVICE_BACKUP + q, ms);
  }
  const t = await readCapped(r);
  if (!r.ok){ let m = ""; try{ m = JSON.parse(t).error; }catch{} throw new Error(m || "The YourFeed service answered with error " + r.status); }
  return t;
}
// POST to the service (only for things that change something there, e.g. the community list)
async function postService(path, body, {ms = 15000, auth} = {}){
  if (Object.values(body || {}).some(v => typeof v === "string" && isPrivateUrl(v))) throw new Error("skip");
  const base = serviceBase(); if (!base) throw new Error("No YourFeed service set");
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms);
  try{
    const r = await fetch(base + path, {method: "POST", body: JSON.stringify(body), signal: ctrl.signal,
      headers: {"Content-Type": "application/json", ...(auth ? {Authorization: "Bearer " + auth} : {})}});
    const t2 = await r.text(); let j = {}; try{ j = JSON.parse(t2); }catch{}
    if (!r.ok) throw new Error(j.error || "The YourFeed service answered with error " + r.status);
    return j;
  } finally { clearTimeout(t); }
}
const friendlyNetErr = e => e && e.name === "AbortError" ? new Error("Took too long")
  : /Failed to fetch|NetworkError|Load failed/i.test(String(e && e.message)) ? new Error(IS_APP ? "Couldn't connect" : "Blocked by the browser (normal on the website)") : e;
// A feed's text, straight from the publisher
// "Has this changed?": in the app, send the feed's last ETag / Last-Modified, and the site answers
// 304 (a few bytes) when nothing is new. (Browsers can't send these to other sites, so app only.)
const NOT_MODIFIED = "\u0000not-modified";
async function feedDirect(url, ms = 12000, feed){
  const h = {...ACCEPT_FEED};
  const v = IS_APP && feed && feed.http && feed.http[url];
  const haveStories = feed && state.items.some(i => i.feedId === feed.id);
  if (v && haveStories && feed.iconParsed){ if (v.etag) h["If-None-Match"] = v.etag; if (v.lm) h["If-Modified-Since"] = v.lm; }
  if (feed && feed.sitemap) h.Range = SITEMAP_RANGE;
  else if (feed && feed.big) h.Range = BIG_RANGE;      // known to be huge: ask for the first part only
  let r;
  try{ r = await fetchWithTimeout(url, ms, h); }catch(e){ throw friendlyNetErr(e); }
  if (r.status === 304 && v && haveStories) return NOT_MODIFIED;
  if (!r.ok) throw new Error("The site answered with error " + r.status);
  let t = await readCapped(r, MAX_FEED, "That feed", {partial: true});
  if (r._cut || r.status === 206 || (feed && feed.sitemap)) t = wholeFeed(t);
  if (feed && feed.id !== "probe" && r._cut) feed.big = true;
  if (/^\x1f\x8b|^\ufffd\x08/.test(t)) throw new Error("The site sent a compressed file the app can't read");
  if (!looksLikeFeed(t)) throw new Error(notFeedReason(t));
  if (IS_APP && feed && feed.id !== "probe"){
    const etag = r.headers.get("ETag"), lm = r.headers.get("Last-Modified");
    feed.http = feed.http || {};
    if (etag || lm) feed.http[url] = {etag: etag || "", lm: lm || ""}; else delete feed.http[url];
  }
  return t;
}
const feedViaService = (url, ms) => viaService("/feed", {url}, ms);
// Website only, a private feed the person allowed (f.webOk): read through our service for this one request
const privateViaService = (url, ms) => viaService("/feed", {url, private: "1"}, ms);
// A feed's text by whichever trusted route works
async function fetchFeedText(url, ms = 12000){
  if (IS_APP){
    try{ return await feedDirect(url, ms); }
    catch(e){ if (!serviceBase()) throw e; return feedViaService(url, ms + 2000).catch(() => { throw e; }); }
  }
  return Promise.any([feedDirect(url, ms), feedViaService(url, ms + 2000)]).catch(agg => {
    const errs = agg.errors || [];
    throw errs.find(e => e && !/Blocked by the browser|needs the YourFeed service/.test(e.message)) || errs[1] || errs[0] || new Error("Couldn't reach that feed");
  });
}
// JSON from a public API (Apple Podcasts, Reddit, Bluesky, Mastodon): direct, then the service
async function getJSON(url, ms = 10000){
  try{
    const r = await fetchWithTimeout(url, ms, {"Accept": "application/json"});
    if (!r.ok) throw new Error("error " + r.status);
    return await r.json();
  }catch(e){
    if (!serviceBase()) throw friendlyNetErr(e);
    return JSON.parse(await viaService("/json", {url}, ms + 2000));
  }
}
// A web page's HTML: only ever read directly from the app (the service never relays pages)
async function pageDirect(url, ms = 12000){
  if (!IS_APP) throw new Error("Pages can only be read from the app");
  const h = {"Accept": "text/html,application/xhtml+xml"};
  // YouTube: ask for the desktop page (its data is what the parsers expect; phones get redirected to
  // m.youtube.com) and skip the cookie-consent page
  if (/^https:\/\/(www\.|m\.)?youtube\.com\//.test(url)){
    h["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
    h["Cookie"] = "SOCS=CAI; CONSENT=YES+1";
    url = url.replace("://m.youtube.com/", "://www.youtube.com/");
  }
  const r = await fetchWithTimeout(url, ms, h);
  if (!r.ok) throw new Error("The site answered with error " + r.status);
  return readCapped(r, MAX_PAGE, "That page");
}
// Android: ask the current browser to open a link itself, so apps like YouTube don't take it over
function browserPackage(){
  const ua = navigator.userAgent;
  if (!/Android/i.test(ua)) return null;
  if (/EdgA\//.test(ua)) return "com.microsoft.emmx";
  if (/SamsungBrowser\//.test(ua)) return "com.sec.android.app.sbrowser";
  if (/Firefox\//.test(ua)) return "org.mozilla.firefox";
  if (/OPR\//.test(ua)) return "com.opera.browser";
  if (/DuckDuckGo\//.test(ua)) return "com.duckduckgo.mobile.android";
  if (/Chrome\//.test(ua) && !/; wv\)/.test(ua)) return "com.android.chrome";
  return null;
}
function browserIntent(link){
  const pkg = browserPackage(); if (!pkg) return null;
  try{
    const u = new URL(link);
    return "intent://" + u.host + u.pathname + u.search + u.hash + "#Intent;scheme=" + u.protocol.replace(":", "") +
      ";package=" + pkg + ";S.browser_fallback_url=" + encodeURIComponent(link) + ";end";
  }catch{ return null; }
}
