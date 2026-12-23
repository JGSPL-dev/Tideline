// The searches that go out: websites, YouTube, podcasts, news topics and social accounts, the search type buttons,
// and sorting out mirror accounts.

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
const SOURCES = [
  {key: "web",      label: "Websites"},
  {key: "youtube",  label: "YouTube"},
  {key: "podcasts", label: "Podcasts"},
  {key: "news",     label: "News topics"},
  {key: "social",   label: "Bluesky & Mastodon"}
];
// Search pills match the feed's own types; each type gathers results from the searches that can produce it
const PILLS = [
  {key: "articles",      label: "Articles",      from: ["web", "social"]},
  {key: "topics",        label: "Topics",        from: ["news", "web"]},
  {key: "videos",        label: "Videos",        from: ["youtube", "social"]},
  {key: "audio",         label: "Audio",         from: ["podcasts"]},
  {key: "conversations", label: "Conversations", from: ["social"]}
];
function pillOf(r){
  if (r.kind === "news" || r.site === "News topic") return "topics";
  if (r.kind === "youtube" || r.kind === "peertube") return "videos";
  if (["reddit", "lemmy", "bluesky", "mastodon"].includes(r.kind)) return "conversations";
  if (r.kind === "podcasts") return "audio";
  return "articles";
}
const listFor = p => { const P = PILLS.find(x => x.key === p); const all = P ? P.from.flatMap(k => search.results[k] || []).filter(r => pillOf(r) === p) : [];
  // Conversations can be narrowed to one service
  return p === "conversations" && search.sub ? all.filter(r => r.kind === search.sub) : all; };
const SERVICES = [["bluesky", "Bluesky"], ["mastodon", "Mastodon"], ["lemmy", "Lemmy"]];
// Only under Conversations: a row to pick one service, with how many each found
function serviceBar(onPick){
  const bar = el("div", "chips ssub"); bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Service");
  const sub = search.sub; search.sub = "";
  const all = listFor("conversations"); search.sub = sub;
  [["", "All"], ...SERVICES].forEach(([k, label]) => {
    const n = k ? all.filter(r => r.kind === k).length : all.length;
    if (k && !n && search.sub !== k) return;
    const b = el("button", "chip"); b.type = "button"; b.setAttribute("aria-pressed", String((search.sub || "") === k));
    b.append(document.createTextNode(label), el("span", "count", String(n)));
    b.onclick = () => { search.sub = k; onPick(); };
    bar.append(b);
  });
  return bar;
}
const pillLoading = p => { const P = PILLS.find(x => x.key === p); return !!P && P.from.some(k => search.status[k] === "loading"); };
const pillError = p => { const P = PILLS.find(x => x.key === p); return !!P && P.from.every(k => search.status[k] === "error"); };
const KIND_LABEL = {web: "Website", youtube: "YouTube", reddit: "Reddit", podcasts: "Podcast", news: "News topic", bluesky: "Bluesky", mastodon: "Mastodon", flipboard: "Flipboard", lemmy: "Lemmy", peertube: "PeerTube"};

