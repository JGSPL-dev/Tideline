// YourFeed service: a small, locked-down helper the YourFeed website (and the app, as a fallback) uses
// for the few things a browser can't do itself. It never relays web pages: it returns feeds, JSON, or
// facts it has extracted (a feed address, a YouTube channel ID). No keys, no logs kept by this code.
// An empty `catch{}` here means a best-effort step failed harmlessly (a cache or shared-store write, a
// candidate address that doesn't parse or answer while the next one is tried); the reply still goes out.
//
//   GET /feed?url=…               → the feed's text, only if it really is RSS, Atom, RDF or JSON Feed
//                                  (a private feed link only with &private=1: the website asked the person first)
//   GET /json?url=…               → JSON from a short list of public APIs (Apple Podcasts, Bluesky, Mastodon)
//   GET /discover?url=…           → {feeds:[…], title} found on a website
//   GET /youtube/channel?url=…    → {id, title, avatar} for a channel, @handle or video page
//   GET /youtube/search?q=…       → {channels:[{id, title, avatar}]}
//   GET /youtube/videos?id=UC…    → {title, videos:[{id, title, date}]} from the channel's Videos page
//                                   (a fallback for when YouTube's own channel feeds are down)
//   GET /youtube/latest?id=UC…    → {title, avatar, videos:[{id, title, date, dur, short}]} via the official YouTube Data API (dur = seconds; short = it's a YouTube Short)
//                                   (needs the secret YT_API_KEY; 1 quota unit per call, re-asked every 15 min, or hourly while YouTube pushes)
//   GET/POST /websub/youtube?id=UC… → YouTube's push hub: confirms subscriptions and delivers new videos
//                                   (subscribed automatically for channels people follow; needs YF_CACHE + YT_API_KEY)
//   POST /community/add {domain}  → counts a website someone added; shared once enough people have and the owner approves
//   GET /community/list           → {sites:[…]} approved websites
//   POST /community/admin         → owner only (ADMIN_KEY): list pending, approve, deny, remove
//   GET /health                   → {ok, version, youtubeApi, sharedStore, pushSigning, ownerKey, rateLimiter, communityMin}
//
// Secrets and settings (Cloudflare → Worker → Settings): YT_API_KEY, WEBSUB_SECRET (signs YouTube push deliveries),
// ADMIN_KEY (community approvals), optional COMMUNITY_MIN. Optional binding LIMITER (Workers rate limiting) on top of the
// built-in per-instance limit; a Cloudflare WAF rate-limiting rule on the whole host is the strongest protection.

const ALLOWED_ORIGINS = [
  "https://yourfeed.appsforus.co.uk",
  "https://jgspl-dev.github.io",
  "https://localhost",            // the Android app
  "capacitor://localhost"         // the iPhone app, later
];
const JSON_HOSTS = ["itunes.apple.com", "public.api.bsky.app", "api.bsky.app", "mastodon.social"];
const MAX_BYTES = 5 * 1024 * 1024;          // 5 MB per upstream answer
const TIMEOUT_MS = 12000;
const RATE = {perMinute: 120};              // per visitor IP, per worker instance (best effort; add a Cloudflare rate-limit rule too)
const UA_BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const UA_FEEDS = "YourFeed/1.0 (+https://yourfeed.appsforus.co.uk; feed reader)";

const hits = new Map();
// Cloudflare's rate-limiting binding (shared across instances) when it's set up; this per-instance count either way
async function overLimit(env, ip, bucket = "all", max){
  if (limited(bucket + ":" + ipKey(ip), max)) return true;
  if (env && env.LIMITER && env.LIMITER.limit){ try{ const {success} = await env.LIMITER.limit({key: bucket + ":" + ip}); if (!success) return true; }catch{} }
  return false;
}
// IPv6: a home or phone usually gets a whole /64 block, so count the block, not each address in it
function ipKey(ip){
  ip = String(ip || "?").toLowerCase();
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  const full = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
async function readJson(req){
  try{ const t = await req.text(); return t.length > 4000 ? null : JSON.parse(t); }catch{ return null; }
}
function limited(ip, max = RATE.perMinute){
  ip = ipKey(ip);
  const now = Date.now(), win = 60000;
  const h = hits.get(ip) || {t: now, n: 0};
  if (now - h.t > win){ h.t = now; h.n = 0; }
  h.n++; hits.set(ip, h);
  if (hits.size > 5000) hits.clear();
  return h.n > max;
}

function headers(origin, type){
  const h = new Headers({
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  });
  if (origin && ALLOWED_ORIGINS.includes(origin)) h.set("Access-Control-Allow-Origin", origin);
  return h;
}
const json = (origin, obj, status = 200) => new Response(JSON.stringify(obj), {status, headers: headers(origin, "application/json; charset=utf-8")});
const fail = (origin, status, error) => json(origin, {error}, status);
// Is this video a Short? youtube.com/shorts/ID opens for a Short and redirects to /watch for anything else.
// No API quota; asked once per video (only for videos of 3 minutes or less) and remembered in the shared copy.
async function shortCheck(id){
  try{
    const r = await fetch("https://www.youtube.com/shorts/" + id, {method: "HEAD", redirect: "manual", headers: {"User-Agent": UA_BROWSER, "Cookie": "SOCS=CAI; CONSENT=YES+1"}});
    if (r.status === 200) return true;
    if (r.status >= 300 && r.status < 400) return false;
  }catch{}
  return undefined;
}
// Fill in what's missing for each video: length (YouTube API, 1 unit for up to 50) and whether it's a Short.
// Returns true when something new was learned (so the shared copy is worth rewriting).
async function enrich(videos, env){
  let learned = false;
  const need = videos.filter(v => !v.dur).map(v => v.id).slice(0, 50);
  if (need.length && env && env.YT_API_KEY){
    try{
      const d = await fetchCapped("https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=" + need.join(",") + "&key=" + encodeURIComponent(env.YT_API_KEY), {accept: "application/json"});
      if (d.ok){
        const got = new Map((JSON.parse(d.text).items || []).map(v => [v.id, isoSeconds(v.contentDetails && v.contentDetails.duration)]));
        videos.forEach(v => { if (need.includes(v.id)){ v.dur = got.get(v.id) || -1; learned = true; } });
      }
    }catch{}
  }
  const ask = videos.filter(v => v.short === undefined && v.dur > 0 && v.dur <= 180).slice(0, 12);
  const res = await Promise.all(ask.map(v => shortCheck(v.id)));
  ask.forEach((v, i) => { if (res[i] !== undefined){ v.short = res[i]; learned = true; } });
  videos.forEach(v => { if (v.short === undefined && v.dur > 180){ v.short = false; learned = true; } });
  return learned;
}
// The channel's picture, asked once (1 unit) and kept in the shared copy
async function channelAvatar(id, env){
  try{
    const r = await fetchCapped("https://www.googleapis.com/youtube/v3/channels?part=snippet&id=" + id + "&key=" + encodeURIComponent(env.YT_API_KEY), {accept: "application/json"});
    if (!r.ok) return "";
    const t = ((JSON.parse(r.text).items || [])[0] || {}).snippet;
    const th = t && t.thumbnails; return (th && ((th.medium || th.default || th.high || {}).url)) || "";
  }catch{ return ""; }
}
// What the app gets: no placeholders
const forApp = v => ({id: v.id, title: v.title, date: v.date, ...(v.dur > 0 ? {dur: v.dur} : {}), ...(v.short ? {short: true} : {})});
// "PT1H2M3S" → 3723
function isoSeconds(t){
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(t || "");
  return m ? ((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)) : 0;
}

// Only public web addresses: no private networks, no odd ports, no credentials
function publicUrl(raw){
  let u; try{ u = new URL(raw); }catch{ return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  if (u.port && !["80", "443"].includes(u.port)) return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost") || !h.includes(".")) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)){
    const [a, b] = h.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
        || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19))) return null;
  }
  if (h.startsWith("[")) return null;                       // no raw IPv6 addresses
  return u;
}

