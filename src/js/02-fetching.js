/* ---------- fetching ---------- */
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
// Ask the YourFeed service. Errors come back as {error} with a plain-English reason.