async function searchWebAll(q){
  const local = searchDirectory(q).map(r => ({...r, kind: r.viaNews ? "news" : "web", suggested: true}));
  let web = [];
  try{ web = (await searchWeb(q)).map(r => ({...r, kind: "web"})); }catch(e){ if (!local.length) throw e; }
  const seen = new Set(local.map(r => r.url));
  const out = [...local, ...web.filter(r => !seen.has(r.url))];
  return out;
}
async function searchYouTubeAll(q){
  return (await searchYouTube(q)).map(r => ({...r, kind: "youtube"}));
}
async function searchPodcasts(q){
  const j = await getJSON("https://itunes.apple.com/search?media=podcast&entity=podcast&limit=25&country=GB&term=" + encodeURIComponent(q));
  return (j.results || []).filter(r => r.feedUrl).map(r => ({
    kind: "podcasts", title: r.collectionName || r.trackName, url: r.feedUrl, website: safeUrl(r.collectionViewUrl || ""),
    site: r.artistName || "", desc: [r.primaryGenreName, r.trackCount ? r.trackCount + " episodes" : ""].filter(Boolean).join(" · "),
    icon: safeUrl(r.artworkUrl600 || r.artworkUrl100 || "")
  }));
}
function searchNews(q){
  const enc = encodeURIComponent(q);
  return Promise.resolve([
    {kind: "news", title: `News about “${q}”`, url: `https://news.google.com/rss/search?q=${enc}&hl=en-GB&gl=GB&ceid=GB:en`,
      website: `https://news.google.com/search?q=${enc}&hl=en-GB&gl=GB&ceid=GB:en`, site: "Google News · UK",
      desc: "Headlines from many publishers that mention this, newest first."},
    {kind: "news", title: `Last 24 hours: “${q}”`, url: `https://news.google.com/rss/search?q=${enc}+when:1d&hl=en-GB&gl=GB&ceid=GB:en`,
      website: `https://news.google.com/search?q=${enc}+when:1d&hl=en-GB&gl=GB&ceid=GB:en`, site: "Google News · UK",
      desc: "Only stories from the past day."},
    {kind: "news", title: `Worldwide: “${q}”`, url: `https://news.google.com/rss/search?q=${enc}&hl=en-US&gl=US&ceid=US:en`,
      website: `https://news.google.com/search?q=${enc}&hl=en-US&gl=US&ceid=US:en`, site: "Google News · US edition",
      desc: "The same search from the US edition, for wider coverage."}
  ]);
}
async function searchSocial(q){
  // Mastodon accounts only when the search is for one ("@name@server"); its search still finds Lemmy communities and
  // PeerTube channels (1 Dec 2026)
  const mastoQ = /^@?[\w.-]+@[\w-]+(\.[\w-]+)+$/.test(q.trim());
  const out = [];
  const bsky = getJSON("https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?limit=15&q=" + encodeURIComponent(q)).then(async j => {
    let actors = j.actors || [];
    // Leave out accounts with fewer than 10 posts: search only knows names, so ask for their post counts
    try{
      if (actors.length){
        const pj = await getJSON("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?" + actors.map(a => "actors=" + encodeURIComponent(a.did)).join("&"), 8000);
        const posts = new Map((pj.profiles || []).map(x => [x.did, x.postsCount || 0]));
        if (posts.size) actors = actors.filter(a => (posts.get(a.did) || 0) >= 10);
      }
    }catch{}
    for (const a of actors){
      const r = {kind: "bluesky", title: a.displayName || a.handle, url: `https://bsky.app/profile/${a.did}/rss`,
        website: `https://bsky.app/profile/${a.handle}`, site: "@" + a.handle, desc: htmlToText(a.description || ""), icon: safeUrl(a.avatar || ""), person: true};
      const h = a.handle || "";
      if (/\.ap\.brid\.gy$/.test(h)) continue;                                                      // a fediverse account copied in: Mastodon search finds the original
      if (/\.web\.brid\.gy$/.test(h)){ out.push(directFor(r.title, h.replace(/\.web\.brid\.gy$/, ""))); continue; }   // a website copied in
      if (isAdultSocial({labels: a.labels, text: [r.title, r.desc, h].join(" "), ids: [h]})) continue;
      const bot = (a.labels || []).some(l => l.val === "bot") || MIRROR_NOTE.test(r.desc);
      if (bot && MIRROR_WHAT.test(r.desc + " " + r.title)){ out.push(directFor(r.title, "")); continue; }
      out.push(r);
    }
  });
  const masto = getJSON("https://mastodon.social/api/v2/search?type=accounts&limit=15&q=" + encodeURIComponent(q)).then(j => {
    for (const a of j.accounts || []){
      if (!a.url || /threads\.(net|com)/i.test(a.url) || (a.statuses_count || 0) < 10) continue;
      const r = {kind: "mastodon", title: a.display_name || a.username, url: a.url.replace(/\/$/, "") + ".rss",
        website: a.url, site: "@" + a.acct + (a.acct.includes("@") ? "" : "@mastodon.social"), desc: htmlToText(a.note || ""),
        followers: a.followers_count || 0, icon: safeUrl(a.avatar_static || a.avatar || ""), person: true};
      if (isAdultSocial({text: [r.title, r.desc, a.acct].join(" "), ids: [a.url, "@" + a.acct]})) continue;
      const x = sortSocial(r, {bot: !!a.bot, group: !!a.group, acct: a.acct || "", name: a.username || ""});
      if (x && x.kind === "mastodon" && !mastoQ) continue;
      out.push(x);
    }
  });
  const res = await Promise.allSettled([bsky, masto]);
  if (!out.length && res.every(r => r.status === "rejected")) throw new Error("unreachable");
  // Mirrors removed, and one result per address
  const seen = new Set();
  return out.filter(r => r && !seen.has(r.url) && seen.add(r.url));
}
// Social search turns up copies of things we can read directly. Sort each result:
//  · bridges (brid.gy) and feed-bot copies of a publisher → the publisher itself (our directory, else its website)
//  · Bluesky accounts bridged into the fediverse → the Bluesky account; fediverse accounts bridged into Bluesky → left to Mastodon search
//  · Flipboard (kept: its magazines are curated) → filed as articles
//  · Lemmy communities → their own feed (Conversations); PeerTube channels → their video feed (Videos); WordPress blogs → the blog's feed (Articles)
const MIRROR_NOTE = /\b(unofficial|automated|auto-?post(s|ed|ing)?|rss|bot|mirror)\b/i, MIRROR_WHAT = /\b(feed|headlines|articles|news|posts|links|stories)\b/i;
function directFor(name, domain){
  const sq = squash(name || ""), d = (domain || "").replace(/^www\./, "");
  const hit = DIRECTORY.find(([n, u]) => (sq && squash(n) === sq) || (d && siteOf(u).split("/")[0] === d));
  if (hit) return {kind: "web", title: hit[0], url: hit[1], site: siteOf(hit[1]) || "News topic", website: siteOf(hit[1]) ? "https://" + siteOf(hit[1]).split("/")[0] : undefined, desc: "Read straight from the publisher"};
  if (d && /\./.test(d)) return {kind: "web", title: name || d, url: "https://" + d + "/", site: d, website: "https://" + d + "/", desc: "The website itself, read directly"};
  return null;
}
function sortSocial(r, m){
  let host = ""; try{ host = new URL(r.website || r.url).hostname.replace(/^www\./, ""); }catch{}
  const user = (m.acct || "").split("@")[0], acctHost = (m.acct || "").split("@")[1] || host;
  // Bridges
  if (/(^|\.)web\.brid\.gy$/.test(acctHost) || /\.web\.brid\.gy$/.test(user)) return directFor(r.title, user.replace(/\.web\.brid\.gy$/, ""));
  if (/(^|\.)bsky\.brid\.gy$/.test(acctHost)) return {...r, kind: "bluesky", url: `https://bsky.app/profile/${user}/rss`, website: `https://bsky.app/profile/${user}`, site: "@" + user};
  if (/\.ap\.brid\.gy$/.test(user) || /(^|\.)ap\.brid\.gy$/.test(acctHost)) return null;
  // Flipboard: kept, filed as articles
  if (/flipboard\.(com|social)$/.test(acctHost)) return {...r, kind: "flipboard", person: false, site: "Flipboard · @" + m.acct};
  // Lemmy community
  const lc = (r.website || "").match(/^https?:\/\/([^/]+)\/c\/([\w.-]+)\/?$/);
  if (lc && m.group) return {...r, kind: "lemmy", url: `https://${lc[1]}/feeds/c/${lc[2]}.xml?sort=New`, site: `Lemmy · ${lc[2]}@${lc[1]}`, person: false};
  // PeerTube channel
  const pt = (r.website || "").match(/^https?:\/\/([^/]+)\/(?:video-channels|c)\/([\w.-]+)\/?$/);
  if (pt && /\b(mirror|re-?upload(s|ed)?|archive[sd]?)\b/i.test(r.desc + " " + r.title) && /youtube|yt\b/i.test(r.desc + " " + r.title)) return null;   // a copy of a YouTube channel
  if (pt && (m.group || /video-channels/.test(r.website))) return {...r, kind: "peertube", url: `https://${pt[1]}/feeds/videos.xml?videoChannelName=${pt[2]}`, site: `PeerTube · ${pt[2]}@${pt[1]}`, person: false};
  // WordPress blog on the fediverse
  if (/\/author\/[\w.-]+\/?$/.test(r.website || "") || (user && user === acctHost)) return {...directFor(r.title, acctHost), desc: r.desc || "The blog itself, read directly"};
  // A bot reposting a publisher's feed → the publisher
  if ((m.bot || MIRROR_NOTE.test(r.desc)) && MIRROR_WHAT.test(r.desc + " " + r.title)) return directFor(r.title, "") || null;
  return r;
}
const SEARCHERS = {web: searchWebAll, youtube: searchYouTubeAll, podcasts: searchPodcasts, news: searchNews, social: searchSocial};