// Addresses that look like they carry a password or personal key (paid podcast feeds and the like) are refused:
// they belong only on the person's own device. The app checks this too; this is the second line.
const SECRET_WORDS = new Set(["token", "auth", "key", "apikey", "secret", "sig", "signature", "pass", "password", "passwd", "private", "session", "sid", "uid", "user", "member", "access", "hash", "code"]);
const secretName = k => /token|secret|passw|auth/i.test(k) || k.toLowerCase().split(/[^a-z]+/).some(w => SECRET_WORDS.has(w));
// A random-looking code: a UUID, or a long run of letters and digits with no word breaks (not a YouTube channel or playlist ID)
const randomCode = v => /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(v)
  || (/^[A-Za-z0-9_]{20,}$/.test(v) && (v.match(/\d/g) || []).length >= 3 && (v.match(/[a-z]/gi) || []).length >= 3 && !/^(UC|UU|PL|FL)[\w-]{16,}$/.test(v));
const PUBLIC_CODES = /(^|\.)(news\.google\.com|youtube\.com|reddit\.com|bsky\.app)$/i;
function looksPrivate(u){
  const pub = PUBLIC_CODES.test(u.hostname);
  for (const [k, v] of u.searchParams) if (secretName(k) || (!pub && randomCode(v))) return true;
  return (!pub && !/\/public\//i.test(u.pathname) && u.pathname.split("/").some(v => randomCode(v.replace(/\.\w{2,5}$/, ""))))
    || /(^|\.)(patreon|supercast|memberful|glow\.fm|hello-audio|passport)\b/.test(u.hostname) || /\/private\//i.test(u.pathname);
}
// partial: keep the first MAX_BYTES of a longer reply (feeds that list every episode ever) instead of refusing;
// the caller closes the document off (wholeFeed). cut: true says it was cut.
async function fetchCapped(url, {ua = UA_FEEDS, cookie, accept, partial = false} = {}){
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try{
    const h = {"User-Agent": ua, "Accept": accept || "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.8, */*;q=0.5", "Accept-Language": "en-GB,en;q=0.9"};
    if (cookie) h.Cookie = cookie;
    // Shared caching only for plain addresses: anything with a query string may be personal
    const plain = !/\?/.test(url);
    const r = await fetch(url, {headers: h, redirect: "follow", signal: ctrl.signal, ...(plain ? {cf: {cacheTtl: 300, cacheEverything: true}} : {})});
    if (!publicUrl(r.url || url)) throw new Error("Redirected somewhere not allowed");
    const len = +r.headers.get("content-length") || 0;
    if (len > MAX_BYTES && !partial) throw new Error("Too large");
    let cut = false;
    const reader = r.body ? r.body.getReader() : null;
    const chunks = []; let size = 0;
    if (reader){
      for (;;){
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BYTES){
          if (!partial){ ctrl.abort(); throw new Error("Too large"); }
          chunks.push(value.subarray(0, value.length - (size - MAX_BYTES))); size = MAX_BYTES; cut = true;
          try{ reader.cancel(); }catch{}
          break;
        }
        chunks.push(value);
      }
    }
    const buf = new Uint8Array(size); let o = 0; for (const c of chunks){ buf.set(c, o); o += c.length; }
    return {status: r.status, ok: r.ok, url: r.url || url, type: r.headers.get("content-type") || "", text: new TextDecoder().decode(buf), cut};
  } finally { clearTimeout(t); }
}

