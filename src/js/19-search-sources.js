/* ---------- search across sources ---------- */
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
