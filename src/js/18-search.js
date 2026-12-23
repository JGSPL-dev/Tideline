/* ---------- search ---------- */
// Catalogue addresses corrected by the 24 Nov 2026 check (tests/check-directory.mjs): old → new (startTidy moves followers)
const CATALOGUE_FIXES = {
  "https://news.google.com/rss/search?q=site%3Amotherandbaby.com&hl=en-GB&gl=GB&ceid=GB:en": {to: "https://rss.onebauer.media/api/feed-aggregator?hostname=https://www.motherandbaby.com"},
  "https://www.thesun.co.uk/feed/": {to: "https://news.google.com/rss/search?q=site%3Athesun.co.uk&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://smittenkitchen.com/feed/": {to: "https://feeds.feedburner.com/smittenkitchen"},
  "https://www.independent.co.uk/f1/rss": {to: "https://news.google.com/rss/search?q=site%3Aindependent.co.uk%2Ff1&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://news.google.com/rss/search?q=site%3Amother.ly&hl=en-GB&gl=GB&ceid=GB:en": {to: "https://www.mother.ly/feed/"},
  "https://news.google.com/rss/search?q=site%3Asuperleague.co.uk&hl=en-GB&gl=GB&ceid=GB:en": {to: "https://news.google.com/rss/search?q=%22Super%20League%22%20rugby%20league&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://www.bbc.co.uk/sitemaps/https-sitemap-uk-news-1.xml#only=%2Ffood%2F": {to: "https://news.google.com/rss/search?q=site%3Abbc.co.uk%2Ffood&hl=en-GB&gl=GB&ceid=GB:en", purge: true},
  "https://www.formula1.com/en/latest/all.xml": {to: "https://news.google.com/rss/search?q=site%3Aformula1.com&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://mixmag.net/rss.xml": {to: "https://news.google.com/rss/search?q=site%3Amixmag.net&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://lwlies.com/feed/": {to: "https://news.google.com/rss/search?q=site%3Alwlies.com&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://www.loverugbyleague.com/rss": {to: "https://news.google.com/rss/search?q=site%3Aloverugbyleague.com&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://news.google.com/rss/search?q=site%3Apremiershiprugby.com&hl=en-GB&gl=GB&ceid=GB:en": {to: "https://news.google.com/rss/search?q=%22Premiership%20Rugby%22&hl=en-GB&gl=GB&ceid=GB:en"},
  "https://www.boredpanda.com/news-sitemap.xml": {to: "https://www.boredpanda.com/feed/", purge: true},
  "https://news.google.com/rss/search?q=site%3Aromper.com&hl=en-GB&gl=GB&ceid=GB:en": {to: "https://www.romper.com/rss"},
  "https://news.google.com/rss/search?q=site%3Aparentdata.org&hl=en-GB&gl=GB&ceid=GB:en": {to: "https://parentdata.org/feed/"},
  "https://hyperallergic.com/feed/": {to: "https://hyperallergic.com/latest/rss/"},
  "https://news.google.com/rss/search?q=site%3Agardenersworld.com&hl=en-GB&gl=GB&ceid=GB:en": {to: "https://www.gardenersworld.com/feed/"},
  "https://importai.substack.com/feed": {to: "https://jack-clark.net/feed/"},
  "https://thequietus.com/feed": {to: "https://thequietus.com/feed/"},
};
// Hand-picked feeds that are searched instantly, before any web results arrive (catalogue.js)
const DIRECTORY = window.YF_CATALOGUE || [];
// Big publishers that offer no feed at all. Searching for them explains that and offers what works instead:
// their stories through Google News, or their accounts on Bluesky/Mastodon.
// Publishers with no feed of their own are now ordinary DIRECTORY entries read through Google News (Nov 2026)
const NO_FEED = [];
const squash = t => (t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Matches "bbc sport", "BBCSport", "bbcsport.com" or a tag word alike
function dirMatch(q, title, extra){
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hay = (title + " " + extra).toLowerCase();
  // Each word must start a word in the name, site or tags ("ipl" finds IPL, not Kiplinger)
  if (words.every(w => new RegExp("(^|[^a-z0-9])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(hay))) return true;
  const sq = squash(q.replace(/\.(com|co\.uk|org|net)\b.*$/i, ""));
  return sq.length >= 3 && (squash(title).startsWith(sq) || squash(title.replace(/^the\s+/i, "")).startsWith(sq) || squash(extra.split(" ")[0]).startsWith(sq));
}
const newsSite = site => `https://news.google.com/rss/search?q=${encodeURIComponent("site:" + site)}&hl=en-GB&gl=GB&ceid=GB:en`;
// Publishers with many section feeds show as one result, with their sections to pick from
const PUBLISHERS = [
  ["The Guardian", u => /theguardian\.com/.test(u), "https://www.theguardian.com/uk/rss", "guardian"],
  ["BBC Sport", u => /bbci\.co\.uk\/sport/.test(u), "https://feeds.bbci.co.uk/sport/rss.xml", "bbc sport"],
  ["BBC News", u => /bbci\.co\.uk\/news/.test(u), "https://feeds.bbci.co.uk/news/rss.xml", "bbc news"],
  ["Sky News", u => /skynews\.com/.test(u), "https://feeds.skynews.com/feeds/rss/home.xml", "sky news"],
  ["ESPN", u => /(^|\.)espn\.com\/espn/.test(new URL(u).hostname + new URL(u).pathname), "https://www.espn.com/espn/rss/news", "espn"],
  ["The Independent", u => /independent\.co\.uk/.test(u), "https://www.independent.co.uk/news/rss", "independent"],
  ["Daily Mail", u => /dailymail\.co\.uk/.test(u), "https://www.dailymail.co.uk/articles.rss", "daily mail"],
  ["The Telegraph", u => /telegraph\.co\.uk/.test(decodeURIComponent(u)), "https://www.telegraph.co.uk/rss.xml", "telegraph"],
  ["Sky Sports", u => /skysports\.com/.test(decodeURIComponent(u)), "https://www.skysports.com/rss/12040", "sky sports"]
];
const pubOf = url => PUBLISHERS.find(([, test]) => test(url));
const sectionName = (title, pub) => title.replace(/^(The Guardian|BBC (News|Sport)|Sky News|Sky Sports|ESPN|The Independent|Daily Mail|The Telegraph)\s*[–-]\s*/, "").trim() || "Top stories";
// Sites read through Google News show and match as the site itself; Google is only the route ("" for a news topic)
function siteOf(url){ const gq = /news\.google\.com/.test(url) ? newsQuery(url) : null;
  return gq ? (gq.site ? gq.site.replace(/^www\./, "") : "") : new URL(url).hostname.replace(/^www\.|^feeds?\./, ""); }
function groupPublishers(q, found){
  const sq = squash(q), out = [], groups = new Map();
  const isNamed = ([name, , , word]) => squash(word).includes(sq) || sq.includes(squash(word)) || (sq.length >= 3 && squash(name).includes(sq));
  found.forEach(r => {
    const pub = pubOf(r.url);
    // Only a search for the publisher itself ("guardian", "bbc sport") groups its sections; a subject search keeps each one in place
    if (!pub || !isNamed(pub)){ out.push(r); return; }
    let g = groups.get(pub[0]);
    if (!g){ g = {pub, hits: []}; groups.set(pub[0], g); out.push(g); }
    g.hits.push(r);
  });
  return out.flatMap(x => {
    if (!x.pub) return [x];
    const [name, test, main, word] = x.pub;
    const named = squash(word).includes(sq) || sq.includes(squash(word)) || (sq.length >= 3 && squash(name).includes(sq));
    // Searching a subject ("football", "food"): every matching section on its own. Only a search for the publisher groups them
    if (!named) return x.hits;
    const all = DIRECTORY.filter(([, u]) => test(u)).map(([title, url]) => ({title, url}));
    if (all.length === 1) return [x.hits[0]];
    const lead = all.find(r => r.url === main) || all[0];
    const rest = all.filter(r => r !== lead && r.url !== lead.url);
    return [{title: name, url: lead.url, site: siteOf(lead.url) || "News topic",
      desc: "Adds the top stories, or choose sections below.",
      sections: rest.map(r => ({title: sectionName(r.title), url: r.url})).sort((a, b) => a.title.localeCompare(b.title))}];
  });
}
function searchDirectory(q){
  let found = DIRECTORY.filter(([t, url, tags]) => dirMatch(q, t, siteOf(url) + " " + tags))
    .map(([title, url]) => { const site = siteOf(url);
      return site ? {title, url, site, website: "https://" + site.split("/")[0]} : {title, url, site: "News topic", desc: "Headlines about this from many publishers."}; });
  // Names that contain the whole search ("good food" → BBC Good Food) before ones that only match on tags
  const sqq = squash(q), nameHit = r => squash(r.title).includes(sqq) ? 0 : 1;
  // Spread publishers out: each publisher's first match, then each one's second, and so on (so one publisher's sections don't fill the top)
  const pubKey = r => { const P = pubOf(r.url); return P ? P[0] : r.url; }, nth = new Map();
  const rank = found.map((r, n) => { const k = nameHit(r) + ":" + pubKey(r), i = nth.get(k) || 0; nth.set(k, i + 1); return [r, nameHit(r), i, n]; });
  found = rank.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map(([r]) => r);
  found = groupPublishers(q, found);
  // Sites other YourFeed users added, not already in our list
  const known = new Set(DIRECTORY.map(([, u]) => siteOf(u).split("/")[0].replace(/^(www|feeds?|rss)\./, "")));
  const sqc = squash(q);
  store.get("yf.community", []).filter(d => !known.has(d) && sqc.length >= 3 && (squash(d).includes(sqc) || dirMatch(q, d.replace(/\.[a-z.]+$/, "").replace(/[.-]/g, " "), d))).slice(0, 8)
    .forEach(d => found.push({title: d, url: "https://" + d + "/", site: d, website: "https://" + d + "/", desc: "Added by other YourFeed users"}));
  // A publisher with no feed: first when you search for it by name ("bbc food"), after the real feeds for a subject ("food")
  for (const [title, site] of NO_FEED.filter(([t, site]) => dirMatch(q, t, site))){
    const sq = squash(q), named = sq.length >= squash(title).length * 0.6 && (squash(title).startsWith(sq) || squash(site).startsWith(sq));
    found[named ? "unshift" : "push"](
      {title, url: "", site, noFeed: true, desc: `${title} doesn't offer a feed, so it can't be added directly. Try its stories through Google News below, or look for its account under Bluesky & Mastodon.`},
      {title: `${title} via Google`, url: newsSite(site), website: `https://news.google.com/search?q=${encodeURIComponent("site:" + site)}`, site: "Google News", desc: `Headlines from ${site}, newest first.`, viaNews: true});
  }
  return found;
}
// Website search: the built-in directory, plus "looks like a site address" → find its feed.
// (No outside search service sees what people type.)
async function searchWeb(q){
  const s = q.trim();
  if (!/^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(s) && !/^https?:\/\//i.test(s)) return [];
  const u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s);
  const f = await discoverFeed(u);
  if (!f) return [];
  return [{title: u.hostname.replace(/^www\./, ""), url: f.url, website: u.origin, site: u.hostname.replace(/^www\./, ""), desc: "Feed found on this site", exact: true}];
}
// YouTube channel search: read YouTube's results page in the app, or ask the YourFeed service
async function searchYouTube(q){
  const seen = new Set(), out = [];
  const add = r => { const k = (r.id || r.url).toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push(r); };
  const page = ytPage("https://www.youtube.com/results?sp=EgIQAg%3D%3D&search_query=" + encodeURIComponent(q));   // channels only
  // The YourFeed service keeps searches for a day, so ask it first; the phone reads YouTube itself only if needed
  const fromService = viaService("/youtube/search", {q}, 15000).then(t => {
    for (const c of JSON.parse(t).channels || []) if (/^UC[\w-]{22}$/.test(c.id || ""))
      add({title: c.title || c.id, url: c.id, id: c.id, site: "YouTube channel", yt: true, icon: safeUrl(c.avatar || "") || null});
    if (!out.length) throw new Error("none");
  });
  const fromPage = IS_APP ? fromService.catch(() => pageDirect(page, 12000).then(t => {
    for (const c of ytChannelsIn(t)) add({title: c.title, url: c.id, id: c.id, site: c.handle ? "youtube.com/" + c.handle : "YouTube channel", yt: true, icon: c.avatar});
  })) : Promise.reject(new Error("app only"));
  // Exact handle: "the retro future" → youtube.com/@theretrofuture, if that channel exists
  const handle = q.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9._-]/g, "");
  let exact = null;
  const fromHandle = handle.length >= 3 ? findChannel("https://www.youtube.com/@" + handle).then(async ch => {
    if (!ch) return;
    let title = ch.title || "";
    if (!title){
      try{ title = (await Promise.race([loadFeed("https://www.youtube.com/feeds/videos.xml?channel_id=" + ch.id, {id: "probe"}), new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 6000))])).title; }catch{}
    }
    exact = {title: title || "@" + handle, url: ch.id, id: ch.id, site: "youtube.com/@" + handle, yt: true, exact: true, icon: ch.avatar};
  }) : Promise.resolve();
  const res = await Promise.allSettled([fromPage, fromService, fromHandle]);
  if (!out.length && !exact && res.every(r => r.status === "rejected")) throw new Error("unreachable");
  const rest = out.filter(r => !exact || r.id !== exact.id);
  return (exact ? [exact, ...rest] : rest).slice(0, 20);
}
