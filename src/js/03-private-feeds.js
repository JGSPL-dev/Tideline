/* ---------- private (paid) feeds ----------
   Patreon, Supercast, Substack and the like give each subscriber a personal feed address with an access code in it.
   Those addresses never leave the phone: no YourFeed service, no reports, no export unless asked. */
const PUBLIC_CODES = /(^|\.)(news\.google\.com|youtube\.com|reddit\.com|bsky\.app)$/i;
// The same rules run in the service
// The same rules run in the service (service/worker.js looksPrivate) as a second line: keep the two in step.
const PRIVATE_HOSTS = /(^|\.)(patreon\.com|supercast\.(com|tech)|supportingcast\.fm|memberful\.com|glow\.fm|substack\.com|plus\.acast\.com|hello-audio\.com|passport\.online|private\.)/i;
const SECRET_WORDS = new Set(["token", "auth", "key", "apikey", "secret", "sig", "signature", "pass", "password", "passwd", "pwd", "private", "session", "sid", "uid", "user", "member", "access", "hash", "code", "credential"]);
// A parameter whose name says it's a key: "rss_token", "feedAuth", "api-key"… (but not "keyword")
const secretName = k => /token|secret|passw|auth|credential/i.test(k) || k.toLowerCase().split(/[^a-z]+/).some(w => SECRET_WORDS.has(w));
// A random-looking code: a UUID, or a long run of letters and digits with no word breaks (not a YouTube channel or playlist ID)
const randomCode = v => { v = String(v).replace(/\.\w{2,5}$/, "");
  return /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(v)
    || (/^[A-Za-z0-9_]{20,}$/.test(v) && (v.match(/\d/g) || []).length >= 3 && (v.match(/[a-z]/gi) || []).length >= 3 && !/^(UC|UU|PL|FL)[\w-]{16,}$/.test(v)); };
function isPrivateUrl(raw){
  let u; try{ u = new URL(raw); }catch{ return false; }
  if (u.username || u.password) return true;
  for (const [k, v] of u.searchParams) if (secretName(k) || (randomCode(v) && !PUBLIC_CODES.test(u.hostname))) return true;
  if (/\/private\//i.test(u.pathname)) return true;
  if (/patreon\.com$/i.test(u.hostname) && /^\/rss\//.test(u.pathname)) return true;
  // Public by nature: their long codes are topic, channel or show IDs, not personal keys
  if (PUBLIC_CODES.test(u.hostname) || /\/public\//i.test(u.pathname)) return false;
  // A subscriber's key in the path (a long random segment), on any host; paid-podcast hosts with a shorter one too
  const segs = u.pathname.split("/");
  if (segs.some(randomCode)) return true;
  if (PRIVATE_HOSTS.test(u.hostname) && segs.some(seg => /^[\w-]{16,}(\.\w+)?$/.test(seg) && /\d/.test(seg) && /[a-z]/i.test(seg))) return true;
  return false;
}
// Private: the link looks like one, or the person switched "Private feed" on for it
const isPrivateFeed = f => !!f && (f.private === true || isPrivateUrl(f.url));
// An address with its access code blanked out, for anything that might be shared
function redactUrl(raw){
  let u; try{ u = new URL(raw); }catch{ return raw; }
  if (u.username || u.password){ u.username = "•••"; u.password = ""; }
  for (const [k, v] of [...u.searchParams]) if (secretName(k) || randomCode(v)) u.searchParams.set(k, "•••");
  u.pathname = u.pathname.split("/").map(seg => randomCode(seg) || (/^[\w-]{20,}(\.\w+)?$/.test(seg) && /\d/.test(seg) && /[a-z]/i.test(seg)) ? "•••" + (seg.match(/\.\w+$/) || [""])[0] : seg).join("/");
  return decodeURI(u.href);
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