// A feed cut short ends mid-entry: keep the whole entries and close the document
function wholeFeed(t){
  const head = t.slice(0, 5000);
  const close = (endTag, suffix) => { const e = t.lastIndexOf(endTag); return e < 0 ? t : t.slice(0, e + endTag.length) + suffix; };
  if (/<urlset[\s>]/i.test(head)) return /<\/urlset>\s*$/i.test(t) ? t : close("</url>", "</urlset>");
  if (/<\/(rss|feed|rdf:RDF)>\s*$/i.test(t.slice(-200))) return t;
  if (/<rss[\s>]/i.test(head)) return close("</item>", "</channel></rss>");
  if (/<rdf:RDF[\s>]/i.test(head)) return close("</item>", "</rdf:RDF>");
  if (/<feed[\s>]/i.test(head)) return close("</entry>", "</feed>");
  return t;
}
// Judged by the document's first element (after the XML declaration, comments, stylesheet and doctype),
// so a web page that merely mentions <rss> is never passed through
const rootOf = t => t.slice(0, 20000).replace(/^\uFEFF/, "").replace(/^(\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)+/i, "");
const looksLikeFeed = t => {
  const s = rootOf(t);
  if (/^\{/.test(s) && /"version"\s*:\s*"https:\/\/jsonfeed\.org/.test(s.slice(0, 3000))) return true;
  if (/^<(rss|feed|rdf:RDF)[\s>]/i.test(s)) return true;
  // A news sitemap (a site's list of latest articles for search engines) is read like a feed
  return /^<urlset[\s>]/i.test(s) && /<news:news[\s>]|sitemap-news\/|<image:image[\s>]/i.test(t.slice(0, 30000));
};
const blocked = t => /Just a moment|cf-chl|challenge-platform|Attention Required|captcha/i.test(t.slice(0, 5000));

const YT_COOKIE = "SOCS=CAI; CONSENT=YES+1";
function ytPage(url){
  const u = new URL(url); u.searchParams.set("hl", "en"); u.searchParams.set("gl", "GB"); u.searchParams.set("ucbcb", "1"); return u.href;
}
function channelFrom(html, isVideo){
  const pats = isVideo
    ? [/"channelId":"(UC[\w-]{22})"/, /itemprop="channelId" content="(UC[\w-]{22})"/]
    : [/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/, /"externalId":"(UC[\w-]{22})"/, /channel_id=(UC[\w-]{22})/, /"browseId":"(UC[\w-]{22})"/];
  let id = null; for (const p of pats){ const m = html.match(p); if (m){ id = m[1]; break; } }
  if (!id) return null;
  const title = isVideo ? null : ((html.match(/<meta property="og:title" content="([^"]+)"/) || [])[1] || null);
  const avatar = isVideo ? null : ((html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || null);
  return {id, title, avatar};
}

// Shared store, so each outside service is asked as rarely as possible:
//  - edge cache (caches.default): per Cloudflare location, free, unlimited, may be dropped early
//  - KV (binding YF_CACHE, optional): one copy for every location; free plan allows 1,000 writes a day,
//    so it is only written when something changed (or every 6 h)
async function edgeGet(key){
  try{ const r = await caches.default.match(new Request("https://cache.yourfeed/" + encodeURIComponent(key))); return r ? await r.text() : null; }catch{ return null; }
}
async function edgePut(key, text, seconds){
  try{ await caches.default.put(new Request("https://cache.yourfeed/" + encodeURIComponent(key)), new Response(text, {headers: {"Cache-Control": "max-age=" + seconds}})); }catch{}
}
async function kvGet(env, key){
  if (!env || !env.YF_CACHE) return null;
  try{ return await env.YF_CACHE.get(key, {type: "json", cacheTtl: 300}); }catch{ return null; }
}
async function kvPut(env, key, value, seconds){
  if (!env || !env.YF_CACHE) return;
  try{ await env.YF_CACHE.put(key, JSON.stringify(value), {expirationTtl: seconds}); }catch{}
}
const sendJson = (origin, text, extra) => { const h = headers(origin, "application/json; charset=utf-8"); if (extra) for (const k in extra) h.set(k, extra[k]); return new Response(text, {headers: h}); };

// ---- YouTube push (WebSub): YouTube tells us when a channel posts, so we hardly ever need to ask ----
const HUB = "https://pubsubhubbub.appspot.com/subscribe";
const topicFor = id => "https://www.youtube.com/xml/feeds/videos.xml?channel_id=" + id;
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
// Per-channel secret the hub signs deliveries with, from WEBSUB_SECRET. Subscriptions made before that secret existed
// used one derived from the API key; those signatures are still accepted until the subscriptions renew (within 10 days).
async function pushSecret(env, id, old = false){
  const base = old || !env.WEBSUB_SECRET ? "yourfeed-websub:" + env.YT_API_KEY : "yourfeed-websub2:" + env.WEBSUB_SECRET;
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base + ":" + id))).slice(0, 40);
}
function sameText(a, b){
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function hmacSha1(secret, body){
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name: "HMAC", hash: "SHA-1"}, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, body));
}
// Subscribe (or renew) a channel; called in the background when someone asks for it
async function ensurePush(env, id, self){
  if (!env || !env.YF_CACHE || !env.YT_API_KEY) return;
  const rec = await kvGet(env, "push:" + id);
  if (rec && rec.until - Date.now() > 86400000) return;                       // active for at least another day
  if (rec && rec.asked && Date.now() - rec.asked < 6 * 3600000) return;       // asked recently, waiting for the hub
  const body = new URLSearchParams({
    "hub.mode": "subscribe", "hub.topic": topicFor(id), "hub.callback": self + "/websub/youtube?id=" + id,
    "hub.verify": "async", "hub.secret": await pushSecret(env, id), "hub.lease_seconds": "864000"
  });
  try{ await fetch(HUB, {method: "POST", body}); }catch{}
  await kvPut(env, "push:" + id, {...(rec || {}), asked: Date.now(), until: rec ? rec.until : 0}, 30 * 86400);
}
async function handlePush(req, url, env){
  const id = url.searchParams.get("id") || "";
  const plain = (t, status = 200) => new Response(t, {status, headers: {"Content-Type": "text/plain"}});
  if (!/^UC[\w-]{22}$/.test(id) || !env || !env.YF_CACHE || !env.YT_API_KEY) return plain("no", 404);
  if (req.method === "GET"){
    // The hub checks we really asked for this subscription
    const mode = url.searchParams.get("hub.mode"), topic = url.searchParams.get("hub.topic"), challenge = url.searchParams.get("hub.challenge") || "";
    // Only confirm a subscription this service asked for in the last day (we never ask to unsubscribe)
    if (topic !== topicFor(id) || mode !== "subscribe") return plain("no", 404);
    const asked = await kvGet(env, "push:" + id);
    if (!asked || !asked.asked || Date.now() - asked.asked > 86400000) return plain("no", 404);
    {
      const lease = Math.min(864000, +url.searchParams.get("hub.lease_seconds") || 432000);
      const until = Date.now() + lease * 1000;
      await kvPut(env, "push:" + id, {until}, 30 * 86400);
      const kv = await kvGet(env, "ytl:" + id);
      if (kv) await kvPut(env, "ytl:" + id, {...kv, pushUntil: until}, 14 * 86400);
    }
    return plain(challenge.slice(0, 200));
  }
  if (req.method !== "POST") return plain("no", 405);
  const body = await req.arrayBuffer();
  if (body.byteLength > 1024 * 1024) return plain("too big", 413);
  // Only deliveries signed with our secret are accepted
  const sig = (req.headers.get("X-Hub-Signature") || "").replace(/^sha1=/, "");
  const good = sig && (sameText(sig, await hmacSha1(await pushSecret(env, id), body)) || (env.WEBSUB_SECRET && sameText(sig, await hmacSha1(await pushSecret(env, id, true), body))));
  if (!good) return plain("ok");   // ignore, but don't help guessers
  const xml = new TextDecoder().decode(body);
  const kv = await kvGet(env, "ytl:" + id);
  if (!kv) return plain("ok");                                                  // nobody has asked for this channel yet
  let videos = kv.videos || [];
  for (const m of xml.matchAll(/<at:deleted-entry[^>]*ref="yt:video:([\w-]{11})"/g)) videos = videos.filter(v => v.id !== m[1]);
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)){
    const e = m[1];
    const vid = (e.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/) || [])[1];
    const ch = (e.match(/<yt:channelId>(UC[\w-]{22})<\/yt:channelId>/) || [])[1];
    if (!vid || ch !== id) continue;
    const title = ((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
    const date = Date.parse((e.match(/<published>([^<]+)<\/published>/) || [])[1] || "") || Date.now();
    const old = videos.find(v => v.id === vid);
    videos = [{id: vid, title: title || (old && old.title) || "", date: old ? old.date : date, ...(old && old.dur ? {dur: old.dur} : {}), ...(old && old.short !== undefined ? {short: old.short} : {})}, ...videos.filter(v => v.id !== vid)];
  }
  videos.sort((a, b) => b.date - a.date);
  videos = videos.slice(0, 20);
  // Title edits and other updates to videos we already have don't need a write
  const changed = videos.length !== (kv.videos || []).length || videos.some((v, i) => !kv.videos[i] || kv.videos[i].id !== v.id || kv.videos[i].title !== v.title);
  if (!changed) return plain("ok");
  await kvPut(env, "ytl:" + id, {...kv, at: Date.now(), top: videos[0] && videos[0].id, videos}, 14 * 86400);
  try{ await caches.default.delete(new Request("https://cache.yourfeed/" + encodeURIComponent("ytl:" + id))); }catch{}
  return plain("ok");
}

