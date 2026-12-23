// Finding a site's feed (discoverFeed): announced feeds, RSS links in the menu, usual addresses, news sitemaps;
// turning what was pasted into an address (resolveInput); re-finding feeds that stopped working (healFeed).

// Find a website's feed: from its page's feed links, else common feed addresses
// A site with no feed often still publishes a news sitemap: listed in robots.txt, or at a usual address
const NEWS_SITEMAP_GUESSES = ["/news-sitemap.xml", "/sitemap_news.xml", "/sitemap-news.xml", "/news_sitemap.xml", "/sitemaps/news.xml", "/sitemap/news.xml", "/googlenews.xml"];
async function findNewsSitemap(origin){
  if (!IS_APP) return null;
  const get = async (url, range) => { const r = await fetchWithTimeout(url, 12000, {"Accept": "application/xml,text/xml,*/*", ...(range ? {Range: SITEMAP_RANGE} : {})}); if (!r.ok) throw new Error("error " + r.status); return wholeSitemap(await readCapped(r, MAX_FEED, "That sitemap")); };
  let cands = [];
  try{
    const robots = await get(origin + "/robots.txt");
    cands = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map(m => m[1]).filter(x => /news|google/i.test(x));
  }catch{}
  cands.push(...NEWS_SITEMAP_GUESSES.map(g => origin + g));
  for (const c of [...new Set(cands)].slice(0, 10)){
    try{
      let t = await get(c, true), url = c;
      if (/<sitemapindex[\s>]/i.test(t.slice(0, 3000))){
        // An index of several: take the newest news one
        const locs = [...t.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, "&"));
        const pick = locs.find(l => /news/i.test(l)) || locs[0]; if (!pick) continue;
        t = await get(pick, true); url = pick;
      }
      if (isNewsSitemap(t)) return {url, text: t};
    }catch{}
  }
  return null;
}
// Links on a page that may be feeds, or a page listing feeds: announced ones (rel=alternate) first, then links
// called RSS / Feed or with rss, atom, feed(s) or .xml in the address, then such addresses inside the page's
// scripts (sites that draw their menu with JavaScript). Same site, its subdomains (feeds.example.com) or a
// known feed host (FeedBurner, podcast hosts); "all" feeds before the rest.
const FEED_HOSTS = /(^|\.)(feedburner\.com|feedburner\.google\.com|feedblitz\.com|megaphone\.fm|simplecast\.com|libsyn\.com|art19\.com|buzzsprout\.com|transistor\.fm|acast\.com|captivate\.fm|omny\.fm|podbean\.com|anchor\.fm|spreaker\.com|blubrry\.com|substack\.com|medium\.com)$/i;
const FEED_PATH = /(^|[\/._-])(rss|atom|feeds?)([\/._?-]|$)|\.(xml|rss|atom)$/i;
function siteKey(h){ const p = h.toLowerCase().split("."); return p.slice(/^(co|com|org|net|gov|ac|edu|ltd|plc|me|sch|nhs)$/.test(p[p.length - 2]) && p.length > 2 ? -3 : -2).join("."); }
function feedLinksIn(html, base){
  const d = new DOMParser().parseFromString(html, "text/html"), bk = siteKey(new URL(base).hostname);
  const alt = [], named = [], inScript = [];
  const add = (list, h) => { try{ const f = new URL(h, base); f.hash = "";
    if (!/^https?:$/.test(f.protocol) || f.href === base || /sitemap|oembed|wp-json|\.(js|css|png|jpe?g|svg|webp)$/i.test(f.pathname)) return;
    if (siteKey(f.hostname) !== bk && !FEED_HOSTS.test(f.hostname)) return;
    if (alt.includes(f.href) || named.includes(f.href) || inScript.includes(f.href)) return;
    list.push(f.href); }catch{} };
  d.querySelectorAll('link[rel~="alternate"][type*="rss"], link[rel~="alternate"][type*="atom"]').forEach(l => add(alt, l.getAttribute("href")));
  d.querySelectorAll("a[href]").forEach(a => {
    const h = a.getAttribute("href") || "", t = (a.textContent || a.getAttribute("aria-label") || a.title || (a.querySelector("img[alt]") || {}).alt || "").trim();
    let path = h; try{ const f = new URL(h, base); path = f.pathname + f.search; if (FEED_HOSTS.test(f.hostname)) path = "/feed"; }catch{}
    if (FEED_PATH.test(path) || /^(rss|rss feeds?|feeds?|subscribe( via rss)?|atom)$/i.test(t)) add(named, h);
  });
  // Addresses written into the page's scripts and data (escaped slashes undone)
  for (const m of html.replace(/\\\//g, "/").matchAll(/["'](https?:\/\/[^"'\s<>\\]{4,200}|\/[^"'\s<>\\]{1,200})["']/g)){
    if (inScript.length >= 6) break;
    try{ const f = new URL(m[1], base); if (FEED_PATH.test(f.pathname) || FEED_HOSTS.test(f.hostname)) add(inScript, m[1]); }catch{}
  }
  const all = x => /\/all\b/i.test(x);
  named.sort((x, y) => all(y) - all(x)); inScript.sort((x, y) => all(y) - all(x));
  return [...alt, ...named, ...inScript].slice(0, 8);
}
const BLOCKED_PAGE = /Just a moment|cf-chl|challenge-platform|Attention Required|captcha|Vercel Security Checkpoint|Request blocked/i;
// Sites that put "RSS" in their menu, leading to a page of feeds, instead of announcing one (analogue.co):
// open the linked pages, and the links on those, until one is a feed
async function followFeedLinks(cands){
  const tried = new Set();
  for (const c of cands.slice(0, 5)){
    if (tried.has(c)) continue; tried.add(c);
    let t; try{ t = await pageDirect(c, 8000); }catch{ continue; }
    if (looksLikeFeed(t)) return {url: c, text: t};
    for (const c2 of feedLinksIn(t, c).slice(0, 4)){
      if (tried.has(c2)) continue; tried.add(c2);
      try{ const t2 = await pageDirect(c2, 8000); if (looksLikeFeed(t2)) return {url: c2, text: t2}; }catch{}
    }
  }
  return null;
}
async function discoverFeed(u){
  let blocked = false;
  const GUESSES = ["/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml", "/feeds/posts/default"];
  if (IS_APP){
    let hub = [];
    try{
      const t = await pageDirect(u.href, 12000);
      if (looksLikeFeed(t)) return {url: u.href, text: t};
      if (BLOCKED_PAGE.test(t.slice(0, 20000))) blocked = true;
      const d = new DOMParser().parseFromString(t, "text/html");
      const l = d.querySelector('link[rel~="alternate"][type*="rss"], link[rel~="alternate"][type*="atom"]');
      if (l && l.getAttribute("href")) return {url: new URL(l.getAttribute("href"), u.href).href};
      hub = feedLinksIn(t, u.href);
    }catch(e){ if (/error (403|429|503)|bot protection/i.test(e.message || "")) blocked = true; }
    try{ return await Promise.any(GUESSES.map(g => { const f = new URL(g, u.origin).href; return feedDirect(f, 10000).then(t => ({url: f, text: t})); })); }catch{}
    try{ const f = await followFeedLinks(hub.length ? hub : ["/feed", "/feeds", "/rss"].map(g => new URL(g, u.origin).href)); if (f) return f; }catch{}
    // No feed at all: the site's news sitemap
    try{ const sm = await findNewsSitemap(u.origin); if (sm) return sm; }catch{}
  } else {
    // A feed address pasted straight in can work from the browser
    try{ const t = await feedDirect(u.href, 8000); return {url: u.href, text: t}; }catch{}
  }
  if (serviceBase()){
    try{
      const j = JSON.parse(await viaService("/discover", {url: u.href}, 20000));
      if (j.feeds && j.feeds[0]) return {url: j.feeds[0]};
    }catch(e){
      if (/error (403|429|503)|bot protection/i.test(e.message || "")) blocked = true;
      else if (!/No feed found/.test(e.message) && !blocked) throw e;
    }
  }
  return blocked ? {blocked: true} : null;
}
async function resolveInput(raw){
  let s = raw.trim();
  if (/^UC[\w-]{22}$/.test(s)) return {url: "https://www.youtube.com/feeds/videos.xml?channel_id=" + s};
  if (/^r\/\w+$/i.test(s)) throw new Error(REDDIT_NO);                       // r/subreddit
  if (/^@[\w.-]{2,}$/.test(s)) s = "https://www.youtube.com/" + s;                       // bare @handle
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  let u;
  try{ u = new URL(s); }catch{ throw new Error("That doesn't look like a web address"); }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  // Google News pages → their own feed: a topic (news.google.com/topics/ID, e.g. "Analogue" the games company),
  // a publication, a story's full coverage or a search. Edition from ceid ("GB:en"), else the UK English one.
  if (u.hostname === "news.google.com"){
    const g = gnFeedFor(u); if (g) return {url: g};
  }
  // Reddit links: subreddit or user → their own feed, never a guess
  if (/(^|\.)reddit\.com$/.test(u.hostname)){
    throw new Error(REDDIT_NO);
  }
  if ((host === "youtube.com" && !u.pathname.startsWith("/feeds/")) || host === "youtu.be"){
    let id = u.searchParams.get("channel_id") || (u.pathname.match(/\/channel\/(UC[\w-]{22})/) || [])[1];
    if (!id){
      let page;
      if (host === "youtu.be" || u.searchParams.get("v") || /^\/(shorts|live)\//.test(u.pathname)){
        const vid = ytId(u.href); if (!vid) throw new Error("Couldn't read that YouTube link");
        page = "https://www.youtube.com/watch?v=" + vid;                                       // a video: find its channel
      } else {
        const seg = u.pathname.split("/").filter(Boolean);
        page = "https://www.youtube.com/" + (seg[0] && seg[0].startsWith("@") ? seg[0] : seg.slice(0, 2).join("/"));
      }
      id = await findChannelId(page);
    }
    if (!id) throw new Error(IS_APP || serviceBase()
      ? "Couldn't find that YouTube channel. On the channel page, tap Share, then Copy channel ID, and paste the ID here"
      : "Finding YouTube channels on the website needs the YourFeed service. Use the app, or paste the channel ID");
    return {url: "https://www.youtube.com/feeds/videos.xml?channel_id=" + id};
  }
  const found = await discoverFeed(u);
  if (found && found.blocked) throw new Error(`${host} turns away apps (bot protection), so its feed can't be found from here. If the site has an RSS link, open it in your browser and paste that address instead`);
  if (found) return found;
  throw new Error(IS_APP || serviceBase()
    ? "Couldn't find a feed on that site. Look for an RSS link on the page and paste that instead"
    : "Finding a site's feed on the website needs the YourFeed service. Use the app, or paste the feed's own link");
}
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