function agoToMs(t){
  const m = String(t || "").match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/i);
  if (!m) return 0;
  const unit = {second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6}[m[2].toLowerCase()];
  return Date.now() - (+m[1]) * unit;
}
function videosFrom(t){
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
  return out.slice(0, 30);
}

async function handle(req, url, origin, env, ctx){
  const p = url.pathname.replace(/\/+$/, "") || "/";
  // Says which settings are present (never their values), so set-up can be checked from a browser
  if (p === "/health") return json(origin, {ok: true, version: "2026-12-01", youtubeApi: !!(env && env.YT_API_KEY), sharedStore: !!(env && env.YF_CACHE),
    pushSigning: !!(env && env.WEBSUB_SECRET), ownerKey: !!(env && env.ADMIN_KEY), rateLimiter: !!(env && env.LIMITER), communityMin: Number(env && env.COMMUNITY_MIN) || COMMUNITY_MIN});

  if (p === "/youtube/latest"){
    const id = url.searchParams.get("id") || "";
    if (!/^UC[\w-]{22}$/.test(id)) return fail(origin, 400, "Not a YouTube channel ID");
    // Free-plan limits shape this: KV allows 100,000 reads but only 1,000 writes a day, so
    //  - this location's copy is checked first (free, no KV read),
    //  - the shared copy is read once per miss, and only rewritten when there's a new video,
    //  - push status lives inside the shared copy, so it costs no extra read.
    // 1. This location's copy (or a recent "no such channel", so made-up IDs can't spend API units over and over)
    const edge = await edgeGet("ytl:" + id);
    if (edge) return sendJson(origin, edge, {"X-YourFeed-Cache": "edge"});
    if (await edgeGet("ytmiss:" + id)) return fail(origin, 404, "YouTube has no uploads for that channel");
    // 2. The shared copy. While YouTube pushes this channel's new videos to us it stays current on its own,
    //    so it's only re-checked every hour (a safety net: YouTube's pushes are sometimes late or missing);
    //    otherwise every 15 minutes.
    const kv = await kvGet(env, "ytl:" + id);
    const pushing = kv && kv.pushUntil > Date.now();
    const FRESH = pushing ? 3600000 : 15 * 60000;
    // This location's copy is kept for 5 minutes at most. A push only clears the copy at the location that
    // received it, so a longer edge copy elsewhere would hide a new video for hours.
    const EDGE_MAX = 300;
    // Push subscriptions only for channels the API has confirmed exist (a shared copy means it has)
    if (ctx && kv && (!kv.pushUntil || kv.pushUntil - Date.now() < 86400000)) ctx.waitUntil(ensurePush(env, id, url.origin));
    if (kv && Date.now() - kv.at < FRESH){
      // Videos YouTube pushed to us arrive without a length or Short flag: fill those in once
      let learned = await enrich(kv.videos || [], env);
      if (!kv.avatarAt && env && env.YT_API_KEY){ kv.avatar = await channelAvatar(id, env); kv.avatarAt = Date.now(); learned = true; }
      if (learned) await kvPut(env, "ytl:" + id, kv, 14 * 86400);
      const text = JSON.stringify({title: kv.title, avatar: kv.avatar || undefined, videos: (kv.videos || []).map(forApp)});
      await edgePut("ytl:" + id, text, Math.min(EDGE_MAX, Math.max(60, Math.round((FRESH - (Date.now() - kv.at)) / 1000))));
      return sendJson(origin, text, {"X-YourFeed-Cache": "shared"});
    }
    // 3. Ask YouTube's API (1 unit)
    if (!env || !env.YT_API_KEY){
      if (kv) return sendJson(origin, JSON.stringify({title: kv.title, videos: (kv.videos || []).map(forApp), stale: true}), {"X-YourFeed-Cache": "stale"});
      return fail(origin, 501, "The YouTube Data API isn't set up on this service");
    }
    const api = "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=20&playlistId=UU" + id.slice(2) + "&key=" + encodeURIComponent(env.YT_API_KEY);
    let r, j;
    try{ r = await fetchCapped(api, {accept: "application/json"}); j = JSON.parse(r.text); }catch{ r = null; }
    if (!r || !r.ok){
      // API down or today's allowance used up: an older copy is better than nothing
      if (kv) return sendJson(origin, JSON.stringify({title: kv.title, avatar: kv.avatar || undefined, videos: (kv.videos || []).map(forApp), stale: true}), {"X-YourFeed-Cache": "stale"});
      const reason = j && j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason;
      if (r && r.status === 404){ await edgePut("ytmiss:" + id, "1", 6 * 3600); return fail(origin, 404, "YouTube has no uploads for that channel"); }
      return fail(origin, reason === "quotaExceeded" ? 429 : 502, reason === "quotaExceeded" ? "Today's YouTube API allowance is used up" : "YouTube's API answered: " + (reason || (r ? r.status : "no answer")));
    }
    const items = j.items || [];
    if (!items.length && !kv){ await edgePut("ytmiss:" + id, "1", 3600); return fail(origin, 404, "YouTube has no uploads for that channel"); }
    const videos = items.map(i => i.snippet).filter(s => s && s.resourceId && s.resourceId.videoId)
      .map(s => ({id: s.resourceId.videoId, title: s.title, date: Date.parse(s.publishedAt) || 0}));
    // Lengths and Short flags already known come from the shared copy; only new videos are looked up
    const known = new Map(((kv && kv.videos) || []).map(v => [v.id, v]));
    videos.forEach(v => { const k = known.get(v.id); if (k){ if (k.dur) v.dur = k.dur; if (k.short !== undefined) v.short = k.short; } });
    let learned = await enrich(videos, env);
    let avatar = kv && kv.avatar, avatarAt = kv && kv.avatarAt;
    if (!avatarAt){ avatar = await channelAvatar(id, env); avatarAt = Date.now(); learned = true; }
    const title = (items[0] && items[0].snippet && items[0].snippet.channelTitle) || (kv && kv.title) || null;
    const text = JSON.stringify({title, avatar: avatar || undefined, videos: videos.map(forApp)});
    await edgePut("ytl:" + id, text, EDGE_MAX);
    // Rewrite the shared copy only when there's a new video (KV writes are the scarcest free resource)
    const top = videos[0] && videos[0].id;
    if (!kv || kv.top !== top || learned) await kvPut(env, "ytl:" + id, {at: Date.now(), top, title, videos, avatar, avatarAt, pushUntil: kv ? kv.pushUntil : 0}, 14 * 86400);
    // The channel is real (the API answered with its uploads): ask YouTube to push its new videos to us
    if (ctx && !kv) ctx.waitUntil(ensurePush(env, id, url.origin));
    return sendJson(origin, text, {"X-YourFeed-Cache": "fresh"});
  }

  if (p === "/feed"){
    const target = publicUrl(url.searchParams.get("url") || "");
    if (!target) return fail(origin, 400, "Not a public web address");
    // Private (paid) feed links are read here only when the person allowed it on the website (private=1): the link is
    // used for this one request and never stored, cached (every reply is no-store) or logged
    if (looksPrivate(target) && url.searchParams.get("private") !== "1") return fail(origin, 403, "Private feeds work in the YourFeed app. On the website, allow it when you add the feed");
    const isReddit = /(^|\.)reddit\.com$/.test(target.hostname);
    // Google News refuses busy shared addresses (Cloudflare's London machines got 503/429, 1 Dec 2026). Its feeds
    // are the same for everyone and hold nothing personal, so each location keeps a copy: used as it is for 10 min,
    // and when Google refuses, served up to 6 h old rather than an error
    const isGNews = target.hostname === "news.google.com";
    let gnCopy = null;
    if (isGNews){
      try{ gnCopy = JSON.parse(await edgeGet("gn:" + target.href) || "null"); }catch{}
      if (gnCopy && Date.now() - gnCopy.at < 10 * 60000) return new Response(gnCopy.text, {headers: headers(origin, "text/plain; charset=utf-8")});
    }
    // Feeds that list every episode ever can be far over the cap: keep the first part, newest episodes first
    const r = await fetchCapped(target.href, {ua: isReddit ? UA_FEEDS : UA_BROWSER, partial: true});
    if (isGNews && (!r.ok || !looksLikeFeed(r.text))){
      if (gnCopy) return new Response(gnCopy.text, {headers: headers(origin, "text/plain; charset=utf-8")});
      return fail(origin, 503, "Google News is busy right now. Try again in a few minutes");
    }
    if (isGNews) await edgePut("gn:" + target.href, JSON.stringify({at: Date.now(), text: r.cut ? wholeFeed(r.text) : r.text}), 6 * 3600);
    if (!r.ok) return fail(origin, 502, "The site answered with error " + r.status);
    if (!looksLikeFeed(r.text)) return fail(origin, 422, blocked(r.text) ? "Blocked by the site's bot protection" : "That address isn't a feed");
    return new Response(r.cut ? wholeFeed(r.text) : r.text, {headers: headers(origin, "text/plain; charset=utf-8")});
  }

  if (p === "/json"){
    const target = publicUrl(url.searchParams.get("url") || "");
    if (!target || !JSON_HOSTS.includes(target.hostname)) return fail(origin, 400, "Not an allowed API");
    const r = await fetchCapped(target.href, {accept: "application/json"});
    if (!r.ok) return fail(origin, 502, "The service answered with error " + r.status);
    try{ JSON.parse(r.text); }catch{ return fail(origin, 502, "The service didn't send JSON"); }
    return new Response(r.text, {headers: headers(origin, "application/json; charset=utf-8")});
  }

  if (p === "/discover"){
    const target = publicUrl(url.searchParams.get("url") || "");
    if (!target) return fail(origin, 400, "Not a public web address");
    if (looksPrivate(target)) return fail(origin, 403, "Private feeds work in the YourFeed app");
    const res = await findFeeds(target, env);
    return res.error ? fail(origin, res.status, res.error) : json(origin, res);
  }

  // ---- Community list: websites people paste and add, shared once several different people have added the same one
  // and the owner has approved it. Only the site's address (e.g. bbcgoodfood.com) is sent. Different people are told
  // apart by a short one-way code made from their connection (a home's whole IPv6 block counts once) and the month,
  // kept only until the site reaches the threshold, then thrown away. Sites that never get there expire after 30 days.
  if (p === "/community/add"){
    if (req.method !== "POST") return fail(origin, 405, "POST only");
    const body = await readJson(req);
    const d = communityDomain(body && body.domain || "");
    if (!d || !publicUrl("https://" + d + "/")) return fail(origin, 400, "Not a website address");
    if (((await kvGet(env, "cm:deny")) || []).includes(d)) return json(origin, {ok: true, listed: false});
    const key = "cm:" + d, rec = (await kvGet(env, key)) || {n: 0, h: []};
    if (rec.state === "listed" || (rec.ok && !rec.state && rec.n >= (Number(env.COMMUNITY_MIN) || COMMUNITY_MIN))) return json(origin, {ok: true, listed: true});
    if (rec.state === "pending") return json(origin, {ok: true, listed: false, pending: true});
    if (rec.state === "removed") return json(origin, {ok: true, listed: false});
    const need = Number(env.COMMUNITY_MIN) || COMMUNITY_MIN;
    const month = new Date().toISOString().slice(0, 7);
    const who = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("yourfeed-community:" + ipKey(req.headers.get("CF-Connecting-IP") || "?") + ":" + month + ":" + (env.YT_API_KEY || "")))).slice(0, 10);
    if (rec.h.includes(who)) return json(origin, {ok: true, listed: false});
    // First time: check the site really has a feed
    if (!rec.ok){ const f = await findFeeds(new URL("https://" + d + "/"), env); if (f.error) return fail(origin, 422, "No feed found on that site"); rec.ok = true; }
    rec.n++; rec.h.push(who); rec.h = rec.h.slice(-30); rec.at = Date.now();
    if (rec.n >= need){
      rec.state = "pending"; rec.h = [];                      // waiting for the owner; the codes aren't needed any more
      const pend = (await kvGet(env, "cm:pending")) || [];
      if (!pend.includes(d)){ pend.push(d); await kvPut(env, "cm:pending", pend.slice(-500), 365 * 86400); }
    }
    await kvPut(env, key, rec, (rec.state === "pending" ? 180 : 30) * 86400);
    return json(origin, {ok: true, listed: false, pending: rec.state === "pending"});
  }
  if (p === "/community/list"){
    const idx = (await kvGet(env, "cm:index")) || [];
    return sendJson(origin, JSON.stringify({sites: idx}), {"Cache-Control": "public, max-age=3600"});
  }
  // Adult content block list for social sources (Mastodon/Lemmy/PeerTube servers and single accounts). Built-in
  // servers plus any the owner adds; phones fetch it once a day. Nothing about the person is involved.
  if (p === "/blocklist"){
    const extra = (await kvGet(env, "bl:list")) || {servers: [], accounts: []};
    return json(origin, {servers: [...new Set([...BLOCK_SERVERS, ...(extra.servers || [])])], accounts: extra.accounts || []});
  }
  // Owner only: Authorization: Bearer <ADMIN_KEY>. {action: "pending" | "approve" | "deny" | "remove", domain}
  // or {action: "block" | "unblock", value: "server.example" | "@user@server.example"} for the adult block list
  if (p === "/community/admin"){
    if (req.method !== "POST") return fail(origin, 405, "POST only");
    if (!env.ADMIN_KEY) return fail(origin, 501, "ADMIN_KEY isn't set up on this service");
    if (await overLimit(env, req.headers.get("CF-Connecting-IP") || "?", "admin", 20)) return fail(origin, 429, "Too many tries, wait a minute");
    if (!sameText((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), env.ADMIN_KEY)) return fail(origin, 403, "Wrong owner key");
    const body = (await readJson(req)) || {};
    if (body.action === "block" || body.action === "unblock" || body.action === "blocklist"){
      const bl = (await kvGet(env, "bl:list")) || {servers: [], accounts: []};
      if (body.action === "blocklist") return json(origin, bl);
      const v = String(body.value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      const acct = /^@?[a-z0-9_.-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? v.replace(/^@/, "") : null;
      const server = !acct && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? v : null;
      if (!acct && !server) return fail(origin, 400, "Give a server (example.social) or an account (@name@example.social)");
      const key = acct ? "accounts" : "servers", val = acct || server;
      const list = (bl[key] || []).filter(x => x !== val);
      if (body.action === "block") list.push(val);
      await kvPut(env, "bl:list", {...bl, [key]: list.slice(-5000)}, 3650 * 86400);
      return json(origin, {ok: true});
    }
    const pend = (await kvGet(env, "cm:pending")) || [], idx = (await kvGet(env, "cm:index")) || [], deny = (await kvGet(env, "cm:deny")) || [];
    if (body.action === "pending"){
      const rows = [];
      for (const d of pend.slice(-100)){ const r = await kvGet(env, "cm:" + d); rows.push({domain: d, people: r ? r.n : 0, at: r ? r.at : 0}); }
      return json(origin, {pending: rows, listed: idx.length, denied: deny.length});
    }
    const d = communityDomain(body.domain || "");
    if (!d) return fail(origin, 400, "Not a website address");
    const without = (list, x) => list.filter(y => y !== x);
    if (body.action === "approve"){
      const rec = (await kvGet(env, "cm:" + d)) || {n: 0, h: [], ok: true};
      await kvPut(env, "cm:" + d, {...rec, state: "listed", h: []}, 365 * 86400);
      if (!idx.includes(d)) await kvPut(env, "cm:index", [...idx, d].slice(-5000), 365 * 86400);
    } else if (body.action === "deny" || body.action === "remove"){
      await kvPut(env, "cm:" + d, {n: 0, h: [], state: "removed"}, 30 * 86400);
      if (idx.includes(d)) await kvPut(env, "cm:index", without(idx, d), 365 * 86400);
      if (body.action === "deny" && !deny.includes(d)) await kvPut(env, "cm:deny", [...deny, d].slice(-5000), 365 * 86400);
    } else return fail(origin, 400, "Unknown action");
    if (pend.includes(d)) await kvPut(env, "cm:pending", without(pend, d), 365 * 86400);
    return json(origin, {ok: true});
  }
  return handleRest(req, url, origin, env, ctx);
}
// Servers that exist for adult content or are known for illegal material (most of the fediverse blocks them)
const BLOCK_SERVERS = ["baraag.net", "pawoo.net"];
const COMMUNITY_MIN = 3;           // different people before a site is shared (raise at launch, e.g. 10, or set COMMUNITY_MIN)
const COMMUNITY_SKIP = /(^|\.)(google|youtube|youtu|reddit|bsky|bluesky|mastodon|threads|instagram|facebook|tiktok|x|twitter|patreon|supercast|substack|apple|spotify|localhost)\.[a-z.]+$/;
function communityDomain(raw){
  const d = String(raw).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^(www|feeds?|rss)\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) || d.length > 100 || /^\d+(\.\d+){3}$/.test(d) || COMMUNITY_SKIP.test(d)) return null;
  return d;
}
// Links on a page that may be feeds or lead to them: rel=alternate first, then links called RSS / Feed or with
// rss, atom, feed(s) or .xml in the address, then such addresses inside the page's scripts. Same site, its
// subdomains or a known feed host; "all" feeds first.
const FEED_HOSTS = /(^|\.)(feedburner\.com|feedburner\.google\.com|feedblitz\.com|megaphone\.fm|simplecast\.com|libsyn\.com|art19\.com|buzzsprout\.com|transistor\.fm|acast\.com|captivate\.fm|omny\.fm|podbean\.com|anchor\.fm|spreaker\.com|blubrry\.com|substack\.com|medium\.com)$/i;
const FEED_PATH = /(^|[\/._-])(rss|atom|feeds?)([\/._?-]|$)|\.(xml|rss|atom)$/i;
function siteKey(h){ const p = h.toLowerCase().split("."); return p.slice(/^(co|com|org|net|gov|ac|edu|ltd|plc|me|sch|nhs)$/.test(p[p.length - 2]) && p.length > 2 ? -3 : -2).join("."); }
function feedLinksIn(html, base){
  const bk = siteKey(new URL(base).hostname), alt = [], named = [], inScript = [];
  const add = (list, h) => { try{ const f = new URL(h.replace(/&amp;/g, "&"), base); f.hash = "";
    if (!/^https?:$/.test(f.protocol) || f.href === base || /sitemap|oembed|wp-json|\.(js|css|png|jpe?g|svg|webp)$/i.test(f.pathname) || !publicUrl(f.href)) return;
    if (siteKey(f.hostname) !== bk && !FEED_HOSTS.test(f.hostname)) return;
    if (alt.includes(f.href) || named.includes(f.href) || inScript.includes(f.href)) return;
    list.push(f.href); }catch{} };
  for (const m of html.matchAll(/<link\b[^>]*>/gi)){
    if (/rel=["']?[^"'>]*alternate/i.test(m[0]) && /type=["']?application\/(rss|atom)\+xml/i.test(m[0])){ const h = (m[0].match(/href=["']([^"']+)["']/i) || [])[1]; if (h) add(alt, h); }
  }
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]{0,400}?)<\/a>/gi)){
    const h = (m[1].match(/href=["']([^"']+)["']/i) || [])[1]; if (!h) continue;
    const label = (m[1].match(/(?:aria-label|title)=["']([^"']+)["']/i) || [])[1] || (m[2].match(/alt=["']([^"']+)["']/i) || [])[1] || "";
    const t = (m[2].replace(/<[^>]+>/g, "").trim() || label).trim();
    let path = h; try{ const f = new URL(h.replace(/&amp;/g, "&"), base); path = f.pathname + f.search; if (FEED_HOSTS.test(f.hostname)) path = "/feed"; }catch{}
    if (FEED_PATH.test(path) || /^(rss|rss feeds?|feeds?|subscribe( via rss)?|atom)$/i.test(t)) add(named, h);
  }
  for (const m of html.replace(/\\\//g, "/").matchAll(/["'](https?:\/\/[^"'\s<>\\]{4,200}|\/[^"'\s<>\\]{1,200})["']/g)){
    if (inScript.length >= 6) break;
    try{ const f = new URL(m[1], base); if (FEED_PATH.test(f.pathname) || FEED_HOSTS.test(f.hostname)) add(inScript, m[1]); }catch{}
  }
  const all = x => /\/all\b/i.test(x);
  named.sort((x, y) => all(y) - all(x)); inScript.sort((x, y) => all(y) - all(x));
  return [...alt, ...named, ...inScript].slice(0, 8);
}
async function findFeeds(target, env){
  {
    // Remembered by site and page (not the query string, so made-up variations can't each cost a KV write)
    const dkey = "disc:" + (target.origin + target.pathname).toLowerCase().slice(0, 300);
    const known = await kvGet(env, dkey);
    if (known) return known;
    const r = await fetchCapped(target.href, {ua: UA_BROWSER});
    if (r.ok && looksLikeFeed(r.text)) return {feeds: [r.url], title: null};          // already a feed: nothing worth remembering
    const feeds = [];
    let title = null;
    if (r.ok){
      title = ((r.text.match(/<title[^>]*>([^<]{1,200})<\/title>/i) || [])[1] || "").trim() || null;
      for (const m of r.text.matchAll(/<link\b[^>]*>/gi)){
        const tag = m[0];
        if (!/rel=["']?[^"'>]*alternate/i.test(tag) || !/type=["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
        const href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
        if (href){ try{ const f = new URL(href.replace(/&amp;/g, "&"), r.url).href; if (publicUrl(f) && !feeds.includes(f)) feeds.push(f); }catch{} }
      }
    }
    if (!feeds.length){
      for (const g of ["/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml", "/feeds/posts/default"]){
        try{ const t = await fetchCapped(new URL(g, target.origin).href); if (t.ok && looksLikeFeed(t.text)){ feeds.push(t.url); break; } }catch{}
      }
    }
    // Sites that put "RSS" in their menu, leading to a page of feeds, instead of announcing one (analogue.co)
    if (!feeds.length){
      const tried = new Set();
      const hub = r.ok ? feedLinksIn(r.text, r.url) : [];
      for (const c of (hub.length ? hub : ["/feed", "/feeds", "/rss"].map(g => new URL(g, target.origin).href)).slice(0, 5)){
        if (tried.has(c)) continue; tried.add(c);
        try{
          const t = await fetchCapped(c, {ua: UA_BROWSER}); if (!t.ok) continue;
          if (looksLikeFeed(t.text)){ feeds.push(t.url); break; }
          for (const c2 of feedLinksIn(t.text, t.url).slice(0, 4)){
            if (tried.has(c2)) continue; tried.add(c2);
            try{ const t2 = await fetchCapped(c2); if (t2.ok && looksLikeFeed(t2.text)) feeds.push(t2.url); }catch{}
          }
          if (feeds.length) break;
        }catch{}
      }
    }
    if (!feeds.length) return {error: r.ok ? "No feed found on that site" : "The site answered with error " + r.status, status: 404};
    await kvPut(env, dkey, {feeds: feeds.slice(0, 5), title}, 7 * 86400);
    return {feeds: feeds.slice(0, 5), title};
  }
}
async function handleRest(req, url, origin, env, ctx){
  const p = url.pathname.replace(/\/+$/, "") || "/";

  if (p === "/youtube/channel"){
    const target = publicUrl(url.searchParams.get("url") || "");
    if (!target || !/(^|\.)youtube\.com$/.test(target.hostname)) return fail(origin, 400, "Not a YouTube address");
    const isVideo = target.pathname === "/watch";
    // Handles and channel pages rarely change: remember them for 30 days (videos: 7 days)
    const key = "ytc:" + (target.pathname + (isVideo ? "?v=" + target.searchParams.get("v") : "")).toLowerCase();
    let known = await edgeGet(key);
    if (!known){ const k = await kvGet(env, key); if (k){ known = JSON.stringify(k); await edgePut(key, known, 86400); } }
    if (known) return sendJson(origin, known, {"X-YourFeed-Cache": "hit"});
    const r = await fetchCapped(ytPage(target.href), {ua: UA_BROWSER, cookie: YT_COOKIE, accept: "text/html"});
    const c = r.ok ? channelFrom(r.text, isVideo) : null;
    if (!c) return fail(origin, 404, "Couldn't find that YouTube channel");
    const text = JSON.stringify(c);
    await edgePut(key, text, 86400);
    await kvPut(env, key, c, (isVideo ? 7 : 30) * 86400);
    return sendJson(origin, text, {"X-YourFeed-Cache": "fresh"});
  }

  if (p === "/youtube/search"){
    const q = (url.searchParams.get("q") || "").slice(0, 100).trim();
    if (!q) return fail(origin, 400, "Missing search words");
    const skey = "yts:" + q.toLowerCase();
    const cached = await edgeGet(skey);
    if (cached) return sendJson(origin, cached, {"X-YourFeed-Cache": "edge"});
    const page = ytPage("https://www.youtube.com/results?sp=EgIQAg%3D%3D&search_query=" + encodeURIComponent(q));
    const r = await fetchCapped(page, {ua: UA_BROWSER, cookie: YT_COOKIE, accept: "text/html"});
    if (!r.ok) return fail(origin, 502, "YouTube answered with error " + r.status);
    const channels = [], seen = new Set();
    for (const m of r.text.matchAll(/"channelRenderer":\{"channelId":"(UC[\w-]{22})","title":\{"simpleText":"([^"]+)"/g)){
      if (seen.has(m[1])) continue; seen.add(m[1]);
      const pic = (r.text.slice(m.index, m.index + 3000).match(/"thumbnails":\[\{"url":"([^"]+)"/) || [])[1];
      channels.push({id: m[1], title: m[2], avatar: pic ? pic.replace(/^\/\//, "https://") : null});
      if (channels.length >= 20) break;
    }
    const stext = JSON.stringify({channels});
    if (channels.length) await edgePut(skey, stext, 86400);
    return sendJson(origin, stext, {"X-YourFeed-Cache": "fresh"});
  }

  if (p === "/youtube/videos"){
    const id = url.searchParams.get("id") || "";
    if (!/^UC[\w-]{22}$/.test(id)) return fail(origin, 400, "Not a YouTube channel ID");
    const vkey = "ytv:" + id;
    const cached = await edgeGet(vkey);
    if (cached) return sendJson(origin, cached, {"X-YourFeed-Cache": "edge"});
    const r = await fetchCapped(ytPage(`https://www.youtube.com/channel/${id}/videos`), {ua: UA_BROWSER, cookie: YT_COOKIE, accept: "text/html"});
    if (!r.ok) return fail(origin, 502, "YouTube answered with error " + r.status);
    const videos = videosFrom(r.text);
    if (!videos.length) return fail(origin, 404, "No videos found on the channel page");
    const title = ((r.text.match(/<meta property="og:title" content="([^"]+)"/) || [])[1]) || null;
    const vtext = JSON.stringify({title, videos});
    await edgePut(vkey, vtext, 1800);
    return sendJson(origin, vtext, {"X-YourFeed-Cache": "fresh"});
  }

  return fail(origin, 404, "Unknown address");
}

export default {
  async fetch(req, env, ctx){
    const url = new URL(req.url);
    // YouTube's push hub: no Origin, POSTs, and must not be rate-limited
    if (url.pathname === "/websub/youtube"){
      // Confirmations (GET) are limited per connection; deliveries (POST) are checked by signature
      if (req.method === "GET" && await overLimit(env, req.headers.get("CF-Connecting-IP") || "?", "push", 60)) return new Response("slow down", {status: 429});
      try{ return await handlePush(req, url, env); }catch{ return new Response("error", {status: 500}); }
    }
    const origin = req.headers.get("Origin") || "";
    if (req.method === "OPTIONS"){
      const h = headers(origin, "text/plain"); h.set("Access-Control-Allow-Methods", "GET, POST"); h.set("Access-Control-Allow-Headers", "Content-Type, Authorization"); h.set("Access-Control-Max-Age", "86400");
      return new Response(null, {status: 204, headers: h});
    }
    const posts = /^\/community\/(add|admin)\/?$/.test(url.pathname);
    if (req.method !== "GET" && !(posts && req.method === "POST")) return fail(origin, 405, posts ? "POST only" : "GET only");
    // Browsers on other websites can't use this service; apps and the YourFeed site can
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return fail(origin, 403, "Not allowed from this website");
    if (await overLimit(env, req.headers.get("CF-Connecting-IP") || "?")) return fail(origin, 429, "Too many requests, try again in a minute");
    try{ return await handle(req, url, origin, env, ctx); }
    catch(e){
      const m = String(e && e.message || "");
      return fail(origin, 502, e && e.name === "AbortError" ? "The site took too long to answer" : /^(Too large|Redirected somewhere not allowed)$/.test(m) ? m : "Couldn't reach the site");
    }
  }
};
